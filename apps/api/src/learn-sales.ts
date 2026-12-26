/**
 * Selling YuhCourses and places in YuhExplore (registers/learn.v1.json, explore.v1.json), through the one checkout
 * (entitlements.ts) and the one kind of order (market/orders.ts): the partner holds the money until the buyer has what
 * they paid for. A course is theirs at once and has its days to report a problem. A place is received once its session has
 * happened; a session that is cancelled, or that the host never opened, is paid back in full by itself.
 */
import type { ErrorCode } from '@yuhshi/contracts';
import { creatorShares } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { orderKind } from '@yuhshi/registers';
import { explore as X } from '@yuhshi/registers/explore';
import { learn as L } from '@yuhshi/registers/learn';
import { bandOf, priceIn } from '@yuhshi/registers/market';
import { CantGive, onPaid, onPrice, priceSource, type PaidOrder } from './entitlements';
import { placePaidOrder, recordStep, sellerFull } from './market/orders';
import { giveSeatIn, overBy, seatPrice } from './modules/explore';
import { byOwnLink, coursePrice, giveCourse } from './modules/learn';
import { notify } from './modules/notifications';
import type { AppContext } from './server';
import { sellTickets } from './tickets';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A price where this person lives (geo pricing, LOCKED 2026-12-10; the owner, 2026-12-23): never more than was set. */
export async function priceHere(db: Db, userId: string, cents: number): Promise<number> {
  return priceIn(cents, bandOf((await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country));
}

/** Why this person can't sell right now, or null. With real money their identity and payout account are checked first. */
export async function sellerProblem(ctx: AppContext, sellerId: string): Promise<{ refuse: string; code: ErrorCode } | null> {
  const s = (await ctx.db.query<{ identity_at: unknown; payout_at: unknown; paused_at: unknown }>('SELECT identity_at, payout_at, paused_at FROM market_sellers WHERE user_id = $1', [sellerId]))[0];
  if (s?.paused_at) return { refuse: 'This can’t be bought right now.', code: 'conflict' };
  if (ctx.environment !== 'test' && !(s?.identity_at && s.payout_at)) return { refuse: 'This can’t be bought yet. The person selling it is still being checked.', code: 'notOpenYet' };
  if (await sellerFull(ctx.db, sellerId)) return { refuse: 'This person has as many orders as a new seller can take at once. Try again in a few days.', code: 'conflict' };
  return null;
}

/** The order beside the payment: its number, its steps, and the way to say something is wrong. */
async function orderFor(tx: Db, now: Date, o: PaidOrder, kind: 'file' | 'session', way: 'course' | 'place', subjectId: string, title: string): Promise<string> {
  return (await placePaidOrder(tx, now, { kind, subjectId, buyerId: o.userId, sellerId: o.sellerId!, title, way, terms: null, amount: o.amountMinor, currency: o.currency, sellerGets: o.sellerMinor, paymentRef: o.orderId })).order.id;
}

/** Called as the server starts. */
export function sellLearning(): void {
  if (!priceSource('course')) {
    onPrice('course', async (ctx, id, buyerId) => {
      const p = await coursePrice(ctx.db, id, buyerId);
      if (!p) return { refuse: 'This YuhCourse isn’t for sale.', code: 'notFound' };
      if (p === 'has') return { refuse: 'You already have this YuhCourse.', code: 'conflict' };
      return (await sellerProblem(ctx, p.teacherId)) ?? { title: p.title, amountMinor: await priceHere(ctx.db, buyerId, p.cents), sellerId: p.teacherId, sellerShare: creatorShares.market[(await byOwnLink(ctx.db, id, buyerId, ctx.now())) ? 'learnOwnLink' : 'learnThroughYuhshi'] };
    });
    onPaid('course', async ({ ctx, tx, order }) => {
      const c = (await tx.query<{ title: string }>('SELECT title FROM learn_courses WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [order.id]))[0];
      if (!c) throw new CantGive('This YuhCourse isn’t for sale any more.');
      await giveCourse(tx, order.userId, order.id, true, ctx.now(), await orderFor(tx, ctx.now(), order, 'file', 'course', order.id, c.title));
    });
  }
  sellTickets('exs_', {
    price: async (ctx, id, buyerId) => {
      const p = await seatPrice(ctx.db, buyerId, id, ctx.now());
      if (!p) return { refuse: 'This time can’t be booked any more. Choose another one.', code: 'notFound' };
      return (await sellerProblem(ctx, p.hostId)) ?? { title: p.title, amountMinor: await priceHere(ctx.db, buyerId, p.cents), sellerId: p.hostId, sellerShare: creatorShares.explore };
    },
    paid: async ({ ctx, tx, order }) => {
      const now = ctx.now();
      const said = await giveSeatIn(tx, order.userId, order.id, true, now);
      if (said !== 'given') throw new CantGive(said === 'full' ? 'The last place was taken while you were paying.' : said === 'over' ? 'This time was cancelled or has already finished.' : 'You can’t take a place at this time.');
      const s = (await tx.query<{ experience_id: string; title: string; starts_at: string | Date }>('SELECT s.experience_id, x.title, s.starts_at FROM explore_sessions s JOIN explore_experiences x ON x.id = s.experience_id WHERE s.id = $1', [order.id]))[0]!;
      await tx.query('UPDATE explore_people SET order_id = $3, back_until = $4 WHERE session_id = $1 AND user_id = $2', [order.id, order.userId, await orderFor(tx, now, order, 'session', 'place', s.experience_id, s.title), backUntil(s.starts_at, now).toISOString()]);
    },
  });
}

/**
 * Until when giving up a paid place brings all the money back (the owner, 2026-12-24): a day before it starts, or for an
 * hour after paying, whichever is later, and never past the start.
 */
export function backUntil(startsAt: string | Date, paidAt: string | Date): Date {
  const start = new Date(startsAt).getTime();
  return new Date(Math.max(start - X.paid.moneyBackHoursBefore * HOUR, Math.min(start, new Date(paidAt).getTime() + X.paid.moneyBackHoursAfterBooking * HOUR)));
}

/**
 * The thing paid for won't happen, or the guest gave it up in time: the whole amount goes back to the buyer. Only while
 * the partner still holds it and nothing was received; anything later is a problem a person decides. Once: a repeat
 * changes nothing. `tell`: who hears it from the order, when nothing else tells them.
 */
export async function cancelOrder(tx: Db, now: Date, orderId: string, by: 'buyer' | 'seller' | 'yuhshi', actorId: string | null, tell?: 'buyer' | 'seller'): Promise<boolean> {
  const o = (await tx.query<{ id: string; buyer_id: string; seller_id: string }>("UPDATE market_orders SET money = 'refund', review_until = NULL, updated_at = $2 WHERE id = $1 AND money = 'held' AND step IN ('placed', 'paid') RETURNING id, buyer_id, seller_id", [orderId, now.toISOString()]))[0];
  if (!o) return false;
  await recordStep(tx, now, o.id, 'cancelled', by, actorId);
  if (tell) await notify(tx, { userId: tell === 'buyer' ? o.buyer_id : o.seller_id, kind: 'order-moved', subject: o.id, now });
  return true;
}

/** Every minute: places whose session has happened are received, the ones that didn't happen are paid back, and a course whose money went back is gone. */
export async function sweepLearnSales(ctx: AppContext): Promise<{ received: number; back: number; gone: number }> {
  const now = ctx.now();
  let received = 0;
  let back = 0;
  const rows = await ctx.db.query<{ order_id: string; user_id: string; session_id: string; starts_at: string | Date; started_at: string | Date | null; ended_at: string | Date | null; cancelled_at: string | Date | null; minutes: number; blocked: boolean }>(
    `SELECT p.order_id, p.user_id, p.session_id, s.starts_at, s.started_at, s.ended_at, s.cancelled_at, x.minutes,
            EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = x.host_id AND b.blocked_id = p.user_id) OR (b.blocker_id = p.user_id AND b.blocked_id = x.host_id)) AS blocked
       FROM explore_people p JOIN explore_sessions s ON s.id = p.session_id JOIN explore_experiences x ON x.id = s.experience_id JOIN market_orders o ON o.id = p.order_id
      WHERE o.step = 'paid' AND o.money = 'held' ORDER BY s.starts_at LIMIT 500`,
  );
  for (const r of rows) {
    const ended = Boolean(r.ended_at) || now > overBy(r);
    // A block before it starts takes the place away, whoever blocked; nobody is told that.
    const lost = r.blocked && !r.started_at;
    await ctx.db.transaction(async (tx) => {
      // Held while it is decided: the guest or the host may be doing something with it at this very moment.
      if (!(await tx.query("SELECT 1 FROM market_orders WHERE id = $1 AND step = 'paid' AND money = 'held' FOR UPDATE", [r.order_id])).length) return;
      if (r.cancelled_at || lost || (ended && !r.started_at)) {
        if (!(await cancelOrder(tx, now, r.order_id, 'yuhshi', null, r.cancelled_at ? undefined : 'buyer'))) return;
        if (lost) await tx.query('UPDATE explore_people SET booked_at = NULL, paid = false, order_id = NULL WHERE session_id = $1 AND user_id = $2', [r.session_id, r.user_id]);
        back += 1;
      } else if (ended) {
        if (!(await recordStep(tx, now, r.order_id, 'delivered', 'yuhshi', null))) return;
        await tx.query('UPDATE market_orders SET review_until = $2 WHERE id = $1', [r.order_id, new Date(now.getTime() + orderKind('session').reviewWindowDays * DAY).toISOString()]);
        received += 1;
      }
    });
  }
  const gone = (await ctx.db.query("DELETE FROM learn_enrolments e USING market_orders o WHERE o.id = e.order_id AND o.money = 'refunded' RETURNING e.course_id")).length;
  await ctx.db.query('DELETE FROM learn_link_opens WHERE at < $1', [new Date(now.getTime() - L.course.paid.ownLink.days * DAY).toISOString()]);
  return { received, back, gone };
}
