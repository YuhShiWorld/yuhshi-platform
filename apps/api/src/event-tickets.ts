/**
 * Tickets for YuhEvents and YuhAddon Event Extras (registers/events.v1.json tickets, extras), through the one checkout
 * (entitlements.ts) and the one kind of order (market/orders.ts). The partner holds what was paid until the event has
 * happened; an event that is cancelled, or that its host never opened, is paid back in full by itself.
 */
import { accountName, creatorShares, money, planNames, planPrices, type ErrorCode } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { orderKind } from '@yuhshi/registers';
import { listPriceCents } from '@yuhshi/registers/billing';
import { capacityFor, endsBy, ticketBackUntil, ticketsOnSale } from '@yuhshi/registers/events';
import { bandOf, priceIn } from '@yuhshi/registers/market';
import { CantGive, onPaid, onPrice, post, priceSource } from './entitlements';
import { cancelOrder, placePaidOrder, recordStep } from './market/orders';
import { notify } from './modules/notifications';
import { giveBack } from './refunds';
import type { AppContext } from './server';
import { sellTickets } from './tickets';

const DAY = 86_400_000;
type Row = {
  id: string; host_id: string; title: string; starts_at: string | Date; minutes: number; extras: boolean; price_cents: number | null;
  cancelled_at: string | Date | null; started_at: string | Date | null; ended_at: string | Date | null;
};
const ROW = 'id, host_id, title, starts_at, minutes, extras, price_cents, cancelled_at, started_at, ended_at';

const countryOf = async (db: Db, userId: string) => (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
/** What one ticket costs this person: the host's price at the price level of their own country, never more. */
export const ticketPriceHere = async (db: Db, userId: string, cents: number): Promise<number> => priceIn(cents, bandOf(await countryOf(db, userId)));

const overAt = (e: Row, now: Date) => Boolean(e.cancelled_at || e.ended_at) || now > endsBy({ startsAt: new Date(e.starts_at), minutes: e.minutes });

export type Place = 'given' | 'full' | 'over' | 'removed' | 'blocked';
/**
 * Gives someone a place, inside a transaction: free ones when they tap Going, tickets only from the payment door after a
 * confirmed payment. The event's row is held while the places are counted, so two people never get the last one.
 */
export async function takePlace(tx: Db, userId: string, eventId: string, now: Date): Promise<Place> {
  const e = (await tx.query<Row>(`SELECT ${ROW} FROM yuh_events WHERE id = $1 FOR UPDATE`, [eventId]))[0];
  if (!e || overAt(e, now)) return 'over';
  if ((await tx.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [e.host_id, userId])).length) return 'blocked';
  const me = (await tx.query<{ going_at: unknown; removed_at: unknown }>('SELECT going_at, removed_at FROM yuh_event_people WHERE event_id = $1 AND user_id = $2', [e.id, userId]))[0];
  if (me?.removed_at) return 'removed';
  if (me?.going_at) return 'given';
  if (Number((await tx.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_event_people WHERE event_id = $1 AND going_at IS NOT NULL', [e.id]))[0]!.n) >= capacityFor(e.extras)) return 'full';
  await tx.query('INSERT INTO yuh_event_people (event_id, user_id, going_at) VALUES ($1, $2, $3) ON CONFLICT (event_id, user_id) DO UPDATE SET going_at = $3', [e.id, userId, now.toISOString()]);
  return 'given';
}

/** Why this host can't sell right now, or null. With real money their identity and payout account are checked first. */
async function hostProblem(ctx: AppContext, hostId: string): Promise<{ refuse: string; code: ErrorCode } | null> {
  const s = (await ctx.db.query<{ identity_at: unknown; payout_at: unknown; paused_at: unknown }>('SELECT identity_at, payout_at, paused_at FROM market_sellers WHERE user_id = $1', [hostId]))[0];
  if (s?.paused_at) return { refuse: 'Tickets for this event can’t be bought right now.', code: 'conflict' };
  if (ctx.environment !== 'test' && !(s?.identity_at && s.payout_at)) return { refuse: 'Tickets can’t be bought yet. The host is still being checked.', code: 'notOpenYet' };
  return null;
}

type CanSee = (db: Db, eventId: string, userId: string) => Promise<boolean>;
/** Called as the server starts. `canSee`: whether a person may see an event at all (modules/events.ts). */
export function sellEvents(canSee: CanSee): void {
  sellTickets('yev_', {
    price: async (ctx, id, buyerId) => {
      const now = ctx.now();
      const e = (await ctx.db.query<Row>(`SELECT ${ROW} FROM yuh_events WHERE id = $1`, [id]))[0];
      if (!e?.price_cents || e.host_id === buyerId || !(await canSee(ctx.db, id, buyerId))) return { refuse: 'This ticket isn’t for sale.', code: 'notFound', why: 'gone' };
      if (e.cancelled_at) return { refuse: 'This event was cancelled.', code: 'conflict', why: 'cancelled' };
      if (e.ended_at || !ticketsOnSale({ startsAt: new Date(e.starts_at), minutes: e.minutes, now })) return { refuse: 'This event has finished.', code: 'conflict', why: 'gone' };
      const me = (await ctx.db.query<{ going_at: unknown; removed_at: unknown; paid: boolean }>('SELECT going_at, removed_at, paid FROM yuh_event_people WHERE event_id = $1 AND user_id = $2', [id, buyerId]))[0];
      if (me?.removed_at) return { refuse: 'This ticket isn’t for sale.', code: 'notFound', why: 'gone' };
      if (me?.paid) return { refuse: 'You already have a ticket for this event.', code: 'conflict' };
      if (Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_event_people WHERE event_id = $1 AND going_at IS NOT NULL', [id]))[0]!.n) >= capacityFor(e.extras)) return { refuse: 'This event is full.', code: 'conflict', why: 'soldOut' };
      return (await hostProblem(ctx, e.host_id)) ?? { title: e.title, amountMinor: await ticketPriceHere(ctx.db, buyerId, e.price_cents), sellerId: e.host_id, sellerShare: creatorShares.eventTickets, when: new Date(e.starts_at) };
    },
    paid: async ({ ctx, tx, order }) => {
      const now = ctx.now();
      const said = await takePlace(tx, order.userId, order.id, now);
      if (said === 'full') throw new CantGive('The last ticket was sold while you were paying.', 'soldOut');
      if (said === 'over') throw new CantGive('This event was cancelled or has already finished.', 'cancelled');
      if (said !== 'given') throw new CantGive('You can’t have a ticket for this event.', 'gone');
      const e = (await tx.query<Row>(`SELECT ${ROW} FROM yuh_events WHERE id = $1`, [order.id]))[0]!;
      // Two payments at once for the same ticket: the second one goes back.
      if ((await tx.query('SELECT 1 FROM yuh_event_people WHERE event_id = $1 AND user_id = $2 AND paid', [e.id, order.userId])).length) throw new CantGive('You already have a ticket for this event.', 'owned');
      const placed = await placePaidOrder(tx, now, { kind: 'ticket', subjectId: e.id, buyerId: order.userId, sellerId: e.host_id, title: e.title, way: 'ticket', terms: null, amount: order.amountMinor, currency: order.currency, sellerGets: order.sellerMinor, paymentRef: order.orderId });
      await tx.query('UPDATE yuh_event_people SET paid = true, order_id = $3, back_until = $4 WHERE event_id = $1 AND user_id = $2', [e.id, order.userId, placed.order.id, ticketBackUntil(new Date(e.starts_at)).toISOString()]);
    },
  });
  if (priceSource('event-extras')) return;
  onPrice('event-extras', async (ctx, id, buyerId) => {
    const e = (await ctx.db.query<Row>(`SELECT ${ROW} FROM yuh_events WHERE id = $1 AND host_id = $2`, [id, buyerId]))[0];
    if (!e) return { refuse: 'Only the host can add this to an event.', code: 'notFound' };
    if (e.extras) return { refuse: 'This event already has it.', code: 'conflict' };
    if (overAt(e, ctx.now())) return { refuse: 'This event has finished or been cancelled.', code: 'conflict' };
    return { title: planNames.addon.eventExtras, option: e.title, amountMinor: listPriceCents(planPrices.addon.eventExtras, bandOf(await countryOf(ctx.db, buyerId))) };
  });
  onPaid('event-extras', async ({ ctx, tx, order }) => {
    const e = (await tx.query<Row>(`SELECT ${ROW} FROM yuh_events WHERE id = $1 AND host_id = $2 FOR UPDATE`, [order.id, order.userId]))[0];
    if (!e || overAt(e, ctx.now())) throw new CantGive('This event finished or was cancelled while you were paying.', 'cancelled');
    if (e.extras) throw new CantGive('This event already has it.', 'owned');
    await tx.query('UPDATE yuh_events SET extras = true, extras_order_id = $2 WHERE id = $1', [e.id, order.orderId]);
  });
}

/** The host cancels: everyone who has a ticket gets all of it back, in the same step as the cancelling. */
export async function cancelTickets(tx: Db, now: Date, eventId: string, hostId: string): Promise<void> {
  for (const p of await tx.query<{ order_id: string }>('SELECT order_id FROM yuh_event_people WHERE event_id = $1 AND order_id IS NOT NULL', [eventId])) await cancelOrder(tx, now, p.order_id, 'seller', hostId);
}

export type GivenUp = 'free' | 'back' | 'noMoney' | 'late';
/** Someone gives their place up. 'late': it's too late for the money, and they haven't said they know. */
export async function giveUpPlace(tx: Db, now: Date, eventId: string, userId: string, noMoney: boolean): Promise<GivenUp> {
  const me = (await tx.query<{ order_id: string | null; back_until: string | Date | null }>('SELECT order_id, back_until FROM yuh_event_people WHERE event_id = $1 AND user_id = $2 FOR UPDATE', [eventId, userId]))[0];
  if (me?.order_id && me.back_until && new Date(me.back_until) > now && (await cancelOrder(tx, now, me.order_id, 'buyer', userId))) {
    await tx.query('UPDATE yuh_event_people SET going_at = NULL, paid = false, order_id = NULL, back_until = NULL WHERE event_id = $1 AND user_id = $2', [eventId, userId]);
    return 'back';
  }
  if (me?.order_id && !noMoney) return 'late';
  // Too late for the money: the ticket stays theirs, so they can take their place again while there is room.
  await tx.query('UPDATE yuh_event_people SET going_at = NULL WHERE event_id = $1 AND user_id = $2', [eventId, userId]);
  return me?.order_id ? 'noMoney' : 'free';
}

/** YuhAddon Event Extras for an event that never opened: all of it back to the host. */
async function refundExtras(ctx: AppContext, orderId: string): Promise<boolean> {
  const now = ctx.now();
  const mine = await ctx.db.transaction(async (tx) => {
    const o = (await tx.query<{ id: string; amount_minor: number; currency: string }>("UPDATE pay_orders SET status = 'refunding', note = 'This event didn’t happen.', note_why = 'cancelled' WHERE id = $1 AND status = 'paid' RETURNING id, amount_minor, currency", [orderId]))[0];
    if (!o) return false;
    await tx.query('UPDATE pay_owned SET removed_at = $2 WHERE order_id = $1 AND removed_at IS NULL', [o.id, now.toISOString()]);
    if (o.amount_minor > 0)
      await post(tx, `${o.id}:taken-back`, o.id, [
        { account: accountName('yuhshi', 'sales-event-extras'), amount: money(o.amount_minor, o.currency) },
        { account: accountName('yuhshi', 'to-give-back'), amount: money(-o.amount_minor, o.currency) },
      ], now);
    return true;
  });
  // A partner that doesn't answer now is asked again by the clock.
  if (mine) await giveBack(ctx, orderId).catch(() => undefined);
  return mine;
}

/** Every minute: tickets of events that happened are received, and everything paid for an event that didn't is given back. */
export async function sweepTickets(ctx: AppContext): Promise<{ received: number; back: number; extras: number }> {
  const now = ctx.now();
  let received = 0;
  let back = 0;
  let extras = 0;
  const rows = await ctx.db.query<{ order_id: string; user_id: string; event_id: string; blocked: boolean } & Pick<Row, 'starts_at' | 'minutes' | 'started_at' | 'ended_at' | 'cancelled_at'>>(
    `SELECT p.order_id, p.user_id, p.event_id, e.starts_at, e.minutes, e.started_at, e.ended_at, e.cancelled_at,
            EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = e.host_id AND b.blocked_id = p.user_id) OR (b.blocker_id = p.user_id AND b.blocked_id = e.host_id)) AS blocked
       FROM yuh_event_people p JOIN yuh_events e ON e.id = p.event_id JOIN market_orders o ON o.id = p.order_id
      WHERE o.step = 'paid' AND o.money = 'held'
        AND (e.cancelled_at IS NOT NULL OR e.ended_at IS NOT NULL OR e.starts_at < $1
             OR EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = e.host_id AND b.blocked_id = p.user_id) OR (b.blocker_id = p.user_id AND b.blocked_id = e.host_id)))
      ORDER BY e.starts_at LIMIT 1000`,
    [now.toISOString()],
  );
  for (const r of rows) {
    const ended = Boolean(r.ended_at) || now > endsBy({ startsAt: new Date(r.starts_at), minutes: r.minutes });
    // A block before it starts takes the ticket away, whoever blocked; nobody is told that.
    const lost = r.blocked && !r.started_at;
    await ctx.db.transaction(async (tx) => {
      if (r.cancelled_at || lost || (ended && !r.started_at)) {
        if (!(await cancelOrder(tx, now, r.order_id, 'yuhshi', null))) return;
        // A cancelled event is told by the event itself.
        if (!r.cancelled_at) await notify(tx, { userId: r.user_id, kind: 'order-moved', subject: r.order_id, now });
        if (lost) await tx.query('UPDATE yuh_event_people SET going_at = NULL, paid = false, order_id = NULL, back_until = NULL WHERE event_id = $1 AND user_id = $2', [r.event_id, r.user_id]);
        back += 1;
      } else if (ended) {
        // Held while it is decided: the buyer or the host may be doing something with it at this very moment.
        if (!(await tx.query("SELECT 1 FROM market_orders WHERE id = $1 AND step = 'paid' AND money = 'held' FOR UPDATE", [r.order_id])).length) return;
        if (!(await recordStep(tx, now, r.order_id, 'delivered', 'yuhshi', null))) return;
        await tx.query('UPDATE market_orders SET review_until = $2 WHERE id = $1', [r.order_id, new Date(now.getTime() + orderKind('ticket').reviewWindowDays * DAY).toISOString()]);
        received += 1;
      }
    });
  }
  for (const e of await ctx.db.query<Row & { extras_order_id: string }>(`SELECT ${ROW.split(', ').map((c) => `e.${c}`).join(', ')}, e.extras_order_id FROM yuh_events e JOIN pay_orders o ON o.id = e.extras_order_id AND o.status = 'paid' WHERE e.started_at IS NULL AND (e.cancelled_at IS NOT NULL OR e.starts_at < $1) LIMIT 200`, [now.toISOString()]))
    if (overAt(e, now) && (await refundExtras(ctx, e.extras_order_id))) extras += 1;
  return { received, back, extras };
}
