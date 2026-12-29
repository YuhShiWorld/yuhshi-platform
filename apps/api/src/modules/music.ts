/**
 * Music from partners for Add sound (registers/music.v1.json; open build list B12 and B19). YuhShi's own tracks live on
 * the device; this is the server side of the partners:
 * - Epidemic Sound, through its Partner Content API with the key from the vault and a code made for each person;
 * - Pixabay, whose music has no API: staff pick tracks one by one (one adds, a second approves), and the files are
 *   cleaned and kept by YuhShi like any sound file. Off until counsel says yes.
 * Each partner is switched on or off in the Console (Partners), overall and per place. A track is heard first (hear) and
 * fetched only when it is added (use); every hear and use is told to the partner in batches by `musicSweep`. Nothing
 * here keeps who heard or used what: the partner gets the code, YuhShi keeps only which posted video carries which track.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '@yuhshi/db';
import { vaultName } from '@yuhshi/providers';
import { mayLandHard } from '@yuhshi/registers/kind-words';
import { creditOf, music, pixabayFile, pixabayPage, readTrackKey, trackKey, type PartnerSource, type PartnerTrack } from '@yuhshi/registers/music';
import { appOrigin, requireUser } from '../auth';
import { epidemicSound, type MusicEvent, type MusicFetch, type MusicPartner } from '../music/epidemic';
import { requireStaffRole } from '../staff';
import { fail, type AppContext } from '../server';
import { EVERYWHERE } from '@yuhshi/registers/switches';
import { partnersOn } from '../switches';
import { audioFileType, takeAudioFile } from '../video';
import { maySee, offPlatform, postFor } from './posts';

const M = music;
const L = M.limits;
const HOUR = 3_600_000;

/** Tests and the preview pass their own partner; otherwise Epidemic Sound once its key is in the vault. */
let testPartner: MusicPartner | null | undefined;
export const setMusicPartner = (p: MusicPartner | null | undefined) => {
  testPartner = p;
};

async function epidemic(ctx: AppContext): Promise<MusicPartner | null> {
  if (testPartner !== undefined) return testPartner;
  const key = await ctx.vault.get(vaultName(M.sources.epidemic.connector, ctx.environment, 'apiKey')).catch(() => undefined);
  return key ? epidemicSound({ apiKey: key, fetch: ctx.httpFetch as unknown as MusicFetch }) : null;
}

/** Which partners are switched on for this person's place. */
async function sourcesOn(ctx: AppContext, place: string | null): Promise<Set<PartnerSource>> {
  const ids = [M.sources.epidemic.connector, M.sources.pixabay.connector];
  const on = await partnersOn(ctx.db, ids, place);
  const out = new Set<PartnerSource>();
  // Epidemic Sound is on once its key is saved, unless staff switched it off; Pixabay only once staff switch it on.
  if (on.includes(M.sources.epidemic.connector)) out.add('epidemic');
  const pix = (await ctx.db.query<{ is_on: boolean }>('SELECT is_on FROM feature_switches WHERE feature = $1 AND place = ANY($2) ORDER BY CASE WHEN place = $3 THEN 1 ELSE 0 END LIMIT 1', [`partner:${M.sources.pixabay.connector}`, place ? [EVERYWHERE, place] : [EVERYWHERE], EVERYWHERE]))[0];
  if (pix?.is_on && on.includes(M.sources.pixabay.connector)) out.add('pixabay');
  return out;
}

/** The code a partner sees for a person: the same every time, never their YuhShi id. */
export const customerFor = (userId: string, source: PartnerSource) => createHash('sha256').update(`music-customer:${source}:${userId}`).digest('hex').slice(0, 32);

/** Per person, per hour, kept in memory: enough to stop a loop, never a record of who did what. */
const counts = new Map<string, { hour: number; n: number }>();
function underLimit(userId: string, what: 'search' | 'hear' | 'use', now: Date): boolean {
  const max = { search: L.searchesPerPersonPerHour, hear: L.hearsPerPersonPerHour, use: L.usesPerPersonPerHour }[what];
  const hour = Math.floor(now.getTime() / HOUR);
  const k = `${what}:${userId}`;
  const c = counts.get(k);
  if (!c || c.hour !== hour) {
    if (counts.size > 50_000) counts.clear();
    counts.set(k, { hour, n: 1 });
    return true;
  }
  c.n += 1;
  return c.n <= max;
}

/** Lists without a search, kept a short while (Epidemic Sound allows up to an hour), so browsing costs the partner little. */
const browsed = new Map<string, { until: number; tracks: PartnerTrack[]; more: boolean }>();

async function remember(ctx: AppContext, tracks: PartnerTrack[]) {
  const now = ctx.now().toISOString();
  for (const t of tracks) {
    await ctx.db.query(
      `INSERT INTO music_seen (key, source, title, artists, seconds, mood, cover, explicit, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (key) DO UPDATE SET title = $3, artists = $4, seconds = $5, mood = $6, cover = $7, explicit = $8, at = $9`,
      [t.key, t.source, t.title, JSON.stringify(t.artists), t.seconds, t.mood, t.cover, t.explicit, now],
    );
  }
}

type Row = { key: string; source: PartnerSource; title: string; artists: string[] | string; seconds: number; mood: string | null; cover: string | null; explicit: boolean };
const asTrack = (r: Row): PartnerTrack => ({ key: r.key, source: r.source, title: r.title, artists: typeof r.artists === 'string' ? (JSON.parse(r.artists) as string[]) : r.artists, seconds: Number(r.seconds), mood: r.mood, cover: r.cover, explicit: r.explicit });

/** A track YuhShi handed out (or staff picked and approved), as it may go into a video; null otherwise. */
export async function trackFor(ctx: AppContext, key: string): Promise<PartnerTrack | null> {
  const k = readTrackKey(key);
  if (!k) return null;
  if (k.source === 'pixabay') {
    const r = (await ctx.db.query<Row>("SELECT key, 'pixabay' AS source, title, artists, seconds, mood, NULL AS cover, false AS explicit FROM music_picked WHERE key = $1 AND state = 'open'", [key]))[0];
    return r ? asTrack(r) : null;
  }
  const r = (await ctx.db.query<Row>('SELECT key, source, title, artists, seconds, mood, cover, explicit FROM music_seen WHERE key = $1', [key]))[0];
  return r ? asTrack(r) : null;
}

/** The key that signs file links for the editor; made once, kept in the vault. */
async function linkKey(ctx: AppContext): Promise<string> {
  const name = 'music.fileLinks';
  let k = await ctx.vault.get(name);
  if (!k) {
    k = randomBytes(32).toString('base64url');
    await ctx.vault.put(name, k);
  }
  return k;
}
async function fileLink(ctx: AppContext, key: string): Promise<string> {
  const until = ctx.now().getTime() + L.fileLinkMinutes * 60_000;
  const sig = createHmac('sha256', await linkKey(ctx)).update(`${key}.${until}`).digest('base64url');
  return `${appOrigin(ctx.siteOrigin)}/v1/music/file?key=${encodeURIComponent(key)}&until=${until}&sig=${sig}`;
}
async function linkOk(ctx: AppContext, key: string, until: string, sig: string): Promise<boolean> {
  if (!/^\d+$/.test(until) || Number(until) < ctx.now().getTime()) return false;
  const want = createHmac('sha256', await linkKey(ctx)).update(`${key}.${until}`).digest();
  const got = Buffer.from(sig, 'base64url');
  return got.length === want.length && timingSafeEqual(got, want);
}

async function tell(ctx: AppContext, source: PartnerSource, userId: string, id: string, type: MusicEvent['type']) {
  if (source !== 'epidemic') return;
  await ctx.db.query('INSERT INTO music_events (id, customer, track_id, kind, at) VALUES ($1, $2, $3, $4, $5)', [randomBytes(12).toString('hex'), customerFor(userId, source), id, type, ctx.now().toISOString()]);
}

/** Epidemic Sound's download link for a track: asked once and used again until it ends (each ask counts as a download). */
async function downloadLink(ctx: AppContext, partner: MusicPartner, id: string, customer: string): Promise<string> {
  const now = ctx.now();
  const kept = (await ctx.db.query<{ url: string }>('SELECT url FROM music_links WHERE key = $1 AND expires_at > $2', [trackKey('epidemic', id), new Date(now.getTime() + 60_000).toISOString()]))[0];
  if (kept) return kept.url;
  const l = await partner.use(id, customer);
  await ctx.db.query('INSERT INTO music_links (key, url, expires_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET url = $2, expires_at = $3', [trackKey('epidemic', id), l.url, l.expires]);
  return l.url;
}

/** Every 5 minutes: tells the partner what was heard and used, in batches; old lists and links go. */
export async function musicSweep(ctx: AppContext): Promise<{ told: number }> {
  const now = ctx.now();
  let told = 0;
  const partner = await epidemic(ctx);
  if (partner) {
    const due = await ctx.db.query<{ id: string; customer: string; track_id: string; kind: MusicEvent['type']; at: string | Date }>('SELECT id, customer, track_id, kind, at FROM music_events ORDER BY at LIMIT $1', [M.sources.epidemic.report.batch]);
    if (due.length) {
      try {
        await partner.report(due.map((d) => ({ customer: d.customer, trackId: d.track_id, type: d.kind, at: new Date(d.at).toISOString() })));
        await ctx.db.query('DELETE FROM music_events WHERE id = ANY($1)', [due.map((d) => d.id)]);
        told = due.length;
      } catch {
        // Kept for the next round; the partner was not reached.
      }
    }
  }
  // Nothing about people waits longer than a day, even when the partner can't be reached.
  await ctx.db.query('DELETE FROM music_events WHERE at < $1', [new Date(now.getTime() - 24 * HOUR).toISOString()]);
  await ctx.db.query('DELETE FROM music_links WHERE expires_at < $1', [now.toISOString()]);
  await ctx.db.query('DELETE FROM music_seen WHERE at < $1 AND key NOT IN (SELECT track_key FROM music_uses)', [new Date(now.getTime() - L.seenKeepDays * 24 * HOUR).toISOString()]);
  for (const [k, v] of browsed) if (v.until < now.getTime()) browsed.delete(k);
  return { told };
}

/** The key of a track that may go into a posted video (one YuhShi handed out, or an approved picked one); else null. */
export async function trackUsable(db: Db, key: unknown): Promise<string | null> {
  const k = typeof key === 'string' ? readTrackKey(key) : null;
  if (!k) return null;
  const there = k.source === 'pixabay'
    ? await db.query("SELECT 1 FROM music_picked WHERE key = $1 AND state = 'open'", [key])
    : await db.query('SELECT 1 FROM music_seen WHERE key = $1', [key]);
  return there.length ? (key as string) : null;
}

/** A posted video's track, kept with the video so its credit shows and a track taken back can be found. */
export async function keepVideoTrack(db: Db, videoId: string, key: string, now: Date): Promise<void> {
  await db.query('INSERT INTO music_uses (video_id, track_key, at) VALUES ($1, $2, $3) ON CONFLICT (video_id) DO UPDATE SET track_key = $2', [videoId, key, now.toISOString()]);
}

/** The track a posted video carries, for its details: the title, artists and partner. */
export async function videoTrack(ctx: AppContext, videoId: string): Promise<(PartnerTrack & { credit: string }) | null> {
  const r = (await ctx.db.query<{ track_key: string }>('SELECT track_key FROM music_uses WHERE video_id = $1', [videoId]))[0];
  if (!r) return null;
  const k = readTrackKey(r.track_key);
  const t = k?.source === 'pixabay'
    ? (await ctx.db.query<Row>("SELECT key, 'pixabay' AS source, title, artists, seconds, mood, NULL AS cover, false AS explicit FROM music_picked WHERE key = $1", [r.track_key]))[0]
    : (await ctx.db.query<Row>('SELECT key, source, title, artists, seconds, mood, cover, explicit FROM music_seen WHERE key = $1', [r.track_key]))[0];
  return t && k ? { ...asTrack(t), credit: creditOf(k.source) } : null;
}

const MOODS = new Set<string>(M.moods);
const PICK_ID = /^\d{3,12}$/;

export function musicModule(ctx: AppContext) {
  return async function (app: FastifyInstance) {
    const db = ctx.db;
    const placeAndAdult = async (userId: string) => (await db.query<{ country: string | null; adult: boolean }>('SELECT country, age_checked_at IS NOT NULL AS adult FROM users WHERE id = $1', [userId]))[0] ?? { country: null, adult: false };

    // What Add sound lists from the partners: a search or a mood, a page at a time; empty sources are left out.
    app.get<{ Querystring: { term?: string; mood?: string; page?: string } }>('/v1/music', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (!underLimit(userId, 'search', ctx.now())) return fail(reply, 'rateLimited', 'That’s a lot of searching. Try again in a little while.');
      const me = await placeAndAdult(userId);
      const on = await sourcesOn(ctx, me.country);
      const term = String(req.query.term ?? '').replace(/\s+/g, ' ').trim().slice(0, M.sources.epidemic.search.termMax);
      const mood = MOODS.has(String(req.query.mood)) ? String(req.query.mood) : null;
      const page = Math.max(1, Math.min(20, Number(req.query.page) || 1));
      const fit = (t: PartnerTrack) => me.adult || !t.explicit;
      const sources: Array<{ id: PartnerSource; credit: string; tracks: PartnerTrack[]; more: boolean; available: boolean }> = [];
      // YuhShi's own checks first: nothing hard-landing or off-platform ever reaches a partner.
      const clean = !term || !(mayLandHard(term) || offPlatform(term));
      const partner = on.has('epidemic') ? await epidemic(ctx) : null;
      if (partner) {
        let got: { tracks: PartnerTrack[]; more: boolean } | null = null;
        if (clean) {
          const k = `${mood ?? ''}:${page}`;
          const kept = !term ? browsed.get(k) : undefined;
          if (kept && kept.until > ctx.now().getTime()) got = kept;
          else {
            try {
              got = await partner.search({ term, mood, page, customer: customerFor(userId, 'epidemic') });
              if (!term) browsed.set(k, { ...got, until: ctx.now().getTime() + M.sources.epidemic.listsKeepMinutes * 60_000 });
            } catch {
              got = null;
            }
          }
        }
        if (got) await remember(ctx, got.tracks);
        sources.push({ id: 'epidemic', credit: partner.credit, tracks: (got?.tracks ?? []).filter(fit), more: !!got?.more, available: got !== null || !clean });
      }
      if (on.has('pixabay')) {
        const rows = await db.query<Row>("SELECT key, 'pixabay' AS source, title, artists, seconds, mood, NULL AS cover, false AS explicit FROM music_picked WHERE state = 'open' AND ($1::text IS NULL OR mood = $1) ORDER BY title LIMIT 200", [mood]);
        const words = term.toLowerCase().split(' ').filter(Boolean);
        // Search finds a track by the start of a word in its title or artists, like every YuhShi search (rule 27).
        const starts = (t: PartnerTrack) => words.every((x) => `${t.title} ${t.artists.join(' ')}`.toLowerCase().split(/[\s,·-]+/).some((w) => w.startsWith(x)));
        const tracks = rows.map(asTrack).filter((t) => (clean ? starts(t) : false));
        sources.push({ id: 'pixabay', credit: M.sources.pixabay.credit, tracks: tracks.slice((page - 1) * 30, page * 30), more: tracks.length > page * 30, available: true });
      }
      return reply.send({ ok: true, sources });
    });

    const pick = async (req: FastifyRequest<{ Params: { key: string } }>, reply: FastifyReply, what: 'hear' | 'use') => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return null;
      if (!underLimit(userId, what, ctx.now())) {
        await fail(reply, 'rateLimited', 'Try again in a little while.');
        return null;
      }
      const k = readTrackKey(req.params.key);
      const t = k ? await trackFor(ctx, req.params.key) : null;
      const me = await placeAndAdult(userId);
      if (!k || !t || (t.explicit && !me.adult) || !(await sourcesOn(ctx, me.country)).has(k.source)) {
        await fail(reply, 'notFound', 'This track isn’t available any more.');
        return null;
      }
      return { userId, k, t };
    };

    // Listen before using: Epidemic Sound's own stream, or the kept file of a picked track.
    app.post<{ Params: { key: string } }>('/v1/music/:key/hear', async (req, reply) => {
      const p = await pick(req, reply, 'hear');
      if (!p) return reply;
      if (p.k.source === 'pixabay') return reply.send({ ok: true, url: await fileLink(ctx, p.t.key), stream: 'file' });
      const partner = await epidemic(ctx);
      try {
        const l = await partner!.hear(p.k.id, customerFor(p.userId, 'epidemic'));
        await tell(ctx, 'epidemic', p.userId, p.k.id, 'trackPreviewed');
        return reply.send({ ok: true, url: l.url, stream: 'hls' });
      } catch {
        return fail(reply, 'unavailable', 'This track can’t be heard right now. Try again soon.');
      }
    });

    // Use it: the editor gets a link to the file for a while, and the partner is told it was used.
    app.post<{ Params: { key: string } }>('/v1/music/:key/use', async (req, reply) => {
      const p = await pick(req, reply, 'use');
      if (!p) return reply;
      if (p.k.source === 'epidemic') {
        try {
          await downloadLink(ctx, (await epidemic(ctx))!, p.k.id, customerFor(p.userId, 'epidemic'));
        } catch {
          return fail(reply, 'unavailable', 'This track can’t be added right now. Try again soon.');
        }
        await tell(ctx, 'epidemic', p.userId, p.k.id, 'trackDownloaded');
      }
      return reply.send({ ok: true, track: p.t, credit: creditOf(p.k.source), file: await fileLink(ctx, p.t.key) });
    });

    // The file itself, only with a signed link that ends: the partner's file passed through, or the picked track's.
    app.get<{ Querystring: { key?: string; until?: string; sig?: string } }>('/v1/music/file', async (req, reply) => {
      const key = String(req.query.key ?? '');
      const k = readTrackKey(key);
      if (!k || !(await linkOk(ctx, key, String(req.query.until ?? ''), String(req.query.sig ?? '')))) return fail(reply, 'notFound', 'This link has ended.');
      reply.header('cache-control', 'private, max-age=600').header('x-content-type-options', 'nosniff');
      if (k.source === 'pixabay') {
        const r = (await db.query<{ file_key: string }>("SELECT file_key FROM music_picked WHERE key = $1 AND state = 'open'", [key]))[0];
        const f = r ? await ctx.files.get(r.file_key) : null;
        return f ? reply.type('audio/mp4').send(Buffer.from(f.bytes)) : fail(reply, 'notFound', 'This track isn’t available any more.');
      }
      const partner = await epidemic(ctx);
      const url = (await db.query<{ url: string }>('SELECT url FROM music_links WHERE key = $1 AND expires_at > $2', [key, ctx.now().toISOString()]))[0]?.url;
      if (!partner || !url) return fail(reply, 'notFound', 'This track isn’t available any more.');
      try {
        const r = await (ctx.httpFetch as unknown as MusicFetch)(url);
        const bytes = new Uint8Array(await r.arrayBuffer());
        if (!r.ok || audioFileType(bytes) !== 'audio/mpeg') return fail(reply, 'unavailable', 'This track can’t be fetched right now.');
        return reply.type('audio/mpeg').send(Buffer.from(bytes));
      } catch {
        return fail(reply, 'unavailable', 'This track can’t be fetched right now.');
      }
    });

    // The track a video carries, for its details: its title, who made it and the partner, for anyone who may see it.
    app.get<{ Params: { id: string } }>('/v1/videos/:id/track', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await postFor(db, req.params.id);
      if (!v || !(await maySee(db, userId, v))) return fail(reply, 'notFound', 'This video isn’t available.');
      const t = await videoTrack(ctx, v.id);
      return reply.send({ ok: true, track: t ? { key: t.key, title: t.title, artists: t.artists, source: t.source, credit: t.credit } : null });
    });

    // Staff, Console › Music: Pixabay tracks picked one by one. One person adds, a second approves; anyone can take one down.
    const staff = (req: FastifyRequest, reply: FastifyReply) => requireStaffRole(ctx, req, reply, 'content');
    app.get('/internal/v1/music/picked', async (req, reply) => {
      const me = await staff(req, reply);
      if (!me) return reply;
      const rows = await db.query<{ key: string; title: string; artists: string[] | string; seconds: number; mood: string | null; page_url: string; state: string; added_by: string; approved_by: string | null; down_why: string | null; created_at: string | Date }>('SELECT key, title, artists, seconds, mood, page_url, state, added_by, approved_by, down_why, created_at FROM music_picked ORDER BY created_at DESC LIMIT 500');
      const on = await sourcesOn(ctx, null);
      return reply.send({
        ok: true,
        switchedOn: on.has('pixabay'),
        waitsFor: M.sources.pixabay.waitsFor,
        tracks: rows.map((r) => ({ key: r.key, title: r.title, artists: typeof r.artists === 'string' ? JSON.parse(r.artists) : r.artists, seconds: Number(r.seconds), mood: r.mood, page: r.page_url, state: r.state, yours: r.added_by === me, approvedByYou: r.approved_by === me, downWhy: r.down_why, at: new Date(r.created_at).toISOString() })),
      });
    });

    app.post<{ Body: { page?: unknown; file?: unknown; title?: unknown; artists?: unknown; mood?: unknown } }>('/internal/v1/music/picked', async (req, reply) => {
      const me = await staff(req, reply);
      if (!me) return reply;
      const b = req.body ?? {};
      const page = typeof b.page === 'string' ? b.page.trim() : '';
      const file = typeof b.file === 'string' ? b.file.trim() : '';
      const title = typeof b.title === 'string' ? b.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      const artists = (Array.isArray(b.artists) ? b.artists : typeof b.artists === 'string' ? b.artists.split(',') : []).map((a) => String(a).trim().slice(0, 80)).filter(Boolean).slice(0, 4);
      const mood = MOODS.has(String(b.mood)) ? String(b.mood) : null;
      if (!pixabayPage(page)) return fail(reply, 'invalid', 'Paste the track’s page on pixabay.com/music.');
      if (!pixabayFile(file)) return fail(reply, 'invalid', 'Paste the track’s MP3 file address from cdn.pixabay.com.');
      if (!title || !artists.length || !mood) return fail(reply, 'invalid', 'Give the title, who made it and its mood.');
      const id = /-(\d+)\/?$/.exec(page)?.[1] ?? '';
      if (!PICK_ID.test(id)) return fail(reply, 'invalid', 'Paste the track’s page on pixabay.com/music.');
      const key = trackKey('pixabay', id);
      if ((await db.query('SELECT 1 FROM music_picked WHERE key = $1', [key])).length) return fail(reply, 'conflict', 'This track is already in the list.');
      // The file is read by YuhShi's server only from Pixabay's own host, cleaned and checked like any sound file.
      let got;
      try {
        got = await ctx.pageFetch(file, { maxBytes: M.sources.pixabay.maxBytes, accept: 'audio/mpeg', timeoutMs: 20_000, userAgent: 'YuhShi music check' });
      } catch {
        return fail(reply, 'unavailable', 'Pixabay could not be reached. Try again soon.');
      }
      if (got.status !== 200 || audioFileType(got.bytes) !== 'audio/mpeg') return fail(reply, 'invalid', 'That address is not an MP3 file.');
      const kept = await takeAudioFile(got.bytes, 'audio/mpeg');
      if (!kept.ok) return fail(reply, 'invalid', kept.reason === 'too-long' ? 'Choose a track up to 4 minutes.' : 'That file can’t be read.');
      const fileKey = `music/pixabay/${id}.m4a`;
      await ctx.files.put(fileKey, kept.clean, 'audio/mp4');
      await db.query("INSERT INTO music_picked (key, title, artists, seconds, mood, page_url, file_key, state, added_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, 'waiting', $8, $9)", [key, title, JSON.stringify(artists), Math.round(kept.seconds), mood, page, fileKey, me, ctx.now().toISOString()]);
      return reply.send({ ok: true, key });
    });

    app.post<{ Params: { key: string }; Body: { decision?: unknown; why?: unknown } }>('/internal/v1/music/picked/:key', async (req, reply) => {
      const me = await staff(req, reply);
      if (!me) return reply;
      const r = (await db.query<{ state: string; added_by: string; file_key: string }>('SELECT state, added_by, file_key FROM music_picked WHERE key = $1', [req.params.key]))[0];
      if (!r) return fail(reply, 'notFound', 'There is no such track.');
      const now = ctx.now().toISOString();
      if (req.body?.decision === 'approve') {
        if (r.state !== 'waiting') return fail(reply, 'conflict', 'Only a track that is waiting can be approved.');
        if (r.added_by === me) return fail(reply, 'forbidden', 'Someone other than the person who added it approves it.');
        await db.query("UPDATE music_picked SET state = 'open', approved_by = $2, decided_at = $3 WHERE key = $1", [req.params.key, me, now]);
        return reply.send({ ok: true, state: 'open' });
      }
      if (req.body?.decision === 'down') {
        const why = typeof req.body.why === 'string' ? req.body.why.trim().slice(0, 300) : '';
        if (!why) return fail(reply, 'invalid', 'Say why it is taken down.');
        await db.query("UPDATE music_picked SET state = 'down', down_why = $2, decided_at = $3 WHERE key = $1", [req.params.key, why, now]);
        return reply.send({ ok: true, state: 'down' });
      }
      return fail(reply, 'invalid', 'Approve it or take it down.');
    });
  };
}
