import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { bandPriceUsd, newId, type PriceBand } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { placeByCode } from '@yuhshi/registers';
import { giving as GIFTS, gift as giftById, type Gift } from '@yuhshi/registers/gifts';
import { cashOutCents, cashOutMinimumPoints, giftChoiceAllowed, giftPoints, points as P, receiverPoints, roomSplit, spendFrom } from '@yuhshi/registers/points';
import { requireSession, requireUser } from '../auth';
import { decideGive, fraudSignals, type GiveRefusal } from '../giving-rules';
import { arrivesAs, nextLot, putBack, takeOne, unusedGifts } from '../gift-shop';
import { requireBothContacts, requireConfirmed } from '../sign-in';
import { requireStaffRole } from '../staff';
import { fail, type AppContext } from '../server';
import { givingSettings } from './giving';
import { notify } from './notifications';
import { balances } from './points';
import { people } from './posts';
import { activeLimit } from './safety';

/**
 * Send YuhGift with YuhPoints (owner, 2026-12-16: "Yes, with YuhPoints now"; registers/points.v1.json gifts; Master
 * Blueprint L25). A gift costs its value in the giver's price band at 1,000 YuhPoints = $1. Spending-only points go
 * first, then cashable ones, and what reaches the receiver keeps its source: only points that came from someone's real
 * payment can ever be cashed out. The receiver gets their plan's share (Free and Plus 85%, Pro 80%, Max, Fam and Life
 * 90%); the giver never sees it. Gifts go to other people's YuhGlints, YuhYarns and YuhLessons and in G-YuhGo, to one
 * person or to the room (50/50 host and speaker); never in two-person YuhGo, YuhHop, chats, messages or games. Every
 * Giving rule applies (L25, W4): age checks, receiving switched on, blocks, the countries' lawyer-confirmed switches,
 * restrictions, the self-pause and the new-account limit. Fraud signals never refuse a gift: it is held for a person.
 */
const G = P.gifts;
const S = GIFTS.safety.holds;
const DAY = 86_400_000;
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const month = (d: Date) => d.toISOString().slice(0, 7);

const REFUSALS: Record<GiveRefusal | 'giver-country-closed', string> = {
  'place-not-allowed': 'YuhGifts can’t be sent here.',
  'own-gift': 'You can’t send a YuhGift to yourself.',
  'age-check-giver': 'Finish the age check before sending YuhGifts.',
  'age-check-recipient': 'This person can’t receive YuhGifts yet.',
  blocked: 'You can’t send a YuhGift to this person.',
  'receiving-off': 'This person isn’t receiving YuhGifts.',
  'country-closed': 'YuhGifts aren’t open where this person lives yet.',
  'giver-country-closed': 'YuhGifts aren’t open in your country yet.',
  'giver-paused': 'You paused your gifts. They come back when your pause ends.',
  'giver-restricted': 'Gifts are paused on your account for now. See Account status in Safety.',
  'recipient-restricted': 'This person can’t receive YuhGifts right now.',
  'new-account-limit': 'New accounts can send up to $50 of YuhGifts to one person a day.',
};

type Person = { id: string; plan: string; country: string | null; age_checked_at: string | Date | null; created_at: string | Date };
async function person(db: Db, id: string): Promise<Person | null> {
  return (await db.query<Person>('SELECT id, pass_plan AS plan, country, age_checked_at, created_at FROM users WHERE id = $1', [id]))[0] ?? null;
}
async function blockedBetween(db: Db, a: string, b: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [a, b])).length > 0;
}

/** A gift's value in this person's price band, in US cents (the same figure the offer shows). */
export function bandCents(g: Gift, country: string | null): number {
  if (g.giftValueUsd === 0) return 0;
  const band = ((country && placeByCode(country)?.priceBand) || 'A') as PriceBand;
  return bandPriceUsd(Math.round(g.giftValueUsd * 100), band).minor;
}

/** Is Giving switched on for this country (buy, receive or convert)? Lawyer-confirmed switches only. */
const open = (ctx: AppContext, country: string | null, kind: 'buy' | 'receive' | 'convert') => ctx.givingOpen(country, kind);

/** Where the gift goes: who receives it, and the room's host and speaker for a room gift. */
type Target = { recipients: Array<{ id: string; role: 'host' | 'speaker' | null }>; placeId: string };
async function target(ctx: AppContext, giverId: string, b: { place: string; placeId: string; to: string | null; speakerId: string | null }): Promise<Target | string> {
  if (b.place === 'post') {
    const v = (await ctx.db.query<{ owner_id: string; status: string; visibility: string }>('SELECT owner_id, status, visibility FROM video_posts WHERE id = $1', [b.placeId]))[0];
    if (!v || v.status !== 'posted') return 'This video isn’t available.';
    return { recipients: [{ id: v.owner_id, role: null }], placeId: b.placeId };
  }
  if (b.place === 'group-call') {
    const room = (await ctx.db.query<{ host_id: string; ended_at: string | Date | null }>('SELECT host_id, ended_at FROM go_rooms WHERE id = $1', [b.placeId]))[0];
    if (!room || room.ended_at) return 'This call has ended.';
    const inside = new Set((await ctx.db.query<{ user_id: string }>("SELECT user_id FROM go_room_people WHERE room_id = $1 AND state = 'in'", [b.placeId])).map((r) => r.user_id));
    if (!inside.has(giverId)) return 'Join the call to send a YuhGift here.';
    if (b.to && b.to !== 'room') {
      if (!inside.has(b.to)) return 'This person isn’t in the call any more.';
      return { recipients: [{ id: b.to, role: null }], placeId: b.placeId };
    }
    // The room: the host, and half to the person speaking when it is sent (the host gets it all when nobody else is).
    const speaker = b.speakerId && b.speakerId !== room.host_id && inside.has(b.speakerId) ? b.speakerId : null;
    if (giverId === room.host_id && !speaker) return 'Choose who receives your YuhGift.';
    const recipients: Target['recipients'] = [];
    if (room.host_id !== giverId && inside.has(room.host_id)) recipients.push({ id: room.host_id, role: 'host' });
    if (speaker && speaker !== giverId) recipients.push({ id: speaker, role: 'speaker' });
    if (!recipients.length) return 'Choose who receives your YuhGift.';
    return { recipients, placeId: b.placeId };
  }
  return 'YuhGifts can’t be sent here.';
}

export function giftsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    /**
     * Send YuhGift. Body: gift, place ("post" or "group-call"), placeId, to (a person in the call, or "room"),
     * speakerId (who is speaking in the call when it is sent), confirm (true after "Send for 20,000 YuhPoints?"), pay
     * ("bought": one they bought in the Gift Shop, else YuhPoints).
     */
    app.post<{ Body: { gift?: unknown; place?: unknown; placeId?: unknown; to?: unknown; speakerId?: unknown; confirm?: unknown; pay?: unknown } }>('/v1/gifts/send', async (req, reply) => {
      const giverId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!giverId) return reply;
      const now = ctx.now();
      const b = req.body ?? {};
      let g: Gift;
      try {
        g = giftById(String(b.gift ?? ''));
      } catch {
        return fail(reply, 'notFound', 'This gift isn’t available.', { field: 'gift' });
      }
      const place = typeof b.place === 'string' ? b.place : '';
      const placeId = typeof b.placeId === 'string' ? b.placeId : '';
      if (!placeId) return fail(reply, 'invalid', 'Say where the YuhGift goes.', { field: 'placeId' });
      const giver = (await person(ctx.db, giverId))!;
      const t = await target(ctx, giverId, { place, placeId, to: typeof b.to === 'string' ? b.to : null, speakerId: typeof b.speakerId === 'string' ? b.speakerId : null });
      if (typeof t === 'string') return fail(reply, t.startsWith('YuhGifts can’t') ? 'forbidden' : 'notFound', t);

      const free = g.giftValueUsd === 0;
      // One they bought is worth what they paid for it, whatever it costs today.
      const lot = b.pay === 'bought' && !free ? await nextLot(ctx.db, giverId, g.id) : null;
      if (b.pay === 'bought' && !free && !lot) return fail(reply, 'conflict', `You have no ${g.name} left to send.`, { field: 'bought' });
      const cents = lot ? lot.each_minor : bandCents(g, giver.country);
      const cost = giftPoints(cents);
      // Buying with points is buying: the giver's country must be open (Thanks works everywhere).
      if (!free && !open(ctx, giver.country, 'buy')) return fail(reply, 'forbidden', REFUSALS['giver-country-closed']);
      if (free) {
        const today = Number((await ctx.db.query<{ n: number | string }>("SELECT count(DISTINCT send_id) AS n FROM gifts_given WHERE giver_id = $1 AND gift_id = $2 AND created_at >= $3", [giverId, g.id, `${now.toISOString().slice(0, 10)}T00:00:00.000Z`]))[0]?.n ?? 0);
        if (today >= G.thanks.perDay) return fail(reply, 'rateLimited', `You’ve sent ${G.thanks.perDay} Thanks today. More tomorrow.`);
      }

      // Every Giving rule, for each person it reaches.
      const settings = await givingSettings(ctx.db, giverId, now);
      const lastDay = new Date(now.getTime() - DAY).toISOString();
      const givenLastDay = Number((await ctx.db.query<{ n: number | string }>("SELECT coalesce(sum(from_spending + from_cashable + value_minor * 10), 0) AS n FROM gifts_given WHERE giver_id = $1 AND created_at >= $2 AND status <> 'returned'", [giverId, lastDay]))[0]?.n ?? 0) / P.pointsPerUsd;
      const last30 = Number((await ctx.db.query<{ n: number | string }>("SELECT coalesce(sum(from_spending + from_cashable + value_minor * 10), 0) AS n FROM gifts_given WHERE giver_id = $1 AND created_at >= $2 AND created_at < $3 AND status <> 'returned'", [giverId, new Date(now.getTime() - 31 * DAY).toISOString(), lastDay]))[0]?.n ?? 0) / P.pointsPerUsd / 30;
      const shares = t.recipients.length === 2 ? roomSplit(cost, true) : { host: cost, speaker: 0 };
      const plan: Array<{ id: string; role: 'host' | 'speaker' | null; cost: number; receiverPlan: string; receiverCountry: string | null; review: string[]; holdDays: number }> = [];
      let confirm = false;
      for (const r of t.recipients) {
        const to = await person(ctx.db, r.id);
        if (!to) return fail(reply, 'notFound', 'This person isn’t on YuhShi any more.');
        const part = t.recipients.length === 2 ? (r.role === 'speaker' ? shares.speaker : shares.host) : cost;
        const toSettings = await givingSettings(ctx.db, r.id, now);
        const toGiver = Number((await ctx.db.query<{ n: number | string }>("SELECT coalesce(sum(from_spending + from_cashable + value_minor * 10), 0) AS n FROM gifts_given WHERE giver_id = $1 AND recipient_id = $2 AND created_at >= $3 AND status <> 'returned'", [giverId, r.id, lastDay]))[0]?.n ?? 0) / P.pointsPerUsd;
        const circle = (await ctx.db.query("SELECT 1 FROM gifts_given WHERE giver_id = $1 AND recipient_id = $2 AND created_at >= $3 AND status <> 'returned' LIMIT 1", [r.id, giverId, new Date(now.getTime() - GIFTS.safety.review.circleDays * DAY).toISOString()])).length > 0;
        const d = decideGive({
          place,
          giverId,
          recipientId: r.id,
          valueUsd: part / P.pointsPerUsd,
          now,
          giverAgeChecked: Boolean(giver.age_checked_at),
          recipientAgeChecked: Boolean(to.age_checked_at),
          blockedEitherWay: await blockedBetween(ctx.db, giverId, r.id),
          recipientReceiving: toSettings.receiving,
          // Thanks works everywhere (gifts register countriesNote).
          recipientCountryReceive: free || open(ctx, to.country, 'receive'),
          giverRestricted: Boolean(await activeLimit(ctx.db, giverId, now, 'gifts')),
          recipientRestricted: Boolean(await activeLimit(ctx.db, r.id, now)),
          giverPausedUntil: settings.pausedUntil ? new Date(settings.pausedUntil) : null,
          giverAccountCreatedAt: new Date(giver.created_at),
          givenToRecipientLastDayUsd: toGiver,
          recipientGiftsBefore: Number((await ctx.db.query<{ n: number | string }>("SELECT count(*) AS n FROM gifts_given WHERE recipient_id = $1 AND paid_with = 'money' AND status <> 'returned'", [r.id]))[0]!.n),
          // Points carry no card and no stolen payment: the signals that can apply are a circle and a sudden spike.
          signals: fraudSignals({ sameDevice: false, sameCard: false, linkedAccounts: false, recipientGaveToGiverRecently: circle, givenLastDayUsd: givenLastDay + cost / P.pointsPerUsd, averageDailyLast30Usd: last30, paymentRisk: false }),
        });
        if (!d.ok) return fail(reply, d.reason === 'age-check-giver' ? 'ageCheckNeeded' : 'forbidden', REFUSALS[d.reason], { field: d.reason });
        confirm ||= cost / P.pointsPerUsd >= GIFTS.safety.confirmAtUsd;
        plan.push({ id: r.id, role: r.role, cost: part, receiverPlan: to.plan, receiverCountry: to.country, review: d.review, holdDays: d.review.length ? S.reviewDays : d.holdDays });
      }
      if (confirm && b.confirm !== true) return reply.send({ ok: true, sent: false, needsConfirm: true, points: cost });

      const sendId = newId('giftSend');
      const held = !free && plan.some((p) => p.review.length > 0);
      const result = await ctx.db.transaction(async (tx) => {
        await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [giverId]);
        if (lot) {
          if (!(await takeOne(tx, lot.order_id))) return null;
          const given: string[] = [];
          let rest = cents;
          for (const [i, p] of plan.entries()) {
            // Whole cents: the host has the odd one, as with points.
            const value = plan.length === 1 ? cents : i === plan.length - 1 ? rest : roomSplit(cents, true)[p.role === 'speaker' ? 'speaker' : 'host'];
            rest -= value;
            const id = newId('giftGiven', now.getTime() + i);
            given.push(id);
            const how = await arrivesAs(ctx, tx, { id: p.id, plan: p.receiverPlan, country: p.receiverCountry }, giftPoints(value));
            await tx.query(
              `INSERT INTO gifts_given (id, send_id, gift_id, giver_id, recipient_id, place, place_id, room_role, paid_with, lot_id, value_minor, received, arrives, cash_minor, status, created_at, ready_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'money', $9, $10, $11, $12, $13, $14, $15, $16)`,
              [id, sendId, g.id, giverId, p.id, place, t.placeId, p.role, lot.order_id, value, receiverPoints(giftPoints(value), p.receiverPlan), how.arrives, how.cashMinor, held ? 'held' : 'given', now.toISOString(), new Date(now.getTime() + p.holdDays * DAY).toISOString()],
            );
            if (held) await tx.query('INSERT INTO gift_reviews (id, given_id, giver_id, recipient_id, signals, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('giftReview'), id, giverId, p.id, [...new Set(plan.flatMap((x) => x.review))].join(','), now.toISOString()]);
          }
          return given;
        }
        const paid = spendFrom(await balances(tx, giverId), cost);
        if (!paid) return null;
        const at = now.toISOString();
        // Each person's part takes its share of each bucket (spending-only first, then cashable).
        const parts = plan.length === 2 ? [roomSplit(paid.spending, true), roomSplit(paid.cashable, true)] : null;
        const given: string[] = [];
        for (const [i, p] of plan.entries()) {
          const spending = parts ? (p.role === 'speaker' ? parts[0]!.speaker : parts[0]!.host) : paid.spending;
          const cashable = parts ? (p.role === 'speaker' ? parts[1]!.speaker : parts[1]!.host) : paid.cashable;
          const id = newId('giftGiven', now.getTime() + i);
          given.push(id);
          const received = receiverPoints(spending, p.receiverPlan) + receiverPoints(cashable, p.receiverPlan);
          await tx.query(
            `INSERT INTO gifts_given (id, send_id, gift_id, giver_id, recipient_id, place, place_id, room_role, from_spending, from_cashable, received, status, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [id, sendId, g.id, giverId, p.id, place, t.placeId, p.role, spending, cashable, received, held ? 'held' : 'given', at],
          );
          const line = (user: string, amount: number, source: string, rule: string) =>
            amount !== 0 ? tx.query('INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [newId('points'), user, amount, source, rule, id, at]) : Promise.resolve([]);
          await line(giverId, -spending, 'spent', 'gift-sent');
          await line(giverId, -cashable, 'spent-cashable', 'gift-sent-cashable');
          if (held) {
            await tx.query('INSERT INTO gift_reviews (id, given_id, giver_id, recipient_id, signals, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('giftReview'), id, giverId, p.id, [...new Set(plan.flatMap((x) => x.review))].join(','), at]);
          } else {
            await line(p.id, receiverPoints(spending, p.receiverPlan), 'gift-from-points', 'gift-received');
            await line(p.id, receiverPoints(cashable, p.receiverPlan), 'gift-paid', 'gift-received-paid');
          }
        }
        return given;
      });
      if (!result && lot) return fail(reply, 'conflict', `You have no ${g.name} left to send.`, { field: 'bought' });
      if (!result) return fail(reply, 'conflict', `You need ${cost.toLocaleString('en')} YuhPoints for ${g.name}.`, { field: 'points' });
      if (!held) for (const p of plan) await notify(ctx.db, { userId: p.id, kind: 'gift-received', subject: sendId, actorId: giverId, now, link: place === 'post' ? { videoId: t.placeId } : {} });
      const left = await balances(ctx.db, giverId);
      // The giver sees the gift, who it reached and their own balance; never what anyone received.
      return reply.send({ ok: true, sent: true, sendId, gift: g.id, points: cost, to: plan.map((p) => ({ userId: p.id, role: p.role })), held, balance: left.spending + left.cashable, ...(lot ? { owned: (await unusedGifts(ctx.db, giverId, now)).find((x) => x.gift === g.id)?.left ?? 0 } : {}) });
    });

    // The receiver's choice for gifts paid with money: cashable points or kept for a cash payout (Pro and above).
    app.post<{ Body: { choice?: unknown } }>('/v1/me/gifts/choice', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const plan = (await person(ctx.db, userId))!.plan;
      const choice = typeof req.body?.choice === 'string' ? req.body.choice : '';
      if (!giftChoiceAllowed(plan, choice)) return fail(reply, 'invalid', choice === 'cash' ? 'Cash comes with YuhPass Pro and above.' : 'Choose YuhPoints or cash.', { field: 'choice' });
      await ctx.db.query(
        `INSERT INTO giving_settings (user_id, gift_choice, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET gift_choice = $2, updated_at = $3`,
        [userId, choice, ctx.now().toISOString()],
      );
      return reply.send({ ok: true, choice });
    });

    /**
     * Cash out: cashable points only (from gifts someone paid money for), YuhPass Pro and above, once a calendar month,
     * from $10, where the country's lawyer-confirmed convert switch is on. Money: both contacts and "Confirm it's you".
     * The licensed payout partner pays; the request waits for it and shows its state honestly.
     */
    app.post<{ Body: { points?: unknown } }>('/v1/me/points/cash-out', async (req, reply) => {
      const session = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!session) return reply;
      const userId = session.userId;
      const now = ctx.now();
      const u = (await person(ctx.db, userId))!;
      const pts = req.body?.points;
      if (!u.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Finish the age check before cashing out.');
      if (cashOutMinimumPoints(u.plan) === null) return fail(reply, 'forbidden', 'Cash-out comes with YuhPass Pro and above.');
      if (!open(ctx, u.country, 'convert')) return fail(reply, 'forbidden', 'Cash-out isn’t open in your country yet.');
      if (await activeLimit(ctx.db, userId, now, 'gifts')) return fail(reply, 'forbidden', 'Gifts are paused on your account for now. See Account status in Safety.');
      if (typeof pts !== 'number' || !Number.isSafeInteger(pts)) return fail(reply, 'invalid', 'Choose how many YuhPoints to cash out.', { field: 'points' });
      const cents = cashOutCents(u.plan, pts);
      if (cents === null) return fail(reply, 'invalid', `Cash out at least ${cashOutMinimumPoints(u.plan)!.toLocaleString('en')} YuhPoints ($${P.cashOut.minimumUsd}).`, { field: 'points' });
      if (!(await requireBothContacts(ctx.db, userId, reply))) return reply;
      if (!(await requireConfirmed(ctx.db, now, session.sessionId, reply))) return reply;
      const done = await ctx.db.transaction(async (tx) => {
        await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
        if ((await tx.query('SELECT 1 FROM points_payouts WHERE user_id = $1 AND month = $2', [userId, month(now)])).length) return 'month';
        if ((await balances(tx, userId)).cashable < pts) return 'balance';
        const id = newId('payout', now.getTime());
        await tx.query("INSERT INTO points_payouts (id, user_id, points, amount_minor, month, status, requested_at) VALUES ($1, $2, $3, $4, $5, 'requested', $6)", [id, userId, pts, cents, month(now), now.toISOString()]);
        await tx.query("INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, 'cashed-out', 'cash-out', $4, $5)", [newId('points'), userId, -pts, id, now.toISOString()]);
        return id;
      });
      if (done === 'month') return fail(reply, 'conflict', 'You’ve already cashed out this month. You can again next month.');
      if (done === 'balance') return fail(reply, 'conflict', 'You don’t have that many YuhPoints that can be cashed out.', { field: 'points' });
      return reply.send({ ok: true, payoutId: done, points: pts, amountMinor: cents, currency: 'USD', status: 'requested' });
    });

    // Staff (safety role): gifts held for review. Release gives the receivers their points; Return gives the giver back.
    app.get('/internal/v1/gifts/held', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const rows = await ctx.db.query<{ send_id: string; gift_id: string; giver_id: string; recipient_id: string; place: string; place_id: string; from_spending: number; from_cashable: number; value_minor: number; created_at: string | Date; signals: string }>(
        `SELECT g.send_id, g.gift_id, g.giver_id, g.recipient_id, g.place, g.place_id, g.from_spending, g.from_cashable, g.value_minor, g.created_at, r.signals
           FROM gifts_given g JOIN gift_reviews r ON r.given_id = g.id AND r.status = 'open'
          WHERE g.status = 'held' ORDER BY g.created_at, g.id LIMIT 200`,
      );
      const who = await people(ctx.db, [...new Set(rows.flatMap((r) => [r.giver_id, r.recipient_id]))], ctx.now());
      const name = (id: string) => who.get(id)?.username ?? null;
      const sends = new Map<string, { sendId: string; gift: string; from: string | null; to: Array<string | null>; place: string; placeId: string; points: number; at: string | null; signals: string[] }>();
      for (const r of rows) {
        const s = sends.get(r.send_id) ?? { sendId: r.send_id, gift: r.gift_id, from: name(r.giver_id), to: [], place: r.place, placeId: r.place_id, points: 0, at: iso(r.created_at), signals: r.signals.split(',').filter(Boolean) };
        s.to.push(name(r.recipient_id));
        s.points += r.from_spending + r.from_cashable + r.value_minor * 10;
        sends.set(r.send_id, s);
      }
      return reply.send({ ok: true, items: [...sends.values()] });
    });
    const decide = async (release: boolean, req: FastifyRequest<{ Params: { sendId: string } }>, reply: FastifyReply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const now = ctx.now();
      const at = now.toISOString();
      const rows = await ctx.db.query<{ id: string; giver_id: string; recipient_id: string; from_spending: number; from_cashable: number; lot_id: string | null; created_at: string | Date; place: string; place_id: string }>("SELECT id, giver_id, recipient_id, from_spending, from_cashable, lot_id, created_at, place, place_id FROM gifts_given WHERE send_id = $1 AND status = 'held'", [req.params.sendId]);
      if (!rows.length) return fail(reply, 'notFound', 'There is no held gift with this id.');
      if (rows.some((r) => r.giver_id === staffId || r.recipient_id === staffId)) return fail(reply, 'forbidden', 'Someone else must decide on a gift you’re part of.');
      await ctx.db.transaction(async (tx) => {
        const lotId = rows[0]!.lot_id;
        if (lotId) {
          // Decided once, even by two people at the same moment. Let go: its worth still waits for the usual hold.
          let moved = 0;
          for (const r of rows) {
            const first = Number((await tx.query<{ n: number | string }>("SELECT count(*) AS n FROM gifts_given WHERE recipient_id = $1 AND paid_with = 'money' AND status <> 'returned' AND created_at < $2", [r.recipient_id, new Date(r.created_at).toISOString()]))[0]!.n) < S.firstGiftsCount;
            const ready = new Date(new Date(r.created_at).getTime() + (first ? S.firstGiftsDays : S.webDays) * DAY);
            moved += (await tx.query("UPDATE gifts_given SET status = $2, decided_at = $3, ready_at = $4 WHERE id = $1 AND status = 'held' RETURNING id", [r.id, release ? 'given' : 'returned', at, ready.toISOString()])).length;
            await tx.query("UPDATE gift_reviews SET status = $2, decided_at = $3, reviewer_id = $4 WHERE given_id = $1 AND status = 'open'", [r.id, release ? 'released' : 'returned', at, staffId]);
          }
          if (moved && !release) await putBack(tx, lotId, now);
          return;
        }
        for (const r of rows) {
          const line = (user: string, amount: number, source: string, rule: string) =>
            amount !== 0 ? tx.query('INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING', [newId('points'), user, amount, source, rule, r.id, at]) : Promise.resolve([]);
          if (release) {
            const plan = (await person(tx, r.recipient_id))?.plan ?? 'free';
            await line(r.recipient_id, receiverPoints(r.from_spending, plan), 'gift-from-points', 'gift-received');
            await line(r.recipient_id, receiverPoints(r.from_cashable, plan), 'gift-paid', 'gift-received-paid');
            await tx.query("UPDATE gifts_given SET status = 'given', decided_at = $2 WHERE id = $1", [r.id, at]);
          } else {
            await line(r.giver_id, r.from_spending, 'spent', 'gift-returned');
            await line(r.giver_id, r.from_cashable, 'spent-cashable', 'gift-returned-cashable');
            await tx.query("UPDATE gifts_given SET status = 'returned', decided_at = $2 WHERE id = $1", [r.id, at]);
          }
          await tx.query("UPDATE gift_reviews SET status = $2, decided_at = $3, reviewer_id = $4 WHERE given_id = $1 AND status = 'open'", [r.id, release ? 'released' : 'returned', at, staffId]);
        }
      });
      if (release) for (const r of rows) await notify(ctx.db, { userId: r.recipient_id, kind: 'gift-received', subject: req.params.sendId, actorId: rows[0]!.giver_id, now, link: r.place === 'post' ? { videoId: r.place_id } : {} });
      return reply.send({ ok: true });
    };
    app.post<{ Params: { sendId: string } }>('/internal/v1/gifts/:sendId/release', (req, reply) => decide(true, req, reply));
    app.post<{ Params: { sendId: string } }>('/internal/v1/gifts/:sendId/return', (req, reply) => decide(false, req, reply));
  };
}

/** Gifts sent in a G-YuhGo room in the last few seconds, for the moment everyone in the call sees (never a value). */
export async function recentRoomGifts(db: Db, roomId: string, now: Date) {
  const rows = await db.query<{ send_id: string; gift_id: string; giver_id: string; recipient_id: string; room_role: string | null; created_at: string | Date }>(
    "SELECT send_id, gift_id, giver_id, recipient_id, room_role, created_at FROM gifts_given WHERE place = 'group-call' AND place_id = $1 AND status = 'given' AND created_at >= $2 ORDER BY created_at, id",
    [roomId, new Date(now.getTime() - G.recentSeconds * 1000).toISOString()],
  );
  const sends = new Map<string, { sendId: string; gift: string; from: string; to: string[]; room: boolean; at: string }>();
  for (const r of rows) {
    const s = sends.get(r.send_id) ?? { sendId: r.send_id, gift: r.gift_id, from: r.giver_id, to: [], room: r.room_role !== null, at: new Date(r.created_at).toISOString() };
    s.to.push(r.recipient_id);
    sends.set(r.send_id, s);
  }
  return [...sends.values()];
}
