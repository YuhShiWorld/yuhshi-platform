import type { FastifyInstance, FastifyReply } from 'fastify';
import { accountName, money, newId, type ErrorCode } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestPaymentsProvider, type PaymentIntent } from '@yuhshi/providers';
import { countryPack } from '@yuhshi/registers';
import { billing as B, isCartKind, isPayKind, sellerPart, type CartKind, type PayKind } from '@yuhshi/registers/billing';
import { appOrigin, requireSession, requireUser } from '../auth';
import { endPlans, NeedsAPerson } from '../billing-plans';
import { CantGive, entitlements, paidHandlers, post, priceSource, type PaidOrder, type Priced } from '../entitlements';
import { contactsMissing, requireBothContacts, requireConfirmed, requireNotRestricted } from '../sign-in';
import { fail, type AppContext } from '../server';
import { DOLLARS, dollarsOnly, inLocal, localMoney, type LocalMoney } from '../rates';
import { claimsStop } from '../bank-claims';
import { chargeOf, giveBack } from '../refunds';
import { sharedReceipts } from './receipt-links';
import { chargeWay, isOver, keepWay, noteTime, renewalsOf, sweepRenewals, untilOf, waysOf, type PriceNow, type RenewWith, type Renewal } from '../renewals';
import { sendReceipts } from '../pay-mail';
import { closedWords, featureOn, offFor } from '../switches';
import { featureOfSale } from '@yuhshi/registers/switches';
import { people } from './posts';
import { activeLimit, blockedEitherWay } from './safety';

/**
 * The one checkout (registers/billing.v1.json): what something costs this person, starting an order, and finding out
 * from the payment partner whether it was paid. YuhShi never sees a card or bank detail: paying happens on the
 * partner's own page. Nothing the app sends is ever taken as a price or as proof of payment.
 */
const HOUR = 3_600_000;
const UNPAID: readonly string[] = ['waiting', 'expired', 'failed'];
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

type OrderRow = {
  id: string; user_id: string; kind: PayKind; item_id: string; title: string; amount_minor: number; currency: string; country: string | null;
  seller_id: string | null; seller_minor: number; details: Record<string, unknown> | string; status: string; environment: string;
  partner: string | null; partner_ref: string | null; next_url: string | null; created_at: string | Date; paid_at: string | Date | null; qty: number; bundle_id: string | null; note: string | null; note_why: string | null; option: string | null; tax_minor: number;
  charge_minor: number | string | null; charge_currency: string | null; period: string | null; lang: string | null; by_itself: boolean; back_minor: number | string | null; bank_asked_at: string | Date | null;
};
type BundleRow = Pick<OrderRow, 'id' | 'user_id' | 'amount_minor' | 'currency' | 'status' | 'environment' | 'partner' | 'partner_ref' | 'next_url' | 'created_at' | 'paid_at' | 'charge_minor' | 'charge_currency'> & { charged_minor: number | null; took_minor: number | string | null };
const COLUMNS = 'id, user_id, kind, item_id, title, amount_minor, currency, country, seller_id, seller_minor, details, status, environment, partner, partner_ref, next_url, created_at, paid_at, qty, bundle_id, note, note_why, option, tax_minor, charge_minor, charge_currency, period, lang, by_itself, back_minor, bank_asked_at';
const BUNDLE = 'id, user_id, amount_minor, charged_minor, currency, status, environment, partner, partner_ref, next_url, created_at, paid_at, charge_minor, charge_currency, took_minor';
/** Things people sell each other: bought once each, after the age check. */
const FROM_MEMBERS: readonly PayKind[] = ['listing', 'course', 'ticket', 'app', 'work', 'campaign'];

/** Whether payments are taken here: in test mode always (no money moves), live only where the country is open to money. */
export function moneyOpen(ctx: Pick<AppContext, 'environment'>, country: string | null): boolean {
  if (ctx.environment === 'test') return true;
  if (!country) return false;
  const pack = countryPack(country);
  return pack.status === 'open' && pack.moneyAllowed === true;
}

const view = (o: OrderRow) => ({
  orderId: o.id,
  kind: o.kind,
  id: o.item_id,
  qty: o.qty,
  title: o.title,
  // What was really charged, in the currency it was charged in.
  amountMinor: chargeOf(o).minor,
  currency: chargeOf(o).currency,
  status: o.status,
  next: o.status === 'waiting' ? o.next_url : null,
  // Why it was given back, when it was.
  ...(o.note ? { note: o.note, ...(o.note_why ? { why: o.note_why } : {}) } : {}),
  // The buyer's own bank is deciding about it.
  ...(o.bank_asked_at ? { bankLooks: true } : {}),
  test: o.environment === 'test',
  at: iso(o.created_at),
  paidAt: iso(o.paid_at),
});

/** Someone's receipts, newest first: one for each payment, with every thing in it, who sold it, its price and the tax in it. */
export async function receiptsOf(ctx: AppContext, userId: string) {
  const rows = await ctx.db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE user_id = $1 AND (status IN ('paid', 'needs-attention', 'refunding', 'refunded') OR (status = 'released' AND bundle_id IS NOT NULL)) ORDER BY coalesce(paid_at, created_at) DESC, id DESC LIMIT 200`, [userId]);
  const sellers = await people(ctx.db, [...new Set(rows.flatMap((o) => (o.seller_id ? [o.seller_id] : [])))], ctx.now());
  const receipts = new Map<string, { id: string; at: string | null; currency: string; test: boolean; amountMinor: number; backMinor: number; items: Array<ReturnType<typeof view> & { option: string | null; taxMinor: number; seller: { username: string | null; displayName: string | null } | null }> }>();
  for (const o of rows) {
    const id = o.bundle_id ?? o.id;
    const r = receipts.get(id) ?? { id, at: iso(o.paid_at ?? o.created_at), currency: chargeOf(o).currency, test: o.environment === 'test', amountMinor: 0, backMinor: 0, items: [] };
    receipts.set(id, r);
    if (o.status !== 'released') r.amountMinor += chargeOf(o).minor;
    if (o.status === 'refunded' || o.status === 'refunding') r.backMinor += o.back_minor == null ? chargeOf(o).minor : Number(o.back_minor);
    const s = o.seller_id ? sellers.get(o.seller_id) : null;
    r.items.push({ ...view(o), option: o.option, taxMinor: o.amount_minor ? Math.round((o.tax_minor * chargeOf(o).minor) / o.amount_minor) : 0, seller: s ? { username: s.username, displayName: s.displayName } : null });
  }
  // A payment where nothing could be given was never charged: it has no receipt.
  return [...receipts.values()].filter((r) => r.items.some((i) => i.status !== 'released'));
}

/** Why something can't be bought by this person now. The app has its own words for each; `refused` brings its own. */
export type NotFor = 'notYet' | 'owned' | 'yours' | 'blocked' | 'renews' | 'tooMany' | 'refused' | 'gone' | 'soldOut' | 'country' | 'cancelled';
export type Quote = { ok: true; priced: Priced; unitMinor: number; amountMinor: number; sellerMinor: number; maxQty: number } | { ok: false; why: NotFor; code: ErrorCode; message: string };

/** What `qty` of a thing costs this person now, or why they can't buy it. The only place a price is ever worked out. */
export async function quote(ctx: AppContext, kind: PayKind, id: string, buyerId: string, opts: { qty?: number; cart?: boolean; renewing?: boolean } = {}): Promise<Quote> {
  const no = (why: NotFor, code: ErrorCode, message: string): Quote => ({ ok: false, why, code, message });
  const source = priceSource(kind);
  if (!source) return no('notYet', 'notOpenYet', 'This can’t be bought yet.');
  const owned = FROM_MEMBERS.includes(kind) && (await entitlements(ctx).owns(buyerId, kind, id));
  // What is paid for a time can be paid again when it ends soon (by hand, or by itself): the new time comes after it.
  const again = owned && (opts.renewing || (await endsSoon(ctx, buyerId, kind, id)));
  if (owned && !again) return no('owned', 'conflict', 'You already have this.');
  // Switched off where the buyer is: nothing new is sold, and nothing renews.
  const service = featureOfSale(kind, id);
  if (service && (await offFor(ctx, [service], (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [buyerId]))[0]?.country ?? null)).length) return no('country', 'notOpenYet', closedWords(service.name));
  const p = await source(ctx, id, buyerId);
  if ('refuse' in p) return no(p.why ?? 'refused', p.code ?? 'forbidden', p.refuse);
  if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor < 0) throw new Error(`${kind} ${id}: the price must be whole cents`);
  if (p.sellerId === buyerId) return no('yours', 'forbidden', 'This is yours, so there’s nothing to buy.');
  if ((p.sellerId === undefined) !== (p.sellerShare === undefined)) throw new Error(`${kind} ${id}: a seller and their share go together`);
  // A seller YuhShi has stopped sells nothing; nobody is told why.
  const stopped = p.sellerId ? await activeLimit(ctx.db, p.sellerId, ctx.now(), 'selling') : null;
  if (stopped && (stopped.outcome !== 'limit' || stopped.limits !== null)) return no('gone', 'notFound', 'No longer available.');
  // The same words whoever blocked: nobody learns from a price that they were blocked.
  if (p.sellerId && (await blockedEitherWay(ctx.db, buyerId, p.sellerId))) return no('blocked', 'forbidden', 'This can’t be bought from this seller.');
  if (opts.cart && p.renews) return no('renews', 'forbidden', 'This renews, so it’s bought on its own.');
  const maxQty = p.maxQty ?? 1;
  const qty = opts.qty ?? 1;
  if (qty > maxQty) return no('tooMany', 'conflict', maxQty === 1 ? 'You can buy this once.' : `You can buy up to ${maxQty} of these.`);
  const amountMinor = p.amountMinor * qty;
  return { ok: true, priced: p, unitMinor: p.amountMinor, amountMinor, sellerMinor: p.sellerShare === undefined ? 0 : p.sellerGets !== undefined ? p.sellerGets * qty : sellerPart(amountMinor, p.sellerShare), maxQty };
}

async function endsSoon(ctx: AppContext, userId: string, kind: string, id: string): Promise<boolean> {
  const r = (await renewalsOf(ctx.db, userId, ctx.now())).find((x) => x.kind === kind && x.item_id === id);
  return !!r && new Date(r.ends_at).getTime() - ctx.now().getTime() <= B.renewals.tellDaysBefore[r.period] * 24 * HOUR;
}
/** What renewing something costs its owner now, or null when it can't be renewed any more. */
export const renewalPrice = (ctx: AppContext): PriceNow => async (r: Renewal) => {
  const q = await quote(ctx, r.kind, r.item_id, r.user_id, { renewing: true });
  if (!q.ok || q.amountMinor <= 0 || (r.kind === 'plan' && q.priced.details?.extend !== true)) return null;
  const p = q.priced;
  return { amountMinor: q.amountMinor, sellerId: p.sellerId ?? null, sellerShare: p.sellerShare ?? null, title: p.title, details: p.details ?? {}, option: p.option ?? null, taxMinor: p.taxMinor ?? 0 };
};
const renewWith = (ctx: AppContext): RenewWith => ({
  priceNow: renewalPrice(ctx),
  check: async (id) => checkOrder(ctx, (await ctx.db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE id = $1`, [id]))[0]!),
  moneyOpen: (country) => moneyOpen(ctx, country),
  switchedOff: async (r, country) => (await offFor(ctx, [featureOfSale(r.kind, r.item_id)].filter((f) => f !== null), country)).length > 0,
  stopped: async (userId) => {
    const s = await activeLimit(ctx.db, userId, ctx.now());
    return (!!s && s.outcome !== 'limit') || !!(await claimsStop(ctx.db, userId, ctx.now()));
  },
});
export const sweepRenewing = (ctx: AppContext) => sweepRenewals(ctx, renewWith(ctx));
export const sweepReceipts = (ctx: AppContext) => sendReceipts(ctx);

/** What is still needed from this person before they can pay for these kinds of things. */
export async function missingFor(db: Db, userId: string, kinds: readonly PayKind[]): Promise<Array<'age' | 'email' | 'phone'>> {
  const age = kinds.some((k) => k === 'gift' || FROM_MEMBERS.includes(k)) && !(await db.query<{ at: unknown }>('SELECT age_checked_at AS at FROM users WHERE id = $1', [userId]))[0]?.at;
  return [...(age ? (['age'] as const) : []), ...(await contactsMissing(db, userId))];
}

/** The price in US dollars beside a price in another currency, so nobody wonders where it comes from; or that it is in dollars because their own money has no fresh rate. */
export const inDollars = (m: LocalMoney, cents: number, country: string | null = null) => (cents === 0 ? {} : m.currency !== DOLLARS.currency ? { usdMinor: cents } : dollarsOnly(country, m) ? { dollarsOnly: true } : {});

/** How long one payment lasts, for what can renew by itself; null for what is bought once. */
const renewsEach = (p: Priced, kind: PayKind): 'monthly' | 'yearly' | null => {
  const each = kind === 'plan' ? p.details?.period : p.renews ? (p.period ?? 'monthly') : null;
  return each === 'monthly' || each === 'yearly' ? each : null;
};

const moneyAt = (currency: string) => (account: string, minor: number) => ({ account, amount: money(minor, currency) });

/**
 * Marks an order paid, writes the money, gives the thing and tells whoever sells it: all together, once. `held`: the
 * partner only holds the money so far, so what can't be given is let go and never charged, instead of given back.
 */
async function settle(ctx: AppContext, orderId: string, held = false): Promise<void> {
  const now = ctx.now();
  try {
    await ctx.db.transaction(async (tx) => {
      const o = (await tx.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE id = $1 FOR UPDATE`, [orderId]))[0]!;
      if (!UNPAID.includes(o.status)) return;
      // One person's payments are settled one after the other, so two plans can't cross.
      await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [o.user_id]);
      // Bought twice at the same moment (from a second phone): the second payment is given back.
      if (!o.period && FROM_MEMBERS.includes(o.kind) && (await entitlements(ctx, tx).owns(o.user_id, o.kind, o.item_id))) throw new CantGive('You already have this.', 'owned');
      await tx.query("UPDATE pay_orders SET status = 'paid', paid_at = $2 WHERE id = $1", [o.id, now.toISOString()]);
      if (o.amount_minor > 0) {
        const at = moneyAt(o.currency);
        const fee = o.amount_minor - o.seller_minor;
        await post(tx, `${o.id}:paid`, o.id, [
          at(accountName('provider', o.seller_id ? 'holding' : 'receivable'), o.amount_minor),
          ...(o.seller_id && o.seller_minor > 0 ? [at(accountName('user', 'held', o.seller_id), -o.seller_minor)] : []),
          ...(fee > 0 ? [at(accountName('yuhshi', o.seller_id ? 'fees' : `sales-${o.kind}`), -fee)] : []),
        ], now);
      }
      const until = o.kind !== 'plan' && (o.period === 'monthly' || o.period === 'yearly') ? await untilOf(tx, o, o.period, now) : null;
      await tx.query('INSERT INTO pay_owned (order_id, user_id, kind, item_id, at, until) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (order_id) DO NOTHING', [o.id, o.user_id, o.kind, o.item_id, now.toISOString(), until?.toISOString() ?? null]);
      const order: PaidOrder = {
        orderId: o.id, userId: o.user_id, kind: o.kind, id: o.item_id, qty: o.qty, amountMinor: o.amount_minor, currency: o.currency, sellerId: o.seller_id, sellerMinor: o.seller_minor,
        details: typeof o.details === 'string' ? (JSON.parse(o.details) as Record<string, unknown>) : o.details, paidAt: now,
        ...(until ? { until } : {}),
      };
      for (const handler of paidHandlers(o.kind)) await handler({ ctx, tx, order });
      await noteTime(tx, o, until);
      // Bought is out of YuhCart, however it was bought.
      await tx.query("UPDATE pay_cart_items SET state = 'gone', changed_at = $4 WHERE user_id = $1 AND kind = $2 AND item_id = $3", [o.user_id, o.kind, o.item_id, now.toISOString()]);
    });
  } catch (err) {
    if (err instanceof CantGive && held) return letGo(ctx, orderId, err);
    if (err instanceof CantGive) {
      await ctx.db.transaction(async (tx) => {
        const o = (await tx.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE id = $1 FOR UPDATE`, [orderId]))[0]!;
        if (!UNPAID.includes(o.status)) return;
        await tx.query("UPDATE pay_orders SET status = 'refunding', paid_at = $2, note = $3, note_why = $4 WHERE id = $1", [o.id, now.toISOString(), err.message, err.why]);
        const at = moneyAt(o.currency);
        if (o.amount_minor > 0) await post(tx, `${o.id}:paid`, o.id, [at(accountName('provider', 'holding'), o.amount_minor), at(accountName('yuhshi', 'to-give-back'), -o.amount_minor)], now);
      });
      return giveBack(ctx, orderId);
    }
    // Paid, but it can't be given as it stands: a person looks at it. Any other fault is tried again by the clock.
    if (!(err instanceof NeedsAPerson)) throw err;
    await ctx.db.query("UPDATE pay_orders SET status = 'needs-attention', paid_at = $2 WHERE id = $1 AND status IN ('waiting', 'expired', 'failed')", [orderId, now.toISOString()]);
  }
}

/** One thing of a held payment that can't be given: never charged. */
async function letGo(ctx: AppContext, orderId: string, c: CantGive): Promise<void> {
  await ctx.db.query("UPDATE pay_orders SET status = 'released', note = $2, note_why = $3 WHERE id = $1 AND status IN ('waiting', 'expired', 'failed')", [orderId, c.message, c.why]);
}

type Asked = Pick<OrderRow, 'id' | 'status' | 'partner_ref' | 'amount_minor' | 'currency' | 'charge_minor' | 'charge_currency' | 'created_at'>;
/** Asks the partner how a payment stands. Only the partner's answer ever makes anything paid. */
async function standing(ctx: AppContext, o: Asked): Promise<'paid' | 'held' | 'attention' | 'failed' | 'expired' | null> {
  if (!o.partner_ref || !UNPAID.includes(o.status)) return null;
  const p: PaymentIntent = await ctx.providers.payments.getIntent(o.partner_ref);
  if (p.status === 'succeeded' || p.status === 'authorised') return p.amount.minor !== chargeOf(o).minor || p.amount.currency !== chargeOf(o).currency ? 'attention' : p.status === 'succeeded' ? 'paid' : 'held';
  if (o.status !== 'waiting') return null;
  if (p.status === 'failed') return 'failed';
  return p.status === 'requires-action' && ctx.now().getTime() - new Date(o.created_at).getTime() > B.orders.waitsHours * HOUR ? 'expired' : null;
}

/** Acts on how one order's payment stands. */
export async function checkOrder(ctx: AppContext, o: Asked): Promise<void> {
  if (o.status === 'refunding') return giveBack(ctx, o.id);
  const s = await standing(ctx, o);
  if (s === 'paid') {
    await settle(ctx, o.id);
    // Kept only after everything is given; when the partner is slow with it, the clock does it.
    return keepWay(ctx, renewalPrice(ctx), o.id).catch(() => undefined);
  }
  // Single orders are never only held.
  if (s === 'attention' || s === 'held') await ctx.db.query("UPDATE pay_orders SET status = 'needs-attention', paid_at = $2 WHERE id = $1 AND status IN ('waiting', 'expired', 'failed')", [o.id, ctx.now().toISOString()]);
  else if (s) await ctx.db.query("UPDATE pay_orders SET status = $2 WHERE id = $1 AND status = 'waiting'", [o.id, s]);
}

/** The same for a payment of several orders. Each order is given on its own: one that fails never holds up the others. */
export async function checkBundle(ctx: AppContext, b: Asked): Promise<void> {
  const s = b.status === 'paid' ? 'paid' : b.status === 'held' ? 'held' : await standing(ctx, b);
  if (s === 'held') return takeWhatIsGiven(ctx, b);
  if (s === 'paid') {
    await ctx.db.query("UPDATE pay_bundles SET status = 'paid', paid_at = coalesce(paid_at, $2), charged_minor = coalesce(charged_minor, amount_minor), took_minor = coalesce(took_minor, charge_minor, amount_minor) WHERE id = $1", [b.id, ctx.now().toISOString()]);
    const orders = await ctx.db.query<{ id: string; status: string }>("SELECT id, status FROM pay_orders WHERE bundle_id = $1 AND status IN ('waiting', 'expired', 'failed', 'refunding') ORDER BY id", [b.id]);
    let problem: unknown = null;
    for (const o of orders)
      try {
        await (o.status === 'refunding' ? giveBack(ctx, o.id) : settle(ctx, o.id));
      } catch (err) {
        problem = err;
      }
    if (problem) throw problem;
  } else if (s)
    await ctx.db.transaction(async (tx) => {
      const status = s === 'attention' ? 'needs-attention' : s;
      const from = s === 'attention' ? UNPAID : ['waiting'];
      const at = s === 'attention' ? ctx.now().toISOString() : null;
      const moved = await tx.query('UPDATE pay_bundles SET status = $2, paid_at = $3 WHERE id = $1 AND status = ANY($4) RETURNING id', [b.id, status, at, from]);
      if (moved.length) await tx.query('UPDATE pay_orders SET status = $2, paid_at = $3 WHERE bundle_id = $1 AND status = ANY($4)', [b.id, status, at, from]);
    });
}

/**
 * A held payment: gives each thing on its own, then takes exactly what was given, once, and lets the rest go. A thing
 * that keeps failing is let go after `holdHours`, long before the partner's hold runs out, so it never blocks the others.
 */
async function takeWhatIsGiven(ctx: AppContext, b: Asked): Promise<void> {
  const now = ctx.now();
  await ctx.db.query("UPDATE pay_bundles SET status = 'held', paid_at = coalesce(paid_at, $2) WHERE id = $1 AND status IN ('waiting', 'expired', 'failed')", [b.id, now.toISOString()]);
  const since = (await ctx.db.query<{ paid_at: string | Date }>('SELECT paid_at FROM pay_bundles WHERE id = $1', [b.id]))[0]!.paid_at;
  const waited = now.getTime() - new Date(since).getTime() > B.cart.holdHours * HOUR;
  let problem: unknown = null;
  for (const o of await ctx.db.query<{ id: string }>("SELECT id FROM pay_orders WHERE bundle_id = $1 AND status IN ('waiting', 'expired', 'failed') ORDER BY id", [b.id]))
    try {
      await settle(ctx, o.id, true);
    } catch (err) {
      if (waited) await letGo(ctx, o.id, new CantGive('This couldn’t be given to you.', 'notGiven'));
      else problem = err;
    }
  if (problem) throw problem;
  const sum = (await ctx.db.query<{ n: string | number; c: string | number }>("SELECT coalesce(sum(amount_minor), 0) AS n, coalesce(sum(coalesce(charge_minor, amount_minor)), 0) AS c FROM pay_orders WHERE bundle_id = $1 AND status IN ('paid', 'needs-attention')", [b.id]))[0]!;
  const [given, takes] = [Number(sum.n), Number(sum.c)];
  const r = await ctx.providers.payments.take({ idempotencyKey: `${b.id}:take`, ref: b.partner_ref!, amount: money(takes, chargeOf(b).currency) });
  if (r.status === 'pending') throw new Error(`${b.id}: the partner has not taken the money yet`);
  // Given, but the partner couldn't take the money after all: a person looks, and the buyer isn't bothered twice.
  await ctx.db.query("UPDATE pay_bundles SET status = $2, charged_minor = $3, took_minor = $4 WHERE id = $1 AND status = 'held'", [b.id, r.status === 'failed' ? 'needs-attention' : given ? 'paid' : 'released', ...(r.status === 'failed' ? [null, null] : [given, takes])]);
}

/** Payments still under way, asked about by the clock, so closing the app never loses one. */
export async function sweepOrders(ctx: AppContext): Promise<{ checked: number; problems: number }> {
  const orders = await ctx.db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE bundle_id IS NULL AND ((status = 'waiting' AND partner_ref IS NOT NULL) OR status = 'refunding') ORDER BY created_at LIMIT 200`);
  const bundles = await ctx.db.query<BundleRow>(
    `SELECT ${BUNDLE} FROM pay_bundles b WHERE (status = 'waiting' AND partner_ref IS NOT NULL) OR status = 'held'
       OR (status = 'paid' AND EXISTS (SELECT 1 FROM pay_orders o WHERE o.bundle_id = b.id AND o.status IN ('waiting', 'expired', 'failed', 'refunding'))) ORDER BY created_at LIMIT 200`,
  );
  let problems = 0;
  for (const ask of [...orders.map((o) => () => checkOrder(ctx, o)), ...bundles.map((b) => () => checkBundle(ctx, b))])
    try {
      await ask();
    } catch {
      // The partner didn't answer, or giving it failed: this one waits for the next round, the others go on.
      problems += 1;
    }
  return { checked: orders.length + bundles.length, problems };
}
/** The things named in a request, or null when something in it can't be right: 1 to `cart.max`, each once. */
export function cartItems(raw: unknown): Array<{ kind: CartKind; id: string; qty: number }> | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > B.cart.max) return null;
  const seen = new Set<string>();
  const out: Array<{ kind: CartKind; id: string; qty: number }> = [];
  for (const x of raw as Array<{ kind?: unknown; id?: unknown; qty?: unknown } | null>) {
    const qty = x?.qty ?? 1;
    if (!x || !isCartKind(x.kind) || typeof x.id !== 'string' || !x.id || x.id.length > 200 || typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 100 || seen.has(`${x.kind}|${x.id}`)) return null;
    seen.add(`${x.kind}|${x.id}`);
    out.push({ kind: x.kind, id: x.id, qty });
  }
  return out;
}
export const sweepPlans = (ctx: AppContext) => endPlans(ctx.db, ctx.now());

export function billingModule(ctx: AppContext) {
  const doors = entitlements(ctx);
  const mine = async (db: Db, userId: string, orderId: string) => (await db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE id = $1 AND user_id = $2`, [orderId, userId]))[0] ?? null;
  const bundleOf = async (userId: string, id: string) => (await ctx.db.query<BundleRow>(`SELECT ${BUNDLE} FROM pay_bundles WHERE id = $1 AND user_id = $2`, [id, userId]))[0] ?? null;
  /** A payment of several things, each with how it went. */
  const bundleView = async (b: BundleRow) => {
    const orders = await ctx.db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE bundle_id = $1 ORDER BY id`, [b.id]);
    // The partner has confirmed it, but not every order is given yet: still on its way for the person.
    const status = b.status === 'held' ? 'waiting' : b.status === 'paid' && orders.some((o) => UNPAID.includes(o.status)) ? 'waiting' : b.status;
    return { orderId: b.id, title: null, amountMinor: b.took_minor != null ? Number(b.took_minor) : b.charged_minor ?? chargeOf(b).minor, currency: chargeOf(b).currency, status, next: b.status === 'waiting' ? b.next_url : null, taking: b.status === 'held', test: b.environment === 'test', at: iso(b.created_at), paidAt: iso(b.paid_at), items: orders.map(view) };
  };
  /** Everything a payment needs before it starts: the country, the person, the age check and both contacts. */
  const mayPay = async (userId: string, country: string | null, kinds: readonly PayKind[], reply: FastifyReply): Promise<boolean> => {
    if (!moneyOpen(ctx, country)) return void (await fail(reply, 'notOpenYet', 'Payments aren’t open in your country yet. Nothing was charged.')), false;
    if (!(await requireNotRestricted(ctx.db, ctx.now(), userId, reply))) return false;
    const bank = await claimsStop(ctx.db, userId, ctx.now());
    if (bank) return void (await fail(reply, 'conflict', bank === 'open' ? 'Your bank is looking at a payment you asked back, so paying is paused until it has decided.' : 'Your bank gave you money back for several payments, so paying is off for your account. YuhSupport can look at it with you.')), false;
    if ((await missingFor(ctx.db, userId, kinds)).includes('age')) return void (await fail(reply, 'ageCheckNeeded', 'Check your age first. Buying from other people is for adults.')), false;
    return requireBothContacts(ctx.db, userId, reply);
  };
  /** Payments started in the last hour: a payment of several things is one. */
  const tooMany = async (userId: string): Promise<boolean> => {
    const since = new Date(ctx.now().getTime() - HOUR).toISOString();
    const n = (await ctx.db.query<{ n: number | string }>('SELECT (SELECT count(*) FROM pay_orders WHERE user_id = $1 AND created_at > $2 AND bundle_id IS NULL) + (SELECT count(*) FROM pay_bundles WHERE user_id = $1 AND created_at > $2) AS n', [userId, since]))[0]!.n;
    return Number(n) >= B.orders.startsPerHour;
  };
  /** Many failed payments in a short time: a stolen card being tried, or a person who needs help. */
  const paused = async (userId: string): Promise<boolean> => {
    const since = new Date(ctx.now().getTime() - HOUR).toISOString();
    const n = (await ctx.db.query<{ n: number | string }>("SELECT (SELECT count(*) FROM pay_orders WHERE user_id = $1 AND created_at > $2 AND status = 'failed' AND bundle_id IS NULL) + (SELECT count(*) FROM pay_bundles WHERE user_id = $1 AND created_at > $2 AND status = 'failed') AS n", [userId, since]))[0]!.n;
    return Number(n) >= B.orders.failedPerHour;
  };
  const PAUSED = 'Several payments didn’t go through, so paying is paused for an hour. Try again later, or ask for help.';
  const SMALL = 'This is too small to pay for on its own. Put it in YuhCart and pay for it together with something else.';
  const tooSmall = (kinds: readonly PayKind[], minor: number) => kinds.some((k) => FROM_MEMBERS.includes(k)) && minor > 0 && minor < B.orders.smallestChargeCents;
  const RETURN = (id: string) => `${appOrigin(ctx.siteOrigin)}/profile/wallet?order=${id}`;
  const PRICE = 'The price has changed. Look at the new price, then decide.';
  /** What the button said, exactly: the amount and the currency. Apps from before local prices always said dollars. */
  const seenIs = (body: { seenMinor?: unknown; seenCurrency?: unknown }, minor: number, m: LocalMoney) => body.seenMinor === minor && (minor === 0 || (body.seenCurrency ?? 'USD') === m.currency);
  const buyerOf = async (userId: string) => {
    const u = (await ctx.db.query<{ email: string | null; name: string | null }>('SELECT email, display_name AS name FROM users WHERE id = $1', [userId]))[0];
    return u?.email ? { buyer: { email: u.email, name: u.name ?? '' } } : {};
  };
  /** What the buyer chose about their way to pay: one they kept, keeping this one, renewing with it. */
  type Choices = { wayId?: unknown; keep?: unknown; renew?: unknown; lang?: unknown };
  const LANG = (v: unknown) => (typeof v === 'string' && /^[a-z]{2,3}$/.test(v) ? v : 'en');
  /** Their kept way, only once they confirmed it is them: a phone left open must not be able to spend. */
  const wayFor = async (session: { userId: string; sessionId: string }, body: Choices, reply: FastifyReply): Promise<string | null | false> => {
    if (body.wayId === undefined || body.wayId === null) return null;
    const w = (await waysOf(ctx.db, session.userId)).find((x) => x.id === body.wayId);
    if (!w || isOver(w.expires, ctx.now())) return void (await fail(reply, 'conflict', 'This way to pay can’t be used any more. Choose another.', { field: 'way' })), false;
    return (await requireConfirmed(ctx.db, ctx.now(), session.sessionId, reply)) ? w.id : false;
  };
  const wayView = (w: { id: string; brand: string | null; last4: string | null; expires: string | null }) => ({ id: w.id, brand: w.brand, last4: w.last4, expires: w.expires });
  const usable = async (userId: string) => (await waysOf(ctx.db, userId)).filter((w) => !isOver(w.expires, ctx.now())).map(wayView);
  const countryOf = async (userId: string) => (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;

  return async (app: FastifyInstance) => {
    // The money this person sees and pays in, for prices shown anywhere: `useLocalPrice` in the app.
    app.get('/v1/pay/rate', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      return userId ? reply.send({ ok: true, ...(await localMoney(ctx.db, ctx.now(), await countryOf(userId)))}) : reply;
    });

    // What something costs this person now, whether they have it, and what is missing before they can pay.
    app.get<{ Querystring: { kind?: string; id?: string } }>('/v1/pay/price', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const { kind, id } = req.query;
      if (!isPayKind(kind) || !id) return fail(reply, 'invalid', 'Say what you would like to buy.');
      // A plan counts as theirs only when it is the very one they have; other things when they hold a paid order.
      // Having it already doesn't stop a plan from being bought again: that adds time after the running period.
      const owned = kind === 'plan' ? (await doors.planOf(userId)) === id.split(':')[0] : kind === 'hours' || kind === 'gift' || kind === 'org' || kind === 'ads' || kind === 'dev' || kind === 'storage' || kind === 'gift-pass' ? false : await doors.owns(userId, kind, id);
      const p = await quote(ctx, kind, id, userId);
      if (!p.ok) return owned ? reply.send({ ok: true, owned: true, kind, id, note: p.message }) : fail(reply, p.code, p.message);
      const d = p.priced.details ?? {};
      const country = await countryOf(userId);
      const m = await localMoney(ctx.db, ctx.now(), country);
      const amountMinor = inLocal(p.priced.amountMinor, m);
      const [full, credit] = [Number(d.price), Number(d.credit)];
      return reply.send({
        ok: true,
        owned,
        kind,
        id,
        title: p.priced.title,
        ...(p.priced.option ? { option: p.priced.option } : {}),
        amountMinor,
        currency: m.currency,
        ...inDollars(m, p.priced.amountMinor, country),
        // What came off for the plan they are on, so the smaller price explains itself.
        ...(kind === 'plan' ? { period: d.period, fullMinor: inLocal(full, m), creditMinor: full - credit === p.priced.amountMinor ? inLocal(full, m) - amountMinor : inLocal(credit, m), extraDays: d.extraDays, founders: d.founders === true, startsAt: d.startsAt ?? null } : {}),
        // Kept ways to pay, whether this one could be kept, and how long one payment lasts for what can renew.
        ways: amountMinor ? await usable(userId) : [],
        canKeep: amountMinor > 0 && !!country && (await ctx.providers.payments.canSave(country)),
        ...(renewsEach(p.priced, kind) ? { renews: renewsEach(p.priced, kind), eachMinor: kind === 'plan' || kind === 'org' ? inLocal(full, m) : amountMinor } : {}),
        open: moneyOpen(ctx, country),
        test: ctx.environment === 'test',
        missing: await missingFor(ctx.db, userId, [kind]),
        ...(tooSmall([kind], p.amountMinor) ? { small: true, smallestMinor: inLocal(B.orders.smallestChargeCents, m) } : {}),
      });
    });

    /**
     * Start paying. Body: kind, id, key (made on the device, the same for every try of one purchase) and seenMinor, the
     * price that was on the button: if it has changed since, nothing starts and the new price is shown instead.
     */
    app.post<{ Body: { kind?: unknown; id?: unknown; items?: unknown; key?: unknown; seenMinor?: unknown; seenCurrency?: unknown } & Choices }>('/v1/pay/orders', async (req, reply) => {
      const session = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!session) return reply;
      const userId = session.userId;
      const now = ctx.now();
      const { kind, id, key } = req.body ?? {};
      if (req.body?.items !== undefined) return startSeveral(session, req.body, reply);
      if (!isPayKind(kind) || typeof id !== 'string' || !id || id.length > 200) return fail(reply, 'invalid', 'Say what you would like to buy.');
      if (typeof key !== 'string' || !/^[\w-]{8,64}$/.test(key)) return fail(reply, 'invalid', 'Something in the request is not right. Try again.', { field: 'key' });
      const before = (await ctx.db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE user_id = $1 AND client_key = $2`, [userId, key]))[0];
      if (before && (before.kind !== kind || before.item_id !== id)) return fail(reply, 'conflict', 'This payment was for something else. Try again.');
      if (before && (before.next_url || before.status !== 'waiting')) return reply.send({ ok: true, ...view(before) });

      const country = await countryOf(userId);
      if (!(await mayPay(userId, country, [kind], reply))) return reply;
      const p = await quote(ctx, kind, id, userId);
      if (!p.ok) return fail(reply, p.code, p.message);
      const m = await localMoney(ctx.db, now, country);
      const charge = inLocal(p.priced.amountMinor, m);
      if (!seenIs(req.body ?? {}, charge, m)) return fail(reply, 'conflict', PRICE, { field: 'price' });
      if (tooSmall([kind], p.amountMinor)) return fail(reply, 'conflict', SMALL, { field: 'small' });
      if (!before && (await paused(userId))) return fail(reply, 'rateLimited', PAUSED, { field: 'paused', retryAfter: 3600 });
      if (!before && (await tooMany(userId))) return fail(reply, 'rateLimited', 'That’s a lot of payments in one hour. Try again later.', { retryAfter: 3600 });

      const wayId = await wayFor(session, req.body ?? {}, reply);
      if (wayId === false) return reply;
      const renews = renewsEach(p.priced, kind);
      const renew = req.body?.renew === true && !!renews;
      const keep = !wayId && charge > 0 && (renew || req.body?.keep === true) && !!country && (await ctx.providers.payments.canSave(country));
      // A payment that never reached the partner keeps its price: at another price it is another purchase.
      if (before && (before.amount_minor !== p.priced.amountMinor || chargeOf(before).minor !== charge || chargeOf(before).currency !== m.currency)) return fail(reply, 'conflict', PRICE, { field: 'price' });
      // A second tap with the same key finds the first one's order instead of making another.
      const made = before
        ? before
        : (await ctx.db.query<OrderRow>(
            `INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, country, seller_id, seller_minor, details, status, environment, partner, client_key, created_at, option, tax_minor, charge_minor, charge_currency, period, lang, keep_way, renew, way_id)
             VALUES ($1, $2, $3, $4, $5, $6, 'USD', $7, $8, $9, $10::jsonb, 'waiting', $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23) ON CONFLICT (user_id, client_key) DO NOTHING RETURNING ${COLUMNS}`,
            [newId('order', now.getTime()), userId, kind, id, p.priced.title, p.priced.amountMinor, country, p.priced.sellerId ?? null, p.sellerMinor, JSON.stringify(p.priced.details ?? {}), ctx.environment, p.priced.amountMinor > 0 ? ctx.providers.payments.name : null, key, now.toISOString(), p.priced.option ?? null, p.priced.taxMinor ?? 0, charge, m.currency, renews, LANG(req.body?.lang), keep || (wayId && renew) ? 'want' : null, renew && (keep || !!wayId), wayId],
          ))[0];
      if (!made) return fail(reply, 'conflict', 'This payment is already starting. Wait a moment.');
      if (made.amount_minor === 0) {
        await settle(ctx, made.id);
        return reply.send({ ok: true, ...view((await mine(ctx.db, userId, made.id))!) });
      }
      let intent: PaymentIntent;
      try {
        intent = wayId
          ? await chargeWay(ctx, { id: made.id, userId, wayId, amount: chargeOf(made), title: made.title, country: country ?? '' })
          : await ctx.providers.payments.createIntent({ idempotencyKey: made.id, amount: chargeOf(made), description: made.title, country: country ?? '', returnUrl: RETURN(made.id), ...(keep ? { save: true } : {}), ...(await buyerOf(userId)) });
      } catch (err) {
        // Nothing was charged; the order stays, so trying again with the same key carries on with it.
        app.log.warn({ cause: String(err) }, 'payment not started');
        return fail(reply, 'unavailable', 'The payment partner isn’t answering right now. Nothing was charged. Try again in a moment.');
      }
      if (wayId && intent.status === 'failed') {
        await ctx.db.query("UPDATE pay_orders SET status = 'failed', partner_ref = $2 WHERE id = $1 AND status = 'waiting'", [made.id, intent.ref || null]);
        return reply.send({ ok: true, ...view((await mine(ctx.db, userId, made.id))!) });
      }
      await ctx.db.query('UPDATE pay_orders SET partner_ref = $2, next_url = $3 WHERE id = $1', [made.id, intent.ref, intent.next?.kind === 'redirect' ? intent.next.url : null]);
      // A kept way has no page to go to: how it went is asked at once.
      if (wayId) await checkOrder(ctx, (await mine(ctx.db, userId, made.id))!).catch((err: unknown) => app.log.warn({ cause: String(err) }, 'payment not checked'));
      return reply.send({ ok: true, ...view((await mine(ctx.db, userId, made.id))!), prompt: intent.next?.kind === 'prompt-sent' });
    });

    /** A payment for exactly these things that is still waiting to be paid, if there is one. */
    async function sameGoing(userId: string, items: NonNullable<ReturnType<typeof cartItems>>, total: number, now: Date): Promise<BundleRow | null> {
      const want = items.map((i) => `${i.kind}|${i.id}|${i.qty}`).sort().join('\n');
      const open = await ctx.db.query<BundleRow>(`SELECT ${BUNDLE} FROM pay_bundles WHERE user_id = $1 AND amount_minor = $2 AND next_url IS NOT NULL AND (status = 'held' OR (status = 'waiting' AND created_at > $3)) ORDER BY created_at DESC LIMIT 5`, [userId, total, new Date(now.getTime() - B.orders.waitsHours * HOUR).toISOString()]);
      for (const b of open) {
        const has = (await ctx.db.query<{ kind: string; item_id: string; qty: number }>('SELECT kind, item_id, qty FROM pay_orders WHERE bundle_id = $1', [b.id])).map((o) => `${o.kind}|${o.item_id}|${o.qty}`).sort().join('\n');
        if (has === want) return b;
      }
      return null;
    }
    /** Several things, one payment: one order each. The body's `items` in place of `kind` and `id`; the same rules. */
    async function startSeveral(session: { userId: string; sessionId: string }, body: { items?: unknown; key?: unknown; seenMinor?: unknown; seenCurrency?: unknown } & Choices, reply: FastifyReply) {
      const userId = session.userId;
      const now = ctx.now();
      const items = cartItems(body.items);
      if (!items) return fail(reply, 'invalid', 'Say what you would like to buy.');
      if (typeof body.key !== 'string' || !/^[\w-]{8,64}$/.test(body.key)) return fail(reply, 'invalid', 'Something in the request is not right. Try again.', { field: 'key' });
      const before = (await ctx.db.query<BundleRow>(`SELECT ${BUNDLE} FROM pay_bundles WHERE user_id = $1 AND client_key = $2`, [userId, body.key]))[0];
      if (before) {
        const same = (await ctx.db.query<{ kind: string; item_id: string; qty: number }>('SELECT kind, item_id, qty FROM pay_orders WHERE bundle_id = $1', [before.id])).map((o) => `${o.kind}|${o.item_id}|${o.qty}`).sort();
        if (same.join('\n') !== items.map((i) => `${i.kind}|${i.id}|${i.qty}`).sort().join('\n')) return fail(reply, 'conflict', 'This payment was for something else. Try again.');
        if (before.next_url || before.status !== 'waiting') return reply.send({ ok: true, ...(await bundleView(before)) });
      }
      const country = await countryOf(userId);
      if (!(await mayPay(userId, country, items.map((i) => i.kind), reply))) return reply;
      if (!(await featureOn(ctx.db, 'yuhcart', country))) return fail(reply, 'notOpenYet', 'Paying for several things together is switched off right now. Each can still be bought on its own.', { field: 'together' });
      const quotes: Array<{ item: (typeof items)[number]; q: Extract<Quote, { ok: true }> }> = [];
      for (const item of items) {
        const q = await quote(ctx, item.kind, item.id, userId, { qty: item.qty, cart: true });
        // One that can't be bought changes the total: the person sees which and why before anything is paid.
        if (!q.ok) return fail(reply, 'conflict', 'Something in your YuhCart can’t be bought any more. Look at it again, then decide.', { field: 'items' });
        quotes.push({ item, q });
      }
      const total = quotes.reduce((n, x) => n + x.q.amountMinor, 0);
      const m = await localMoney(ctx.db, now, country);
      // Each thing in whole units of the buyer's money first, then the sum: the lines always add up to the total.
      const chargeEach = (x: (typeof quotes)[number]) => inLocal(x.q.unitMinor, m) * x.item.qty;
      const charge = quotes.reduce((n, x) => n + chargeEach(x), 0);
      if (!seenIs(body, charge, m) || (before && (before.amount_minor !== total || chargeOf(before).minor !== charge || chargeOf(before).currency !== m.currency))) return fail(reply, 'conflict', PRICE, { field: 'price' });
      if (tooSmall(items.map((i) => i.kind), total)) return fail(reply, 'conflict', SMALL, { field: 'small' });
      if (!before && (await paused(userId))) return fail(reply, 'rateLimited', PAUSED, { field: 'paused', retryAfter: 3600 });
      // The same things being paid for from another device: that payment goes on here, so nobody pays twice.
      const going = before ? null : await sameGoing(userId, items, total, now);
      if (going) return reply.send({ ok: true, ...(await bundleView(going)) });
      if (!before && (await tooMany(userId))) return fail(reply, 'rateLimited', 'That’s a lot of payments in one hour. Try again later.', { retryAfter: 3600 });
      const wayId = await wayFor(session, body, reply);
      if (wayId === false) return reply;
      const keep = !wayId && charge > 0 && body.keep === true && !!country && (await ctx.providers.payments.canSave(country));
      const made =
        before ??
        (await ctx.db.transaction(async (tx) => {
          const b = (await tx.query<BundleRow>(
            `INSERT INTO pay_bundles (id, user_id, amount_minor, currency, status, environment, partner, client_key, created_at, charge_minor, charge_currency, way_id) VALUES ($1, $2, $3, 'USD', 'waiting', $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (user_id, client_key) DO NOTHING RETURNING ${BUNDLE}`,
            [newId('payment', now.getTime()), userId, total, ctx.environment, total > 0 ? ctx.providers.payments.name : null, body.key, now.toISOString(), charge, m.currency, wayId],
          ))[0];
          if (!b) return null;
          for (const [n, x] of quotes.entries()) {
            const { item, q } = x;
            await tx.query(
              `INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, country, seller_id, seller_minor, details, status, environment, partner, client_key, created_at, qty, bundle_id, option, tax_minor, charge_minor, charge_currency, lang, keep_way)
               VALUES ($1, $2, $3, $4, $5, $6, 'USD', $7, $8, $9, $10::jsonb, 'waiting', $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`,
              [newId('order', now.getTime() + n), userId, item.kind, item.id, q.priced.title, q.amountMinor, country, q.priced.sellerId ?? null, q.sellerMinor, JSON.stringify(q.priced.details ?? {}), ctx.environment, b.partner, `${b.id}:${n}`, now.toISOString(), item.qty, b.id, q.priced.option ?? null, (q.priced.taxMinor ?? 0) * item.qty, chargeEach(x), m.currency, LANG(body.lang), keep && n === 0 ? 'want' : null],
            );
          }
          return b;
        }));
      if (!made) return fail(reply, 'conflict', 'This payment is already starting. Wait a moment.');
      const fresh = async () => bundleView((await bundleOf(userId, made.id))!);
      if (total === 0) {
        await checkBundle(ctx, { ...made, status: 'paid' });
        return reply.send({ ok: true, ...(await fresh()) });
      }
      let intent: PaymentIntent;
      try {
        intent = wayId
          ? await chargeWay(ctx, { id: made.id, userId, wayId, amount: chargeOf(made), title: `YuhCart (${items.length})`, country: country ?? '', hold: true })
          : await ctx.providers.payments.createIntent({ ...(keep ? { save: true } : {}), idempotencyKey: made.id, amount: chargeOf(made), description: items.length === 1 ? quotes[0]!.q.priced.title : `YuhCart (${items.length})`, country: country ?? '', returnUrl: RETURN(made.id), hold: true, ...(await buyerOf(userId)) });
      } catch (err) {
        app.log.warn({ cause: String(err) }, 'payment not started');
        return fail(reply, 'unavailable', 'The payment partner isn’t answering right now. Nothing was charged. Try again in a moment.');
      }
      if (wayId && intent.status === 'failed') {
        await ctx.db.query("UPDATE pay_bundles SET status = 'failed', partner_ref = $2 WHERE id = $1 AND status = 'waiting'", [made.id, intent.ref || null]);
        await ctx.db.query("UPDATE pay_orders SET status = 'failed' WHERE bundle_id = $1 AND status = 'waiting'", [made.id]);
        return reply.send({ ok: true, ...(await fresh()) });
      }
      await ctx.db.query('UPDATE pay_bundles SET partner_ref = $2, next_url = $3 WHERE id = $1', [made.id, intent.ref, intent.next?.kind === 'redirect' ? intent.next.url : null]);
      // A kept way has no page to go to: how it went is asked at once.
      if (wayId) await checkBundle(ctx, (await bundleOf(userId, made.id))!).catch((err: unknown) => app.log.warn({ cause: String(err) }, 'payment not checked'));
      return reply.send({ ok: true, ...(await fresh()), prompt: intent.next?.kind === 'prompt-sent' });
    }

    // How a payment stands: asked of the partner each time while it is still being paid.
    app.get<{ Params: { orderId: string } }>('/v1/pay/orders/:orderId', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const o = await mine(ctx.db, userId, req.params.orderId);
      const b = o ? null : await bundleOf(userId, req.params.orderId);
      if (!o && !b) return fail(reply, 'notFound', 'We couldn’t find that payment.');
      let asked = true;
      try {
        await (o ? checkOrder(ctx, o) : checkBundle(ctx, b!));
      } catch (err) {
        app.log.warn({ cause: String(err) }, 'payment not checked');
        asked = false;
      }
      return reply.send({ ok: true, ...(o ? view((await mine(ctx.db, userId, o.id))!) : await bundleView((await bundleOf(userId, b!.id))!)), asked });
    });

    // Everything this person bought, newest first. Unpaid tries are left out.
    app.get('/v1/me/orders', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await ctx.db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE user_id = $1 AND status IN ('paid', 'needs-attention', 'refunding', 'refunded') ORDER BY paid_at DESC, id DESC LIMIT 100`, [userId]);
      return reply.send({ ok: true, items: rows.map(view) });
    });

    // Receipts, newest first: one for each payment, with every thing in it, its seller, price, tax and own order number.
    app.get('/v1/me/receipts', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const [all, shared] = [await receiptsOf(ctx, userId), await sharedReceipts(ctx, userId)];
      return reply.send({ ok: true, receipts: all.slice(0, 100).map((r) => ({ ...r, shared: shared.get(r.id) ?? null })) });
    });

    // Test mode only, with the built-in test partner: finishes a payment as the partner's page would. No money exists here.
    if (ctx.environment === 'test' && ctx.providers.payments instanceof TestPaymentsProvider && process.env.NODE_ENV !== 'production') {
      const partner = ctx.providers.payments;
      app.post<{ Params: { orderId: string } }>('/v1/pay/orders/:orderId/test-pay', async (req, reply) => {
        const userId = await requireUser(ctx.db, ctx.now(), req, reply);
        if (!userId) return reply;
        const o = await mine(ctx.db, userId, req.params.orderId);
        const b = o ? null : await bundleOf(userId, req.params.orderId);
        const ref = o?.partner_ref ?? b?.partner_ref;
        if (!ref) return fail(reply, 'notFound', 'We couldn’t find that payment.');
        partner.succeed(ref);
        await (o ? checkOrder(ctx, o) : checkBundle(ctx, b!));
        return reply.send({ ok: true, ...(o ? view((await mine(ctx.db, userId, o.id))!) : await bundleView((await bundleOf(userId, b!.id))!)) });
      });
    }
  };
}
