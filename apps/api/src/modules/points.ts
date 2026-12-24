import type { FastifyInstance } from 'fastify';
import { newId, planAllowances } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { cashableSource, cashOutMinimumPoints, earnRule, isoWeek, minutesPoints, points as P } from '@yuhshi/registers/points';
import { requireUser } from '../auth';
import type { AppContext } from '../server';

/**
 * YuhPoints (MVP2 section 9; owner 2026-12-16; registers/points.v1.json). One ledger, every line with its source:
 * only points from someone else's real payment can ever be cashed out; everything earned, given as a bonus or welcome,
 * bought or received from a points-paid gift is spending only. Earned only by age-checked adults, each thing once,
 * within the caps. Nothing for watching, no streaks.
 */
type Line = { id: string; amount: number; source: string; rule: string; ref: string; at: string | Date };
const day = (d: Date) => d.toISOString().slice(0, 10);
const month = (d: Date) => d.toISOString().slice(0, 7);

/**
 * Writes one ledger line; returns the points written (0 when this thing already earned or the person can't earn).
 * Earning needs the age check; a cap (dayMax, monthMax) trims the amount to what is left.
 */
export async function award(db: Db, userId: string, ruleId: string, ref: string, now: Date, amount?: number): Promise<number> {
  const rule = earnRule(ruleId);
  if (!rule.active) return 0;
  const u = (await db.query<{ age_checked_at: string | Date | null }>('SELECT age_checked_at FROM users WHERE id = $1', [userId]))[0];
  if (!u?.age_checked_at) return 0;
  let points = amount ?? rule.points;
  if (rule.dayMax !== undefined) {
    const today = await earnedSince(db, userId, ruleId, `${day(now)}T00:00:00.000Z`);
    points = Math.min(points, Math.max(0, rule.dayMax - today));
  }
  if (rule.monthMax !== undefined) {
    const lines = Number((await db.query<{ n: number | string }>('SELECT count(*) AS n FROM points_ledger WHERE user_id = $1 AND rule = $2 AND at >= $3', [userId, ruleId, `${month(now)}-01T00:00:00.000Z`]))[0]?.n ?? 0);
    if (lines >= rule.monthMax) return 0;
  }
  if (points <= 0) return 0;
  const done = await db.query('INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id', [newId('points'), userId, points, rule.source ?? 'earned', ruleId, ref, now.toISOString()]);
  return done.length ? points : 0;
}
async function earnedSince(db: Db, userId: string, ruleId: string, since: string): Promise<number> {
  return Number((await db.query<{ n: number | string | null }>('SELECT coalesce(sum(amount), 0) AS n FROM points_ledger WHERE user_id = $1 AND rule = $2 AND at >= $3', [userId, ruleId, since]))[0]?.n ?? 0);
}

/** A plan's points: the monthly bonus once a calendar month, and YuhPass Life's welcome once. Never cashable. */
export async function grantPlanPoints(db: Db, userId: string, plan: string, now: Date): Promise<number> {
  const allowance = (planAllowances as Record<string, { bonusPoints: number }>)[plan];
  let given = 0;
  const write = async (amount: number, source: string, rule: string, ref: string) => {
    if (amount <= 0) return;
    const done = await db.query('INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id', [newId('points'), userId, amount, source, rule, ref, now.toISOString()]);
    if (done.length) given += amount;
  };
  // YuhPass Fam's bonus is one for the whole family (owner, 2026-12-08: "Fam 5,000 shared"): the person who pays gets it.
  const shares = plan === 'fam' && (await db.query("SELECT 1 FROM pay_family WHERE member_id = $1 AND state = 'in'", [userId])).length > 0;
  if (allowance && !shares) await write(allowance.bonusPoints, 'bonus', `plan-bonus-${plan}`, month(now));
  if (plan === 'life') await write(P.lifeWelcome, 'welcome', 'life-welcome', 'once');
  return given;
}
export async function sweepPlanPoints(ctx: AppContext): Promise<{ given: number }> {
  const now = ctx.now();
  const rows = await ctx.db.query<{ id: string; pass_plan: string }>(
    // Someone with a seat in a business keeps the bonus of the smaller plan they pay for themselves.
    `SELECT u.id, CASE WHEN u.pass_plan IN ('team', 'business') THEN coalesce((SELECT p.plan FROM pay_plans p WHERE p.user_id = u.id AND (p.ends_at IS NULL OR p.ends_at > $1)), 'free') ELSE u.pass_plan END AS pass_plan
       FROM users u WHERE u.pass_plan <> 'free'`,
    [now.toISOString()],
  );
  let given = 0;
  for (const r of rows) given += await grantPlanPoints(ctx.db, r.id, r.pass_plan, now);
  return { given };
}

/**
 * What a visit settles: today's visit, the week's bonus once 3 days are in, a complete profile and the age check.
 * Called when the app asks who you are, so it needs nothing of its own and works for everyone already signed up.
 */
export async function settleVisit(db: Db, userId: string, now: Date): Promise<void> {
  const u = (await db.query<{ age_checked_at: string | Date | null; display_name: string | null; country: string | null; languages: string[]; name: string | null }>(
    "SELECT u.age_checked_at, u.display_name, u.country, u.languages, n.name FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.id = $1",
    [userId],
  ))[0];
  if (!u?.age_checked_at) return;
  await award(db, userId, 'age-check', 'once', now);
  if (u.display_name && u.name && u.country && u.languages?.length) await award(db, userId, 'profile-complete', 'once', now);
  if (await award(db, userId, 'daily-visit', day(now), now)) {
    const week = isoWeek(now);
    const rule = earnRule('weekly-bonus');
    const days = (await db.query<{ ref: string }>("SELECT ref FROM points_ledger WHERE user_id = $1 AND rule = 'daily-visit' AND at >= $2", [userId, new Date(now.getTime() - 7 * 86_400_000).toISOString()])).filter((r) => isoWeek(new Date(`${r.ref}T12:00:00Z`)) === week).length;
    if (days >= (rule.daysNeeded ?? 3)) await award(db, userId, 'weekly-bonus', week, now);
  }
}

/** Points for a finished YuhGo call: every 10 answered minutes, for both people, within the day's cap. */
export async function awardCallMinutes(db: Db, ruleId: 'yuhgo-10-minutes' | 'gyuhgo-10-minutes', userId: string, ref: string, minutes: number, now: Date): Promise<number> {
  const rule = earnRule(ruleId);
  const today = await earnedSince(db, userId, ruleId, `${day(now)}T00:00:00.000Z`);
  const amount = minutesPoints(rule, minutes, today);
  return amount > 0 ? award(db, userId, ruleId, ref, now, amount) : 0;
}

/** Milestones when another person watches a video: a YuhGlint at 10 and 1,000 people, a YuhSet at 100. */
export async function awardViewMilestones(db: Db, videoId: string, now: Date): Promise<void> {
  const v = (await db.query<{ owner_id: string; format: string; viewers: number }>('SELECT owner_id, format, viewers FROM video_posts WHERE id = $1', [videoId]))[0];
  if (!v) return;
  if (v.format === 'glints' && v.viewers >= 10) await award(db, v.owner_id, 'glint-10-views', videoId, now);
  if (v.format === 'glints' && v.viewers >= 1000) await award(db, v.owner_id, 'glint-1000-views', videoId, now);
  if (v.format === 'drops' && v.viewers >= 100) await award(db, v.owner_id, 'yuhset-100-views', videoId, now);
}

/** Balances by whether they can ever be cashed out; spending takes spending-only points first (part 2). */
export async function balances(db: Db, userId: string): Promise<{ spending: number; cashable: number }> {
  const rows = await db.query<{ source: string; n: number | string }>('SELECT source, sum(amount) AS n FROM points_ledger WHERE user_id = $1 GROUP BY source', [userId]);
  let spending = 0;
  let cashable = 0;
  for (const r of rows) {
    if (cashableSource(r.source)) cashable += Number(r.n);
    else spending += Number(r.n);
  }
  return { spending: Math.max(0, spending), cashable: Math.max(0, cashable) };
}

export function pointsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // YuhWallet: what you have (spending only, and what could ever be cashed out), how to earn, and the latest lines.
    app.get('/v1/me/points', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const b = await balances(ctx.db, userId);
      const history = await ctx.db.query<Line>('SELECT id, amount, source, rule, ref, at FROM points_ledger WHERE user_id = $1 ORDER BY at DESC, id DESC LIMIT $2', [userId, P.history.page]);
      const u = (await ctx.db.query<{ age_checked_at: string | Date | null }>('SELECT age_checked_at FROM users WHERE id = $1', [userId]))[0];
      const week = isoWeek(now);
      const visitDays = (await ctx.db.query<{ ref: string }>("SELECT ref FROM points_ledger WHERE user_id = $1 AND rule = 'daily-visit' AND at >= $2", [userId, new Date(now.getTime() - 7 * 86_400_000).toISOString()])).filter((r) => isoWeek(new Date(`${r.ref}T12:00:00Z`)) === week).length;
      const doneOnce = new Set((await ctx.db.query<{ rule: string }>("SELECT rule FROM points_ledger WHERE user_id = $1 AND ref = 'once'", [userId])).map((r) => r.rule));
      const todayBy = new Map((await ctx.db.query<{ rule: string; n: number | string }>('SELECT rule, sum(amount) AS n FROM points_ledger WHERE user_id = $1 AND at >= $2 GROUP BY rule', [userId, `${day(now)}T00:00:00.000Z`])).map((r) => [r.rule, Number(r.n)]));
      // Cash-out (Pro and above, once a month, from $10, cashable points only) and how gifts paid with money arrive.
      const me = (await ctx.db.query<{ plan: string; country: string | null }>('SELECT pass_plan AS plan, country FROM users WHERE id = $1', [userId]))[0];
      const plan = me?.plan ?? 'free';
      const choice = (await ctx.db.query<{ gift_choice: string }>('SELECT gift_choice FROM giving_settings WHERE user_id = $1', [userId]))[0]?.gift_choice ?? 'points';
      const thisMonth = (await ctx.db.query<{ points: number; amount_minor: number; status: string }>('SELECT points, amount_minor, status FROM points_payouts WHERE user_id = $1 AND month = $2', [userId, now.toISOString().slice(0, 7)]))[0];
      return reply.send({
        ok: true,
        plan,
        giftChoice: choice,
        cashOut: {
          minimumPoints: cashOutMinimumPoints(plan),
          pointsPer10Usd: (P.cashOut.pointsPer10Usd as Record<string, number>)[plan] ?? null,
          open: ctx.givingOpen(me?.country ?? null, 'convert'),
          thisMonth: thisMonth ? { points: thisMonth.points, amountMinor: thisMonth.amount_minor, status: thisMonth.status } : null,
        },
        canEarn: Boolean(u?.age_checked_at),
        spending: b.spending,
        cashable: b.cashable,
        pointsPerUsd: P.pointsPerUsd,
        week: { days: visitDays, needed: earnRule('weekly-bonus').daysNeeded ?? 3, earned: (await ctx.db.query("SELECT 1 FROM points_ledger WHERE user_id = $1 AND rule = 'weekly-bonus' AND ref = $2", [userId, week])).length > 0 },
        schedule: P.schedule.filter((r) => r.active).map((r) => ({ id: r.id, points: r.points, per: r.per, ...('dayMax' in r ? { dayMax: r.dayMax, today: todayBy.get(r.id) ?? 0 } : {}), ...('monthMax' in r ? { monthMax: r.monthMax } : {}), done: r.per === 'once' ? doneOnce.has(r.id) : undefined })),
        history: history.map((l) => ({ id: l.id, amount: l.amount, source: l.source, rule: l.rule, at: new Date(l.at).toISOString(), cashable: cashableSource(l.source) })),
      });
    });
  };
}
