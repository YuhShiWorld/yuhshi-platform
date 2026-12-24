/**
 * Orders for YuhMarket, YuhStore and YuhWork (Master Blueprint L18, registers/orders.v1.json). The order number, its
 * steps and Received exist only in YuhShi; a repeated step changes nothing; an order counts as received when the buyer
 * says so or the review window ends with no problem. The licensed partner holds the money: here it is only said what
 * should happen to it ("release" or "refund"), and whoever pays (the money module, M5) takes that up through
 * `onOrderMoney`. YuhShi never holds it and never refunds from its own.
 */
import { randomBytes } from 'node:crypto';
import { newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { orderKind, orders as O } from '@yuhshi/registers';
import { notify } from '../modules/notifications';
import type { AppContext } from '../server';

const DAY = 86_400_000;
export type Order = {
  id: string; number: string; kind: string; subject_id: string; buyer_id: string; seller_id: string; title: string; way: string; terms: string | null;
  amount: number; currency: string; seller_gets: number; payment_ref: string; step: string; review_until: string | Date | null;
  problem: string | null; problem_note: string | null; problem_at: string | Date | null; fix_by: string | Date | null; seller_answer: string | null;
  decision: 'buyer' | 'seller' | null; decision_note: string | null; decided_by: string | null; appealed_at: string | Date | null; appeal_note: string | null;
  money: 'held' | 'release' | 'released' | 'refund' | 'refunded'; created_at: string | Date; updated_at: string | Date;
};
type Who = 'buyer' | 'seller' | 'yuhshi' | 'partner';

/**
 * The money module's door: called when an order's money should go to the seller or back to the buyer, again every few
 * minutes until it answers true. `kind` is the PAYMENT's kind (listing, app, course, work …), not the order's
 * (file, licence, service …): the payment is found by both its number and its kind.
 */
export type OrderMoney = { release: (ctx: AppContext, o: Order) => Promise<boolean>; refund: (ctx: AppContext, o: Order) => Promise<boolean> };
let money: OrderMoney | null = null;
export function onOrderMoney(m: OrderMoney | null): void {
  money = m;
}

/** Who is connected now: the payments module joins when the server starts. */
export const orderMoneyNow = (): OrderMoney | null => money;

const EVENT = { placed: 'order.placed', accepted: 'order.accepted', delivered: 'order.delivered', received: 'order.received', 'in-dispute': 'order.disputed', cancelled: 'order.cancelled', late: 'order.late' } as const;

/** Records a step once, by whoever did it, in the order and in the event log (no names, no words). */
export async function recordStep(tx: Db, now: Date, orderId: string, step: string, by: Who, actorId: string | null): Promise<boolean> {
  const done = await tx.query('INSERT INTO market_order_steps (order_id, step, by_who, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING order_id', [orderId, step, by, now.toISOString()]);
  if (!done.length) return false;
  await tx.query('UPDATE market_orders SET step = $2, updated_at = $3 WHERE id = $1', [orderId, step, now.toISOString()]);
  const type = EVENT[step as keyof typeof EVENT];
  if (type) await appendToStream(tx, `order:${orderId}`, { id: newId('event', now.getTime()), type, occurredAt: now.toISOString(), actor: actorId && (by === 'buyer' || by === 'seller') ? { kind: 'user', id: actorId } : { kind: 'server', id: 'market' }, subject: orderId, payload: {} });
  return true;
}

/** "YS-7K2M9QXA": letters and numbers that can't be mistaken for each other. */
export function orderNumber(random = randomBytes(O.number.letters)): string {
  return `${O.number.prefix}-${[...random].map((b) => O.number.alphabet[b % O.number.alphabet.length]).join('')}`;
}

export const orderById = async (db: Db, id: string): Promise<Order | null> => (await db.query<Order>('SELECT * FROM market_orders WHERE id = $1', [id]))[0] ?? null;

/**
 * An order whose payment the partner has confirmed. Safe to repeat: the same payment always gives the same order. Files,
 * licences and packs are delivered at once, which starts the review window.
 */
export async function placePaidOrder(tx: Db, now: Date, o: { kind: string; subjectId: string; buyerId: string; sellerId: string; title: string; way: string; terms: string | null; amount: number; currency: string; sellerGets: number; paymentRef: string }): Promise<{ order: Order; isNew: boolean }> {
  const before = (await tx.query<Order>('SELECT * FROM market_orders WHERE payment_ref = $1', [o.paymentRef]))[0];
  if (before) return { order: before, isNew: false };
  const kind = orderKind(o.kind);
  const id = newId('order', now.getTime());
  let number = orderNumber();
  while ((await tx.query('SELECT 1 FROM market_orders WHERE number = $1', [number])).length) number = orderNumber();
  const at = now.toISOString();
  await tx.query(
    `INSERT INTO market_orders (id, number, kind, subject_id, buyer_id, seller_id, title, way, terms, amount, currency, seller_gets, payment_ref, step, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'placed', $14, $14)`,
    [id, number, o.kind, o.subjectId, o.buyerId, o.sellerId, o.title, o.way, o.terms, o.amount, o.currency, o.sellerGets, o.paymentRef, at],
  );
  await recordStep(tx, now, id, 'placed', 'buyer', o.buyerId);
  await recordStep(tx, now, id, 'paid', 'partner', null);
  if (kind.delivery === 'instant') {
    await recordStep(tx, now, id, 'delivered', 'yuhshi', null);
    await tx.query('UPDATE market_orders SET review_until = $2 WHERE id = $1', [id, new Date(now.getTime() + kind.reviewWindowDays * DAY).toISOString()]);
  }
  await notify(tx, { userId: o.sellerId, kind: 'order-moved', subject: id, now });
  return { order: (await orderById(tx, id))!, isNew: true };
}

/** A new seller takes up to 10 open orders at a time until 5 of theirs have been received (orders.v1.json newSellers). Tickets don't count: one event sells many at once. */
export async function sellerFull(db: Db, sellerId: string): Promise<boolean> {
  const n = (await db.query<{ open: string | number; done: string | number }>("SELECT count(*) FILTER (WHERE step NOT IN ('received', 'paid-out', 'refunded', 'cancelled')) AS open, count(*) FILTER (WHERE step IN ('received', 'paid-out')) AS done FROM market_orders WHERE seller_id = $1 AND kind <> 'ticket'", [sellerId]))[0]!;
  return Number(n.done) < O.newSellers.until && Number(n.open) >= O.newSellers.openOrders;
}

/** Money back for a renewal takes that time away and no more: the order before it, where its time still runs, and until when. */
export async function stillPaid(tx: Db, now: Date, o: Pick<Order, 'payment_ref'>): Promise<{ orderId: string; until: string | Date } | null> {
  const r = (await tx.query<{ id: string; until: string | Date }>(
    `SELECT m.id, p.until FROM pay_owned gone JOIN pay_owned p ON p.user_id = gone.user_id AND p.kind = gone.kind AND p.item_id = gone.item_id AND p.order_id <> gone.order_id
       JOIN market_orders m ON m.payment_ref = p.order_id WHERE gone.order_id = $1 AND p.removed_at IS NULL AND p.until > $2 AND m.money NOT IN ('refund', 'refunded') ORDER BY p.until DESC LIMIT 1`,
    [o.payment_ref, now.toISOString()],
  ))[0];
  return r ? { orderId: r.id, until: r.until } : null;
}

export type Moved = { ok: true } | { ok: false; code: 'notFound' | 'conflict' | 'invalid'; message: string; field?: string };
const no = (code: 'notFound' | 'conflict' | 'invalid', message: string, field?: string): Moved => ({ ok: false, code, message, ...(field ? { field } : {}) });

async function finish(tx: Db, now: Date, o: Order, side: 'seller' | 'buyer'): Promise<void> {
  await tx.query('UPDATE market_orders SET money = $2, review_until = NULL, fix_by = NULL, updated_at = $3 WHERE id = $1', [o.id, side === 'seller' ? 'release' : 'refund', now.toISOString()]);
}

/** Money back without a reason, while the review window of a YuhStore app runs (14 days, yuhstoreRules.refundDays). */
export async function askRefund(tx: Db, now: Date, orderId: string, buyerId: string | null): Promise<boolean> {
  const o = (await tx.query<Order>(`SELECT * FROM market_orders WHERE id = $1 ${buyerId ? 'AND buyer_id = $2' : ''} FOR UPDATE`, buyerId ? [orderId, buyerId] : [orderId]))[0];
  if (!o || o.kind !== 'app' || o.step !== 'delivered' || o.money !== 'held' || !o.review_until || new Date(o.review_until) <= now) return false;
  await tx.query("UPDATE market_orders SET money = 'refund', review_until = NULL, updated_at = $2 WHERE id = $1", [o.id, now.toISOString()]);
  await notify(tx, { userId: o.seller_id, kind: 'order-moved', subject: o.id, now });
  return true;
}

/** Stopped before it was delivered: the whole payment goes back. Whether this person may stop it is the caller's to say. */
export async function cancelOrder(tx: Db, now: Date, orderId: string, by: 'buyer' | 'seller' | 'yuhshi', actorId: string | null): Promise<boolean> {
  const o = (await tx.query<Order>('SELECT * FROM market_orders WHERE id = $1 FOR UPDATE', [orderId]))[0];
  if (!o || o.money !== 'held' || !['placed', 'paid', 'accepted', 'in-progress'].includes(o.step)) return false;
  await recordStep(tx, now, o.id, 'cancelled', by, actorId);
  await finish(tx, now, o, 'buyer');
  return true;
}

/** The buyer has it and is happy: the partner may pay the seller. */
export async function receive(ctx: AppContext, orderId: string, buyerId: string): Promise<Moved> {
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    const o = (await tx.query<Order>('SELECT * FROM market_orders WHERE id = $1 AND buyer_id = $2 FOR UPDATE', [orderId, buyerId]))[0];
    if (!o) return no('notFound', 'This order isn’t here.');
    if (o.step === 'received' || o.step === 'paid-out') return { ok: true };
    if (o.step !== 'delivered' && o.step !== 'in-dispute') return no('conflict', 'This order hasn’t been delivered yet.');
    if (o.decision) return no('conflict', 'This order is already settled.');
    await recordStep(tx, now, o.id, 'received', 'buyer', buyerId);
    await finish(tx, now, o, 'seller');
    await notify(tx, { userId: o.seller_id, kind: 'order-moved', subject: o.id, now });
    return { ok: true };
  });
}

/** Something is wrong: the seller gets a set time to put it right, then a person decides. The money stays held. */
export async function reportProblem(ctx: AppContext, orderId: string, buyerId: string, kind: unknown, note: unknown): Promise<Moved> {
  const now = ctx.now();
  if (typeof kind !== 'string' || !O.problems.kinds.includes(kind)) return no('invalid', 'Choose what went wrong.', 'kind');
  const words = typeof note === 'string' ? note.trim().slice(0, O.problems.noteMax) : '';
  if (words.length < 5) return no('invalid', 'Say what happened, so the seller can put it right.', 'note');
  return ctx.db.transaction(async (tx) => {
    const o = (await tx.query<Order>('SELECT * FROM market_orders WHERE id = $1 AND buyer_id = $2 FOR UPDATE', [orderId, buyerId]))[0];
    if (!o) return no('notFound', 'This order isn’t here.');
    if (o.step === 'in-dispute') return { ok: true };
    if (o.step !== 'delivered' || !o.review_until || new Date(o.review_until) <= now) return no('conflict', 'The time to report a problem with this order has ended. Help can still look at it.');
    await recordStep(tx, now, o.id, 'in-dispute', 'buyer', buyerId);
    await tx.query('UPDATE market_orders SET problem = $2, problem_note = $3, problem_at = $4, fix_by = $5, review_until = NULL WHERE id = $1', [o.id, kind, words, now.toISOString(), new Date(now.getTime() + O.problems.sellerFixDays * DAY).toISOString()]);
    await notify(tx, { userId: o.seller_id, kind: 'order-moved', subject: o.id, now });
    return { ok: true };
  });
}

/** The seller answers: what they did to fix it, or the money back in full. */
export async function answerProblem(ctx: AppContext, orderId: string, sellerId: string, answer: { refund?: unknown; note?: unknown }): Promise<Moved> {
  const now = ctx.now();
  const words = typeof answer.note === 'string' ? answer.note.trim().slice(0, O.problems.noteMax) : '';
  if (answer.refund !== true && words.length < 5) return no('invalid', 'Say what you did to put it right.', 'note');
  return ctx.db.transaction(async (tx) => {
    const o = (await tx.query<Order>('SELECT * FROM market_orders WHERE id = $1 AND seller_id = $2 FOR UPDATE', [orderId, sellerId]))[0];
    if (!o) return no('notFound', 'This order isn’t here.');
    if (o.step !== 'in-dispute' || o.decision) return no('conflict', 'There is no open problem on this order.');
    if (answer.refund === true) {
      await tx.query("UPDATE market_orders SET decision = 'buyer', seller_answer = $2 WHERE id = $1", [o.id, words || null]);
      await finish(tx, now, o, 'buyer');
    } else await tx.query('UPDATE market_orders SET seller_answer = $2, updated_at = $3 WHERE id = $1', [o.id, words, now.toISOString()]);
    await notify(tx, { userId: o.buyer_id, kind: 'order-moved', subject: o.id, now });
    return { ok: true };
  });
}

/** A reviewer decides; both sides read why. After an appeal it must be a different reviewer. */
export async function decideProblem(ctx: AppContext, orderId: string, staffId: string, side: unknown, note: unknown): Promise<Moved> {
  const now = ctx.now();
  if (side !== 'buyer' && side !== 'seller') return no('invalid', 'Choose the buyer or the seller.', 'side');
  const words = typeof note === 'string' ? note.trim().slice(0, O.problems.noteMax) : '';
  if (words.length < 5) return no('invalid', 'Say why, so both sides understand.', 'note');
  return ctx.db.transaction(async (tx) => {
    const o = (await tx.query<Order>('SELECT * FROM market_orders WHERE id = $1 FOR UPDATE', [orderId]))[0];
    if (!o) return no('notFound', 'There is no such order.');
    if (o.buyer_id === staffId || o.seller_id === staffId) return no('conflict', 'Someone else must decide on your own order.');
    if (o.step !== 'in-dispute' || (o.decision && !o.appealed_at)) return no('conflict', 'There is no open problem on this order.');
    if (o.appealed_at && o.decided_by === staffId) return no('conflict', 'A different reviewer must look at the appeal.');
    if (o.money === 'released' || o.money === 'refunded') return no('conflict', 'The money has already moved. Ask the payments team.');
    await tx.query('UPDATE market_orders SET decision = $2, decision_note = $3, decided_by = $4, appealed_at = NULL WHERE id = $1', [o.id, side, words, staffId]);
    await finish(tx, now, o, side);
    for (const userId of [o.buyer_id, o.seller_id]) await notify(tx, { userId, kind: 'order-moved', subject: o.id, now });
    return { ok: true };
  });
}

/** Either side may ask for a second look, once, while the partner still holds the money. */
export async function appealProblem(ctx: AppContext, orderId: string, userId: string, note: unknown): Promise<Moved> {
  const now = ctx.now();
  const words = typeof note === 'string' ? note.trim().slice(0, O.problems.noteMax) : '';
  if (words.length < 5) return no('invalid', 'Say what the reviewer should look at again.', 'note');
  return ctx.db.transaction(async (tx) => {
    const o = (await tx.query<Order>('SELECT * FROM market_orders WHERE id = $1 AND (buyer_id = $2 OR seller_id = $2) FOR UPDATE', [orderId, userId]))[0];
    if (!o) return no('notFound', 'This order isn’t here.');
    if (!o.decided_by || o.appeal_note || o.money === 'released' || o.money === 'refunded') return no('conflict', 'This decision can’t be appealed.');
    await tx.query("UPDATE market_orders SET appealed_at = $2, appeal_note = $3, money = 'held', updated_at = $2 WHERE id = $1", [o.id, now.toISOString(), words]);
    return { ok: true };
  });
}

/**
 * Every few minutes: orders whose review window ended with no problem count as received, and money that should move is
 * handed to the partner through the money module's door (nothing moves until that is connected).
 */
export async function sweepOrders(ctx: AppContext): Promise<{ received: number; moved: number }> {
  const now = ctx.now();
  let received = 0;
  let moved = 0;
  for (const { id } of await ctx.db.query<{ id: string }>("SELECT id FROM market_orders WHERE step = 'delivered' AND review_until <= $1 ORDER BY review_until LIMIT 200", [now.toISOString()])) {
    await ctx.db.transaction(async (tx) => {
      const o = (await tx.query<Order>("SELECT * FROM market_orders WHERE id = $1 AND step = 'delivered' AND review_until <= $2 FOR UPDATE", [id, now.toISOString()]))[0];
      if (!o) return;
      await recordStep(tx, now, id, 'received', 'yuhshi', null);
      await finish(tx, now, o, 'seller');
      received += 1;
    });
  }
  if (!money) return { received, moved };
  let failed: unknown;
  for (const o of await ctx.db.query<Order>("SELECT * FROM market_orders WHERE money IN ('release', 'refund') ORDER BY updated_at LIMIT 200")) {
    const back = o.money === 'refund';
    const kind = (await ctx.db.query<{ kind: string }>('SELECT kind FROM pay_orders WHERE id = $1', [o.payment_ref]))[0]?.kind ?? o.kind;
    // One payment that can't move yet never stops the orders behind it; it goes last and is tried again next time.
    const done = await (back ? money.refund(ctx, { ...o, kind }) : money.release(ctx, { ...o, kind })).catch((err: unknown) => {
      failed ??= err;
      return false;
    });
    if (!done) {
      await ctx.db.query('UPDATE market_orders SET updated_at = $2 WHERE id = $1 AND money = $3', [o.id, now.toISOString(), o.money]);
      continue;
    }
    await ctx.db.transaction(async (tx) => {
      await recordStep(tx, now, o.id, back ? 'refunded' : 'paid-out', 'partner', null);
      await tx.query('UPDATE market_orders SET money = $2 WHERE id = $1', [o.id, back ? 'refunded' : 'released']);
      if (back) {
        const before = await stillPaid(tx, now, o);
        if (before) await tx.query('UPDATE market_owned SET order_id = $2, until = $3 WHERE order_id = $1', [o.id, before.orderId, new Date(before.until).toISOString()]);
        else await tx.query('UPDATE market_owned SET ended_at = $2 WHERE order_id = $1', [o.id, now.toISOString()]);
      }
      await notify(tx, { userId: back ? o.buyer_id : o.seller_id, kind: 'order-moved', subject: o.id, now });
    });
    moved += 1;
  }
  // Said once everyone else is done, so the server's log shows it.
  if (failed) throw failed;
  return { received, moved };
}

const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
/** An order as the buyer or the seller sees it. The seller sees what they get, the buyer what they were charged; nobody sees the other's real name. */
export async function orderView(db: Db, o: Order, viewerId: string) {
  const steps = await db.query<{ step: string; at: string | Date }>('SELECT step, at FROM market_order_steps WHERE order_id = $1 ORDER BY at', [o.id]);
  const buyer = o.buyer_id === viewerId;
  const charge = buyer ? (await db.query<{ minor: string | number | null; currency: string | null }>('SELECT charge_minor AS minor, charge_currency AS currency FROM pay_orders WHERE id = $1', [o.payment_ref]))[0] : undefined;
  return {
    id: o.id, number: o.number, kind: o.kind, listingId: o.subject_id, title: o.title, way: o.way, terms: o.terms, amount: o.amount, currency: o.currency,
    role: buyer ? ('buyer' as const) : ('seller' as const), ...(buyer ? (charge?.minor != null && charge.currency ? { charged: { minor: Number(charge.minor), currency: charge.currency } } : {}) : { sellerGets: o.seller_gets, sent: (await db.query("SELECT 1 FROM pay_seller_credits WHERE order_id = $1 AND status = 'paid'", [o.payment_ref])).length > 0 }), step: o.step, money: o.money,
    steps: steps.map((s) => ({ step: s.step, at: iso(s.at) })), at: iso(o.created_at), reviewUntil: iso(o.review_until),
    problem: o.problem ? { kind: o.problem, note: o.problem_note, at: iso(o.problem_at), fixBy: iso(o.fix_by), answer: o.seller_answer, decision: o.decision, decisionNote: o.decision_note, appealed: Boolean(o.appealed_at), canAppeal: Boolean(o.decided_by) && !o.appeal_note && o.money !== 'released' && o.money !== 'refunded' } : null,
  };
}
