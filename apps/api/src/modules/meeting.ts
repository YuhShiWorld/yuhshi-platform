/**
 * First meetings (registers/meeting.v1.json; Master Blueprint A2, A3, A5, B5, E6): when a video may be sent in a YuhShi,
 * the private comfort choices, and the YuhShis of two new people, which a person at YuhShi reads.
 */
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { exchanges, safety } from '@yuhshi/registers';
import { type comfortFits, comfortOf, isNewHere, meeting as R, videoStep, type Comfort, type VideoStep } from '@yuhshi/registers/meeting';
import { saidGood } from '@yuhshi/registers/passport';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { featureOnFor } from '../switches';

type Pair = { id: string; asker_id: string; partner_id: string | null };
const PROMPTS = new Set(exchanges.prompts.items.map((p) => p.id));
const DAY = 86_400_000;
const iso = (d: string | Date) => new Date(d).toISOString();

export async function comfort(db: Db, userId: string): Promise<Comfort> {
  return comfortOf((await db.query<{ comfort: unknown }>('SELECT comfort FROM users WHERE id = $1', [userId]))[0]?.comfort);
}
const finished = async (db: Db, userId: string): Promise<number> => (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM (SELECT 1 FROM exchanges WHERE status = 'completed' AND (asker_id = $1 OR partner_id = $1) LIMIT $2) x", [userId, R.newUntil.finished]))[0]?.n ?? 0;

/** Someone who has not finished their first YuhShis yet. */
export const newHere = async (db: Db, userId: string): Promise<boolean> => isNewHere(await finished(db, userId));

/** Past a first meeting: a Mutual Yes, or a YuhShi they finished before (never this one) that both said was good. */
export async function knowEachOther(db: Db, a: string, b: string, except: string): Promise<boolean> {
  if ((await db.query('SELECT 1 FROM keep_in_touch x JOIN keep_in_touch y ON y.user_id = x.other_id AND y.other_id = x.user_id WHERE x.user_id = $1 AND x.other_id = $2', [a, b])).length) return true;
  const said = await db.query<{ exchange_id: string; choices: string[] }>("SELECT f.exchange_id, f.choices FROM exchange_feedback f JOIN exchanges x ON x.id = f.exchange_id WHERE x.status = 'completed' AND x.id <> $3 AND ((f.user_id = $1 AND f.about_id = $2) OR (f.user_id = $2 AND f.about_id = $1))", [a, b, except]);
  const good = new Map<string, number>();
  for (const s of said) if (saidGood(s.choices, exchanges.feedback.never)) good.set(s.exchange_id, (good.get(s.exchange_id) ?? 0) + 1);
  return [...good.values()].some((n) => n === 2);
}

/** Where video stands in this YuhShi, for one of its two people. */
export async function videoIn(db: Db, x: Pair, me: string): Promise<VideoStep> {
  if (!x.partner_id) return 'new';
  const other = x.asker_id === me ? x.partner_id : x.asker_id;
  const connected = await knowEachOther(db, me, other, x.id);
  if (connected) return 'open';
  const yes = (await db.query<{ user_id: string }>('SELECT user_id FROM exchange_video_yes WHERE exchange_id = $1', [x.id])).map((r) => r.user_id);
  return videoStep({ connected, finished: [await finished(db, me), await finished(db, other)], mine: yes.includes(me), theirs: yes.includes(other) });
}
/** A yes to video, or taking it back. The refusal, or null. */
export async function sayVideo(tx: Db, x: Pair & { status: string }, me: string, yes: boolean, now: Date): Promise<string | null> {
  if (!yes) {
    await tx.query('DELETE FROM exchange_video_yes WHERE exchange_id = $1 AND user_id = $2', [x.id, me]);
    return null;
  }
  if (x.status !== 'active') return "This YuhShi isn't going any more.";
  if ((await videoIn(tx, x, me)) === 'new') return `Video opens once you have both finished ${R.newUntil.finished} YuhShis.`;
  await tx.query('INSERT INTO exchange_video_yes (exchange_id, user_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [x.id, me, now.toISOString()]);
  return null;
}
/** Marks a YuhShi between two new people who don't know each other, as it starts: a person at YuhShi reads it. */
export async function markFirstMeeting(tx: Db, exchangeId: string, a: string, b: string): Promise<void> {
  if (!isNewHere(await finished(tx, a)) || !isNewHere(await finished(tx, b)) || (await knowEachOther(tx, a, b, exchangeId))) return;
  await tx.query('UPDATE exchanges SET first_meeting = true WHERE id = $1', [exchangeId]);
}

export type Wants = Parameters<typeof comfortFits>[0];
/** One person's private choices, for matching. */
export async function wantsOf(ctx: AppContext, userId: string, prompt: string | null): Promise<Wants> {
  const u = (await ctx.db.query<{ comfort: unknown; gender: string | null; country: string | null }>('SELECT comfort, gender, country FROM users WHERE id = $1', [userId]))[0];
  const c = comfortOf(u?.comfort);
  return { comfort: c, gender: u?.gender ?? null, on: c.sameGender && (await featureOnFor(ctx, R.comfort.sameGender.switch, u?.country ?? null)), prompt };
}

export function meetingModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const mine = async (userId: string) => {
      const u = (await ctx.db.query<{ country: string | null; gender: string | null }>('SELECT country, gender FROM users WHERE id = $1', [userId]))[0];
      return { ok: true, comfort: await comfort(ctx.db, userId), gender: u?.gender ?? null, genderOpen: await featureOnFor(ctx, R.comfort.sameGender.switch, u?.country ?? null) };
    };
    app.get('/v1/me/comfort', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      return userId ? reply.send(await mine(userId)) : reply;
    });
    app.put<{ Body: Partial<Record<keyof Comfort, unknown>> }>('/v1/me/comfort', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const was = await comfort(ctx.db, userId);
      const b = req.body ?? {};
      const flag = (k: 'cover' | 'modest' | 'sameGender') => (typeof b[k] === 'boolean' ? (b[k] as boolean) : was[k]);
      const next: Comfort = { cover: flag('cover'), modest: flag('modest'), sameGender: flag('sameGender'), skip: Array.isArray(b.skip) ? [...new Set(b.skip.filter((s): s is string => typeof s === 'string' && PROMPTS.has(s)))] : was.skip };
      if (next.sameGender && !was.sameGender) {
        const m = await mine(userId);
        if (!m.genderOpen) return fail(reply, 'notOpenYet', 'This isn’t open in your country yet.', { field: 'sameGender' });
        if (!m.gender || !R.comfort.sameGender.choices.includes(m.gender)) return fail(reply, 'invalid', 'Say first how you describe your gender. Only you see it.', { field: 'gender' });
      }
      await ctx.db.query('UPDATE users SET comfort = $2 WHERE id = $1', [userId, JSON.stringify(next)]);
      return reply.send(await mine(userId));
    });

    // The Console: YuhShis between two new people, those with turns nobody has read first.
    const board = async (me: string) => {
      const rows = await ctx.db.query<{ id: string; status: string; matched_at: string | Date; asker_id: string; partner_id: string; turns: number; read_turns: number | null; asker: string | null; partner: string | null }>(
        `SELECT x.id, x.status, x.matched_at, x.asker_id, x.partner_id, t.n AS turns, r.turns AS read_turns,
            (SELECT name FROM usernames WHERE owner_id = x.asker_id AND status = 'current' LIMIT 1) AS asker, (SELECT name FROM usernames WHERE owner_id = x.partner_id AND status = 'current' LIMIT 1) AS partner
           FROM exchanges x JOIN LATERAL (SELECT count(*)::int AS n FROM exchange_turns WHERE exchange_id = x.id) t ON true
           LEFT JOIN LATERAL (SELECT turns FROM exchange_reads WHERE exchange_id = x.id ORDER BY at DESC LIMIT 1) r ON true
          WHERE x.first_meeting AND x.matched_at > $1 AND t.n > coalesce(r.turns, 0) AND x.asker_id <> $2 AND x.partner_id <> $2 ORDER BY x.matched_at LIMIT 50`,
        [new Date(ctx.now().getTime() - R.review.keepDays * DAY).toISOString(), me],
      );
      const items = [];
      for (const x of rows) {
        const turns = await ctx.db.query<{ user_id: string; step: string; words: string | null; card: string | null; created_at: string | Date; photo_id: string | null; media_id: string | null; video_id: string | null; removed_at: string | null }>('SELECT user_id, step, words, card, created_at, photo_id, media_id, video_id, removed_at FROM exchange_turns WHERE exchange_id = $1 ORDER BY created_at', [x.id]);
        items.push({
          id: x.id,
          status: x.status,
          at: iso(x.matched_at),
          people: [{ userId: x.asker_id, username: x.asker }, { userId: x.partner_id, username: x.partner }],
          turns: turns.map((t, i) => ({ by: t.user_id === x.asker_id ? 0 : 1, step: t.step, words: t.words, card: t.card, at: iso(t.created_at), removed: Boolean(t.removed_at), has: [t.photo_id && 'photo', t.media_id && 'sound', t.video_id && 'video'].filter(Boolean), read: i < (x.read_turns ?? 0) })),
        });
      }
      return { ok: true, items, reasons: safety.reasons.map((r) => ({ id: r.id, words: r.words.en })) };
    };
    app.get('/internal/v1/first-meetings', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      return me ? reply.send(await board(me)) : reply;
    });
    /** Read: nothing wrong, or a safety report about one of the two, which someone else at YuhShi then decides. */
    app.post<{ Params: { id: string }; Body: { turns?: unknown; about?: unknown; reason?: unknown; note?: unknown } }>('/internal/v1/first-meetings/:id/read', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const x = (await ctx.db.query<Pair & { first_meeting: boolean }>('SELECT id, asker_id, partner_id, first_meeting FROM exchanges WHERE id = $1', [req.params.id]))[0];
      if (!x?.first_meeting) return fail(reply, 'notFound', 'This YuhShi isn’t here any more.');
      if (x.asker_id === me || x.partner_id === me) return fail(reply, 'forbidden', 'Someone else reads a YuhShi of yours.');
      const now = ctx.now();
      const turns = Math.max(0, Math.min(4, Math.floor(Number(req.body?.turns) || 0)));
      const reason = req.body?.reason === undefined ? null : safety.reasons.find((r) => r.id === req.body.reason);
      const about = String(req.body?.about ?? '');
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
      if (reason === undefined || (reason && about !== x.asker_id && about !== x.partner_id)) return fail(reply, 'invalid', 'Choose who it is about and why.', { field: 'reason' });
      await ctx.db.transaction(async (tx) => {
        if (reason) await tx.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [newId('report', now.getTime()), me, about, 'exchange', x.id, reason.id, note || null, reason.queue, now.toISOString()]);
        await tx.query('INSERT INTO exchange_reads (id, exchange_id, staff_id, turns, result, at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('event', now.getTime()), x.id, me, turns, reason ? `report:${reason.id}` : 'fine', now.toISOString()]);
      });
      return reply.send(await board(me));
    });
  };
}
