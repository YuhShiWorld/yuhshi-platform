/**
 * Getting paid (registers/billing.v1.json payouts): what buyers have received, and YuhPoints cashed out, sent by the
 * licensed partner to someone's own bank account or mobile money.
 *
 * The one thing that must never happen is paying twice. So a payout is written down before the partner is asked, each
 * ask carries its own number, and it is only ever sent under a new number after the partner clearly said the last one
 * was not done. No answer means asking again under the same number, never another.
 */
import { touched } from './cause';
import { accountName, money, newId, type LedgerLine, type Money } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { PartnerRefused, type PayoutPartner } from '@yuhshi/providers';
import { currencyFor } from '@yuhshi/registers';
import { billing as B } from '@yuhshi/registers/billing';
import { giving } from '@yuhshi/registers/gifts';
import { hashToken } from './auth';
import { post } from './entitlements';
import { restrictedNow } from './money-guards';
import { sellerCheckPassed } from './modules/market';
import { notify } from './modules/notifications';
import { sendPayoutMail } from './pay-mail';
import { payingOutIn, payoutPartner } from './pay-partners';
import { inLocal, localMoney } from './rates';
import { unseal } from './seal';
import type { AppContext } from './server';

const P = B.payouts;
const HOUR = 3_600_000;
const ASK_AGAIN = 10 * 60_000;
export const nameHash = (name: string) => hashToken(`name:${name.normalize('NFC').trim().toLowerCase()}`);

export type Payee = { user_id: string; partner: string; country: string; sealed: string; place: string | null; kind: string | null; last4: string | null; name_checked: boolean; name_hash: string; ready: boolean; problem: boolean; set_at: string | Date; usable_from: string | Date };
export type Payout = {
  id: string; user_id: string; partner: string; country: string; usd_minor: number; fee_minor: number; sales_minor: number; send_minor: number | string; send_currency: string; free: boolean;
  status: 'looking' | 'sending' | 'sent' | 'failed' | 'stopped'; why: string | null; partner_ref: string | null; attempt: number; next_at: string | Date | null; looked: boolean; lang: string | null;
  place: string | null; last4: string | null; created_at: string | Date; done_at: string | Date | null; environment: string;
};
const where = (ctx: AppContext) => ({ db: ctx.db, vault: ctx.vault, environment: ctx.environment, fetch: ctx.fetch, siteOrigin: ctx.siteOrigin });

/** The partner that pays people out in a country, or the one a payee already has. */
export async function partnerIn(ctx: AppContext, country: string): Promise<PayoutPartner | null> {
  if (ctx.providers.payouts) return ctx.providers.payouts;
  for (const id of await payingOutIn(where(ctx), country)) {
    const p = await payoutPartner(where(ctx), id);
    if (p) return p;
  }
  return null;
}
export const partnerCalled = async (ctx: AppContext, id: string): Promise<PayoutPartner | null> => (ctx.providers.payouts?.name === id ? ctx.providers.payouts : payoutPartner(where(ctx), id));

export const payeeOf = async (db: Db, userId: string): Promise<Payee | null> => (await db.query<Payee>('SELECT * FROM pay_payees WHERE user_id = $1', [userId]))[0] ?? null;

/** Money ready to be sent, in US cents: from sales, YuhPoints cashed out, and YuhGifts that arrive as cash. */
export async function readyMoney(db: Db, userId: string): Promise<{ sales: number; points: number; gifts: number }> {
  const [s] = await db.query<{ n: number | string }>("SELECT coalesce(sum(amount_minor), 0) AS n FROM pay_seller_credits WHERE user_id = $1 AND status = 'ready' AND currency = 'USD'", [userId]);
  const [p] = await db.query<{ n: number | string }>("SELECT coalesce(sum(amount_minor), 0) AS n FROM points_payouts WHERE user_id = $1 AND status = 'requested'", [userId]);
  const [g] = await db.query<{ n: number | string }>("SELECT coalesce(sum(cash_minor), 0) AS n FROM gifts_given WHERE recipient_id = $1 AND cash_status = 'ready'", [userId]);
  return { sales: Number(s!.n), points: Number(p!.n), gifts: Number(g!.n) };
}

/** From how much one payout a month is free, in US cents (registers/gifts.v1.json). */
export const freeFrom = (country: string): number => {
  const from = giving.rules.freePayoutUsdByCountry as Record<string, number>;
  return (from[country] ?? from.default!) * 100;
};

export type Quote = { usdMinor: number; feeMinor: number; free: boolean; send: Money };
/** What would be sent now, and what it costs. Null: there is no exchange rate young enough, or the fee is more than the money. */
export async function quote(ctx: AppContext, partner: PayoutPartner, payee: Pick<Payee, 'user_id' | 'country'>, usdMinor: number): Promise<Quote | null> {
  const now = ctx.now();
  const m = await localMoney(ctx.db, now, payee.country);
  // Stripe changes the money into the person's own; the others are told the amount in it.
  if (partner.setUp === 'form' && m.currency === 'USD' && currencyFor(payee.country) !== 'USD') return null;
  const inTheirs = (cents: number): Money => (partner.setUp === 'page' ? money(cents, 'USD') : money(inLocal(cents, m), m.currency));
  const month = now.toISOString().slice(0, 7);
  const used = (await ctx.db.query("SELECT 1 FROM pay_payouts WHERE user_id = $1 AND free AND status IN ('looking', 'sending', 'sent') AND created_at >= $2", [payee.user_id, `${month}-01T00:00:00.000Z`])).length > 0;
  const free = !used && usdMinor >= freeFrom(payee.country);
  const fee = await partner.fee(inTheirs(usdMinor));
  // Rounded up to a whole cent. A fee the partner doesn't say beforehand is YuhShi's: nobody pays what they weren't shown.
  const feeMinor = !fee || fee.minor <= 0 ? 0 : fee.currency === 'USD' ? fee.minor : fee.currency === m.currency ? Math.ceil((fee.minor * 10_000) / inLocal(10_000, m)) : 0;
  const net = free ? usdMinor : usdMinor - feeMinor;
  if (net <= 0) return null;
  return { usdMinor, feeMinor, free, send: inTheirs(net) };
}

/** Writes a payout down and puts everything ready into it, or says why not. */
export async function startPayout(ctx: AppContext, payee: Payee, q: Quote, x: { key: string; lang: string | null }): Promise<Payout | 'changed'> {
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [payee.user_id]);
    const same = (await tx.query<Payout>('SELECT * FROM pay_payouts WHERE user_id = $1 AND client_key = $2', [payee.user_id, x.key]))[0];
    if (same) return same;
    if ((await tx.query("SELECT 1 FROM pay_payouts WHERE user_id = $1 AND status IN ('looking', 'sending')", [payee.user_id])).length) return 'changed';
    const ready = await readyMoney(tx, payee.user_id);
    if (ready.sales + ready.points + ready.gifts !== q.usdMinor) return 'changed';
    // A person looks at the first one to these details, and at large ones.
    const before = (await tx.query("SELECT 1 FROM pay_payouts WHERE user_id = $1 AND status = 'sent' AND created_at > $2", [payee.user_id, new Date(payee.set_at).toISOString()])).length > 0;
    const look = !before || q.usdMinor > P.lookAboveUsd * 100;
    const id = newId('payout', now.getTime());
    const [row] = await tx.query<Payout>(
      `INSERT INTO pay_payouts (id, user_id, client_key, partner, country, usd_minor, fee_minor, sales_minor, send_minor, send_currency, free, status, next_at, lang, place, last4, created_at, environment)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $13, $17) RETURNING *`,
      [id, payee.user_id, x.key, payee.partner, payee.country, q.usdMinor, q.feeMinor, ready.sales + ready.gifts, q.send.minor, q.send.currency, q.free, look ? 'looking' : 'sending', now.toISOString(), x.lang, payee.place, payee.last4, ctx.environment],
    );
    // From now on this money can't be taken back or sent a second time.
    await tx.query("UPDATE pay_seller_credits SET status = 'paying', payout_id = $2 WHERE user_id = $1 AND status = 'ready' AND currency = 'USD'", [payee.user_id, id]);
    await tx.query("UPDATE gifts_given SET cash_status = 'paying', payout_id = $2 WHERE recipient_id = $1 AND cash_status = 'ready'", [payee.user_id, id]);
    await tx.query("UPDATE points_payouts SET status = 'paying', payout_id = $2 WHERE user_id = $1 AND status = 'requested'", [payee.user_id, id]);
    return row!;
  });
}

/** It didn't go: the money is ready again, as before. */
export async function endPayout(ctx: AppContext, p: Payout, status: 'failed' | 'stopped', why: string | null, more?: (tx: Db) => Promise<unknown>): Promise<boolean> {
  const done = await ctx.db.transaction(async (tx) => {
    const moved = await tx.query("UPDATE pay_payouts SET status = $2, why = $3, done_at = $4, next_at = NULL WHERE id = $1 AND status = $5 RETURNING id", [p.id, status, why, ctx.now().toISOString(), p.status]);
    if (!moved.length) return false;
    await tx.query("UPDATE pay_seller_credits SET status = 'ready', payout_id = NULL WHERE payout_id = $1", [p.id]);
    await tx.query("UPDATE points_payouts SET status = 'requested', payout_id = NULL WHERE payout_id = $1", [p.id]);
    await tx.query("UPDATE gifts_given SET cash_status = 'ready', payout_id = NULL WHERE payout_id = $1", [p.id]);
    if (why === 'details') await tx.query('UPDATE pay_payees SET problem = true WHERE user_id = $1', [p.user_id]);
    await more?.(tx);
    return true;
  });
  if (done) await tell(ctx, { ...p, status, why });
  return done;
}

async function finish(ctx: AppContext, p: Payout): Promise<void> {
  const now = ctx.now();
  const done = await ctx.db.transaction(async (tx) => {
    const moved = await tx.query("UPDATE pay_payouts SET status = 'sent', why = NULL, done_at = $2, next_at = NULL WHERE id = $1 AND status = 'sending' RETURNING id", [p.id, now.toISOString()]);
    if (!moved.length) return false;
    await tx.query("UPDATE pay_seller_credits SET status = 'paid' WHERE payout_id = $1", [p.id]);
    await tx.query("UPDATE points_payouts SET status = 'paid' WHERE payout_id = $1", [p.id]);
    await tx.query("UPDATE gifts_given SET cash_status = 'paid' WHERE payout_id = $1", [p.id]);
    const at = (account: string, minor: number): LedgerLine[] => (minor ? [{ account, amount: money(minor, 'USD') }] : []);
    const ours = p.free ? p.fee_minor : 0;
    await post(tx, `${p.id}:sent`, null, [
      ...at(accountName('user', 'ready', p.user_id), p.sales_minor),
      ...at(accountName('yuhshi', 'points-cashed'), p.usd_minor - p.sales_minor),
      ...at(accountName('yuhshi', 'payout-fees'), ours),
      ...at(accountName('provider', 'holding'), -(p.usd_minor + ours)),
    ], now);
    return true;
  });
  if (done) await tell(ctx, { ...p, status: 'sent' });
}
async function tell(ctx: AppContext, p: Payout): Promise<void> {
  await notify(ctx.db, { userId: p.user_id, kind: p.status === 'sent' ? 'payout-sent' : 'payout-stopped', subject: p.id, now: ctx.now() });
  await sendPayoutMail(ctx, p).catch(() => undefined);
}

/** Sends one, or asks how it is going. Safe at any time and any number of times. */
export async function carryOn(ctx: AppContext, id: string): Promise<void> {
  const now = ctx.now();
  const due = (await ctx.db.query<Payout>("SELECT * FROM pay_payouts WHERE id = $1 AND status = 'sending' AND next_at <= $2", [id, now.toISOString()]))[0];
  if (!due) return;
  // One at a time, even from two servers: whoever moves the clock on first asks.
  const mine = await ctx.db.query("UPDATE pay_payouts SET next_at = $2 WHERE id = $1 AND status = 'sending' AND next_at = $3 RETURNING id", [id, new Date(now.getTime() + ASK_AGAIN).toISOString(), new Date(due.next_at!).toISOString()]);
  if (!mine.length) return;
  const partner = await partnerCalled(ctx, due.partner);
  if (!partner) return;
  let r;
  if (due.partner_ref) r = await partner.payoutStatus(due.partner_ref);
  else {
    if (await held(ctx, due.user_id)) return;
    const payee = await payeeOf(ctx.db, due.user_id);
    const u = (await ctx.db.query<{ real_name: string | null }>('SELECT real_name FROM users WHERE id = $1', [due.user_id]))[0];
    const token = payee ? await unseal(ctx.vault, payee.sealed) : null;
    // Its details were taken away or changed before it was ever asked for. `asked` keeps that true.
    if (!token || !u?.real_name) return void (due.why === 'asked' ? undefined : await endPayout(ctx, due, 'failed', 'details'));
    await ctx.db.query("UPDATE pay_payouts SET why = 'asked' WHERE id = $1", [id]);
    r = await partner.send({ key: `${due.id}-${due.attempt}`, token, amount: money(Number(due.send_minor), due.send_currency), name: u.real_name, note: 'YuhShi' }).catch(async (err: unknown) => {
      // Our own keys were refused: nothing was sent, and it is not the person's to fix. A person at YuhShi sees it.
      if (err instanceof PartnerRefused) await ctx.db.query("UPDATE pay_payouts SET why = 'keys' WHERE id = $1", [id]);
      throw err;
    });
    if (r.ref) await ctx.db.query('UPDATE pay_payouts SET partner_ref = $2 WHERE id = $1', [id, r.ref]);
  }
  if (r.status === 'sent') return finish(ctx, due);
  if (r.status === 'pending') return;
  if (r.why === 'details') return void (await endPayout(ctx, due, 'failed', 'details'));
  // The partner said a clear no, so the next try has its own number. Too little money there: tried again by itself a few
  // times. Refused outright, or still too little: it waits for a person at YuhShi (no `next_at`).
  await ctx.db.query("UPDATE pay_payouts SET why = $4, partner_ref = NULL, attempt = attempt + 1, next_at = CASE WHEN $4 = 'refused' OR attempt >= $3 THEN NULL ELSE $2::timestamptz END WHERE id = $1 AND status = 'sending'", [id, new Date(now.getTime() + P.tryAgainHours * HOUR).toISOString(), P.tries, r.why ?? 'refused']);
}

/** Money waits while an account is being looked at by Safety (suspended or removed) or was recovered in the last 24 hours. */
export async function held(ctx: AppContext, userId: string): Promise<'recovered' | 'paused' | null> {
  const now = ctx.now();
  if (await restrictedNow(ctx.db, now, userId)) return 'recovered';
  const stopped = await ctx.db.query("SELECT 1 FROM decisions WHERE target_id = $1 AND outcome IN ('suspension', 'removal') AND reversed_at IS NULL AND (until IS NULL OR until > $2)", [userId, now.toISOString()]);
  return stopped.length ? 'paused' : null;
}

/** Every minute. */
export async function sweepPayouts(ctx: AppContext): Promise<{ asked: number; failed: number }> {
  const out = { asked: 0, failed: 0 };
  for (const p of await ctx.db.query<{ id: string; user_id: string }>("SELECT id, user_id FROM pay_payouts WHERE status = 'sending' AND next_at <= $1 ORDER BY next_at LIMIT 100", [ctx.now().toISOString()])) {
    out.asked += 1;
    await carryOn(ctx, p.id).catch(async () => {
      out.failed += 1;
      // Paying isn't working: they hear it once, and it is tried again by itself.
      await touched(ctx.db, p.user_id, 'paying', ctx.now()).catch(() => undefined);
    });
  }
  return out;
}

/** Forgets where someone's money goes, here and at the partner. Not while a payout is on its way: 'going'. */
export async function forgetPayee(ctx: AppContext, userId: string): Promise<'gone' | 'going'> {
  const payee = await payeeOf(ctx.db, userId);
  if (!payee) return 'gone';
  const done = await ctx.db.transaction(async (tx) => {
    await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if ((await tx.query("SELECT 1 FROM pay_payouts WHERE user_id = $1 AND status IN ('looking', 'sending')", [userId])).length) return false;
    await tx.query('DELETE FROM pay_payees WHERE user_id = $1', [userId]);
    return true;
  });
  if (!done) return 'going';
  const token = await unseal(ctx.vault, payee.sealed);
  // Without YuhShi's own record it is of no use to anyone, so a partner that doesn't answer changes nothing here.
  if (token) await (await partnerCalled(ctx, payee.partner))?.forget(token).catch(() => undefined);
  return 'gone';
}

/** Whether a licensed partner said this person is who they say, for the real name they have now. */
export async function identityOf(ctx: AppContext, userId: string, realName: string | null): Promise<'none' | 'checking' | 'passed' | 'no-match' | 'failed'> {
  if (!realName) return 'none';
  const r = (await ctx.db.query<{ id: string; status: 'checking' | 'passed' | 'no-match' | 'failed'; sealed_ref: string | null; at: string | Date }>('SELECT id, status, sealed_ref, at FROM pay_identity WHERE user_id = $1 AND name_hash = $2 ORDER BY at DESC, id DESC LIMIT 1', [userId, nameHash(realName)]))[0];
  if (!r) return 'none';
  if (r.status !== 'checking') return r.status;
  const ref = r.sealed_ref ? await unseal(ctx.vault, r.sealed_ref) : null;
  const o = ref ? await ctx.providers.identityCheck?.outcome(ref, realName).catch(() => 'pending' as const) : 'failed';
  // A page nobody finished: it no longer works after a day.
  if (o === 'pending' || !o) return ctx.now().getTime() - new Date(r.at).getTime() > 25 * HOUR ? 'none' : 'checking';
  return setIdentity(ctx, r.id, userId, o === 'match' ? 'passed' : o);
}
export async function setIdentity(ctx: AppContext, id: string, userId: string, status: 'passed' | 'no-match' | 'failed'): Promise<typeof status> {
  await ctx.db.query("UPDATE pay_identity SET status = $2, sealed_ref = NULL WHERE id = $1 AND status = 'checking'", [id, status]);
  if (status === 'passed') await sellerCheckPassed(ctx.db, userId, 'identity', ctx.now());
  return status;
}
