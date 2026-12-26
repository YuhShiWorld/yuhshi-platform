/**
 * Payments a buyer asked their bank to take back (registers/billing.v1.json claims). The partner tells YuhShi, and only
 * the partner's own answer is believed. While the bank decides, the seller's part waits and nothing is given back twice;
 * when the bank keeps the money with the buyer, what was bought ends, and money that has already gone to a seller stays
 * with them: that loss is YuhShi's.
 */
import { accountName, money, newId, type LedgerLine } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import type { BankClaim } from '@yuhshi/providers';
import { billing as B, periodEnd } from '@yuhshi/registers/billing';
import { endPlans, familyOf, leaveFamily } from './billing-plans';
import { post } from './entitlements';
import { notify } from './modules/notifications';
import { endOrgPlans } from './orgs';
import { settlePass } from './pass';
import { keepEarned } from './ads';
import { chargeOf, endRenewalsOf } from './refunds';
import { undoShares } from './partner-shares';
import type { AppContext } from './server';
import { closeSurvey } from './surveys';

const DAY = 86_400_000;
export type Claim = {
  id: string; ref: string; payment_ref: string | null; user_id: string | null; amount_minor: number | string | null; currency: string | null; state: BankClaim['state']; reason: BankClaim['reason']; asking: boolean;
  answer_by: string | Date | null; opened_at: string | Date; answered_at: string | Date | null; accepted: boolean; ended_at: string | Date | null; ended: 'won' | 'lost' | null; part: boolean;
};
export type ClaimedOrder = {
  id: string; user_id: string; kind: string; item_id: string; title: string; status: string; amount_minor: number; currency: string; charge_minor: number | string | null; charge_currency: string | null;
  seller_id: string | null; details: Record<string, unknown> | string; back_ref: string | null; paid_at: string | Date | null; receipt_at: string | Date | null; qty: number;
};
/** Every order a payment was for: one, or several paid together. */
export const ordersOf = (db: Db, paymentRef: string) =>
  db.query<ClaimedOrder>(
    `SELECT id, user_id, kind, item_id, title, status, amount_minor, currency, charge_minor, charge_currency, seller_id, details, back_ref, paid_at, receipt_at, qty FROM pay_orders
      WHERE (partner_ref = $1 OR bundle_id IN (SELECT id FROM pay_bundles WHERE partner_ref = $1)) AND status IN ('paid', 'needs-attention', 'refunding', 'refunded') ORDER BY id`,
    [paymentRef],
  );

/** Why this person can't pay for anything now: their bank is looking at a payment, or gave money back too often. */
export async function claimsStop(db: Db, userId: string, now: Date): Promise<'open' | 'often' | null> {
  const r = (await db.query<{ open: number | string; lost: number | string }>("SELECT count(*) FILTER (WHERE ended IS NULL) AS open, count(*) FILTER (WHERE ended = 'lost' AND cleared_at IS NULL AND ended_at > $2) AS lost FROM pay_claims WHERE user_id = $1", [userId, new Date(now.getTime() - B.claims.oftenDays * DAY).toISOString()]))[0]!;
  return Number(r.open) ? 'open' : Number(r.lost) >= B.claims.oftenFrom ? 'often' : null;
}

const tell = async (db: Db, c: Pick<Claim, 'id' | 'user_id'>, orders: ClaimedOrder[], when: string, now: Date) => {
  if (c.user_id) await notify(db, { userId: c.user_id, kind: 'bank-asked', subject: `${c.id}:${when}`, now });
  for (const s of new Set(orders.flatMap((o) => (o.seller_id ? [o.seller_id] : [])))) await notify(db, { userId: s, kind: 'sale-asked', subject: `${c.id}:${when}`, now });
};

/** Asks the partner about one claim and acts on what it says. Safe at any time and any number of times. */
export async function checkClaim(ctx: AppContext, ref: string): Promise<void> {
  const c = await ctx.providers.payments.claims.get(ref);
  if (c) await keepClaim(ctx, c);
}

/** Writes a claim down as the partner tells it now, and does what follows from it. */
export async function keepClaim(ctx: AppContext, c: BankClaim): Promise<void> {
  const now = ctx.now();
  await ctx.db.transaction(async (tx) => {
    const orders = c.paymentRef ? await ordersOf(tx, c.paymentRef) : [];
    // Where the partner names no currency, it is the payment's own.
    const whole = orders.reduce((n, o) => n + chargeOf(o).minor, 0);
    const currency = c.amount?.currency ?? (orders[0] ? chargeOf(orders[0]).currency : null);
    const minor = c.amount?.minor ?? (orders.length ? whole : null);
    const part = !!orders.length && !!c.amount && currency === chargeOf(orders[0]!).currency && c.amount.minor < whole * B.claims.wholeFrom;
    await tx.query(
      `INSERT INTO pay_claims (id, ref, payment_ref, user_id, amount_minor, currency, state, reason, asking, answer_by, opened_at, part, environment) VALUES ($1, $2, $3, $4, $5, $6, 'new', $7, $8, $9, $10, $11, $12) ON CONFLICT (ref) DO NOTHING`,
      [newId('payClaim', now.getTime()), c.ref, c.paymentRef, orders[0]?.user_id ?? null, minor, currency, c.reason, c.asking, c.answerBy?.toISOString() ?? null, now.toISOString(), part, ctx.environment],
    );
    const was = (await tx.query<Omit<Claim, 'state'> & { state: string }>('SELECT * FROM pay_claims WHERE ref = $1 FOR UPDATE', [c.ref]))[0]!;
    // A person has already said how one ended that the partner only calls closed.
    const state = c.state === 'look' && was.ended ? was.ended : c.state;
    if (was.state === state && was.asking === c.asking && (was.payment_ref || !c.paymentRef)) {
      if (c.answerBy) await tx.query('UPDATE pay_claims SET answer_by = $2 WHERE id = $1', [was.id, c.answerBy.toISOString()]);
      return;
    }
    // What the bank gave back stays given back: a later word that changes this is a person's to sort out.
    if (was.ended === 'lost') return;
    await tx.query(
      `UPDATE pay_claims SET state = $2, asking = $3, answer_by = coalesce($4, answer_by), payment_ref = coalesce(payment_ref, $5), user_id = coalesce(user_id, $6), amount_minor = coalesce($7, amount_minor), currency = coalesce($8, currency), part = $9,
         answered_at = CASE WHEN $2 = 'answer' THEN NULL ELSE answered_at END WHERE id = $1`,
      [was.id, state, c.asking, c.answerBy?.toISOString() ?? null, c.paymentRef, orders[0]?.user_id ?? null, minor, currency, part],
    );
    const claim = { ...was, user_id: was.user_id ?? orders[0]?.user_id ?? null };
    if (state === 'won' || state === 'lost') return void (await endClaim(tx, claim, orders, state, now, { usdOf: usdShare(orders, minor, whole), part }));
    // Open, or open again: the bank asks a second time.
    if (was.state === 'new' || was.ended || !was.payment_ref) {
      await tx.query('UPDATE pay_claims SET ended = NULL, ended_at = NULL WHERE id = $1', [was.id]);
      await tx.query('UPDATE pay_orders SET bank_asked_at = $2 WHERE id = ANY($1)', [orders.map((o) => o.id), now.toISOString()]);
      // Not sent to the seller while the bank looks. People who answered a survey did their work: theirs isn't touched.
      await tx.query("UPDATE pay_seller_credits SET status = 'asked-back' WHERE order_id = ANY($1) AND status = 'ready'", [orders.filter((o) => o.seller_id).map((o) => o.id)]);
      await tx.query("UPDATE pay_seller_credits SET status = 'asked-back' WHERE order_id = ANY($1) AND part <> '' AND status = 'ready'", [orders.map((o) => o.id)]);
      if (orders.length) await tell(tx, claim, orders, `open-${now.getTime()}`, now);
    }
  });
  // Plans that ended with it: everyone goes back to what they have themselves.
  await endPlans(ctx.db, now);
  await endOrgPlans(ctx.db, now);
}

/** What the claim is worth in US cents, the currency of the ledger. */
const usdShare = (orders: ClaimedOrder[], minor: number | null, whole: number): number => {
  const usd = orders.reduce((n, o) => n + o.amount_minor, 0);
  return minor === null || !whole ? usd : Math.min(usd, Math.round((usd * minor) / whole));
};

/** How it ended, from the partner or, where the partner can't say, from a person. */
export async function endClaim(tx: Db, c: Pick<Claim, 'id' | 'user_id'>, orders: ClaimedOrder[], how: 'won' | 'lost', now: Date, x: { usdOf: number; part: boolean }): Promise<void> {
  const ids = orders.map((o) => o.id);
  const done = await tx.query('UPDATE pay_claims SET state = $2, ended = $2, ended_at = $3 WHERE id = $1 AND ended IS NULL RETURNING id', [c.id, how, now.toISOString()]);
  if (!done.length) return;
  const others = (await tx.query("SELECT 1 FROM pay_claims x JOIN pay_claims me ON me.payment_ref = x.payment_ref WHERE me.id = $1 AND x.id <> me.id AND x.ended IS NULL", [c.id])).length > 0;
  let undone = 0;
  if (how === 'lost' && !x.part) for (const o of orders) if (await undo(tx, o, now)) undone += 1;
  if (!others) {
    await tx.query('UPDATE pay_orders SET bank_asked_at = NULL WHERE id = ANY($1)', [ids]);
    await tx.query("UPDATE pay_seller_credits SET status = 'ready' WHERE order_id = ANY($1) AND status = 'asked-back'", [ids]);
  }
  // Only a part of it, or money YuhShi had given back already: the seller and the buyer keep what they have.
  if (how === 'lost' && !undone && orders[0] && x.usdOf > 0)
    await post(tx, `${c.id}:bank-took-back`, orders[0].id, [
      { account: accountName('yuhshi', 'card-losses'), amount: money(x.usdOf, orders[0].currency) },
      { account: accountName('provider', orders[0].seller_id ? 'holding' : 'receivable'), amount: money(-x.usdOf, orders[0].currency) },
    ], now);
  if (orders.length) await tell(tx, c, orders, how, now);
}
/** For a person who looked in the partner's own dashboard: the same steps, with the claim read again. */
export async function endByHand(ctx: AppContext, id: string, how: 'won' | 'lost', more: (tx: Db) => Promise<unknown>): Promise<boolean> {
  const now = ctx.now();
  const done = await ctx.db.transaction(async (tx) => {
    const c = (await tx.query<Claim>("SELECT * FROM pay_claims WHERE id = $1 AND state = 'look' AND ended IS NULL FOR UPDATE", [id]))[0];
    if (!c) return false;
    const orders = c.payment_ref ? await ordersOf(tx, c.payment_ref) : [];
    await endClaim(tx, c, orders, how, now, { usdOf: usdShare(orders, c.amount_minor === null ? null : Number(c.amount_minor), orders.reduce((n, o) => n + chargeOf(o).minor, 0)), part: c.part });
    await more(tx);
    return true;
  });
  if (done) {
    await endPlans(ctx.db, now);
    await endOrgPlans(ctx.db, now);
  }
  return done;
}

/** The buyer has the money: what they bought ends, and every line written for it is undone. False when there was nothing left to undo. */
async function undo(tx: Db, o: ClaimedOrder, now: Date): Promise<boolean> {
  // On its way back from YuhShi too: that can't be stopped any more.
  if (o.status === 'refunded' || (o.status === 'refunding' && o.back_ref)) return false;
  const moved = await tx.query("UPDATE pay_orders SET status = 'refunded', note = 'Your bank gave you this money back.', note_why = 'bank' WHERE id = $1 AND status = $2 RETURNING id", [o.id, o.status]);
  if (!moved.length) return false;
  const at = now.toISOString();
  await tx.query('UPDATE pay_owned SET removed_at = $2 WHERE order_id = $1 AND removed_at IS NULL', [o.id, at]);
  await endRenewalsOf(tx, o.id, now);
  const kept = await end(tx, o, now);
  await undoShares(tx, o.id, kept);
  // Money that has gone to the seller, or is on its way, stays theirs.
  if (o.seller_id) {
    const gone = Number((await tx.query<{ n: number | string }>("SELECT coalesce(sum(amount_minor), 0) AS n FROM pay_seller_credits WHERE order_id = $1 AND status IN ('paying', 'paid')", [o.id]))[0]!.n);
    kept.set(accountName('user', 'ready', o.seller_id), gone);
    await tx.query("UPDATE pay_seller_credits SET status = 'back' WHERE order_id = $1 AND status IN ('ready', 'asked-back')", [o.id]);
    // The order beside it goes the way of every order whose money went back (market/orders.ts sweepOrders).
    await tx.query("UPDATE market_orders SET money = 'refund', review_until = NULL, fix_by = NULL, updated_at = $2 WHERE payment_ref = $1 AND money NOT IN ('refund', 'refunded')", [o.id, at]);
    await tx.query("UPDATE tutor_lessons SET cancelled_at = $2, cancelled_by = 'yuhshi' WHERE started_at IS NULL AND cancelled_at IS NULL AND order_id IN (SELECT id FROM market_orders WHERE payment_ref = $1)", [o.id, at]);
    await tx.query('UPDATE explore_people SET booked_at = NULL, paid = false, order_id = NULL, back_until = NULL WHERE order_id IN (SELECT id FROM market_orders WHERE payment_ref = $1) AND session_id IN (SELECT id FROM explore_sessions WHERE started_at IS NULL)', [o.id]);
    await tx.query('UPDATE yuh_event_people SET going_at = NULL, paid = false, order_id = NULL, back_until = NULL WHERE order_id IN (SELECT id FROM market_orders WHERE payment_ref = $1) AND event_id IN (SELECT id FROM yuh_events WHERE started_at IS NULL)', [o.id]);
  }
  // Every account back to what it was before this order, but for what stays where it is: YuhShi bears that.
  const lines: LedgerLine[] = [];
  for (const r of await tx.query<{ account: string; n: number | string }>('SELECT account, sum(amount_minor) AS n FROM pay_ledger WHERE order_id = $1 GROUP BY account ORDER BY account', [o.id])) {
    const back = -Number(r.n) - (kept.get(r.account) ?? 0);
    if (back) lines.push({ account: r.account, amount: money(back, o.currency) });
  }
  const loss = -lines.reduce((n, l) => n + l.amount.minor, 0);
  if (loss) lines.push({ account: accountName('yuhshi', 'card-losses'), amount: money(loss, o.currency) });
  if (lines.length) await post(tx, `${o.id}:bank-took-back`, o.id, lines, now);
  return true;
}

/** Ends what YuhShi itself sold. Returns what stays in an account, because someone earned it. */
async function end(tx: Db, o: ClaimedOrder, now: Date): Promise<Map<string, number>> {
  const kept = new Map<string, number>();
  const at = now.toISOString();
  const d = typeof o.details === 'string' ? (JSON.parse(o.details) as Record<string, unknown>) : o.details;
  if (o.kind === 'plan') {
    const p = (await tx.query<{ plan: string; ends_at: string | Date | null }>('SELECT plan, ends_at FROM pay_plans WHERE user_id = $1 AND order_id = $2 FOR UPDATE', [o.user_id, o.id]))[0];
    if (!p) return kept;
    if (d.extend === true && p.ends_at && (d.period === 'monthly' || d.period === 'yearly')) {
      // Only the time this payment added: what was paid before it runs on.
      const days = periodEnd(now, d.period).getTime() - now.getTime();
      await tx.query('UPDATE pay_plans SET ends_at = $2 WHERE user_id = $1', [o.user_id, new Date(new Date(p.ends_at).getTime() - days).toISOString()]);
      return kept;
    }
    await tx.query('DELETE FROM pay_plans WHERE user_id = $1', [o.user_id]);
    if (p.plan === 'life') await tx.query("UPDATE users SET pass_plan = 'free' WHERE id = $1 AND pass_plan = 'life'", [o.user_id]);
    await settlePass(tx, o.user_id, now);
    if (p.plan === 'fam') {
      for (const m of await familyOf(tx, o.user_id)) if (m.state === 'in') await leaveFamily(tx, m.memberId, now);
      await tx.query('DELETE FROM pay_family WHERE owner_id = $1', [o.user_id]);
    }
  } else if (o.kind === 'hours') await tx.query('DELETE FROM pub_hour_credits WHERE id = $1', [o.id]);
  else if (o.kind === 'org') await tx.query('UPDATE org_plans SET ends_at = $2 WHERE order_id = $1 AND ends_at > $2', [o.id, at]);
  else if (o.kind === 'trends') await tx.query('UPDATE insight_trends SET until = $2 WHERE order_id = $1 AND until > $2', [o.id, at]);
  else if (o.kind === 'dev') {
    await tx.query('UPDATE dev_money SET left_milli = 0, posted_cents = paid_cents WHERE order_id = $1', [o.id]);
    await tx.query('UPDATE dev_accounts SET pro_until = $2 WHERE pro_order = $1 AND pro_until > $2', [o.id, at]);
  } else if (o.kind === 'ads') {
    // Nothing of it is booked as used any more: every line of the order is undone below, but for what creators earned.
    await tx.query('UPDATE ad_money SET left_milli = 0, posted_cents = paid_cents WHERE order_id = $1', [o.id]);
    for (const [account, n] of await keepEarned(tx, o.id, now)) kept.set(account, n);
  } else if (o.kind === 'gift-pass') {
    // Not used yet: it goes away. Used: the time is the receiver's, who has nothing to do with the payment.
    await tx.query("UPDATE gift_passes SET state = 'back', ended_at = $2 WHERE order_id = $1 AND state = 'waiting'", [o.id, at]);
  } else if (o.kind === 'certificate') {
    // Its page says nothing from now on; what they finished stays, and a new one can be made.
    await tx.query("UPDATE certificates SET state = 'ended' WHERE order_id = $1", [o.id]);
  } else if (o.kind === 'gift') {
    await tx.query('UPDATE gift_lots SET left_qty = 0 WHERE order_id = $1', [o.id]);
    // A part in a Gift Circle that isn't given yet: its place is open again.
    await tx.query("UPDATE gift_circle_parts SET state = 'back' WHERE lot_id = $1 AND state = 'in'", [o.id]);
    // Sent, but still in its safety hold: it doesn't arrive. What has arrived is the receiver's.
    const held = await tx.query<{ id: string }>("UPDATE gifts_given SET status = 'returned', decided_at = $2 WHERE lot_id = $1 AND released_at IS NULL AND status IN ('given', 'held') RETURNING id", [o.id, at]);
    await tx.query("UPDATE gift_reviews SET status = 'returned', decided_at = $2 WHERE given_id = ANY($1) AND status = 'open'", [held.map((g) => g.id), at]);
    for (const r of await tx.query<{ account: string; n: number | string }>("SELECT account, -sum(amount_minor) AS n FROM pay_ledger WHERE order_id = $1 AND (account = $2 OR account LIKE 'user:%') GROUP BY account", [o.id, accountName('yuhshi', 'points-cashed')])) kept.set(r.account, Number(r.n));
  } else if (o.kind === 'survey') {
    await closeSurvey(tx, o.item_id, now);
    // Everyone who answered is paid, also those whose answers still wait to be looked at.
    for (const r of await tx.query<{ account: string; n: number | string }>("SELECT account, -sum(amount_minor) AS n FROM pay_ledger WHERE order_id = $1 AND account LIKE 'user:%' GROUP BY account", [o.id])) kept.set(r.account, Number(r.n));
    const waits = Number((await tx.query<{ n: number | string }>("SELECT count(*) * max(s.pay_cents + s.fee_cents) AS n FROM survey_takes t JOIN surveys s ON s.id = t.survey_id WHERE s.id = $1 AND t.state IN ('started', 'sent', 'look', 'refused', 'appealed')", [o.item_id]))[0]?.n ?? 0);
    if (waits) kept.set(accountName('yuhshi', 'surveys-unused'), waits);
  }
  return kept;
}

/** Every hour: how open claims stand, and any whose notice never came. */
export async function sweepClaims(ctx: AppContext): Promise<{ looked: number; problems: number }> {
  const seen = new Set<string>();
  let problems = 0;
  const one = async (what: () => Promise<void>) => what().catch(() => void (problems += 1));
  for (const c of await ctx.providers.payments.claims.since(new Date(ctx.now().getTime() - B.claims.lookBackDays * DAY)).catch(() => [] as BankClaim[])) {
    seen.add(c.ref);
    await one(() => keepClaim(ctx, c));
  }
  for (const { ref } of await ctx.db.query<{ ref: string }>('SELECT ref FROM pay_claims WHERE ended IS NULL ORDER BY opened_at LIMIT 200')) if (!seen.has(ref) && seen.add(ref)) await one(() => checkClaim(ctx, ref));
  return { looked: seen.size, problems };
}
