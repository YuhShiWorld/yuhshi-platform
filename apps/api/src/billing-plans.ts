/**
 * What YuhShi itself sells through the one checkout (registers/billing.v1.json): YuhPass plans and YuhAddon YuhPub Hours.
 * Loaded by the billing module, so their prices and what happens once they are paid are always known.
 */
import { planNames, planPrices, type PriceBand } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { placeByCode } from '@yuhshi/registers';
import { changeCost, listPriceCents, periodEnd, planChoice, planIncludes, planPriceCents, type PlanPeriod } from '@yuhshi/registers/billing';
import { onPaid, onPrice } from './entitlements';
import { grantPlanPoints } from './modules/points';

const DAY = 86_400_000;
export const bandOf = (country: string | null | undefined): PriceBand => ((country && placeByCode(country)?.priceBand) || 'A') as PriceBand;

export type RunningPlan = { plan: string; period: PlanPeriod; startedAt: Date; endsAt: Date | null; paidMinor: number; orderId: string };
/** The paid period someone is in now, if any. */
export async function runningPlan(db: Db, userId: string, now: Date): Promise<RunningPlan | null> {
  const r = (await db.query<{ plan: string; period: PlanPeriod; started_at: string | Date; ends_at: string | Date | null; paid_minor: number; order_id: string }>('SELECT plan, period, started_at, ends_at, paid_minor, order_id FROM pay_plans WHERE user_id = $1', [userId]))[0];
  if (!r || (r.ends_at && new Date(r.ends_at) <= now)) return null;
  return { plan: r.plan, period: r.period, startedAt: new Date(r.started_at), endsAt: r.ends_at ? new Date(r.ends_at) : null, paidMinor: r.paid_minor, orderId: r.order_id };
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
  // The same plan again is only sold as a move from monthly to yearly; moving down waits for the end of the period.
  const longer = running?.plan === c.tier && running.period === 'monthly' && c.period === 'yearly';
  const sideways = c.tier === 'life' || (c.tier === 'fam' && u.plan === 'max');
  if (u.plan === c.tier && !longer) return { refuse: `You already have ${name}.`, code: 'conflict' };
  if (!longer && !sideways && planIncludes(u.plan, c.tier)) return { refuse: `Your plan already includes everything in ${name}. You can move to it when your plan ends.`, code: 'conflict' };
  if (c.tier !== 'life' && u.plan === 'fam') return { refuse: `Your plan already includes everything in ${name}. You can move to it when your plan ends.`, code: 'conflict' };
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
  const d = order.details as { tier: string; period: PlanPeriod; extraDays: number; value: number; fromOrder: string | null };
  // The payment's own moment, so a payment that was slow to be confirmed still gives the whole period from now.
  const now = order.paidAt;
  const running = await runningPlan(tx, order.userId, now);
  // The plan changed since this price was worked out (two orders paid): someone sorts it out, nothing is lost.
  if ((running?.orderId ?? null) !== d.fromOrder && running) throw new NeedsAPerson('The plan changed while this was being paid.');
  const ends = d.period === 'once' ? null : new Date(periodEnd(now, d.period).getTime() + d.extraDays * DAY);
  await tx.query(
    `INSERT INTO pay_plans (user_id, plan, period, started_at, ends_at, paid_minor, order_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id) DO UPDATE SET plan = $2, period = $3, started_at = $4, ends_at = $5, paid_minor = $6, order_id = $7`,
    [order.userId, d.tier, d.period, now.toISOString(), ends?.toISOString() ?? null, d.value, order.orderId],
  );
  await tx.query('UPDATE users SET pass_plan = $2 WHERE id = $1', [order.userId, d.tier]);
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
      if (gone[0]) await tx.query("UPDATE users SET pass_plan = 'free' WHERE id = $1 AND pass_plan = $2", [r.user_id, gone[0].plan]);
    });
  return { ended: rows.length };
}
