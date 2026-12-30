/**
 * The Gift Shop (Master Blueprint L25; registers/gifts.v1.json shop, rules, safety): YuhGifts bought with money, kept
 * until they are sent, given back while unused, and what reaches the receiver after the safety hold.
 *
 * What people paid for unsent gifts is never YuhShi's income: the ledger keeps it apart (`yuhshi:gifts-unused`) until a
 * gift's worth is released to its receiver.
 */
import { accountName, bandPriceUsd, money, newId, type LedgerLine, type PriceBand } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { placeByCode } from '@yuhshi/registers';
import { circleSale } from '@yuhshi/registers/gift-circles';
import { giving as G, type Gift } from '@yuhshi/registers/gifts';
import { giftMinimumPaymentUsd, giftOffer, giftPaymentMethodFor } from '@yuhshi/registers/partners';
import { giftChoiceAllowed, giftSale, receiverPoints } from '@yuhshi/registers/points';
import { CantGive, onPaid, onPrice, post, type NotSold } from './entitlements';
import { giftFor } from './culture-art';
import { circlePaid, circlePrice } from './gift-circles';
import { decideBuy, type BuyDecision, type BuyRefusal } from './giving-rules';
import { givingSettings } from './modules/giving';
import { activeLimit } from './modules/safety';
import { held } from './payouts';
import { chargeOf, giveBack } from './refunds';
import type { AppContext } from './server';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (d: string | Date) => new Date(d).toISOString();

/** A gift that is for sale, or null (Thanks is free, an id can be wrong, and a culture gift needs its advisors' yes). */
export async function forSale(db: Db, id: string): Promise<Gift | null> {
  const g = await giftFor(db, id);
  return g && g.giftValueUsd > 0 ? g : null;
}
/** What one costs where this person lives, in US cents, and how many are bought together at least. */
export function shopPrice(g: Gift, country: string | null): { eachCents: number; pack: number } {
  const band = ((country && placeByCode(country)?.priceBand) || 'A') as PriceBand;
  const o = giftOffer(bandPriceUsd(Math.round(g.giftValueUsd * 100), band).minor, giftMinimumPaymentUsd(giftPaymentMethodFor(country), G.rules));
  return { eachCents: o.eachCents, pack: o.pack };
}

type Buyer = { country: string | null; age_checked_at: string | Date | null; created_at: string | Date };
/** Whether someone may buy for this much now, by every limit: YuhShi's, a new account's and their own. */
export async function mayBuy(ctx: AppContext, db: Db, userId: string, cents: number): Promise<BuyDecision> {
  const now = ctx.now();
  const u = (await db.query<Buyer>('SELECT country, age_checked_at, created_at FROM users WHERE id = $1', [userId]))[0]!;
  const s = await givingSettings(db, userId, now);
  const [b] = await db.query<{ day: number | string; month: number | string; unused: number | string }>(
    `SELECT coalesce(sum((qty - back_qty) * each_minor) FILTER (WHERE at > $2), 0) AS day, coalesce(sum((qty - back_qty) * each_minor) FILTER (WHERE at >= $3), 0) AS month,
            coalesce(sum(left_qty * each_minor), 0) AS unused FROM gift_lots WHERE user_id = $1`,
    [userId, new Date(now.getTime() - DAY).toISOString(), `${now.toISOString().slice(0, 7)}-01T00:00:00.000Z`],
  );
  return decideBuy({
    amountUsd: cents / 100, now, ageChecked: !!u.age_checked_at, countryBuy: ctx.givingOpen(u.country, 'buy'), restricted: !!(await activeLimit(db, userId, now, 'gifts')),
    pausedUntil: s.pausedUntil ? new Date(s.pausedUntil) : null, accountCreatedAt: new Date(u.created_at), boughtLastDayUsd: Number(b!.day) / 100, unusedUsd: Number(b!.unused) / 100,
    spentThisMonthUsd: Number(b!.month) / 100, monthlyLimitUsd: s.monthlyLimitMinor === null ? null : s.monthlyLimitMinor / 100, coolingOff: s.coolingOff,
  });
}
/** How much more they may buy now, in US cents, and what stops them when it is nothing at all. */
export async function roomToBuy(ctx: AppContext, userId: string): Promise<{ stop: BuyRefusal | null; cents: number }> {
  const any = await mayBuy(ctx, ctx.db, userId, 0.01);
  if (!any.ok) return { stop: any.reason, cents: 0 };
  // The limits are whole decisions, so the most that passes is looked for; at most what a day allows.
  let low = 0;
  let high = G.rules.maxBuyPerDayUsd * 100;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((await mayBuy(ctx, ctx.db, userId, mid)).ok) low = mid;
    else high = mid - 1;
  }
  return { stop: null, cents: low };
}

const WORDS: Record<BuyRefusal, string> = {
  'age-check': 'Finish the age check before buying YuhGifts.',
  'country-closed': 'YuhGifts can’t be bought in your country yet.',
  paused: 'You paused your gifts. They come back when your pause ends.',
  restricted: 'Gifts are paused on your account for now. See Account status in Safety.',
  'daily-limit': 'That is more than anyone can buy in a day.',
  'new-account-limit': 'New accounts can buy up to $100 of YuhGifts a day.',
  'unused-limit': 'You have many YuhGifts you haven’t sent yet. Send some first.',
  'monthly-limit': 'That is more than the monthly limit you set for yourself.',
};

onPrice('gift', async (ctx, id, buyerId) => {
  if (circleSale(id)) return circlePrice(ctx, id, buyerId);
  const sale = giftSale(id);
  const g = sale && (await forSale(ctx.db, sale.gift));
  const gone: NotSold = { refuse: 'No longer available.', why: 'gone' };
  if (!sale || !g) return gone;
  const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [buyerId]))[0]?.country ?? null;
  const p = shopPrice(g, country);
  if (sale.n < p.pack) return gone;
  const amountMinor = p.eachCents * sale.n;
  const d = await mayBuy(ctx, ctx.db, buyerId, amountMinor);
  // The checkout asks for the age check itself, with the way to it.
  if (!d.ok && d.reason !== 'age-check') return { refuse: WORDS[d.reason], ...(d.reason === 'country-closed' ? { why: 'country' as const } : {}) };
  if (d.ok && d.payAfter > ctx.now()) {
    const w = (await ctx.db.query<{ ready_at: string | Date }>('SELECT ready_at FROM gift_waits WHERE user_id = $1 AND item_id = $2', [buyerId, id]))[0];
    if (!waitOver(w?.ready_at ?? null, ctx.now())) return { refuse: 'You asked for a day to think before paying for gifts. This one waits in YuhGifts.' };
  }
  return { title: sale.n === 1 ? g.name : `${g.name} × ${sale.n}`, amountMinor, details: { gift: g.id, n: sale.n, each: p.eachCents } };
});
/** A thought-over purchase can be paid from its time until a week later; after that it is thought over again. */
export const waitOver = (readyAt: string | Date | null, now: Date): boolean => !!readyAt && new Date(readyAt) <= now && now.getTime() - new Date(readyAt).getTime() < G.shop.waitOpenDays * DAY;

onPaid('gift', async ({ ctx, tx, order }) => {
  const d = order.details as { gift: string; n: number; each: number };
  const part = circleSale(order.id);
  // Two payments at once can't pass a limit together. A pause started after paying doesn't take away what was paid for.
  const may = await mayBuy(ctx, tx, order.userId, order.amountMinor);
  if (!may.ok && ['daily-limit', 'new-account-limit', 'unused-limit', 'monthly-limit'].includes(may.reason)) throw new CantGive(WORDS[may.reason]);
  if (part) return circlePaid(ctx, tx, order);
  const back = new Date(order.paidAt.getTime() + G.rules.refundUnusedDays * DAY);
  await tx.query('INSERT INTO gift_lots (order_id, user_id, gift_id, qty, left_qty, each_minor, at, back_until) VALUES ($1, $2, $3, $4, $4, $5, $6, $7)', [order.orderId, order.userId, d.gift, d.n, d.each, order.paidAt.toISOString(), back.toISOString()]);
  await tx.query('DELETE FROM gift_waits WHERE user_id = $1 AND item_id = $2', [order.userId, order.id]);
  await post(tx, `${order.orderId}:gifts-kept`, order.orderId, [
    { account: accountName('yuhshi', 'sales-gift'), amount: money(order.amountMinor, order.currency) },
    { account: accountName('yuhshi', 'gifts-unused'), amount: money(-order.amountMinor, order.currency) },
  ], order.paidAt);
});

/** The next bought one of a gift to send: the oldest first. */
export const nextLot = async (db: Db, userId: string, giftId: string): Promise<{ order_id: string; each_minor: number } | null> =>
  (await db.query<{ order_id: string; each_minor: number }>('SELECT order_id, each_minor FROM gift_lots WHERE user_id = $1 AND gift_id = $2 AND left_qty > 0 AND circle_id IS NULL AND NOT EXISTS (SELECT 1 FROM pay_orders o WHERE o.id = order_id AND o.bank_asked_at IS NOT NULL) ORDER BY at, order_id LIMIT 1', [userId, giftId]))[0] ?? null;

/** Takes one from what they bought. False when it was sent or given back a moment before. */
export const takeOne = async (tx: Db, lotId: string): Promise<boolean> => (await tx.query('UPDATE gift_lots SET left_qty = left_qty - 1 WHERE order_id = $1 AND left_qty > 0 RETURNING order_id', [lotId])).length > 0;
/**
 * Puts one back with its giver, who has the full time again to send it or ask for the money. A part of a Gift Circle isn't
 * a gift of its own: its money goes back by itself (gift-circles.ts).
 */
export const putBack = async (tx: Db, lotId: string, now: Date): Promise<void> => {
  await tx.query('UPDATE gift_lots SET left_qty = CASE WHEN circle_id IS NULL THEN left_qty + 1 ELSE qty END, back_until = greatest(back_until, $2) WHERE order_id = $1', [lotId, new Date(now.getTime() + G.rules.refundUnusedDays * DAY).toISOString()]);
  await tx.query("UPDATE gift_circle_parts SET state = 'back' WHERE lot_id = $1", [lotId]);
};

/** How a gift paid with money reaches this person: cash only on a plan and in a country where that is open. */
export async function arrivesAs(ctx: AppContext, db: Db, to: { id: string; plan: string; country: string | null }, points: number): Promise<{ arrives: 'points' | 'cash'; cashMinor: number }> {
  const s = await givingSettings(db, to.id, ctx.now());
  const cashMinor = Math.floor(receiverPoints(points, to.plan) / 10);
  const cash = s.giftChoice === 'cash' && giftChoiceAllowed(to.plan, 'cash') && ctx.givingOpen(to.country, 'convert') && cashMinor > 0;
  return cash ? { arrives: 'cash', cashMinor } : { arrives: 'points', cashMinor: 0 };
}

/** Every hour: gifts whose safety hold is over reach their receivers. */
export async function releaseGifts(ctx: AppContext): Promise<{ released: number }> {
  const now = ctx.now();
  let released = 0;
  const due = await ctx.db.query<{ id: string; recipient_id: string }>("SELECT id, recipient_id FROM gifts_given WHERE paid_with = 'money' AND status = 'given' AND released_at IS NULL AND ready_at <= $1 AND NOT EXISTS (SELECT 1 FROM pay_orders o WHERE o.id = lot_id AND o.bank_asked_at IS NOT NULL) ORDER BY ready_at, id LIMIT 500", [now.toISOString()]);
  for (const g of due) {
    // While Safety has paused the receiver's account it waits, like all money.
    if ((await held(ctx, g.recipient_id)) === 'paused') continue;
    await ctx.db.transaction(async (tx) => {
      const r = (await tx.query<{ id: string; lot_id: string; recipient_id: string; value_minor: number; received: number; arrives: string; cash_minor: number }>(
        "UPDATE gifts_given SET released_at = $2, cash_status = CASE WHEN arrives = 'cash' THEN 'ready' END WHERE id = $1 AND released_at IS NULL AND status = 'given' RETURNING id, lot_id, recipient_id, value_minor, received, arrives, cash_minor",
        [g.id, now.toISOString()],
      ))[0];
      if (!r) return;
      const theirs = r.arrives === 'cash' ? r.cash_minor : Math.floor(r.received / 10);
      if (r.arrives !== 'cash' && r.received > 0)
        await tx.query("INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, 'gift-paid', 'gift-received-paid', $4, $5) ON CONFLICT DO NOTHING", [newId('points'), r.recipient_id, r.received, r.id, now.toISOString()]);
      const at = (account: string, minor: number): LedgerLine[] => (minor ? [{ account, amount: money(minor, 'USD') }] : []);
      await post(tx, `${r.id}:gift-reached`, r.lot_id, [
        ...at(accountName('yuhshi', 'gifts-unused'), r.value_minor),
        ...at(r.arrives === 'cash' ? accountName('user', 'ready', r.recipient_id) : accountName('yuhshi', 'points-cashed'), -theirs),
        ...at(accountName('yuhshi', 'gift-share'), theirs - r.value_minor),
      ], now);
      released += 1;
    });
  }
  return { released };
}

type Lot = { order_id: string; qty: number; left_qty: number; each_minor: number; back_until: string | Date; amount_minor: number; currency: string; charge_minor: number | string | null; charge_currency: string | null };
/** Gives back the money of these lots. Each payment goes back the way it came. */
export async function refundLots(ctx: AppContext, which: string, args: unknown[]): Promise<number> {
  const now = ctx.now();
  const going = await ctx.db.transaction(async (tx) => {
    const lots = await tx.query<Lot>(
      `SELECT l.order_id, l.qty, l.left_qty, l.each_minor, l.back_until, o.amount_minor, o.currency, o.charge_minor, o.charge_currency FROM gift_lots l JOIN pay_orders o ON o.id = l.order_id
        WHERE l.left_qty > 0 AND o.status = 'paid' AND o.bank_asked_at IS NULL AND ${which} ORDER BY l.at FOR UPDATE OF l`,
      args,
    );
    for (const l of lots) {
      const paid = chargeOf(l);
      const cents = l.left_qty * l.each_minor;
      // All unused: exactly what was charged. Some: their part of it, down to a whole unit.
      const back = l.left_qty === l.qty ? paid.minor : Math.floor((paid.minor * l.left_qty) / l.qty);
      await tx.query('UPDATE gift_lots SET left_qty = 0, back_qty = left_qty WHERE order_id = $1', [l.order_id]);
      await tx.query("UPDATE pay_orders SET status = 'refunding', back_minor = $2, back_currency = $3, back_usd_minor = $4 WHERE id = $1", [l.order_id, back, paid.currency, cents]);
      await tx.query('UPDATE pay_owned SET removed_at = $2 WHERE order_id = $1 AND removed_at IS NULL', [l.order_id, now.toISOString()]);
      await post(tx, `${l.order_id}:gifts-back`, l.order_id, [
        { account: accountName('yuhshi', 'gifts-unused'), amount: money(cents, l.currency) },
        { account: accountName('yuhshi', 'to-give-back'), amount: money(-cents, l.currency) },
      ], now);
    }
    return lots;
  });
  // A partner that doesn't answer now is asked again by the clock.
  for (const l of going) await giveBack(ctx, l.order_id).catch(() => undefined);
  return going.reduce((n, l) => n + l.left_qty, 0);
}
/** Gives back the money for all unused ones of a gift that are still in time. */
export const refundUnused = (ctx: AppContext, userId: string, giftId: string): Promise<number> =>
  refundLots(ctx, 'l.user_id = $1 AND l.gift_id = $2 AND l.circle_id IS NULL AND l.back_until > $3', [userId, giftId, ctx.now().toISOString()]);

/** Unused gifts someone still has, for the shop and before an account ends. */
export async function unusedGifts(db: Db, userId: string, now: Date) {
  const rows = await db.query<{ gift_id: string; n: number | string; back: number | string; until: string | Date | null }>(
    `SELECT gift_id, sum(left_qty) AS n, coalesce(sum(left_qty) FILTER (WHERE back_until > $2), 0) AS back, min(back_until) FILTER (WHERE back_until > $2) AS until
       FROM gift_lots WHERE user_id = $1 AND left_qty > 0 AND circle_id IS NULL GROUP BY gift_id`,
    [userId, now.toISOString()],
  );
  return rows.map((r) => ({ gift: r.gift_id, left: Number(r.n), refundable: Number(r.back), until: r.until ? iso(r.until) : null }));
}
