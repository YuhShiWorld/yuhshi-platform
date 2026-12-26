/**
 * YuhPassport (registers/passport.v1.json; Master Blueprint §6, E2 to E5, C1, D1): one person's own record of the places
 * and people they have met. Only its owner reads it. A YuhShi's stamp comes once both have privately said it was good;
 * nobody is told what the other said, or that they haven't answered. The Fusion Moment of every finished YuhShi is kept
 * for both, and its Fusion Card can be shared only once both have said yes to the finished card.
 */
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { exchanges } from '@yuhshi/registers';
import { invites } from '@yuhshi/registers/invites';
import { FREE_COVERS, passport as P, saidGood, spectrumOf } from '@yuhshi/registers/passport';
import { labelsForText } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { awayFor } from '../kindly';
import { fail, type AppContext } from '../server';
import { notify } from './notifications';
import { thanked } from './invites';
import { blockedEitherWay } from './safety';
import type { OpResult } from './sync';

type Tx = Db;
type Kept = { id: string; a_id: string; b_id: string; a_hue: number | null; b_hue: number | null; a_country: string | null; b_country: string | null; made_at: string | Date; word: string | null; word_by: string | null; a_yes: boolean; b_yes: boolean };
type Finished = { id: string; asker_id: string; partner_id: string | null; status: string };
const iso = (d: string | Date) => new Date(d).toISOString();

const facts = async (db: Db, id: string) =>
  (await db.query<{ country: string | null; display_name: string | null; username: string | null }>("SELECT u.country, u.display_name, n.name AS username FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.id = $1", [id]))[0] ?? { country: null, display_name: null, username: null };

/** The Fusion Moment of a YuhShi that has just been finished: both people's colours and countries, as they are today. */
export async function keepFusion(tx: Tx, x: Finished, now: Date): Promise<void> {
  if (!x.partner_id) return;
  const [a, b] = [await facts(tx, x.asker_id), await facts(tx, x.partner_id)];
  await tx.query('INSERT INTO keepsakes (id, a_id, b_id, a_hue, b_hue, a_country, b_country, made_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING', [x.id, x.asker_id, x.partner_id, a.username ? spectrumOf(a.username) : null, b.username ? spectrumOf(b.username) : null, a.country, b.country, now.toISOString()]);
}

/** Both have said that it was good: each gets the other's country, once for each country. Otherwise nothing happens, and nobody is told. */
export async function stampsWhenGood(tx: Tx, x: Finished, now: Date): Promise<void> {
  if (x.status !== 'completed' || !x.partner_id) return;
  const said = await tx.query<{ user_id: string; choices: string[] }>('SELECT user_id, choices FROM exchange_feedback WHERE exchange_id = $1', [x.id]);
  const good = (id: string) => said.some((s) => s.user_id === id && saidGood(s.choices, exchanges.feedback.never));
  if (!good(x.asker_id) || !good(x.partner_id)) return;
  const kept = (await tx.query<Kept>('SELECT * FROM keepsakes WHERE id = $1', [x.id]))[0];
  for (const [person, country] of [[x.asker_id, kept?.b_country], [x.partner_id, kept?.a_country]] as const) {
    if (!country) continue;
    const added = await tx.query('INSERT INTO passport_stamps (user_id, country, kind, exchange_id, awarded_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING country', [person, country, exchanges.stamps.kind, x.id, now.toISOString()]);
    if (!added.length) continue;
    await notify(tx, { userId: person, kind: 'stamp', subject: `${x.id}:${country}`, actorId: null, link: { exchangeId: x.id, country }, now });
    await appendToStream(tx, person, { id: newId('event', now.getTime()), type: 'stamp.awarded', occurredAt: now.toISOString(), actor: { kind: 'server', id: 'social' }, subject: person, payload: { country, kind: exchanges.stamps.kind } });
  }
}

export const PASSPORT_OPS = new Set(['passport.memory_kept', 'passport.cover_set']);
/** A memory of a place, or the cover: kept with the passport, never in the permanent log. */
export async function applyPassportOp(tx: Tx, userId: string, op: { type: string; subject: string; payload: Record<string, unknown>; opId: string }, now: Date): Promise<{ refused: OpResult } | { payload: Record<string, unknown> }> {
  const no = (code: string, message: string) => ({ refused: { opId: op.opId, state: 'failed', code, message } as OpResult });
  if (op.subject !== userId) return no('invalid', 'This change is not linked to you.');
  if (op.type === 'passport.cover_set') {
    const cover = String(op.payload.cover ?? '');
    if (!FREE_COVERS.includes(cover) && !(invites.covers.thanks.includes(cover) && (await thanked(tx, userId)))) return no('invalid', 'Choose one of your covers.');
    await tx.query('INSERT INTO passport_covers (user_id, cover) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET cover = $2', [userId, cover]);
    return { payload: {} };
  }
  const country = String(op.payload.country ?? '');
  const words = typeof op.payload.words === 'string' ? op.payload.words.trim() : '';
  if ([...words].length > P.memories.maxChars) return no('invalid', `Keep it under ${P.memories.maxChars} characters.`);
  if (!(await tx.query('SELECT 1 FROM passport_stamps WHERE user_id = $1 AND country = $2 LIMIT 1', [userId, country])).length) return no('notFound', 'This place has no stamp in your passport yet.');
  if (!words) await tx.query('DELETE FROM passport_memories WHERE user_id = $1 AND country = $2', [userId, country]);
  else await tx.query('INSERT INTO passport_memories (user_id, country, words, at) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, country) DO UPDATE SET words = $3, at = $4', [userId, country, words, now.toISOString()]);
  return { payload: {} };
}

/** One Fusion Moment as this person sees it: their own colour and country first. */
async function view(db: Db, k: Kept, me: string) {
  const mineA = k.a_id === me;
  const other = mineA ? k.b_id : k.a_id;
  const apart = await blockedEitherWay(db, me, other);
  const [they, my] = [await facts(db, other), await facts(db, me)];
  const here = !apart && Boolean(they.username);
  const word = here ? k.word : null;
  const yes = { mine: mineA ? k.a_yes : k.b_yes, theirs: mineA ? k.b_yes : k.a_yes };
  return {
    id: k.id,
    at: iso(k.made_at),
    hues: [(mineA ? k.a_hue : k.b_hue) ?? spectrumOf(my.username ?? me), (mineA ? k.b_hue : k.a_hue) ?? spectrumOf(they.username ?? other)],
    countries: [mineA ? k.a_country : k.b_country, mineA ? k.b_country : k.a_country],
    name: here ? (they.display_name ?? they.username) : null,
    // Without the other person there is nobody to say yes, so there is no card.
    card: { possible: here, word, chosenBy: word ? (k.word_by === me ? 'me' : 'them') : null, mine: Boolean(word) && yes.mine, both: Boolean(word) && yes.mine && yes.theirs },
  };
}

/** The newest approved artist's stamp for each place, with who drew it and what it means. */
async function artistStamps(db: Db, places: string[]): Promise<Record<string, { id: string; artist: string; meaning: string; hidden: string | null }>> {
  if (!places.length) return {};
  const rows = await db.query<{ id: string; places: string[]; artist: string; meaning: string; hidden_detail: string | null }>("SELECT id, places, artist, meaning, hidden_detail FROM culture_lenses WHERE way = 'stamp' AND status = 'open' AND places && $1 ORDER BY changed_at", [places]);
  return Object.fromEntries(rows.map((r) => [r.places[0]!, { id: r.id, artist: r.artist, meaning: r.meaning, hidden: r.hidden_detail }]));
}

export function passportModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get('/v1/passport', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const db = ctx.db;
      const stamps = await db.query<{ country: string; kind: string; awarded_at: string | Date }>('SELECT country, kind, awarded_at FROM passport_stamps WHERE user_id = $1 ORDER BY awarded_at', [userId]);
      const memories = await db.query<{ country: string; words: string }>('SELECT country, words FROM passport_memories WHERE user_id = $1', [userId]);
      const cover = (await db.query<{ cover: string }>('SELECT cover FROM passport_covers WHERE user_id = $1', [userId]))[0]?.cover ?? FREE_COVERS[0]!;
      const kept = await db.query<Kept>('SELECT * FROM keepsakes WHERE a_id = $1 OR b_id = $1 ORDER BY made_at, id', [userId]);
      const moments = [];
      // A moment with someone they don't want to be reminded of waits until they bring them back.
      const away = await awayFor(db, userId);
      for (const k of kept) if (!away.has(k.a_id === userId ? k.b_id : k.a_id)) moments.push(await view(db, k, userId));
      return reply.send({
        ok: true,
        stamps: stamps.map((s) => ({ country: s.country, kind: s.kind, awardedAt: iso(s.awarded_at) })),
        memories: Object.fromEntries(memories.map((m) => [m.country, m.words])),
        cover,
        covers: [...FREE_COVERS, ...((await thanked(db, userId)) ? invites.covers.thanks : [])],
        moments,
        // Stamps drawn by artists of the place itself, once two cultural advisors have said yes (lenses.ts).
        art: await artistStamps(db, [...new Set(stamps.map((s) => s.country))]),
      });
    });

    /** The Fusion Card: choose its word (the other person's yes starts again), say yes to the finished card, or take a yes back. */
    app.post<{ Params: { id: string }; Body: { word?: unknown; yes?: unknown } }>('/v1/passport/moments/:id/card', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const k = (await ctx.db.query<Kept>('SELECT * FROM keepsakes WHERE id = $1 AND (a_id = $2 OR b_id = $2)', [req.params.id, userId]))[0];
      const gone = () => fail(reply, 'notFound', 'This fusion moment isn’t available.');
      if (!k) return gone();
      const mineA = k.a_id === userId;
      const other = mineA ? k.b_id : k.a_id;
      const now = ctx.now();
      const again = async () => reply.send({ ok: true, moment: await view(ctx.db, (await ctx.db.query<Kept>('SELECT * FROM keepsakes WHERE id = $1', [k.id]))[0]!, userId) });
      // Taking a yes back always works, also across a block.
      if (req.body?.yes === false) {
        await ctx.db.query(`UPDATE keepsakes SET ${mineA ? 'a_yes' : 'b_yes'} = false WHERE id = $1`, [k.id]);
        return again();
      }
      if ((await blockedEitherWay(ctx.db, userId, other)) || !(await facts(ctx.db, other)).username) return gone();
      if (req.body?.word !== undefined) {
        const word = typeof req.body.word === 'string' ? req.body.word.trim().replace(/\s+/g, ' ') : '';
        if (!word) return fail(reply, 'invalid', 'Write the word you met over.', { field: 'word' });
        if ([...word].length > P.card.wordMaxChars) return fail(reply, 'invalid', `Keep it under ${P.card.wordMaxChars} characters.`, { field: 'word' });
        if (labelsForText(word).length) return fail(reply, 'invalid', 'A card can’t carry contact details, web addresses or payment details.', { field: 'word' });
        // The same word again changes nothing, so a second tap never asks twice.
        if (word === k.word && (mineA ? k.a_yes : k.b_yes)) return again();
        await ctx.db.query('UPDATE keepsakes SET word = $2, word_by = $3, a_yes = $4, b_yes = $5 WHERE id = $1', [k.id, word, userId, mineA, !mineA]);
        await notify(ctx.db, { userId: other, kind: 'card-asked', subject: k.id, actorId: userId, now });
        return again();
      }
      if (req.body?.yes !== true || !k.word) return fail(reply, 'invalid', 'Choose the word first.', { field: 'word' });
      // The yes is for the card as it was shown: a word changed in between asks again.
      const said = await ctx.db.query(`UPDATE keepsakes SET ${mineA ? 'a_yes' : 'b_yes'} = true WHERE id = $1 AND word = $2 AND ${mineA ? 'a_yes' : 'b_yes'} = false RETURNING id`, [k.id, k.word]);
      if (said.length && (mineA ? k.b_yes : k.a_yes)) await notify(ctx.db, { userId: other, kind: 'card-agreed', subject: k.id, actorId: userId, now });
      return again();
    });
  };
}
