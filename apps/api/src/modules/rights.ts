import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { blocking, type SoundSection } from '@yuhshi/registers/rights';
import { librarySongs, matchSections, printBytes, printFrom, type RegistrySong } from '@yuhshi/sound-print';
import { media } from '@yuhshi/registers/media';
import { requireUser } from '../auth';
import { hearItems } from '../market/licences';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { audioFileType, takeAudioFile } from '../video';
import { AUDIO_WORDS } from './audio-files';

/**
 * The copyright check (owner, 2026-12-10, "Yes, build our own"; registers/rights.v1.json). Every video and sound file
 * people add is fingerprinted on arrival (video.ts) and matched here against YuhShi's free rights registry: songs
 * artists and labels registered (counting once a legal reviewer approves them), songs from upheld copyright notices,
 * and YuhShi's own library (cleared, never blocking). The matching sections go back to the app, which offers Mute,
 * Replace or Cut for each and Replace the whole sound; a video with an open section can't be posted. The registry is
 * seen only by the person who registered a song and by legal reviewers.
 */
const LIBRARY = librarySongs();
type SongRow = { id: string; kind: 'registered' | 'reported'; status: string; title: string; artist: string; holder: string | null; contact: string | null; sent_by: string | null; print: Uint8Array | Buffer; seconds: number; created_at: string | Date; note: string | null };

// The approved songs, read again at most once a minute or as soon as the registry changes.
let cache: { at: number; songs: RegistrySong[] } | null = null;
export const registryChanged = () => {
  cache = null;
};
async function songs(db: Db, now: Date): Promise<RegistrySong[]> {
  if (cache && now.getTime() - cache.at < 60_000) return cache.songs;
  const rows = await db.query<SongRow>("SELECT id, kind, title, artist, print FROM rights_songs WHERE status = 'active'");
  const list: RegistrySong[] = [...LIBRARY, ...rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, artist: r.artist, print: printFrom(new Uint8Array(r.print)) }))];
  cache = { at: now.getTime(), songs: list };
  return list;
}

/**
 * A song someone registered never stops their own videos and items, and a licence for it bought in YuhMarket from that same
 * person clears it for whoever holds it (market.v1.json licensing.sound). Songs from an upheld notice are never cleared.
 */
async function clearedFor(db: Db, now: Date, userId: string, sections: SoundSection[]): Promise<SoundSection[]> {
  const ids = [...new Set(sections.filter((s) => s.kind === 'registered').map((s) => s.song))];
  if (!ids.length) return sections;
  const own = new Set((await db.query<{ id: string }>('SELECT id FROM rights_songs WHERE id = ANY($1) AND sent_by = $2', [ids, userId])).map((r) => r.id));
  const licensed = new Set(
    (
      await db.query<{ id: string }>(
        `SELECT DISTINCT r.id FROM rights_songs r JOIN market_listings l ON l.owner_id = r.sent_by AND NOT (l.taken_down_at IS NOT NULL AND l.state <> 'removed')
           JOIN market_licences c ON c.listing_id = l.id AND c.holder_id = $2 AND (c.kind IN ('commercial', 'extended') OR (c.kind = 'own' AND c.videos))
           JOIN market_owned o ON o.user_id = c.holder_id AND o.listing_id = c.listing_id AND o.way = c.way AND o.ended_at IS NULL AND (o.until IS NULL OR o.until > $3)
           JOIN sound_checks k ON k.file_id LIKE 'market:' || l.id || ':%' AND k.sections @> jsonb_build_array(jsonb_build_object('song', r.id))
          WHERE r.id = ANY($1) AND r.kind = 'registered' AND r.status = 'active'`,
        [ids, userId, now.toISOString()],
      )
    ).map((r) => r.id),
  );
  return sections.map((s) => (own.has(s.song) ? { ...s, cleared: 'own' as const } : licensed.has(s.song) ? { ...s, cleared: 'licence' as const } : s));
}

/** The sections of a sound that match the registry, kept against the file they came from. */
export async function checkSound(db: Db, now: Date, fileId: string, ownerId: string, print: Uint32Array | null): Promise<SoundSection[]> {
  const sections = print ? await clearedFor(db, now, ownerId, matchSections(print, await songs(db, now))) : [];
  await db.query('INSERT INTO sound_checks (file_id, owner_id, sections, checked_at) VALUES ($1, $2, $3, $4) ON CONFLICT (file_id) DO UPDATE SET sections = $3, checked_at = $4', [fileId, ownerId, JSON.stringify(sections), now.toISOString()]);
  return sections;
}

/** The kept sections of a file (none when it was never checked, such as files from before the check). */
export async function soundSections(db: Pick<Db, 'query'>, fileId: string): Promise<SoundSection[]> {
  const r = (await db.query<{ sections: SoundSection[] }>('SELECT sections FROM sound_checks WHERE file_id = $1', [fileId]))[0];
  return r?.sections ?? [];
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Plain words for a refusal where a sound can't be fixed in place (comments and turns). */
export function matchWords(sections: readonly SoundSection[], what: 'video' | 'sound'): string | null {
  const open = blocking(sections);
  if (!open.length) return null;
  const s = open[0]!;
  const song = `“${s.title}” by ${s.artist}`;
  return what === 'video'
    ? `From ${clock(s.from)} this video’s sound matches ${song}, a registered song. Choose another video, or mute or replace its sound in the editor first.`
    : `This sound matches ${song}, a registered song. Choose another sound.`;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const view = (r: SongRow) => ({ id: r.id, kind: r.kind, status: r.status, title: r.title, artist: r.artist, holder: r.holder, seconds: Math.round(r.seconds), createdAt: new Date(r.created_at).toISOString(), note: r.note });

export function rightsModule(ctx: AppContext) {
  return async function (app: FastifyInstance) {
    const { db } = ctx;
    const largest = media.kinds.audioFile.pickedMaxBytes + 1024;
    app.addContentTypeParser(['application/octet-stream', ...media.kinds.audioFile.picked], { parseAs: 'buffer', bodyLimit: largest }, (_req, body, done) => done(null, body));
    // Register a song: the person confirms they own or control its rights; a legal reviewer decides before it counts.
    app.post<{ Querystring: { title?: string; artist?: string; holder?: string; contact?: string; confirm?: string }; Body: Buffer }>('/v1/rights/songs', { bodyLimit: largest }, async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const title = str(req.query.title, 200);
      const artist = str(req.query.artist, 200);
      const holder = str(req.query.holder, 200);
      const contact = str(req.query.contact, 200);
      if (!title) return fail(reply, 'invalid', 'Write the song’s title.', { field: 'title' });
      if (!artist) return fail(reply, 'invalid', 'Write the artist’s name.', { field: 'artist' });
      if (!holder) return fail(reply, 'invalid', 'Write who holds the rights: you, the artist or the label.', { field: 'holder' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) return fail(reply, 'invalid', 'Write an email address where a legal reviewer can reach you.', { field: 'contact' });
      if (req.query.confirm !== '1') return fail(reply, 'invalid', 'Confirm that you own or control the rights to this song.', { field: 'confirm' });
      if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(reply, 'invalid', AUDIO_WORDS.missing, { field: 'data' });
      const raw = new Uint8Array(req.body);
      const type = audioFileType(raw);
      if (!type) return fail(reply, 'invalid', AUDIO_WORDS.unreadable, { field: 'data' });
      // Taken the same way as any sound file; only its print is kept, the sound itself is never stored.
      const seen = await takeAudioFile(raw, type);
      if (!seen.ok) return fail(reply, 'invalid', seen.reason === 'too-long' ? AUDIO_WORDS.tooLong : AUDIO_WORDS.unreadable, { field: 'data' });
      if (!seen.print) return fail(reply, 'invalid', 'This sound file is too short or too quiet to register. Choose at least 10 seconds of the song.', { field: 'data' });
      const now = ctx.now();
      const id = newId('song', now.getTime());
      await db.query(
        "INSERT INTO rights_songs (id, kind, status, title, artist, holder, contact, sent_by, print, seconds, created_at) VALUES ($1, 'registered', 'waiting', $2, $3, $4, $5, $6, $7, $8, $9)",
        [id, title, artist, holder, contact, userId, Buffer.from(printBytes(seen.print)), seen.seconds, now.toISOString()],
      );
      return reply.status(201).send({ ok: true, id });
    });

    app.get('/v1/rights/songs', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await db.query<SongRow>("SELECT * FROM rights_songs WHERE sent_by = $1 AND status <> 'removed' ORDER BY created_at DESC LIMIT 200", [userId]);
      return reply.send({ ok: true, songs: rows.map(view) });
    });

    // Taken out by the person who registered it: it stops counting at once.
    app.delete<{ Params: { id: string } }>('/v1/rights/songs/:id', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const done = await db.query<{ id: string }>("UPDATE rights_songs SET status = 'removed' WHERE id = $1 AND sent_by = $2 AND status <> 'removed' RETURNING id", [req.params.id, userId]);
      if (!done.length) return fail(reply, 'notFound', 'There is nothing here.');
      registryChanged();
      return reply.send({ ok: true });
    });

    // Legal reviewers: registrations waiting, oldest first; never their own.
    app.get('/internal/v1/rights/waiting', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'legal');
      if (!staff) return reply;
      const rows = await db.query<SongRow>("SELECT * FROM rights_songs WHERE status = 'waiting' AND (sent_by IS NULL OR sent_by <> $1) ORDER BY created_at LIMIT 100", [staff]);
      return reply.send({ ok: true, songs: rows.map((r) => ({ ...view(r), contact: r.contact })) });
    });

    app.post<{ Params: { id: string }; Body: { approve?: unknown; note?: unknown } }>('/internal/v1/rights/songs/:id/decide', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'legal');
      if (!staff) return reply;
      const row = (await db.query<SongRow>('SELECT * FROM rights_songs WHERE id = $1', [req.params.id]))[0];
      if (!row || row.status !== 'waiting') return fail(reply, 'conflict', 'This song is not waiting for review.');
      if (row.sent_by === staff) return fail(reply, 'forbidden', 'Someone else reviews a song you registered.');
      const approve = req.body?.approve === true;
      const note = str(req.body?.note, 500) || null;
      if (!approve && !note) return fail(reply, 'invalid', 'Say why, so the person who registered it knows what to send.', { field: 'note' });
      await db.query('UPDATE rights_songs SET status = $2, decided_by = $3, decided_at = $4, note = $5 WHERE id = $1', [row.id, approve ? 'active' : 'refused', staff, ctx.now().toISOString(), note]);
      registryChanged();
      // Items they already sell are heard again, so a licence for one clears this song too.
      if (approve && row.sent_by) await hearItems(ctx, row.sent_by).catch((err: unknown) => app.log.error(err));
      return reply.send({ ok: true });
    });

    // A song from an upheld copyright notice, added by the legal reviewer who upheld it.
    app.post<{ Querystring: { title?: string; artist?: string; case?: string }; Body: Buffer }>('/internal/v1/rights/reported', { bodyLimit: largest }, async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'legal');
      if (!staff) return reply;
      const title = str(req.query.title, 200);
      const artist = str(req.query.artist, 200);
      const caseId = str(req.query.case, 100);
      if (!title || !artist) return fail(reply, 'invalid', 'Write the song’s title and artist.', { field: 'title' });
      const kase = caseId ? (await db.query<{ kind: string }>('SELECT kind FROM cases WHERE id = $1', [caseId]))[0] : null;
      if (!kase || kase.kind !== 'copyright-notice') return fail(reply, 'invalid', 'Choose the copyright notice this song comes from.', { field: 'case' });
      if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(reply, 'invalid', AUDIO_WORDS.missing, { field: 'data' });
      const raw = new Uint8Array(req.body);
      const type = audioFileType(raw);
      const seen = type ? await takeAudioFile(raw, type) : null;
      if (!seen?.ok || !seen.print) return fail(reply, 'invalid', AUDIO_WORDS.unreadable, { field: 'data' });
      const now = ctx.now();
      await db.query(
        "INSERT INTO rights_songs (id, kind, status, title, artist, case_id, print, seconds, created_at, decided_by, decided_at) VALUES ($1, 'reported', 'active', $2, $3, $4, $5, $6, $7, $8, $7)",
        [newId('song', now.getTime()), title, artist, caseId, Buffer.from(printBytes(seen.print)), seen.seconds, now.toISOString(), staff],
      );
      registryChanged();
      return reply.status(201).send({ ok: true });
    });
  };
}
