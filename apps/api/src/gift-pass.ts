/**
 * YuhAddon Gift Pass (registers/gift-pass.v1.json): a YuhPass for someone who keeps up with you too, at the price of
 * their country. It waits until they say yes; what isn't used goes back to whoever paid, all of it.
 */
import { accountName, money, planNames, type ErrorCode } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { periodEnd, planIncludes, planPriceCents } from '@yuhshi/registers/billing';
import { giftPass as R, giftPassItem, type GiftPassState, type GiftPeriod, type GiftTier } from '@yuhshi/registers/gift-pass';
import { bandOf, runningPlan } from './billing-plans';
import { CantGive, onPaid, onPrice, post } from './entitlements';
import { mutualsOf } from './modules/calls-shared';
import { notify } from './modules/notifications';
import { grantPlanPoints } from './modules/points';
import { settlePass } from './pass';
import { giveBack } from './refunds';
import { noteTime } from './renewals';
import type { AppContext } from './server';

const DAY = 86_400_000;
const WAITING = accountName('yuhshi', 'gift-passes-waiting');
export type GiftPassRow = { order_id: string; giver_id: string; receiver_id: string; tier: GiftTier; period: GiftPeriod; state: GiftPassState; at: string | Date; open_until: string | Date; ended_at: string | Date | null };

/** The same words whatever the reason: nobody learns someone's plan from trying to give them one. */
const NOT_NOW = 'This one can’t be given to them right now. You can choose another.';

/** Why this can't be given to them now, or null. */
export async function whyNot(db: Db, giver: string, to: string, tier: GiftTier): Promise<{ refuse: string; code: ErrorCode } | null> {
  if (!(await mutualsOf(db, giver)).includes(to)) return { refuse: 'You can give this to people who keep up with you too.', code: 'forbidden' };
  const u = (await db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [to]))[0];
  if (!u || (planIncludes(u.plan, tier) && u.plan !== tier)) return { refuse: NOT_NOW, code: 'conflict' };
  if ((await db.query("SELECT 1 FROM gift_passes WHERE giver_id = $1 AND receiver_id = $2 AND state = 'waiting'", [giver, to])).length) return { refuse: 'Your last Gift Pass to them still waits for their answer.', code: 'conflict' };
  return null;
}
/** What it costs: the plan's price where the receiver lives, in US cents. */
export const giftPassCents = (tier: GiftTier, period: GiftPeriod, country: string | null) => planPriceCents({ tier, period }, bandOf(country));

onPrice('gift-pass', async (ctx, id, buyerId) => {
  const g = giftPassItem(id);
  if (!g || g.to === buyerId) return { refuse: 'This isn’t available.', code: 'notFound' };
  const no = await whyNot(ctx.db, buyerId, g.to, g.tier);
  if (no) return no;
  const to = (await ctx.db.query<{ country: string | null; username: string | null }>("SELECT u.country, (SELECT name FROM usernames WHERE owner_id = u.id AND status = 'current' LIMIT 1) AS username FROM users u WHERE u.id = $1", [g.to]))[0]!;
  return { title: planNames.addon.giftPass, option: [planNames.pass[g.tier], ...(to.username ? [`@${to.username}`] : [])].join(' · '), amountMinor: giftPassCents(g.tier, g.period, to.country), details: g };
});
onPaid('gift-pass', async ({ tx, order }) => {
  const g = giftPassItem(order.id)!;
  // Blocked, gone or already given one while this was being paid: nothing is kept.
  if (await whyNot(tx, order.userId, g.to, g.tier)) throw new CantGive(NOT_NOW, 'notGiven');
  await tx.query("INSERT INTO gift_passes (order_id, giver_id, receiver_id, tier, period, state, at, open_until) VALUES ($1, $2, $3, $4, $5, 'waiting', $6, $7)", [order.orderId, order.userId, g.to, g.tier, g.period, order.paidAt.toISOString(), new Date(order.paidAt.getTime() + R.openDays * DAY).toISOString()]);
  await post(tx, `${order.orderId}:pass-waits`, order.orderId, [{ account: accountName('yuhshi', 'sales-gift-pass'), amount: money(order.amountMinor, order.currency) }, { account: WAITING, amount: money(-order.amountMinor, order.currency) }], order.paidAt);
  await notify(tx, { userId: g.to, kind: 'gift-pass', subject: `gift-pass:${order.orderId}`, actorId: order.userId, now: order.paidAt });
});

export type Used = 'used' | 'gone' | 'bank' | 'covered';
/** The receiver says yes: their plan starts, or gets longer. */
export async function usePass(ctx: AppContext, me: string, orderId: string): Promise<Used> {
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [me]);
    const g = (await tx.query<GiftPassRow & { amount_minor: number; currency: string; asked: boolean; status: string }>('SELECT g.*, o.amount_minor, o.currency, o.status, o.bank_asked_at IS NOT NULL AS asked FROM gift_passes g JOIN pay_orders o ON o.id = g.order_id WHERE g.order_id = $1 AND g.receiver_id = $2 FOR UPDATE OF g', [orderId, me]))[0];
    if (g?.state !== 'waiting' || g.status !== 'paid' || new Date(g.open_until) <= now) return 'gone';
    if (g.asked) return 'bank';
    const plan = (await tx.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [me]))[0]!.plan;
    const own = await runningPlan(tx, me, now);
    const same = own?.plan === g.tier && plan === g.tier && !!own.endsAt;
    // A plan that already has everything in it (their own, a family's, a business's or one YuhShi gave): it waits.
    if (!same && planIncludes(plan, g.tier)) return 'covered';
    if (same) await tx.query('UPDATE pay_plans SET ends_at = $2, paid_minor = paid_minor + $3 WHERE user_id = $1', [me, periodEnd(own!.endsAt!, g.period).toISOString(), g.amount_minor]);
    else {
      const ends = periodEnd(now, g.period);
      // What is left of a smaller plan of their own becomes extra days of this one.
      const left = own?.endsAt ? Math.floor((own.paidMinor * (own.endsAt.getTime() - Math.max(now.getTime(), own.startedAt.getTime()))) / (own.endsAt.getTime() - own.startedAt.getTime())) : 0;
      const extra = Math.floor((left / g.amount_minor) * Math.round((ends.getTime() - now.getTime()) / DAY));
      await tx.query("DELETE FROM pay_family WHERE member_id = $1 AND state = 'in'", [me]);
      await tx.query(
        `INSERT INTO pay_plans (user_id, plan, period, started_at, ends_at, paid_minor, order_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id) DO UPDATE SET plan = $2, period = $3, started_at = $4, ends_at = $5, paid_minor = $6, order_id = $7`,
        [me, g.tier, g.period, now.toISOString(), new Date(ends.getTime() + extra * DAY).toISOString(), g.amount_minor + left, g.order_id],
      );
      await tx.query('UPDATE users SET pass_plan = $2 WHERE id = $1', [me, g.tier]);
      await settlePass(tx, me, now);
      await grantPlanPoints(tx, me, g.tier, now);
    }
    await tx.query("UPDATE gift_passes SET state = 'used', ended_at = $2 WHERE order_id = $1", [g.order_id, now.toISOString()]);
    await post(tx, `${g.order_id}:pass-used`, g.order_id, [{ account: WAITING, amount: money(g.amount_minor, g.currency) }, { account: accountName('yuhshi', 'sales-gift-pass'), amount: money(-g.amount_minor, g.currency) }], now);
    // So the person is told before it ends, like every plan. Nothing renews: no way to pay is asked for.
    await noteTime(tx, { id: g.order_id, user_id: me, kind: 'plan', item_id: `${g.tier}:${g.period}`, title: planNames.pass[g.tier], period: g.period, lang: null }, null);
    return 'used';
  });
}

/** Not wanted, taken back or never answered: the giver gets all of the money back. False when it is no longer waiting. */
export async function returnPass(ctx: AppContext, orderId: string, how: { by: 'receiver' | 'giver'; id: string } | { by: 'time' }): Promise<boolean> {
  const now = ctx.now();
  const g = await ctx.db.transaction(async (tx) => {
    const row = (await tx.query<GiftPassRow & { amount_minor: number; currency: string; status: string; asked: boolean }>('SELECT g.*, o.amount_minor, o.currency, o.status, o.bank_asked_at IS NOT NULL AS asked FROM gift_passes g JOIN pay_orders o ON o.id = g.order_id WHERE g.order_id = $1 FOR UPDATE', [orderId]))[0];
    if (row?.state !== 'waiting' || row.status !== 'paid' || row.asked) return null;
    if (how.by !== 'time' && how.id !== (how.by === 'giver' ? row.giver_id : row.receiver_id)) return null;
    await tx.query('UPDATE gift_passes SET state = $2, ended_at = $3 WHERE order_id = $1', [orderId, how.by === 'receiver' ? 'no' : 'back', now.toISOString()]);
    await tx.query("UPDATE pay_orders SET status = 'refunding' WHERE id = $1", [orderId]);
    await tx.query('UPDATE pay_owned SET removed_at = $2 WHERE order_id = $1 AND removed_at IS NULL', [orderId, now.toISOString()]);
    await post(tx, `${orderId}:pass-back`, orderId, [{ account: WAITING, amount: money(row.amount_minor, row.currency) }, { account: accountName('yuhshi', 'to-give-back'), amount: money(-row.amount_minor, row.currency) }], now);
    // The notice about it goes too, so nobody opens something that is gone.
    await tx.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'gift-pass' AND subject = $2", [row.receiver_id, `gift-pass:${orderId}`]);
    if (how.by !== 'giver') await notify(tx, { userId: row.giver_id, kind: 'gift-pass-back', subject: `gift-pass:${orderId}`, now });
    return row;
  });
  if (!g) return false;
  // A partner that doesn't answer now is asked again by the clock.
  await giveBack(ctx, orderId).catch(() => undefined);
  return true;
}

/** Every hour: passes nobody answered in time, and those for someone who left or whom a block now separates from the giver. */
export async function sweepGiftPasses(ctx: AppContext): Promise<{ returned: number }> {
  let returned = 0;
  for (const g of await ctx.db.query<{ order_id: string }>(
    `SELECT g.order_id FROM gift_passes g JOIN users u ON u.id = g.receiver_id JOIN pay_orders o ON o.id = g.order_id
      WHERE g.state = 'waiting' AND o.status = 'paid' AND o.bank_asked_at IS NULL
        AND (g.open_until <= $1 OR EXISTS (SELECT 1 FROM account_leaving a WHERE a.user_id = u.id) OR EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = g.giver_id AND b.blocked_id = g.receiver_id) OR (b.blocker_id = g.receiver_id AND b.blocked_id = g.giver_id))) ORDER BY g.at LIMIT 200`, [ctx.now().toISOString()]))
    if (await returnPass(ctx, g.order_id, { by: 'time' })) returned += 1;
  return { returned };
}
