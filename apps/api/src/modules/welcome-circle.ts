/**
 * Welcome Circle (registers/welcome-circle.v1.json; Master Blueprint 20): volunteers who welcome new people with a first
 * YuhShi. A volunteer sees only the country and languages of who waits, and chooses. Nothing here counts or ranks anyone.
 */
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { exchanges } from '@yuhshi/registers';
import { comfortFits } from '@yuhshi/registers/meeting';
import { notUnderstood, welcomeCircle as R, welcomeNeeds } from '@yuhshi/registers/welcome-circle';
import { requireUser } from '../auth';
import { isAway } from '../kindly';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { wantsOf } from './meeting';
import { notify } from './notifications';
import { activeLimit, blockedEitherWay } from './safety';

const DAY = 86_400_000;
type State = 'asked' | 'active' | 'paused' | 'declined' | 'stopped' | 'left';
type Welcomer = { user_id: string; state: State; note: string | null; reason: string | null; asked_at: string | Date; decided_at: string | Date | null; cleared_at: string | Date | null };
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

const one = async (db: Db, userId: string) => (await db.query<Welcomer>('SELECT * FROM welcomers WHERE user_id = $1', [userId]))[0] ?? null;
/** An open report about a volunteer, made since a person last looked, puts welcoming on hold. */
const HELD = "EXISTS (SELECT 1 FROM reports r WHERE r.target_id = w.user_id AND r.status = 'open' AND r.created_at > coalesce(w.cleared_at, w.decided_at))";
const held = async (db: Db, userId: string) => (await db.query(`SELECT 1 FROM welcomers w WHERE w.user_id = $1 AND ${HELD}`, [userId])).length > 0;
const going = async (db: Db, userId: string) => (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM exchanges WHERE welcome AND partner_id = $1 AND status = 'active'", [userId]))[0]!.n;

async function needsOf(ctx: AppContext, userId: string) {
  const now = ctx.now();
  const u = (await ctx.db.query<{ created_at: string | Date; checked: boolean; n: number; reported: string | Date | null }>(
    `SELECT u.created_at, u.age_checked_at IS NOT NULL AS checked,
        (SELECT count(*)::int FROM exchanges WHERE status = 'completed' AND (asker_id = u.id OR partner_id = u.id)) AS n,
        (SELECT max(decided_at) FROM decisions WHERE target_id = u.id AND reversed_at IS NULL AND outcome <> 'no-breach') AS reported
       FROM users u WHERE u.id = $1`, [userId]))[0]!;
  const days = (d: string | Date) => Math.floor((now.getTime() - new Date(d).getTime()) / DAY);
  return { ageCheck: !u.checked, needs: welcomeNeeds({ finished: u.n, days: days(u.created_at), reportedDaysAgo: u.reported ? days(u.reported) : null }) };
}

/** Once an hour: volunteers who were told longest ago hear that someone new would like a welcome, at most once a day each. */
export async function askWelcomers(ctx: AppContext): Promise<number> {
  const now = ctx.now();
  const waits = await ctx.db.query<{ id: string; asker_id: string }>("SELECT id, asker_id FROM exchanges WHERE status = 'matching' AND matching = 'welcome-circle' AND due_at > $1 ORDER BY created_at LIMIT 1", [now.toISOString()]);
  if (!waits.length) return 0;
  const people = await ctx.db.query<{ user_id: string }>(`SELECT w.user_id FROM welcomers w WHERE w.state = 'active' AND NOT ${HELD} AND (w.told_at IS NULL OR w.told_at <= $1) ORDER BY w.told_at NULLS FIRST, w.decided_at LIMIT $2`, [new Date(now.getTime() - DAY).toISOString(), R.askAtOnce]);
  let told = 0;
  for (const p of people) {
    if (!(await waitingFor(ctx, p.user_id)).length) continue;
    await ctx.db.transaction(async (tx) => {
      await tx.query('UPDATE welcomers SET told_at = $2 WHERE user_id = $1', [p.user_id, now.toISOString()]);
      await notify(tx, { userId: p.user_id, kind: 'welcome-ask', subject: now.toISOString().slice(0, 10), now });
    });
    told++;
  }
  return told;
}

/** The new people this volunteer could welcome, oldest first: never across a block, a pause or a comfort choice. */
async function waitingFor(ctx: AppContext, me: string) {
  const rows = await ctx.db.query<{ id: string; asker_id: string; country: string | null; languages: string[]; created_at: string | Date; prompt: string | null }>(
    "SELECT x.id, x.asker_id, u.country, u.languages, x.created_at, x.prompt FROM exchanges x JOIN users u ON u.id = x.asker_id WHERE x.status = 'matching' AND x.matching = 'welcome-circle' AND x.asker_id <> $1 AND x.due_at > $2 ORDER BY x.created_at LIMIT 20",
    [me, ctx.now().toISOString()]);
  const out = [];
  for (const r of rows) {
    if ((await blockedEitherWay(ctx.db, me, r.asker_id)) || (await isAway(ctx.db, me, r.asker_id)) || (await isAway(ctx.db, r.asker_id, me)) || (await activeLimit(ctx.db, r.asker_id, ctx.now(), 'meet'))) continue;
    const never = await ctx.db.query('SELECT 1 FROM exchange_feedback WHERE ((user_id = $1 AND about_id = $2) OR (user_id = $2 AND about_id = $1)) AND choices && $3 LIMIT 1', [me, r.asker_id, exchanges.feedback.never]);
    if (never.length || !comfortFits(await wantsOf(ctx, r.asker_id, r.prompt), await wantsOf(ctx, me, r.prompt))) continue;
    out.push({ id: r.id, country: r.country, languages: r.languages });
  }
  return out;
}

export function welcomeCircleModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const page = async (userId: string) => {
      const w = await one(ctx.db, userId);
      const onHold = w?.state === 'active' && (await held(ctx.db, userId));
      const again = w && ['declined', 'stopped'].includes(w.state) ? new Date(new Date(w.decided_at!).getTime() + R.volunteer.askAgainDays * DAY) : null;
      const open = w?.state === 'active' && !onHold;
      return {
        ok: true, state: w?.state ?? 'none', held: onHold, reason: w && ['declined', 'stopped'].includes(w.state) ? w.reason : null,
        askAgainAt: again && again > ctx.now() ? again.toISOString() : null, ...(await needsOf(ctx, userId)),
        full: open && (await going(ctx.db, userId)) >= R.volunteer.openAtMost, waiting: open ? await waitingFor(ctx, userId) : [],
      };
    };
    app.get('/v1/welcome-circle', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      return userId ? reply.send(await page(userId)) : reply;
    });
    /** Asking to volunteer: what is needed, the questions understood, then a person at YuhShi decides. */
    app.post<{ Body: { answers?: Record<string, unknown>; note?: unknown } }>('/v1/welcome-circle/ask', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = await page(userId);
      if (!['none', 'left', 'declined', 'stopped'].includes(now.state)) return reply.send(now);
      if (now.askAgainAt) return fail(reply, 'rateLimited', 'You can ask again later.', { field: 'askAgainAt' });
      if (now.ageCheck || now.needs.length || (await activeLimit(ctx.db, userId, ctx.now(), 'meet'))) return fail(reply, 'forbidden', 'You can’t join the welcome circle yet.', { field: 'needs' });
      const wrong = notUnderstood(req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {});
      if (wrong.length) return fail(reply, 'invalid', 'Read the rules once more and answer again.', { field: wrong[0]! });
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, R.volunteer.noteMax) || null : null;
      await ctx.db.query("INSERT INTO welcomers (user_id, state, note, asked_at) VALUES ($1, 'asked', $2, $3) ON CONFLICT (user_id) DO UPDATE SET state = 'asked', note = $2, asked_at = $3, reason = NULL", [userId, note, ctx.now().toISOString()]);
      return reply.send(await page(userId));
    });
    /** Their own choice at any time: pause, go on, or leave. YuhShis that are going on stay. */
    app.put<{ Body: { to?: unknown } }>('/v1/welcome-circle', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const w = await one(ctx.db, userId);
      const to = req.body?.to;
      const from: Record<string, State[]> = { active: ['paused'], paused: ['active'], left: ['asked', 'active', 'paused'] };
      if (typeof to !== 'string' || !from[to] || !w || !from[to].includes(w.state)) return fail(reply, 'invalid', 'That isn’t possible now.');
      await ctx.db.query(to === 'left' ? 'UPDATE welcomers SET state = $2, note = NULL WHERE user_id = $1' : 'UPDATE welcomers SET state = $2 WHERE user_id = $1', [userId, to]);
      return reply.send(await page(userId));
    });
    /** A volunteer welcomes someone: the YuhShi starts, and only now do both see who the other is. */
    app.post<{ Params: { id: string } }>('/v1/welcome-circle/:id/welcome', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const w = await one(ctx.db, userId);
      if (w?.state !== 'active' || (await held(ctx.db, userId)) || (await activeLimit(ctx.db, userId, ctx.now(), 'meet'))) return fail(reply, 'forbidden', 'You aren’t welcoming people right now.');
      if ((await going(ctx.db, userId)) >= R.volunteer.openAtMost) return fail(reply, 'rateLimited', 'Finish a welcome that is going on first.');
      if (!(await waitingFor(ctx, userId)).some((x) => x.id === req.params.id)) return fail(reply, 'notFound', 'Someone else is welcoming them already.');
      const now = ctx.now();
      const done = await ctx.db.transaction(async (tx) => {
        const x = (await tx.query<{ asker_id: string }>("UPDATE exchanges SET status = 'active', partner_id = $2, matched_at = $3, due_at = $4, welcome = true WHERE id = $1 AND status = 'matching' AND matching = 'welcome-circle' RETURNING asker_id", [req.params.id, userId, now.toISOString(), new Date(now.getTime() + exchanges.matching.turnHours * 3600_000).toISOString()]))[0];
        if (x) await notify(tx, { userId: x.asker_id, kind: 'welcomed', subject: req.params.id, actorId: userId, link: { exchangeId: req.params.id }, now });
        return !!x;
      });
      return done ? reply.send(await page(userId)) : fail(reply, 'notFound', 'Someone else is welcoming them already.');
    });
    /** Thank you: once, from the new person, seen by that volunteer alone. */
    app.post<{ Params: { id: string } }>('/v1/welcome-circle/:id/thanks', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      await ctx.db.transaction(async (tx) => {
        const x = (await tx.query<{ partner_id: string }>('UPDATE exchanges SET welcome_thanked_at = $3 WHERE id = $1 AND asker_id = $2 AND welcome AND welcome_thanked_at IS NULL AND partner_id IS NOT NULL RETURNING partner_id', [req.params.id, userId, now.toISOString()]))[0];
        if (x && !(await blockedEitherWay(tx as unknown as Db, userId, x.partner_id))) await notify(tx, { userId: x.partner_id, kind: 'welcome-thanks', subject: req.params.id, actorId: userId, link: { exchangeId: req.params.id }, now });
      });
      return reply.send({ ok: true });
    });

    // The Console: who asks, who is on hold, who volunteers. Totals of nobody.
    const board = async (me: string) => ({
      ok: true,
      people: (await ctx.db.query<Welcomer & { held: boolean; name: string | null; country: string | null; languages: string[]; reports: string[] }>(
        `SELECT w.*, ${HELD} AS held, u.country, u.languages, (SELECT name FROM usernames WHERE owner_id = w.user_id AND status = 'current' LIMIT 1) AS name,
            ARRAY(SELECT r.reason FROM reports r WHERE r.target_id = w.user_id AND r.status = 'open' ORDER BY r.created_at LIMIT 5) AS reports
           FROM welcomers w JOIN users u ON u.id = w.user_id WHERE w.state IN ('asked', 'active', 'paused', 'stopped') AND w.user_id <> $1
          ORDER BY (w.state = 'asked') DESC, ${HELD} DESC, (w.state = 'stopped'), w.asked_at LIMIT 200`, [me]))
        .map((w) => ({ userId: w.user_id, username: w.name, state: w.state, held: w.held && w.state !== 'asked', note: w.note, country: w.country, languages: w.languages, askedAt: iso(w.asked_at), reports: w.reports, reason: w.reason })),
    });
    app.get('/internal/v1/welcome-circle', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      return me ? reply.send(await board(me)) : reply;
    });
    app.post<{ Params: { userId: string }; Body: { step?: unknown; reason?: unknown } }>('/internal/v1/welcome-circle/:userId', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const who = req.params.userId;
      if (who === me) return fail(reply, 'forbidden', 'Someone else decides about you.');
      const w = await one(ctx.db, who);
      const step = String(req.body?.step ?? '');
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const from: Record<string, State[]> = { accept: ['asked'], decline: ['asked'], stop: ['active', 'paused'], again: ['active', 'paused', 'stopped'] };
      if (!w || !from[step]?.includes(w.state)) return fail(reply, 'invalid', 'That isn’t possible now.');
      if (step !== 'accept' && !reason) return fail(reply, 'invalid', 'Say why.', { field: 'reason' });
      const now = ctx.now().toISOString();
      const state: State = step === 'decline' ? 'declined' : step === 'stop' ? 'stopped' : step === 'again' && w.state === 'paused' ? 'paused' : 'active';
      await ctx.db.transaction(async (tx) => {
        await tx.query('UPDATE welcomers SET state = $2, reason = $3, decided_at = $4, cleared_at = $4 WHERE user_id = $1', [who, state, ['decline', 'stop'].includes(step) ? reason : null, now]);
        await tx.query('INSERT INTO welcomer_steps (id, user_id, staff_id, step, reason, at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('event', ctx.now().getTime()), who, me, step, reason || null, now]);
        await notify(tx, { userId: who, kind: 'welcome-answered', subject: `${step}:${now}`, now: ctx.now() });
      });
      return reply.send(await board(me));
    });
  };
}
