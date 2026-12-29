/**
 * Culture lenses (registers/lenses.v1.json; Master Blueprint L23). Staff add one; it stays hidden until two cultural
 * advisors have said yes, never the person who added it. One no stops it, and any change asks everyone again. People can say
 * something is wrong with one, and staff or an advisor can take it down at once. YuhShi's own lenses need no server.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { isCountryCode } from '@yuhshi/geo';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { PATTERN_MAX, patternOfSvg } from '@yuhshi/registers/culture-art';
import { isLensWay, LENS_COLOURS, lenses as L, type CultureLens } from '@yuhshi/registers/lenses';
import { decode, encodePng, shrink } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { refundLots } from '../gift-shop';
import { inspect } from '../pictures';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

const C = L.culture;
/** An artist's own stamp for one place in YuhPassport (registers/passport.v1.json stamps.artists) is checked the same way; it is never a lens. */
export const STAMP = 'stamp';
/** The same advisors look at these; none of them is ever a lens (registers/lenses.v1.json culture.kinds). */
const KINDS: readonly string[] = C.kinds.all;
const isKind = (way: string) => KINDS.includes(way);
type Row = { id: string; name: string; places: string[]; origin: string; meaning: string; artist: string; hidden_detail: string | null; way: CultureLens['way'] | 'gift' | 'pattern' | typeof STAMP; pattern: string | null; aspect: number; round: number; status: 'waiting' | 'open' | 'no' | 'down'; made_by: string; changed_at: string | Date; down_why: string | null };
type Fields = { name: string; places: string[]; origin: string; meaning: string; artist: string; way: string; /** What the artist hid in a stamp; null for a lens or where there is nothing. */ hidden: string | null };
const text = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');
const key = (r: Pick<Row, 'id' | 'round'>) => `lenses/${r.id}/${r.round}.png`;
const shown = (r: Row) => ({ id: r.id, name: r.name, origin: r.origin, meaning: r.meaning, artist: r.artist, places: r.places, way: r.way, aspect: Number(r.aspect) });

type Art = { bytes: Uint8Array; aspect: number; type: string; pattern: string | null };
/** A pattern as staff and advisors see it: in white over YuhShi's own colour, as it is on an avatar. */
const drawing = (d: string): Omit<Art, 'pattern'> => ({ bytes: new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${LENS_COLOURS.violet}"/><path d="${d}" fill="#fff" fill-rule="evenodd" opacity=".8"/></svg>`), aspect: 1, type: 'image/svg+xml' });

export function lensesModule(ctx: AppContext) {
  const db = ctx.db;
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  const one = async (id: string) => (await db.query<Row>('SELECT * FROM culture_lenses WHERE id = $1', [id]))[0];
  const isAdvisor = async (id: string) => (await db.query("SELECT 1 FROM staff WHERE user_id = $1 AND 'culture' = ANY(roles)", [id])).length > 0;
  /** Staff who add lenses, or an advisor; `as` says which side of the Console asks. */
  const staff = (req: FastifyRequest, reply: FastifyReply, as: unknown) => requireStaffRole(ctx, req, reply, as === 'culture' ? 'culture' : 'content');

  /** The words of a lens, checked; a refusal has been sent when it answers null. */
  function fields(b: Record<string, unknown>, reply: FastifyReply): Fields | null {
    const out: Fields = { name: text(b.name), origin: text(b.origin), meaning: text(b.meaning), artist: text(b.artist), way: String(b.way ?? ''), hidden: String(b.way ?? '') === STAMP ? text(b.hidden) || null : null, places: Array.isArray(b.places) ? [...new Set(b.places.map((p) => String(p).toUpperCase()))].slice(0, 20) : [] };
    const say = { name: 'Give it a name.', origin: 'Say which people or place it is from.', meaning: 'Say what it means.', artist: 'Say who drew it.' };
    for (const f of ['name', 'origin', 'meaning', 'artist'] as const) {
      if (out[f].length < 2) return void fail(reply, 'invalid', say[f], { field: f }), null;
      if (out[f].length > C.limits[f]) return void fail(reply, 'invalid', `Keep it under ${C.limits[f]} characters.`, { field: f }), null;
    }
    if ((out.hidden?.length ?? 0) > C.limits.hidden) return void fail(reply, 'invalid', `Keep it under ${C.limits.hidden} characters.`, { field: 'hidden' }), null;
    if (!out.places.length || !out.places.every(isCountryCode)) return void fail(reply, 'invalid', 'Choose the countries it is from.', { field: 'places' }), null;
    if (out.way === STAMP && out.places.length !== 1) return void fail(reply, 'invalid', 'A stamp is for one place: choose one country or territory.', { field: 'places' }), null;
    if (!isKind(out.way) && !isLensWay(out.way)) return void fail(reply, 'invalid', 'Choose where it goes on the picture.', { field: 'way' }), null;
    if (b.sacred !== false) return void fail(reply, 'invalid', 'A sacred, ceremonial or mourning design, or one only some people may wear, can’t be used.', { field: 'sacred' }), null;
    if (b.rights !== true) return void fail(reply, 'invalid', 'The artist must have agreed that YuhShi may offer it.', { field: 'rights' }), null;
    return out;
  }
  /** The picture, rebuilt clean from its pixels with its see-through parts kept; null when a refusal has been sent. */
  async function picture(data: unknown, reply: FastifyReply, way: string): Promise<Art | null> {
    const behind = way === 'behind';
    const no = (words: string) => (void fail(reply, 'invalid', words, { field: 'art' }), null);
    if (typeof data !== 'string' || !data) return no('Choose the picture.');
    const raw = Uint8Array.from(Buffer.from(data, 'base64'));
    if (way === 'pattern') {
      const d = raw.length <= 64_000 ? patternOfSvg(new TextDecoder().decode(raw)) : null;
      return d ? { ...drawing(d), pattern: d } : no(`Use an SVG file with filled paths only, on a sheet of 0 0 100 100, with no more than ${PATTERN_MAX} letters and numbers in all.`);
    }
    if (raw.length > C.art.maxBytes) return no(`Keep the picture under ${Math.round(C.art.maxBytes / 1000)} KB.`);
    const seen = inspect(raw);
    if (!seen.ok || seen.type !== C.art.type) return no('Use a still PNG picture.');
    if (Math.min(seen.width, seen.height) < C.art.minSidePx || Math.max(seen.width, seen.height) > C.art.maxSidePx * 4 || Math.max(seen.width / seen.height, seen.height / seen.width) > 4) return no(`Use a picture of at least ${C.art.minSidePx} pixels a side, no more than 4 times as long as it is wide.`);
    if (isKind(way) && Math.abs(seen.width / seen.height - 1) > 0.1) return no(`A ${way} is as wide as it is high.`);
    try {
      const whole = await decode(raw, C.art.type as 'image/png');
      const small = await shrink(whole, Math.min(whole.width, Math.round(whole.width * Math.min(1, C.art.maxSidePx / Math.max(whole.width, whole.height)))));
      let clear = 0;
      for (let i = 3; i < small.data.length; i += 4) if (small.data[i]! < 16) clear++;
      if (!behind && clear / (small.width * small.height) < C.art.seeThroughAtLeast) return no('The background must be see-through, so the person’s own picture shows.');
      const labels = await scanner.scan({ original: raw, pixels: small });
      if (labels.length) return no('Our picture check stopped this picture. Use another one.');
      return { bytes: await encodePng(small), aspect: small.width / small.height, type: C.art.type, pattern: null };
    } catch {
      return void fail(reply, 'unavailable', 'We couldn’t check the picture just now. Try again.'), null;
    }
  }

  async function board(me: string, as: 'content' | 'culture') {
    const rows = await db.query<Row & { maker: string | null }>("SELECT l.*, u.display_name AS maker FROM culture_lenses l LEFT JOIN users u ON u.id = l.made_by ORDER BY l.status = 'waiting' DESC, l.changed_at DESC LIMIT 200");
    const answers = await db.query<{ lens_id: string; round: number; advisor_id: string; yes: boolean; knows: string; note: string | null; name: string | null }>('SELECT a.*, u.display_name AS name FROM culture_lens_answers a LEFT JOIN users u ON u.id = a.advisor_id ORDER BY a.at');
    const notes = await db.query<{ id: string; lens_id: string; words: string }>('SELECT id, lens_id, words FROM culture_lens_notes WHERE done_at IS NULL ORDER BY at');
    return {
      ok: true,
      needed: C.advisorsNeeded,
      as,
      lenses: rows.map((r) => {
        const now = answers.filter((a) => a.lens_id === r.id && a.round === r.round);
        return {
          ...shown(r),
          hidden: r.hidden_detail,
          status: r.status,
          round: r.round,
          maker: r.maker,
          yours: r.made_by === me,
          answered: now.some((a) => a.advisor_id === me),
          downWhy: r.down_why,
          answers: now.map((a) => ({ name: a.name, yes: a.yes, knows: a.knows, note: a.note })),
          // What someone wrote about it, without who: staff and advisors need the words only.
          notes: notes.filter((n) => n.lens_id === r.id).map((n) => ({ id: n.id, words: n.words })),
        };
      }),
    };
  }
  const sendArt = async (reply: FastifyReply, r: Row | undefined, cache: string) => {
    const f = r && (await ctx.files.get(key(r)));
    if (!f) return fail(reply, 'notFound', 'This isn’t available.');
    return reply.header('content-type', f.contentType).header('cache-control', cache).header('x-robots-tag', 'noindex').send(Buffer.from(f.bytes));
  };

  return async (app: FastifyInstance) => {
    app.get('/v1/lenses', async (req, reply) => {
      if (!(await requireUser(db, ctx.now(), req, reply))) return reply;
      return reply.send({ ok: true, lenses: (await db.query<Row>("SELECT * FROM culture_lenses WHERE status = 'open' AND NOT (way = ANY($2)) ORDER BY name LIMIT $1", [C.limits.atMost, KINDS])).map(shown) });
    });
    // An approved lens is offered to everyone, so its picture is too; a lens taken down stops within minutes.
    app.get<{ Params: { id: string } }>('/v1/lenses/:id/art', async (req, reply) => {
      const r = await one(req.params.id);
      return sendArt(reply, r?.status === 'open' ? r : undefined, 'public, max-age=300');
    });
    app.post<{ Params: { id: string }; Body: { words?: unknown } }>('/v1/lenses/:id/tell', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const words = text(req.body?.words).slice(0, C.limits.note);
      if (words.length < 5) return fail(reply, 'invalid', 'Say what isn’t right.', { field: 'words' });
      const r = await one(req.params.id);
      if (r?.status !== 'open') return fail(reply, 'notFound', 'This isn’t available any more.');
      // One open note from each person for each lens: writing again changes it.
      const had = (await db.query<{ id: string }>('SELECT id FROM culture_lens_notes WHERE lens_id = $1 AND user_id = $2 AND done_at IS NULL', [r.id, userId]))[0];
      if (had) await db.query('UPDATE culture_lens_notes SET words = $2, at = $3 WHERE id = $1', [had.id, words, ctx.now().toISOString()]);
      else await db.query('INSERT INTO culture_lens_notes (id, lens_id, user_id, words, at) VALUES ($1, $2, $3, $4, $5)', [newId('lensNote', ctx.now().getTime()), r.id, userId, words, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // The Console
    app.get<{ Querystring: { as?: string } }>('/internal/v1/lenses', async (req, reply) => {
      const me = await staff(req, reply, req.query.as);
      return me ? reply.send(await board(me, req.query.as === 'culture' ? 'culture' : 'content')) : reply;
    });
    app.get<{ Params: { id: string }; Querystring: { as?: string } }>('/internal/v1/lenses/:id/art', async (req, reply) => {
      if (!(await staff(req, reply, req.query.as))) return reply;
      return sendArt(reply, await one(req.params.id), 'private, no-store');
    });
    const bodyLimit = Math.ceil(C.art.maxBytes * 1.4) + 16_384;
    app.post<{ Body: Record<string, unknown> }>('/internal/v1/lenses', { bodyLimit }, async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'content');
      if (!me) return reply;
      const f = fields(req.body ?? {}, reply);
      const art = f && (await picture(req.body?.art, reply, f.way));
      if (!f || !art) return reply;
      const now = ctx.now();
      const id = newId('lens', now.getTime());
      await ctx.files.put(key({ id, round: 1 }), art.bytes, art.type);
      await db.query("INSERT INTO culture_lenses (id, name, places, origin, meaning, artist, way, aspect, status, made_by, changed_at, hidden_detail, pattern) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'waiting', $9, $10, $11, $12)", [id, f.name, f.places, f.origin, f.meaning, f.artist, f.way, art.aspect, me, now.toISOString(), f.hidden, art.pattern]);
      return reply.status(201).send(await board(me, 'content'));
    });
    /** Any change hides the lens and asks the advisors again. Without a new picture it keeps the one it has. */
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/internal/v1/lenses/:id', { bodyLimit }, async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'content');
      if (!me) return reply;
      const r = await one(req.params.id);
      if (!r) return fail(reply, 'notFound', 'This isn’t here any more.');
      const f = fields(req.body ?? {}, reply);
      if (!f) return reply;
      // A whole picture from behind the person can't go in front: a see-through one is asked for.
      if (!req.body?.art && r.way !== f.way && (isKind(r.way) || isKind(f.way))) return fail(reply, 'invalid', 'That needs a different picture: choose the new one.', { field: 'art' });
      if (!req.body?.art && r.way === 'behind' && f.way !== 'behind') return fail(reply, 'invalid', 'Choose a picture with a see-through background to go in front of the person.', { field: 'art' });
      const kept = req.body?.art ? null : await ctx.files.get(key(r));
      const art: Art | null = kept ? { bytes: kept.bytes, aspect: Number(r.aspect), type: kept.contentType, pattern: r.pattern } : await picture(req.body?.art, reply, f.way);
      if (!art) return reply;
      await ctx.files.put(key({ id: r.id, round: r.round + 1 }), art.bytes, art.type);
      // Whoever changes it counts as its maker, so nobody can approve their own change.
      await db.query("UPDATE culture_lenses SET name = $2, places = $3, origin = $4, meaning = $5, artist = $6, way = $7, aspect = $8, round = round + 1, status = 'waiting', made_by = $9, changed_at = $10, down_by = NULL, down_why = NULL, hidden_detail = $11, pattern = $12 WHERE id = $1", [r.id, f.name, f.places, f.origin, f.meaning, f.artist, f.way, art.aspect, me, ctx.now().toISOString(), f.hidden, art.pattern]);
      await ctx.files.remove(key(r));
      return reply.send(await board(me, 'content'));
    });
    app.post<{ Params: { id: string }; Body: { yes?: unknown; knows?: unknown; note?: unknown; round?: unknown } }>('/internal/v1/lenses/:id/answer', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'culture');
      if (!me) return reply;
      // The owner may open every part of the Console, but a yes here is a cultural advisor's.
      if (!(await isAdvisor(me))) return fail(reply, 'forbidden', 'Only a cultural advisor can answer.');
      const [knows, note] = [text(req.body?.knows).slice(0, C.limits.note), text(req.body?.note).slice(0, C.limits.note)];
      if (typeof req.body?.yes !== 'boolean') return fail(reply, 'invalid', 'Say yes or no.');
      if (knows.length < 5) return fail(reply, 'invalid', 'Say how you know this culture.', { field: 'knows' });
      if (!req.body.yes && note.length < 5) return fail(reply, 'invalid', 'Say what is wrong, so it can be changed.', { field: 'note' });
      const problem = await db.transaction(async (tx) => {
        const r = (await tx.query<Row>('SELECT * FROM culture_lenses WHERE id = $1 FOR UPDATE', [req.params.id]))[0];
        if (!r || r.status !== 'waiting') return ['conflict', 'This isn’t waiting for an answer.'] as const;
        if (r.round !== req.body.round) return ['conflict', 'This was changed since you opened it. Look at it again.'] as const;
        if (r.made_by === me) return ['forbidden', 'You added or changed this, so someone else answers.'] as const;
        const [yes, now] = [req.body.yes as boolean, ctx.now().toISOString()];
        const added = await tx.query('INSERT INTO culture_lens_answers (lens_id, round, advisor_id, yes, knows, note, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING round', [r.id, r.round, me, yes, knows, note || null, now]);
        if (!added.length) return ['conflict', 'You have answered already.'] as const;
        const yeses = (await tx.query('SELECT 1 FROM culture_lens_answers WHERE lens_id = $1 AND round = $2 AND yes', [r.id, r.round])).length;
        const status = !yes ? 'no' : yeses >= C.advisorsNeeded ? 'open' : 'waiting';
        await tx.query('UPDATE culture_lenses SET status = $2 WHERE id = $1', [r.id, status]);
        return null;
      });
      return problem ? fail(reply, problem[0], problem[1]) : reply.send(await board(me, 'culture'));
    });
    app.post<{ Params: { id: string }; Body: { as?: unknown; why?: unknown } }>('/internal/v1/lenses/:id/down', async (req, reply) => {
      const me = await staff(req, reply, req.body?.as);
      if (!me) return reply;
      const why = text(req.body?.why).slice(0, C.limits.note);
      if (why.length < 5) return fail(reply, 'invalid', 'Say why. The other staff read this.', { field: 'why' });
      await db.query("UPDATE culture_lenses SET status = 'down', down_by = $2, down_why = $3 WHERE id = $1 AND status <> 'down'", [req.params.id, me, why]);
      // Nobody can send a culture gift that was taken down, so the money for unused ones goes back by itself.
      if ((await one(req.params.id))?.way === 'gift') await refundLots(ctx, 'l.gift_id = $1 AND l.circle_id IS NULL', [req.params.id]);
      return reply.send(await board(me, req.body?.as === 'culture' ? 'culture' : 'content'));
    });
    app.post<{ Params: { id: string }; Body: { as?: unknown } }>('/internal/v1/lenses/notes/:id/done', async (req, reply) => {
      const me = await staff(req, reply, req.body?.as);
      if (!me) return reply;
      await db.query('UPDATE culture_lens_notes SET done_at = $2, done_by = $3 WHERE id = $1 AND done_at IS NULL', [req.params.id, ctx.now().toISOString(), me]);
      return reply.send(await board(me, req.body?.as === 'culture' ? 'culture' : 'content'));
    });
  };
}
