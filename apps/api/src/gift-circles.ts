/**
 * Gift Circles (registers/gift-circles.v1.json): several people each give a part of one bigger gift. A part is paid with
 * YuhPoints or, in the one checkout, with money, and waits here until every part is in. Then each part goes to its
 * receiver as an ordinary gift, with every rule, hold and look a gift has. Not full in time: everyone gets theirs back.
 */
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { giving as G, gift as giftById } from '@yuhshi/registers/gifts';
import { circleSale, partCents, progressOf, putChoices, type CircleReason } from '@yuhshi/registers/gift-circles';
import { giftMinimumPaymentUsd, giftPaymentMethodFor } from '@yuhshi/registers/partners';
import { giftPoints, points as P, receiverPoints, spendFrom } from '@yuhshi/registers/points';
import { accountName, money } from '@yuhshi/contracts';
import { CantGive, post, type NotSold } from './entitlements';
import { arrivesAs, mayBuy, refundLots, shopPrice } from './gift-shop';
import { decideGive, fraudSignals, type GiveRefusal } from './giving-rules';
import { givingSettings } from './modules/giving';
import { notify } from './modules/notifications';
import { balances } from './modules/points';
import { activeLimit } from './modules/safety';
import type { AppContext } from './server';

const DAY = 86_400_000;
export type Circle = { id: string; starter_id: string; receiver_id: string; gift_id: string; reason: CircleReason; parts: number; state: 'open' | 'given' | 'ended'; at: string | Date; ends_at: string | Date; done_at: string | Date | null };
type PartRow = { id: string; circle_id: string; user_id: string; parts: number; lot_id: string | null; from_spending: number; from_cashable: number; value_minor: number; state: 'in' | 'given' | 'back'; at: string | Date };

export const circleOf = async (db: Db, id: string, lock = false): Promise<Circle | null> => (await db.query<Circle>(`SELECT * FROM gift_circles WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]))[0] ?? null;
const partsIn = (db: Db, id: string) => db.query<PartRow>("SELECT * FROM gift_circle_parts WHERE circle_id = $1 AND state = 'in' ORDER BY at, id", [id]);
const sum = (l: readonly { parts: number }[]) => l.reduce((n, x) => n + x.parts, 0);
type Member = { id: string; plan: string; country: string | null; age: string | Date | null; created_at: string | Date; gone: boolean };
const memberOf = async (db: Db, id: string): Promise<Member | null> =>
  (await db.query<Member>('SELECT u.id, u.pass_plan AS plan, u.country, u.age_checked_at AS age, u.created_at, (u.frozen_at IS NOT NULL OR EXISTS (SELECT 1 FROM account_leaving l WHERE l.user_id = u.id)) AS gone FROM users u WHERE u.id = $1', [id]))[0] ?? null;

/** Everything the giving rules ask, for one giver's part. The same answer as sending a gift to this person. */
async function may(ctx: AppContext, db: Db, giver: Member, to: Member, usd: number) {
  const now = ctx.now();
  const since = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
  const worth = async (sql: string, args: unknown[]) => Number((await db.query<{ n: number | string }>(`SELECT coalesce(sum(from_spending + from_cashable + value_minor * 10), 0) AS n FROM gifts_given WHERE status <> 'returned' AND ${sql}`, args))[0]!.n) / P.pointsPerUsd;
  const [mine, theirs] = [await givingSettings(db, giver.id, now), await givingSettings(db, to.id, now)];
  const lastDay = await worth('giver_id = $1 AND created_at >= $2', [giver.id, since(1)]);
  const before = (await worth('giver_id = $1 AND created_at >= $2 AND created_at < $3', [giver.id, since(31), since(1)])) / 30;
  return decideGive({
    place: 'post', giverId: giver.id, recipientId: to.id, valueUsd: usd, now, giverAgeChecked: !!giver.age, recipientAgeChecked: !!to.age,
    blockedEitherWay: (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [giver.id, to.id])).length > 0,
    recipientReceiving: theirs.receiving, recipientCountryReceive: ctx.givingOpen(to.country, 'receive'), giverRestricted: !!(await activeLimit(db, giver.id, now, 'gifts')), recipientRestricted: !!(await activeLimit(db, to.id, now)),
    giverPausedUntil: mine.pausedUntil ? new Date(mine.pausedUntil) : null, giverAccountCreatedAt: new Date(giver.created_at),
    givenToRecipientLastDayUsd: await worth('giver_id = $1 AND recipient_id = $2 AND created_at >= $3', [giver.id, to.id, since(1)]),
    recipientGiftsBefore: Number((await db.query<{ n: number | string }>("SELECT count(*) AS n FROM gifts_given WHERE recipient_id = $1 AND paid_with = 'money' AND status <> 'returned'", [to.id]))[0]!.n),
    signals: fraudSignals({ sameDevice: false, sameCard: false, linkedAccounts: false, recipientGaveToGiverRecently: (await db.query("SELECT 1 FROM gifts_given WHERE giver_id = $1 AND recipient_id = $2 AND created_at >= $3 AND status <> 'returned' LIMIT 1", [to.id, giver.id, since(G.safety.review.circleDays)])).length > 0, givenLastDayUsd: lastDay + usd, averageDailyLast30Usd: before, paymentRisk: false }),
  });
}
/** Why this person can't be given to by this giver, in words; null when they can. */
const WORDS: Partial<Record<GiveRefusal, string>> = {
  'age-check-giver': 'Finish the age check before giving YuhGifts.',
  'giver-paused': 'You paused your gifts. They come back when your pause ends.',
  'giver-restricted': 'Gifts are paused on your account for now. See Account status in Safety.',
  'new-account-limit': 'New accounts can give up to $50 to one person a day.',
};
export async function whyNotGive(ctx: AppContext, db: Db, giverId: string, toId: string, usd = 0): Promise<string | null> {
  const [giver, to] = [await memberOf(db, giverId), await memberOf(db, toId)];
  if (!giver || !to || to.gone) return 'This person can’t receive YuhGifts right now.';
  if (!ctx.givingOpen(giver.country, 'buy')) return 'YuhGifts aren’t open in your country yet.';
  const d = await may(ctx, db, giver, to, usd);
  return d.ok ? null : (WORDS[d.reason] ?? 'This person can’t receive YuhGifts right now.');
}

/** What each number of parts costs someone now. Money only from the least their way of paying makes sense for. */
export function costs(c: Pick<Circle, 'gift_id' | 'parts'>, country: string | null) {
  const each = partCents(shopPrice(giftById(c.gift_id), country).eachCents, c.parts);
  const least = giftMinimumPaymentUsd(giftPaymentMethodFor(country), G.rules) * 100;
  return { each, of: (n: number) => ({ n, points: giftPoints(each) * n, amountMinor: each * n >= least ? each * n : null }) };
}
/** What someone can put in now. */
export async function room(db: Db, c: Circle, userId: string) {
  const all = await partsIn(db, c.id);
  const mine = sum(all.filter((p) => p.user_id === userId));
  return { mine, progress: progressOf(c.state === 'given' ? c.parts : sum(all), c.parts), choices: c.state === 'open' ? putChoices(c.parts - sum(all), mine, c.parts) : [] };
}
export const isIn = async (db: Db, circle: string, userId: string): Promise<'asked' | 'in' | null> => (await db.query<{ state: 'asked' | 'in' }>("SELECT state FROM gift_circle_people WHERE circle_id = $1 AND user_id = $2 AND state <> 'no'", [circle, userId]))[0]?.state ?? null;
const joins = (tx: Db, circle: string, userId: string, at: string) => tx.query("UPDATE gift_circle_people SET state = 'in', in_at = coalesce(in_at, $3) WHERE circle_id = $1 AND user_id = $2", [circle, userId, at]);
const CLOSED = 'This Gift Circle isn’t open any more.';
const NO_ROOM = 'Someone was faster, so that much doesn’t fit any more. Choose again.';

export type Put = { ok: true } | { ok: false; code: 'notFound' | 'conflict' | 'forbidden'; words: string; field?: string } | { ok: true; needsConfirm: true; points: number };
/** Puts parts in with YuhPoints. */
export async function putPoints(ctx: AppContext, id: string, userId: string, n: number, confirmed: boolean): Promise<Put> {
  const now = ctx.now();
  const done = await ctx.db.transaction<Put>(async (tx) => {
    await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const c = await circleOf(tx, id, true);
    if (!c || c.state !== 'open' || new Date(c.ends_at) <= now || !(await isIn(tx, id, userId))) return { ok: false, code: 'notFound', words: CLOSED };
    const r = await room(tx, c, userId);
    if (!r.choices.includes(n)) return { ok: false, code: 'conflict', words: NO_ROOM, field: 'parts' };
    const country = (await memberOf(tx, userId))!.country;
    const cost = costs(c, country).of(n).points;
    const no = await whyNotGive(ctx, tx, userId, c.receiver_id, ((r.mine + n) * cost) / n / P.pointsPerUsd);
    if (no) return { ok: false, code: 'forbidden', words: no };
    if (!confirmed && cost / P.pointsPerUsd >= G.safety.confirmAtUsd) return { ok: true, needsConfirm: true, points: cost };
    const paid = spendFrom(await balances(tx, userId), cost);
    if (!paid) return { ok: false, code: 'conflict', words: `You need ${cost.toLocaleString('en')} YuhPoints for this.`, field: 'points' };
    const part = newId('giftGiven', now.getTime());
    await tx.query("INSERT INTO gift_circle_parts (id, circle_id, user_id, parts, from_spending, from_cashable, state, at) VALUES ($1, $2, $3, $4, $5, $6, 'in', $7)", [part, id, userId, n, paid.spending, paid.cashable, now.toISOString()]);
    await line(tx, userId, -paid.spending, 'spent', 'gift-sent', part, now);
    await line(tx, userId, -paid.cashable, 'spent-cashable', 'gift-sent-cashable', part, now);
    await joins(tx, id, userId, now.toISOString());
    await goWhenFull(ctx, tx, c);
    return { ok: true };
  });
  return done;
}
const line = (tx: Db, user: string, amount: number, source: string, rule: string, ref: string, at: Date) =>
  amount ? tx.query('INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [newId('points'), user, amount, source, rule, ref, at.toISOString()]) : Promise.resolve([]);

/** Parts paid with money, sold as kind "gift" (the Gift Shop's own door asks here first). */
export async function circlePrice(ctx: AppContext, item: string, buyerId: string): Promise<{ title: string; option: string; amountMinor: number; details: Record<string, unknown> } | NotSold> {
  const s = circleSale(item)!;
  const c = await circleOf(ctx.db, s.circle);
  const mine = c && (await ctx.db.query<{ at: string | Date }>("SELECT at FROM gift_circle_people WHERE circle_id = $1 AND user_id = $2 AND state <> 'no'", [c.id, buyerId]))[0];
  if (!c || !mine || c.state !== 'open' || new Date(c.ends_at) <= ctx.now()) return { refuse: CLOSED, why: 'gone' };
  const r = await room(ctx.db, c, buyerId);
  if (!r.choices.includes(s.n)) return { refuse: NO_ROOM, why: 'gone' };
  const buyer = (await memberOf(ctx.db, buyerId))!;
  const cost = costs(c, buyer.country);
  const amountMinor = cost.of(s.n).amountMinor;
  if (amountMinor === null) return { refuse: 'This is too little to pay on its own. Choose more parts, or use YuhPoints.' };
  // The checkout asks for the age check itself, with the way to it.
  const no = buyer.age ? await whyNotGive(ctx, ctx.db, buyerId, c.receiver_id, ((r.mine + s.n) * cost.each) / 100) : null;
  if (no) return { refuse: no };
  const d = await mayBuy(ctx, ctx.db, buyerId, amountMinor);
  if (!d.ok && d.reason !== 'age-check') return { refuse: 'That is more than you can spend on YuhGifts now.' };
  // A day to think, for whoever asked for one: it runs from the moment they were asked or began.
  if (d.ok && d.payAfter > ctx.now() && ctx.now().getTime() - new Date(mine.at).getTime() < G.safety.coolingOff.hours * 3_600_000) return { refuse: 'You asked for a day to think before paying for gifts. Come back a day after you were asked.' };
  return { title: giftById(c.gift_id).name, option: `Gift Circle · ${s.n}/${c.parts}`, amountMinor, details: { gift: c.gift_id, circle: c.id, n: s.n, each: cost.each } };
}
export async function circlePaid(ctx: AppContext, tx: Db, order: { orderId: string; userId: string; amountMinor: number; currency: string; paidAt: Date; details: unknown }): Promise<void> {
  const d = order.details as { gift: string; circle: string; n: number; each: number };
  const c = await circleOf(tx, d.circle, true);
  if (!c || c.state !== 'open' || !(await isIn(tx, c.id, order.userId))) throw new CantGive(CLOSED, 'notGiven');
  if (!(await room(tx, c, order.userId)).choices.includes(d.n)) throw new CantGive(NO_ROOM, 'notGiven');
  const at = order.paidAt.toISOString();
  await tx.query('INSERT INTO gift_lots (order_id, user_id, gift_id, qty, left_qty, each_minor, at, back_until, circle_id) VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8)', [order.orderId, order.userId, c.gift_id, d.n, d.each, at, new Date(c.ends_at).toISOString(), c.id]);
  await tx.query("INSERT INTO gift_circle_parts (id, circle_id, user_id, parts, lot_id, value_minor, state, at) VALUES ($1, $2, $3, $4, $5, $6, 'in', $7)", [newId('giftGiven', order.paidAt.getTime()), c.id, order.userId, d.n, order.orderId, order.amountMinor, at]);
  await joins(tx, c.id, order.userId, at);
  await post(tx, `${order.orderId}:gifts-kept`, order.orderId, [
    { account: accountName('yuhshi', 'sales-gift'), amount: money(order.amountMinor, order.currency) },
    { account: accountName('yuhshi', 'gifts-unused'), amount: money(-order.amountMinor, order.currency) },
  ], order.paidAt);
  await goWhenFull(ctx, tx, c);
}

/** Marks parts as going back: YuhPoints at once, money through its partner (`payBack`). */
async function partsBack(tx: Db, parts: readonly PartRow[], now: Date): Promise<void> {
  for (const p of parts) {
    if (!(await tx.query("UPDATE gift_circle_parts SET state = 'back' WHERE id = $1 AND state = 'in' RETURNING id", [p.id])).length || p.lot_id) continue;
    await line(tx, p.user_id, p.from_spending, 'spent', 'gift-returned', p.id, now);
    await line(tx, p.user_id, p.from_cashable, 'spent-cashable', 'gift-returned-cashable', p.id, now);
  }
}
/** The money of parts that went back, each the way it was paid. A partner that doesn't answer is asked again by the clock. */
export const payBack = (ctx: AppContext) => refundLots(ctx, "l.circle_id IS NOT NULL AND EXISTS (SELECT 1 FROM gift_circle_parts p WHERE p.lot_id = l.order_id AND p.state = 'back')", []);

/** Every part is in: the gift goes, unless something changed for someone since they put theirs in. */
async function goWhenFull(ctx: AppContext, tx: Db, c: Circle): Promise<void> {
  const now = ctx.now();
  const to = await memberOf(tx, c.receiver_id);
  const parts = await partsIn(tx, c.id);
  if (sum(parts) < c.parts || !to) return;
  // A bank is asking for one of the payments back: the circle waits for its answer.
  if ((await tx.query('SELECT 1 FROM pay_orders WHERE id = ANY($1) AND bank_asked_at IS NOT NULL', [parts.map((p) => p.lot_id).filter(Boolean)])).length) return;
  const plan: Array<{ p: PartRow; review: string[]; holdDays: number }> = [];
  const out: PartRow[] = [];
  for (const id of [...new Set(parts.map((p) => p.user_id))]) {
    const giver = await memberOf(tx, id);
    const own = parts.filter((p) => p.user_id === id);
    const usd = own.reduce((n, p) => n + p.from_spending + p.from_cashable + p.value_minor * 10, 0) / P.pointsPerUsd;
    const d = giver && !giver.gone ? await may(ctx, tx, giver, to, usd) : null;
    if (!d) out.push(...own);
    else if (d.ok) plan.push(...own.map((p) => ({ p, review: d.review, holdDays: d.review.length ? G.safety.holds.reviewDays : d.holdDays })));
    // Something about the receiver: nobody's gift can reach them, so it ends for all.
    else if (['receiving-off', 'country-closed', 'recipient-restricted', 'age-check-recipient'].includes(d.reason)) return end(ctx, tx, c);
    else out.push(...own);
  }
  // One giver's part can't go (a block, a pause): it goes back to them, and the circle is open for others again.
  if (out.length) return partsBack(tx, out, now);
  const at = now.toISOString();
  for (const [i, { p, review, holdDays }] of plan.entries()) {
    const id = newId('giftGiven', now.getTime() + i);
    const status = review.length ? 'held' : 'given';
    if (p.lot_id) {
      await tx.query('UPDATE gift_lots SET left_qty = 0 WHERE order_id = $1', [p.lot_id]);
      const how = await arrivesAs(ctx, tx, { id: to.id, plan: to.plan, country: to.country }, giftPoints(p.value_minor));
      await tx.query(
        `INSERT INTO gifts_given (id, send_id, gift_id, giver_id, recipient_id, place, place_id, paid_with, lot_id, value_minor, received, arrives, cash_minor, status, created_at, ready_at, circle_id)
         VALUES ($1, $2, $3, $4, $5, 'circle', $6, 'money', $7, $8, $9, $10, $11, $12, $13, $14, $6)`,
        [id, newId('giftSend', now.getTime() + i), c.gift_id, p.user_id, to.id, c.id, p.lot_id, p.value_minor, receiverPoints(giftPoints(p.value_minor), to.plan), how.arrives, how.cashMinor, status, at, new Date(now.getTime() + holdDays * DAY).toISOString()]);
    } else {
      const got = [receiverPoints(p.from_spending, to.plan), receiverPoints(p.from_cashable, to.plan)] as const;
      await tx.query(
        `INSERT INTO gifts_given (id, send_id, gift_id, giver_id, recipient_id, place, place_id, from_spending, from_cashable, received, status, created_at, circle_id)
         VALUES ($1, $2, $3, $4, $5, 'circle', $6, $7, $8, $9, $10, $11, $6)`,
        [id, newId('giftSend', now.getTime() + i), c.gift_id, p.user_id, to.id, c.id, p.from_spending, p.from_cashable, got[0] + got[1], status, at]);
      if (status === 'given') {
        await line(tx, to.id, got[0], 'gift-from-points', 'gift-received', id, now);
        await line(tx, to.id, got[1], 'gift-paid', 'gift-received-paid', id, now);
      }
    }
    if (status === 'held') await tx.query('INSERT INTO gift_reviews (id, given_id, giver_id, recipient_id, signals, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('giftReview'), id, p.user_id, to.id, review.join(','), at]);
    await tx.query("UPDATE gift_circle_parts SET state = 'given' WHERE id = $1", [p.id]);
  }
  await tx.query("UPDATE gift_circles SET state = 'given', done_at = $2 WHERE id = $1", [c.id, at]);
  const givers = [...new Set(plan.map((x) => x.p.user_id))];
  // Whoever began it is named, or else someone who gave: never a name from across a block.
  await notify(tx, { userId: to.id, kind: 'circle-gift', subject: c.id, actorId: givers.includes(c.starter_id) ? c.starter_id : givers[0]!, now, link: { circleId: c.id } });
  for (const g of givers) await notify(tx, { userId: g, kind: 'circle-given', subject: c.id, actorId: to.id, now, link: { circleId: c.id } });
}

/** The circle is over without its gift: everyone gets theirs back, and those who gave are told. */
async function end(ctx: AppContext, tx: Db, c: Circle, byStarter = false): Promise<void> {
  const now = ctx.now();
  const parts = await partsIn(tx, c.id);
  await partsBack(tx, parts, now);
  await tx.query("UPDATE gift_circles SET state = 'ended', done_at = $2 WHERE id = $1", [c.id, now.toISOString()]);
  for (const g of new Set(parts.map((p) => p.user_id))) if (!(byStarter && g === c.starter_id)) await notify(tx, { userId: g, kind: 'circle-ended', subject: c.id, now, link: { circleId: c.id } });
}
export async function endCircle(ctx: AppContext, id: string, starterId: string): Promise<boolean> {
  const done = await ctx.db.transaction(async (tx) => {
    const c = await circleOf(tx, id, true);
    if (!c || c.state !== 'open' || c.starter_id !== starterId) return false;
    await end(ctx, tx, c, true);
    return true;
  });
  if (done) await payBack(ctx);
  return done;
}
/** Someone takes back what they put in; they stay in the circle. */
export async function takeMine(ctx: AppContext, id: string, userId: string): Promise<boolean> {
  const done = await ctx.db.transaction(async (tx) => {
    const c = await circleOf(tx, id, true);
    if (c?.state !== 'open') return false;
    const mine = (await partsIn(tx, id)).filter((p) => p.user_id === userId);
    await partsBack(tx, mine, ctx.now());
    return mine.length > 0;
  });
  if (done) await payBack(ctx);
  return done;
}

/** Every few minutes: circles whose time is over or whose starter or receiver is gone, givers who left, full ones that waited. */
export async function sweepCircles(ctx: AppContext): Promise<{ ended: number }> {
  let ended = 0;
  for (const { id } of await ctx.db.query<{ id: string }>("SELECT id FROM gift_circles WHERE state = 'open' ORDER BY ends_at LIMIT 500"))
    ended += await ctx.db.transaction(async (tx) => {
      const c = await circleOf(tx, id, true);
      if (c?.state !== 'open') return 0;
      const [starter, to] = [await memberOf(tx, c.starter_id), await memberOf(tx, c.receiver_id)];
      const parts = await partsIn(tx, id);
      const left: PartRow[] = [];
      for (const p of parts) if ((await memberOf(tx, p.user_id))?.gone !== false) left.push(p);
      if (left.length) await partsBack(tx, left, ctx.now());
      else await goWhenFull(ctx, tx, c);
      const still = await circleOf(tx, id);
      if (still?.state !== 'open' || !(new Date(c.ends_at) <= ctx.now() || !starter || starter.gone || !to || to.gone)) return 0;
      // Full, but a bank still looks at one of the payments: it is given or ended once the bank has answered.
      if (sum(await partsIn(tx, id)) >= c.parts) return 0;
      await end(ctx, tx, c);
      return 1;
    });
  await payBack(ctx);
  return { ended };
}
