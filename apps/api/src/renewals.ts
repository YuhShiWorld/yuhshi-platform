/**
 * Kept ways to pay, and what renews by itself (registers/billing.v1.json renewals). Everything here starts from its
 * owner's own choice: a way is kept only when they asked, and nothing renews until they switched it on. Before each
 * charge they are told what, how much, when and from which card, and exactly that is charged, or less.
 *
 * Plans are known here through `pay_plans`; anything else that is paid for a time says `renews: true` and its `period`
 * from `onPrice`, and gets `order.until` in `onPaid`, at the first payment and at every renewal alike.
 */
import { touched } from './cause';
import { money, newId, type Money } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import type { PaymentIntent } from '@yuhshi/providers';
import { billing as B, inLocal, periodEnd, sellerPart, type PayKind, type PlanPeriod } from '@yuhshi/registers/billing';
import { restrictedNow } from './money-guards';
import { notify } from './modules/notifications';
import { sendRenewalMail } from './pay-mail';
import { chargeOf } from './refunds';
import { localMoney } from './rates';
import { seal, unseal } from './seal';
import type { AppContext } from './server';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const R = B.renewals;
type Period = 'monthly' | 'yearly';
export type Way = { id: string; user_id: string; partner: string; sealed: string | null; brand: string | null; last4: string | null; expires: string | null; added_at: string | Date };
export type Renewal = {
  user_id: string; kind: PayKind; item_id: string; title: string; period: Period; ends_at: string | Date; is_on: boolean; way_id: string | null; lang: string;
  price_minor: number | null; charge_minor: number | string | null; charge_currency: string | null; told_at: string | Date | null; charge_from: string | Date | null;
  tries: number; tried_at: string | Date | null; order_id: string | null; problem: 'declined' | 'gone' | null;
};
const RENEWAL = 'user_id, kind, item_id, title, period, ends_at, is_on, way_id, lang, price_minor, charge_minor, charge_currency, told_at, charge_from, tries, tried_at, order_id, problem';
const at = (d: string | Date) => new Date(d).getTime();
/** The last month a card works, over. */
export const isOver = (expires: string | null, now: Date): boolean => !!expires && expires < now.toISOString().slice(0, 7);

export const waysOf = (db: Db, userId: string) => db.query<Way>('SELECT id, user_id, partner, sealed, brand, last4, expires, added_at FROM pay_ways WHERE user_id = $1 AND removed_at IS NULL ORDER BY added_at DESC, id', [userId]);
const wayOf = async (db: Db, userId: string, id: string) => (await waysOf(db, userId)).find((x) => x.id === id) ?? null;
export const renewalsOf = (db: Db, userId: string, now: Date) => db.query<Renewal>(`SELECT ${RENEWAL} FROM pay_renewals WHERE user_id = $1 AND ends_at > $2 ORDER BY ends_at, kind, item_id`, [userId, now.toISOString()]);

/** Charges one of someone's own kept ways. Whether it worked is asked of the partner again before anything is given. */
export async function chargeWay(ctx: AppContext, o: { id: string; userId: string; wayId: string; amount: Money; title: string; country: string; hold?: boolean }): Promise<PaymentIntent> {
  const no: PaymentIntent = { ref: '', amount: o.amount, status: 'failed' };
  const w = await wayOf(ctx.db, o.userId, o.wayId);
  const token = w?.sealed && !isOver(w.expires, ctx.now()) ? await unseal(ctx.vault, w.sealed) : null;
  const u = (await ctx.db.query<{ email: string | null; name: string | null }>('SELECT email, display_name AS name FROM users WHERE id = $1', [o.userId]))[0];
  if (!w || !token || !u?.email) return no;
  return ctx.providers.payments.chargeSaved({ idempotencyKey: o.id, partner: w.partner, token, amount: o.amount, description: o.title, country: o.country, ...(o.hold ? { hold: true } : {}), buyer: { email: u.email, name: u.name ?? '' } });
}

/** Until when a paid thing runs: after what is already paid, or from now. */
export async function untilOf(tx: Db, o: { user_id: string; kind: string; item_id: string }, period: Period, paidAt: Date): Promise<Date> {
  const r = (await tx.query<{ ends_at: string | Date }>('SELECT ends_at FROM pay_renewals WHERE user_id = $1 AND kind = $2 AND item_id = $3', [o.user_id, o.kind, o.item_id]))[0];
  return periodEnd(r && at(r.ends_at) > paidAt.getTime() ? new Date(r.ends_at) : paidAt, period);
}

/** In the payment's own transaction: what was paid for a time now runs until then. Its switch stays as its owner set it. */
export async function noteTime(tx: Db, o: { id: string; user_id: string; kind: PayKind; item_id: string; title: string; period: string | null; lang: string | null }, until: Date | null): Promise<void> {
  let item = o.item_id;
  let period = o.period as Period | null;
  let ends = until;
  if (o.kind === 'plan') {
    const p = (await tx.query<{ plan: string; period: PlanPeriod; ends_at: string | Date | null }>('SELECT plan, period, ends_at FROM pay_plans WHERE user_id = $1', [o.user_id]))[0];
    // Another plan or period is another price: what was switched on for the old one ends with it.
    await tx.query("DELETE FROM pay_renewals WHERE user_id = $1 AND kind = 'plan' AND item_id <> $2", [o.user_id, p ? `${p.plan}:${p.period}` : '']);
    if (!p?.ends_at || p.period === 'once') return;
    [item, period, ends] = [`${p.plan}:${p.period}`, p.period, new Date(p.ends_at)];
  }
  if (!period || !ends) return;
  await tx.query(
    `INSERT INTO pay_renewals (user_id, kind, item_id, title, period, ends_at, lang) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, kind, item_id) DO UPDATE SET title = $4, ends_at = $6, price_minor = NULL, charge_minor = NULL, charge_currency = NULL, told_at = NULL, charge_from = NULL, tries = 0, tried_at = NULL, order_id = NULL, problem = NULL`,
    [o.user_id, o.kind, item, o.title, period, ends.toISOString(), o.lang ?? 'en'],
  );
}

export type PriceNow = (r: Renewal, country: string | null) => Promise<{ amountMinor: number; sellerId: string | null; sellerShare: number | null; title: string; details: Record<string, unknown>; option: string | null; taxMinor: number } | null>;
const countryOf = async (db: Db, userId: string) => (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;

/**
 * Switches renewing on with one of their kept ways, or off. On: they have just seen the price and the day, which counts
 * as being told when the day is near. Off works at once, always.
 */
export async function setRenewal(ctx: AppContext, priceNow: PriceNow, userId: string, kind: string, itemId: string, on: { wayId: string; lang?: string } | null): Promise<'ok' | 'gone' | 'way' | 'late'> {
  const now = ctx.now();
  const r = (await ctx.db.query<Renewal>(`SELECT ${RENEWAL} FROM pay_renewals WHERE user_id = $1 AND kind = $2 AND item_id = $3 AND ends_at > $4`, [userId, kind, itemId, now.toISOString()]))[0];
  if (!r) return 'gone';
  if (!on) {
    await ctx.db.query('UPDATE pay_renewals SET is_on = false, way_id = NULL, price_minor = NULL, charge_minor = NULL, charge_currency = NULL, told_at = NULL, charge_from = NULL, tries = 0, tried_at = NULL, problem = NULL WHERE user_id = $1 AND kind = $2 AND item_id = $3', [userId, kind, itemId]);
    return 'ok';
  }
  const w = await wayOf(ctx.db, userId, on.wayId);
  if (!w || isOver(w.expires, now)) return 'way';
  const near = at(r.ends_at) - now.getTime() <= R.tellDaysBefore[r.period] * DAY;
  const country = await countryOf(ctx.db, userId);
  const p = await priceNow(r, country);
  if (!p) return 'gone';
  const m = await localMoney(ctx.db, now, country);
  const first = Math.max(at(r.ends_at) - R.chargeDaysBefore[0]! * DAY, now.getTime());
  await ctx.db.query(
    `UPDATE pay_renewals SET is_on = true, way_id = $4, lang = $5, price_minor = $6, charge_minor = $7, charge_currency = $8, told_at = $9, charge_from = $10, tries = 0, tried_at = NULL, order_id = NULL, problem = NULL
      WHERE user_id = $1 AND kind = $2 AND item_id = $3`,
    [userId, kind, itemId, w.id, on.lang ?? r.lang, ...(near ? [p.amountMinor, inLocal(p.amountMinor, m), m.currency, now.toISOString(), new Date(first).toISOString()] : [null, null, null, null, null])],
  );
  return 'ok';
}

/** After a payment whose buyer asked to keep the way it was made: keeps it, and switches renewing on if they asked that too. */
export async function keepWay(ctx: AppContext, priceNow: PriceNow, orderId: string): Promise<void> {
  const o = (await ctx.db.query<{ id: string; user_id: string; kind: PayKind; item_id: string; ref: string | null; renew: boolean; lang: string | null; status: string; keep_way: string | null; way_id: string | null }>(
    'SELECT o.id, o.user_id, o.kind, o.item_id, coalesce(o.partner_ref, b.partner_ref) AS ref, o.renew, o.lang, o.status, o.keep_way, o.way_id FROM pay_orders o LEFT JOIN pay_bundles b ON b.id = o.bundle_id WHERE o.id = $1', [orderId]))[0];
  if (o?.keep_way !== 'want' || o.status !== 'paid' || !o.ref) return;
  const now = ctx.now();
  // Paid with one they kept already: there is nothing to keep, only renewing to switch on.
  const saved = o.way_id ? null : await ctx.providers.payments.savedFrom(o.ref);
  const partner = o.ref.includes(':') ? o.ref.split(':')[0]! : ctx.providers.payments.name;
  let wayId: string | null = null;
  if (o.way_id) {
    if (!(await ctx.db.query("UPDATE pay_orders SET keep_way = 'done' WHERE id = $1 AND keep_way = 'want' RETURNING id", [o.id])).length) return;
    wayId = o.way_id;
  } else if (saved) {
    // The same card again takes the older one's place, and what renewed with that goes on with this.
    const same = saved.last4 ? (await waysOf(ctx.db, o.user_id)).filter((w) => w.partner === partner && w.brand === saved.brand && w.last4 === saved.last4) : [];
    wayId = newId('payWay', now.getTime());
    const sealed = await seal(ctx.vault, saved.token);
    const kept = await ctx.db.transaction(async (tx) => {
      // One at a time: the payment's own answer and the clock may both be here.
      if (!(await tx.query("UPDATE pay_orders SET keep_way = 'done' WHERE id = $1 AND keep_way = 'want' RETURNING id", [o.id])).length) return false;
      await tx.query('INSERT INTO pay_ways (id, user_id, partner, sealed, brand, last4, expires, added_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [wayId, o.user_id, partner, sealed, saved.brand, saved.last4, saved.expires, now.toISOString()]);
      for (const w of same) await tx.query('UPDATE pay_renewals SET way_id = $2 WHERE way_id = $1', [w.id, wayId]);
      for (const w of same) await tx.query('UPDATE pay_ways SET removed_at = $2 WHERE id = $1', [w.id, now.toISOString()]);
      return true;
    });
    if (!kept) return;
    // Never more than the limit: the oldest that nothing renews with goes.
    const all = await waysOf(ctx.db, o.user_id);
    const used = new Set((await renewalsOf(ctx.db, o.user_id, now)).filter((r) => r.is_on).map((r) => r.way_id));
    for (const w of all.slice(R.waysMax).filter((x) => !used.has(x.id) && x.id !== wayId)) await removeWay(ctx, o.user_id, w.id);
  } else await ctx.db.query("UPDATE pay_orders SET keep_way = 'no' WHERE id = $1", [o.id]);
  if (!o.renew) return;
  const item = o.kind === 'plan' ? (await ctx.db.query<{ item_id: string }>("SELECT item_id FROM pay_renewals WHERE user_id = $1 AND kind = 'plan'", [o.user_id]))[0]?.item_id : o.item_id;
  const done = wayId && item ? await setRenewal(ctx, priceNow, o.user_id, o.kind, item, { wayId, ...(o.lang ? { lang: o.lang } : {}) }) : 'way';
  // Asked for, and it couldn't be done: said at once, so nobody believes it renews.
  if (done !== 'ok') await notify(ctx.db, { userId: o.user_id, kind: 'renew-failed', subject: o.id, now });
}

/** Removes a kept way: what renews with it is switched off at once, and it is forgotten at the partner too. */
export async function removeWay(ctx: AppContext, userId: string, wayId: string): Promise<boolean> {
  const gone = await ctx.db.transaction(async (tx) => {
    const w = await tx.query('UPDATE pay_ways SET removed_at = $3 WHERE id = $1 AND user_id = $2 AND removed_at IS NULL RETURNING id', [wayId, userId, ctx.now().toISOString()]);
    if (w.length) await tx.query('UPDATE pay_renewals SET is_on = false, way_id = NULL, price_minor = NULL, charge_minor = NULL, charge_currency = NULL, told_at = NULL, charge_from = NULL, tries = 0, tried_at = NULL WHERE way_id = $1', [wayId]);
    return w.length > 0;
  });
  if (gone) await forgetRemoved(ctx).catch(() => undefined);
  return gone;
}
/** For Delete account: every kept way of theirs, here and at the partners, and nothing renews any more. */
export async function forgetWays(ctx: AppContext, userId: string): Promise<void> {
  for (const w of await waysOf(ctx.db, userId)) await removeWay(ctx, userId, w.id);
  await ctx.db.query('DELETE FROM pay_renewals WHERE user_id = $1', [userId]);
}
/** Removed ways still known at a partner that didn't answer: asked again by the clock, and only then our key goes. */
async function forgetRemoved(ctx: AppContext): Promise<void> {
  for (const w of await ctx.db.query<Way>('SELECT id, user_id, partner, sealed, brand, last4, expires, added_at FROM pay_ways WHERE removed_at IS NOT NULL AND sealed IS NOT NULL ORDER BY removed_at LIMIT 100')) {
    const token = await unseal(ctx.vault, w.sealed!);
    // The same card kept again shares nothing with its older key, so the older one always goes.
    if (token) await ctx.providers.payments.forgetSaved(w.partner, token);
    await ctx.db.query('UPDATE pay_ways SET sealed = NULL WHERE id = $1', [w.id]);
  }
}

/** What the billing module hands over, so this file never works a price out or settles a payment itself. */
export interface RenewWith {
  priceNow: PriceNow;
  check(orderId: string): Promise<void>;
  moneyOpen(country: string | null): boolean;
  /** Switched off by staff where the person is: nothing is said or charged until it is on again. */
  switchedOff(r: Renewal, country: string | null): Promise<boolean>;
  stopped(userId: string): Promise<boolean>;
}

/** Every hour: tells people about what renews soon, charges what is due, and says when it didn't work. */
export async function sweepRenewals(ctx: AppContext, how: RenewWith): Promise<{ told: number; charged: number; failed: number; problems: number }> {
  const now = ctx.now();
  const iso = now.toISOString();
  const out = { told: 0, charged: 0, failed: 0, problems: 0 };
  const each = async <T>(rows: readonly T[], run: (r: T) => Promise<void>) => {
    for (const r of rows)
      try {
        await run(r);
      } catch {
        out.problems += 1;
        // Paying isn't working: they hear it once, and it is tried again by itself.
        const userId = (r as { user_id?: string }).user_id;
        if (userId) await touched(ctx.db, userId, 'paying', now).catch(() => undefined);
      }
  };
  const key = (r: Renewal) => [r.user_id, r.kind, r.item_id];
  const WHERE = 'user_id = $1 AND kind = $2 AND item_id = $3';

  await each(await ctx.db.query<{ id: string }>("SELECT id FROM pay_orders WHERE keep_way = 'want' AND status = 'paid' ORDER BY paid_at LIMIT 200"), (o) => keepWay(ctx, how.priceNow, o.id));
  await forgetRemoved(ctx).catch(() => void (out.problems += 1));

  // Told: what, how much, when and from which card. One mail and one notice for each renewal.
  await each(await ctx.db.query<Renewal>(`SELECT ${RENEWAL} FROM pay_renewals WHERE told_at IS NULL AND problem IS NULL AND ends_at > $1 AND ends_at <= $2 ORDER BY ends_at LIMIT 500`, [iso, new Date(now.getTime() + Math.max(...Object.values(R.tellDaysBefore)) * DAY).toISOString()]), async (r) => {
    if (at(r.ends_at) - now.getTime() > (r.is_on ? R.tellDaysBefore[r.period] : R.endsDaysBefore) * DAY) return;
    const country = await countryOf(ctx.db, r.user_id);
    if (await how.switchedOff(r, country)) return;
    const p = await how.priceNow(r, country);
    const m = await localMoney(ctx.db, now, country);
    if (!p) {
      const done = await ctx.db.query(`UPDATE pay_renewals SET is_on = false, way_id = NULL, problem = 'gone', told_at = $4 WHERE ${WHERE} AND told_at IS NULL RETURNING user_id`, [...key(r), iso]);
      if (done.length && r.is_on) await say(ctx, r, 'renew-failed', 'gone');
      return;
    }
    const from = new Date(Math.max(at(r.ends_at) - R.chargeDaysBefore[0]! * DAY, now.getTime() + R.atLeastDaysAfterTelling * DAY)).toISOString();
    const done = await ctx.db.query<Renewal>(`UPDATE pay_renewals SET told_at = $4, charge_from = $5, price_minor = $6, charge_minor = $7, charge_currency = $8 WHERE ${WHERE} AND told_at IS NULL RETURNING ${RENEWAL}`, [...key(r), iso, from, p.amountMinor, inLocal(p.amountMinor, m), m.currency]);
    if (!done[0]) return;
    out.told += 1;
    // Not switched on: a plan or an app simply ends, and is said once, without asking for anything.
    await say(ctx, done[0], done[0].is_on ? 'renews-soon' : 'ends-soon');
  });

  // Charged: once the day is there, and a second time a day or more later when the first didn't work.
  await each(await ctx.db.query<Renewal>(`SELECT ${RENEWAL} FROM pay_renewals WHERE is_on AND problem IS NULL AND told_at IS NOT NULL AND charge_from <= $1 AND ends_at > $1 AND tries < $2 ORDER BY ends_at LIMIT 500`, [iso, R.chargeDaysBefore.length]), async (r) => {
    if (r.tries > 0) {
      const last = r.order_id ? (await ctx.db.query<{ status: string }>('SELECT status FROM pay_orders WHERE id = $1', [r.order_id]))[0]?.status : 'failed';
      if (last !== 'failed' && last !== 'expired') return;
      if (now.getTime() - at(r.tried_at!) < DAY || at(r.ends_at) - now.getTime() > R.chargeDaysBefore[r.tries]! * DAY) return;
    }
    const country = await countryOf(ctx.db, r.user_id);
    // Not now, but maybe by the next hour: just recovered, stopped by YuhShi, or payments closed here.
    if (!how.moneyOpen(country) || (await restrictedNow(ctx.db, now, r.user_id)) || (await how.stopped(r.user_id)) || (await how.switchedOff(r, country))) return;
    const p = await how.priceNow(r, country);
    if (!p || !r.way_id) {
      await ctx.db.query(`UPDATE pay_renewals SET is_on = false, problem = 'gone' WHERE ${WHERE}`, key(r));
      return void (await say(ctx, r, 'renew-failed', 'gone'));
    }
    // Never more than they were told.
    const told = r.price_minor!;
    const amount = Math.min(p.amountMinor, told);
    const charge = amount === told ? Number(r.charge_minor) : Math.min(Number(r.charge_minor), inLocal(amount, await localMoney(ctx.db, now, country)));
    const orderId = newId('order', now.getTime());
    const mine = await ctx.db.transaction(async (tx) => {
      const go = await tx.query(`UPDATE pay_renewals SET tries = tries + 1, tried_at = $4 WHERE ${WHERE} AND is_on AND tries = $5 RETURNING user_id`, [...key(r), iso, r.tries]);
      if (!go.length) return false;
      await tx.query(
        `INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, country, seller_id, seller_minor, details, status, environment, partner, client_key, created_at, option, tax_minor, charge_minor, charge_currency, period, lang, by_itself, way_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'USD', $7, $8, $9, $10::jsonb, 'waiting', $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, true, $21)`,
        [orderId, r.user_id, r.kind, r.item_id, p.title, amount, country, p.sellerId, p.sellerShare === null ? 0 : sellerPart(amount, p.sellerShare), JSON.stringify({ ...p.details, ...(r.kind === 'plan' ? { price: amount } : {}) }), ctx.environment, ctx.providers.payments.name, `renew:${orderId}`, iso, p.option, p.taxMinor, charge, r.charge_currency, r.period, r.lang, r.way_id],
      );
      await tx.query(`UPDATE pay_renewals SET order_id = $4 WHERE ${WHERE}`, [...key(r), orderId]);
      return true;
    });
    if (mine) await chargeOrder(ctx, how, orderId);
  });

  // Asked, and no answer came: asked again with the same key, which never charges twice. After a day a person looks.
  await each(await ctx.db.query<{ id: string; user_id: string; created_at: string | Date }>("SELECT id, user_id, created_at FROM pay_orders WHERE by_itself AND status = 'waiting' AND partner_ref IS NULL AND created_at < $1", [iso]), async (o) => {
    if (now.getTime() - at(o.created_at) > 23 * HOUR) await ctx.db.query("UPDATE pay_orders SET status = 'needs-attention' WHERE id = $1 AND status = 'waiting' AND partner_ref IS NULL", [o.id]);
    else await chargeOrder(ctx, how, o.id);
  });

  // The last try didn't work, however the partner said so and whenever: told once, and it ends on its day.
  await each(await ctx.db.query<Renewal>(`SELECT ${RENEWAL.split(', ').map((c) => `r.${c}`).join(', ')} FROM pay_renewals r LEFT JOIN pay_orders o ON o.id = r.order_id
      WHERE r.is_on AND r.problem IS NULL AND (o.id IS NULL OR o.status IN ('failed', 'expired')) AND (r.ends_at <= $2 OR (r.tries > 0 AND (r.tries >= $1 OR r.tried_at + interval '1 day' >= r.ends_at)))`, [R.chargeDaysBefore.length, iso]), async (r) => {
    const done = await ctx.db.query(`UPDATE pay_renewals SET is_on = false, problem = 'declined' WHERE ${WHERE} AND problem IS NULL RETURNING user_id`, key(r));
    if (!done.length) return;
    out.failed += 1;
    await say(ctx, r, 'renew-failed', 'declined');
  });
  // Renewed: said once, with the receipt.
  await each(await ctx.db.query<{ id: string; user_id: string }>("UPDATE pay_orders SET said_at = $1 WHERE by_itself AND said_at IS NULL AND status = 'paid' RETURNING id, user_id", [iso]), async (o) => {
    out.charged += 1;
    await notify(ctx.db, { userId: o.user_id, kind: 'renewed', subject: o.id, now });
  });
  await ctx.db.query("DELETE FROM pay_renewals r WHERE r.ends_at < $1 AND NOT EXISTS (SELECT 1 FROM pay_orders o WHERE o.id = r.order_id AND o.status = 'waiting')", [new Date(now.getTime() - DAY).toISOString()]);
  return out;
}

async function chargeOrder(ctx: AppContext, how: Pick<RenewWith, 'check'>, orderId: string): Promise<void> {
  const o = (await ctx.db.query<{ id: string; user_id: string; title: string; country: string | null; way_id: string | null; amount_minor: number; currency: string; charge_minor: number | string | null; charge_currency: string | null }>('SELECT id, user_id, title, country, way_id, amount_minor, currency, charge_minor, charge_currency FROM pay_orders WHERE id = $1', [orderId]))[0]!;
  const i = await chargeWay(ctx, { id: o.id, userId: o.user_id, wayId: o.way_id ?? '', amount: chargeOf(o), title: o.title, country: o.country ?? '' });
  if (i.status === 'failed') return void (await ctx.db.query("UPDATE pay_orders SET status = 'failed', partner_ref = $2 WHERE id = $1 AND status = 'waiting'", [o.id, i.ref || null]));
  await ctx.db.query('UPDATE pay_orders SET partner_ref = $2 WHERE id = $1', [o.id, i.ref]);
  // Charged: only the partner's own answer to a second question makes it paid.
  await how.check(o.id);
}

async function say(ctx: AppContext, r: Renewal, what: 'renews-soon' | 'ends-soon' | 'renew-failed', why?: 'gone' | 'declined'): Promise<void> {
  const w = r.way_id ? await wayOf(ctx.db, r.user_id, r.way_id) : null;
  await notify(ctx.db, { userId: r.user_id, kind: what, subject: `${r.kind}:${r.item_id}`, now: ctx.now() });
  await sendRenewalMail(ctx, r, what, { why: why ?? null, way: w, amount: r.charge_minor != null && r.charge_currency ? money(Number(r.charge_minor), r.charge_currency) : null });
}
