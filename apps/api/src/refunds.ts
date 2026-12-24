/**
 * Giving money back (registers/billing.v1.json refunds). Used by the checkout itself when something can't be given, by
 * whoever sells when an order is cancelled or decided for the buyer, and by staff:
 *
 *   await takeBack(ctx, orderId, { message: 'The host cancelled this.', why: 'cancelled' })   'back', 'going' or 'paidOut'
 *
 * The money always comes from where it is: the partner that took it. YuhShi never pays anyone from its own.
 */
import { accountName, money, type Money } from '@yuhshi/contracts';
import { PartnerRefused } from '@yuhshi/providers';
import { billing as B } from '@yuhshi/registers/billing';
import { post, type CantGive } from './entitlements';
import type { AppContext } from './server';
import type { Db } from '@yuhshi/db';

const MINUTE = 60_000;
type Row = {
  id: string; kind: string; status: string; amount_minor: number; currency: string; charge_minor: number | string | null; charge_currency: string | null; seller_id: string | null; seller_minor: number;
  ref: string | null; back_since: string | Date | null; back_asked_at: string | Date | null; back_ref: string | null; back_minor: number | string | null; back_currency: string | null; back_usd_minor: number | null;
};
const LOOK = `SELECT o.id, o.kind, o.status, o.amount_minor, o.currency, o.charge_minor, o.charge_currency, o.seller_id, o.seller_minor, coalesce(o.partner_ref, b.partner_ref) AS ref,
  o.back_since, o.back_asked_at, o.back_ref, o.back_minor, o.back_currency, o.back_usd_minor FROM pay_orders o LEFT JOIN pay_bundles b ON b.id = o.bundle_id WHERE o.id = $1`;

/** What an order was charged, in the currency it was charged in. */
export const chargeOf = (o: { amount_minor: number; currency: string; charge_minor?: number | string | null; charge_currency?: string | null }): Money =>
  o.charge_minor != null && o.charge_currency ? money(Number(o.charge_minor), o.charge_currency) : money(o.amount_minor, o.currency);

/** Asks the partner to give an order's money back, or how that is going. Safe at any time and any number of times. */
export async function giveBack(ctx: AppContext, orderId: string): Promise<void> {
  const now = ctx.now();
  const o = (await ctx.db.query<Row>(LOOK, [orderId]))[0];
  if (o?.status !== 'refunding') return;
  const back = o.back_minor != null && o.back_currency ? money(Number(o.back_minor), o.back_currency) : chargeOf(o);
  if (back.minor > 0) {
    if (!o.ref) throw new Error(`${o.id}: paid without a payment`);
    // The buyer's bank has taken this money and is deciding: giving it back too would give it back twice. A bank that only
    // asks has taken nothing, and giving it back is an answer.
    if (!o.back_ref && (await ctx.db.query('SELECT 1 FROM pay_claims WHERE payment_ref = $1 AND ended IS NULL AND NOT asking', [o.ref])).length) return;
    const pay = ctx.providers.payments;
    const toAPerson = () => ctx.db.query("UPDATE pay_orders SET status = 'needs-attention' WHERE id = $1 AND status = 'refunding'", [o.id]);
    let status: 'pending' | 'succeeded' | 'failed';
    if (o.back_ref) status = await pay.refundStatus(o.back_ref);
    else {
      // Too long without a yes. A partner forgets a repeated request after about a day, so none is sent later than that.
      if (o.back_since && now.getTime() - new Date(o.back_since).getTime() >= B.refunds.tryHours * 60 * MINUTE) return void (await toAPerson());
      const safe = pay.repeatsRefundsSafely(o.ref);
      const asked = o.back_asked_at ? new Date(o.back_asked_at).getTime() : null;
      if (asked !== null && !safe) {
        // Asked, and no answer came: it may or may not have been done, so it is never asked twice.
        if (now.getTime() - asked >= B.refunds.answerMinutes * MINUTE) await toAPerson();
        return;
      }
      // One ask at a time, even from two servers: whoever writes this down first asks.
      const mine = await ctx.db.query('UPDATE pay_orders SET back_asked_at = $2, back_since = coalesce(back_since, $2) WHERE id = $1 AND status = \'refunding\' AND back_ref IS NULL AND back_asked_at IS NOT DISTINCT FROM $3 RETURNING id', [o.id, now.toISOString(), o.back_asked_at ? new Date(o.back_asked_at).toISOString() : null]);
      if (!mine.length) return;
      try {
        const r = await pay.refund({ idempotencyKey: `${o.id}:back`, ref: o.ref, amount: back });
        await ctx.db.query('UPDATE pay_orders SET back_ref = $2 WHERE id = $1', [o.id, r.ref]);
        status = r.status;
      } catch (err) {
        if (!(err instanceof PartnerRefused)) throw err;
        // A clear no: nothing was given, so it can be asked again (keys being changed, too little in the balance yet).
        if (!safe) await ctx.db.query('UPDATE pay_orders SET back_asked_at = NULL WHERE id = $1 AND back_ref IS NULL', [o.id]);
        throw err;
      }
    }
    if (status === 'failed') return void (await toAPerson());
    if (status === 'pending') return;
  }
  await ctx.db.transaction(async (tx) => {
    const done = await tx.query("UPDATE pay_orders SET status = 'refunded' WHERE id = $1 AND status = 'refunding' RETURNING id", [o.id]);
    if (!done.length || o.amount_minor === 0) return;
    // The account the payment was written to, whoever sold it. A payment that was never written has nothing to undo.
    const at = (await tx.query<{ account: string }>('SELECT account FROM pay_ledger WHERE posting = $1 AND amount_minor > 0', [`${o.id}:paid`]))[0]?.account;
    const part = o.back_usd_minor ?? o.amount_minor;
    if (at) await post(tx, `${o.id}:given-back`, o.id, [{ account: accountName('yuhshi', 'to-give-back'), amount: money(part, o.currency) }, { account: at, amount: money(-part, o.currency) }], ctx.now());
  });
}

/** What renews ends where the time still paid for ends; with nothing left it is over, so it is never charged again. */
export async function endRenewalsOf(tx: Db, orderId: string, now: Date): Promise<void> {
  await tx.query(
    `UPDATE pay_renewals r SET ends_at = p.until, price_minor = NULL, charge_minor = NULL, charge_currency = NULL, told_at = NULL, charge_from = NULL, tries = 0, tried_at = NULL, order_id = NULL
       FROM (SELECT user_id, kind, item_id, max(until) AS until FROM pay_owned WHERE removed_at IS NULL AND until > $2 GROUP BY user_id, kind, item_id) p, pay_owned gone
      WHERE gone.order_id = $1 AND r.user_id = gone.user_id AND r.kind = gone.kind AND r.item_id = gone.item_id AND p.user_id = r.user_id AND p.kind = r.kind AND p.item_id = r.item_id`, [orderId, now.toISOString()]);
  await tx.query(
    `DELETE FROM pay_renewals r USING pay_owned gone WHERE gone.order_id = $1 AND r.user_id = gone.user_id AND r.kind = gone.kind AND r.item_id = gone.item_id
        AND NOT EXISTS (SELECT 1 FROM pay_owned p WHERE p.user_id = r.user_id AND p.kind = r.kind AND p.item_id = r.item_id AND p.removed_at IS NULL AND (p.until IS NULL OR p.until > $2))`, [orderId, now.toISOString()]);
}

export type TakenBack = 'back' | 'going' | 'paidOut';
/**
 * A paid order from another member, cancelled: the buyer no longer has it, the seller's part and YuhShi's fee are undone,
 * and all the buyer paid goes back to them. 'back': done. 'going': the partner is doing it. 'paidOut': the seller already
 * has the money, so nothing happens here and a person decides. Calling it again carries on with the same one.
 */
export async function takeBack(ctx: AppContext, orderId: string, because: { message: string; why: CantGive['why'] }): Promise<TakenBack> {
  const now = ctx.now().toISOString();
  const paidOut = await ctx.db.transaction(async (tx) => {
    const o = (await tx.query<Row>('SELECT * FROM pay_orders WHERE id = $1 FOR UPDATE', [orderId]))[0];
    if (!o) throw new Error('takeBack: there is no such order');
    if (['refunding', 'refunded', 'released'].includes(o.status)) return false;
    if (o.status !== 'paid') throw new Error('takeBack: this order is not paid');
    if (!o.seller_id) throw new Error('takeBack: only what another member sold');
    const credit = (await tx.query<{ amount_minor: number; status: string }>('SELECT amount_minor, status FROM pay_seller_credits WHERE order_id = $1 FOR UPDATE', [orderId]))[0];
    if (credit && credit.status !== 'ready' && credit.status !== 'asked-back') return true;
    await tx.query("UPDATE pay_orders SET status = 'refunding', note = $2, note_why = $3 WHERE id = $1", [o.id, because.message, because.why]);
    await tx.query('UPDATE pay_owned SET removed_at = $2 WHERE order_id = $1 AND removed_at IS NULL', [o.id, now]);
    await endRenewalsOf(tx, o.id, ctx.now());
    await tx.query("UPDATE pay_seller_credits SET status = 'back' WHERE order_id = $1", [o.id]);
    const ready = credit?.amount_minor ?? 0;
    const at = (account: string, minor: number) => (minor ? [{ account, amount: money(minor, o.currency) }] : []);
    if (o.amount_minor > 0)
      await post(tx, `${o.id}:taken-back`, o.id, [
        ...at(accountName('user', 'held', o.seller_id), o.seller_minor - ready),
        ...at(accountName('user', 'ready', o.seller_id), ready),
        ...at(accountName('yuhshi', 'fees'), o.amount_minor - o.seller_minor),
        ...at(accountName('yuhshi', 'to-give-back'), -o.amount_minor),
      ], ctx.now());
    return false;
  });
  if (paidOut) return 'paidOut';
  try {
    await giveBack(ctx, orderId);
  } catch {
    // The partner didn't answer: the clock carries on with it.
  }
  const s = (await ctx.db.query<{ status: string }>('SELECT status FROM pay_orders WHERE id = $1', [orderId]))[0]!.status;
  return s === 'refunded' || s === 'released' ? 'back' : 'going';
}
