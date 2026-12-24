/**
 * What YuhShi itself sells through the one checkout (registers/billing.v1.json): YuhPass plans and YuhAddon YuhPub Hours.
 * Loaded by the billing module, so their prices and what happens once they are paid are always known.
 */
import { planNames, planPrices, type PriceBand } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { placeByCode } from '@yuhshi/registers';
import { billing as B, changeCost, listPriceCents, periodEnd, planChoice, planIncludes, planPriceCents, type PlanPeriod } from '@yuhshi/registers/billing';
import { onPaid, onPrice } from './entitlements';
import { grantPlanPoints } from './modules/points';
import { settlePass } from './pass';

const DAY = 86_400_000;
export const bandOf = (country: string | null | undefined): PriceBand => ((country && placeByCode(country)?.priceBand) || 'A') as PriceBand;

export type RunningPlan = { plan: string; period: PlanPeriod; startedAt: Date; endsAt: Date | null; paidMinor: number; orderId: string };
/** The paid period someone is in now, if any. */
export async function runningPlan(db: Db, userId: string, now: Date): Promise<RunningPlan | null> {
  const r = (await db.query<{ plan: string; period: PlanPeriod; started_at: string | Date; ends_at: string | Date | null; paid_minor: number; order_id: string }>('SELECT plan, period, started_at, ends_at, paid_minor, order_id FROM pay_plans WHERE user_id = $1', [userId]))[0];
  if (!r || (r.ends_at && new Date(r.ends_at) <= now)) return null;
  return { plan: r.plan, period: r.period, startedAt: new Date(r.started_at), endsAt: r.ends_at ? new Date(r.ends_at) : null, paidMinor: r.paid_minor, orderId: r.order_id };
}

/** The people in someone's YuhPass Fam, or asked to join it (never the person who pays). */
export async function familyOf(db: Db, ownerId: string): Promise<Array<{ memberId: string; state: 'invited' | 'in'; at: Date }>> {
  return (await db.query<{ member_id: string; state: 'invited' | 'in'; at: string | Date }>('SELECT member_id, state, at FROM pay_family WHERE owner_id = $1 ORDER BY at, member_id', [ownerId])).map((r) => ({ memberId: r.member_id, state: r.state, at: new Date(r.at) }));
}
/** Who pays for the family this person is in, if they are in one. */
export async function familyOwner(db: Db, memberId: string): Promise<string | null> {
  return (await db.query<{ owner_id: string }>("SELECT owner_id FROM pay_family WHERE member_id = $1 AND state = 'in'", [memberId]))[0]?.owner_id ?? null;
}
/** Someone's place in a family ends: back to a plan of their own that is still running, a seat in a business, or YuhPass Free. */
export async function leaveFamily(tx: Db, memberId: string, now: Date): Promise<void> {
  const gone = await tx.query("DELETE FROM pay_family WHERE member_id = $1 AND state = 'in' RETURNING owner_id", [memberId]);
  if (gone.length) await settlePass(tx, memberId, now);
}

/** Founders' places still free for YuhPass Life: every founders' order that is paid, or being paid now, takes one. */
async function foundersLeft(db: Db): Promise<boolean> {
  const n = Number((await db.query<{ n: number | string }>("SELECT count(*) AS n FROM pay_orders WHERE kind = 'plan' AND item_id = 'life' AND status IN ('waiting', 'paid', 'needs-attention') AND details->>'founders' = 'true'"))[0]?.n ?? 0);
  return n < planPrices.pass.life.foundersLimit;
}

onPrice('plan', async (ctx, id, buyerId) => {
  const c = planChoice(id);
  if (!c) return { refuse: 'This plan isn’t available.', code: 'notFound' };
  const now = ctx.now();
  const u = (await ctx.db.query<{ plan: string; country: string | null }>('SELECT pass_plan AS plan, country FROM users WHERE id = $1', [buyerId]))[0]!;
  const running = await runningPlan(ctx.db, buyerId, now);
  if (u.plan === 'life') return { refuse: 'You have YuhPass Life. There is nothing more to pay.', code: 'conflict' };
  const name = planNames.pass[c.tier];
  // The same plan again adds the period after the one that is running; moving down waits for the end of the period.
  if (running?.endsAt && running.plan === c.tier && u.plan === c.tier && c.period !== 'once') {
    if (running.endsAt.getTime() - now.getTime() > B.plans.aheadDays * DAY) return { refuse: `Your ${name} is already paid well ahead. You can add more time later.`, code: 'conflict' };
    const more = planPriceCents(c, bandOf(u.country));
    return { title: name, amountMinor: more, details: { tier: c.tier, period: c.period, price: more, credit: 0, extraDays: 0, value: running.paidMinor + more, fromOrder: running.orderId, extend: true, startsAt: running.endsAt.toISOString() } };
  }
  const sideways = c.tier === 'life' || (c.tier === 'fam' && ['max', 'team', 'business'].includes(u.plan));
  if (u.plan === c.tier) return { refuse: `You already have ${name}.`, code: 'conflict' };
  if ((!sideways && planIncludes(u.plan, c.tier)) || (c.tier !== 'life' && u.plan === 'fam')) return { refuse: `Your plan already includes everything in ${name}. You can move to it when your plan ends.`, code: 'conflict' };
  if (u.plan === 'fam' && running && (await familyOf(ctx.db, buyerId)).length) return { refuse: 'People are in your YuhPass Fam. Take them out first, so nobody loses their plan without knowing.', code: 'conflict' };
  const founders = c.tier === 'life' && (await foundersLeft(ctx.db));
  const price = planPriceCents(c, bandOf(u.country), founders);
  const days = c.period === 'once' ? 0 : Math.round((periodEnd(now, c.period).getTime() - now.getTime()) / DAY);
  const cost = changeCost(price, running?.endsAt ? { paidMinor: running.paidMinor, startedAt: running.startedAt, endsAt: running.endsAt } : null, now, days);
  return {
    title: name,
    amountMinor: cost.amount,
    details: { tier: c.tier, period: c.period, price, credit: cost.credit, extraDays: cost.extraDays, value: cost.amount + cost.unused, fromOrder: running?.orderId ?? null, ...(founders ? { founders: true } : {}) },
  };
});

/** Thrown inside the payment's transaction when a paid order can't be given as it stands: it goes to a person. */
export class NeedsAPerson extends Error {}

onPaid('plan', async ({ tx, order }) => {
  const d = order.details as { tier: string; period: PlanPeriod; extraDays: number; value: number; fromOrder: string | null; extend?: boolean };
  // The payment's own moment, so a payment that was slow to be confirmed still gives the whole period from now.
  const now = order.paidAt;
  const running = await runningPlan(tx, order.userId, now);
  // The plan changed since this price was worked out (two orders paid): someone sorts it out, nothing is lost.
  if ((running?.orderId ?? null) !== d.fromOrder && running) throw new NeedsAPerson('The plan changed while this was being paid.');
  // Their own plan from now on: a place in someone else's family is given up.
  await tx.query("DELETE FROM pay_family WHERE member_id = $1 AND state = 'in'", [order.userId]);
  if (d.extend && running?.endsAt && d.period !== 'once') {
    await tx.query('UPDATE pay_plans SET period = $2, ends_at = $3, paid_minor = $4, order_id = $5 WHERE user_id = $1', [order.userId, d.period, periodEnd(running.endsAt, d.period).toISOString(), d.value, order.orderId]);
    return;
  }
  const ends = d.period === 'once' ? null : new Date(periodEnd(now, d.period).getTime() + d.extraDays * DAY);
  await tx.query(
    `INSERT INTO pay_plans (user_id, plan, period, started_at, ends_at, paid_minor, order_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id) DO UPDATE SET plan = $2, period = $3, started_at = $4, ends_at = $5, paid_minor = $6, order_id = $7`,
    [order.userId, d.tier, d.period, now.toISOString(), ends?.toISOString() ?? null, d.value, order.orderId],
  );
  await tx.query('UPDATE users SET pass_plan = $2 WHERE id = $1', [order.userId, d.tier]);
  await settlePass(tx, order.userId, now);
  await grantPlanPoints(tx, order.userId, d.tier, now);
});

onPrice('hours', async (ctx, id, buyerId) => {
  if (id !== 'liveHours') return { refuse: 'This isn’t available.', code: 'notFound' };
  const u = (await ctx.db.query<{ plan: string; country: string | null }>('SELECT pass_plan AS plan, country FROM users WHERE id = $1', [buyerId]))[0]!;
  if (!planIncludes(u.plan, 'plus')) return { refuse: 'YuhPub comes with YuhPass Plus and above, so choose a plan first.', code: 'forbidden' };
  const a = planPrices.addon.liveHours;
  return { title: planNames.addon.liveHours, amountMinor: listPriceCents(a.price, bandOf(u.country)), details: { minutes: a.hours * 60 } };
});
onPaid('hours', async ({ tx, order }) => {
  await tx.query('INSERT INTO pub_hour_credits (id, user_id, minutes, source, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING', [order.orderId, order.userId, Number(order.details.minutes), 'addon', order.paidAt.toISOString()]);
});

/** Plans whose paid period is over go back to YuhPass Free (hourly; safe to run twice). */
export async function endPlans(db: Db, now: Date): Promise<{ ended: number }> {
  const rows = await db.query<{ user_id: string }>('SELECT user_id FROM pay_plans WHERE ends_at IS NOT NULL AND ends_at <= $1', [now.toISOString()]);
  for (const r of rows)
    await db.transaction(async (tx) => {
      // Asked again inside the transaction: a payment may have moved the end in the meantime.
      const gone = await tx.query<{ plan: string }>('DELETE FROM pay_plans WHERE user_id = $1 AND ends_at IS NOT NULL AND ends_at <= $2 RETURNING plan', [r.user_id, now.toISOString()]);
      if (!gone[0]) return;
      // Someone who is in a family by now keeps the family's plan when their own one runs out.
      if (gone[0].plan !== 'fam' && (await familyOwner(tx, r.user_id))) return;
      if ((await tx.query('SELECT 1 FROM users WHERE id = $1 AND pass_plan = $2', [r.user_id, gone[0].plan])).length) await settlePass(tx, r.user_id, now);
      if (gone[0].plan !== 'fam') return;
      for (const m of await familyOf(tx, r.user_id)) if (m.state === 'in') await leaveFamily(tx, m.memberId, now);
      await tx.query('DELETE FROM pay_family WHERE owner_id = $1', [r.user_id]);
    });
  return { ended: rows.length };
}
