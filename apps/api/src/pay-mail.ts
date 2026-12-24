/**
 * Emails about someone's own money (registers/billing.v1.json renewals, receipts): plain words, no pictures, no tracking,
 * no offers. They come from the receipts and billing addresses and always say where the same thing is in YuhShi.
 */
import { formatMoney } from '@yuhshi/registers';
import type { Money } from '@yuhshi/contracts';
import { words } from '@yuhshi/i18n';
import { people } from './modules/posts';
import { post } from './post/send';
import type { Payout } from './payouts';
import { chargeOf } from './refunds';
import type { Renewal, Way } from './renewals';
import type { AppContext } from './server';

const amountIn = (m: Money, lang: string) => formatMoney(m.minor, m.currency, lang as never);
/** "Visa ending in 4242", or plain words when the partner didn't say. */
export const wayWords = (w: ReturnType<typeof words>, way: Pick<Way, 'brand' | 'last4'> | null) => (way?.last4 ? w.t('paying.ending', { brand: way.brand ?? w.t('paying.card'), last4: way.last4 }) : (way?.brand ?? w.t('paying.kept')));

export async function sendRenewalMail(ctx: AppContext, r: Renewal, what: 'renews-soon' | 'ends-soon' | 'renew-failed', x: { why: 'gone' | 'declined' | null; way: Way | null; amount: Money | null }): Promise<void> {
  const w = words(r.lang);
  const v = { title: r.title, date: w.date(new Date(r.ends_at).toISOString()), price: x.amount ? amountIn(x.amount, r.lang) : '', way: wayWords(w, x.way), day: r.charge_from ? w.date(new Date(r.charge_from).toISOString()) : '' };
  const body = what === 'renews-soon' ? [w.t('mail.renew.body', v), w.t(r.period === 'yearly' ? 'mail.renew.year' : 'mail.renew.month', v), w.t('mail.renew.stop')] : what === 'ends-soon' ? [w.t('mail.ends.body', v)] : [w.t(x.why === 'gone' ? 'mail.failed.gone' : 'mail.failed.body', v), w.t('mail.failed.ends', v)];
  await post(ctx, { kind: what, key: `${r.user_id}:${r.kind}:${r.item_id}:${new Date(r.ends_at).toISOString()}`, userId: r.user_id, lang: r.lang, said: { ready: { subject: w.t(what === 'renews-soon' ? 'mail.renew.subject' : what === 'ends-soon' ? 'mail.ends.subject' : 'mail.failed.subject', v), body } } });
}

/** Money sent to them, or not sent: what happened and what to do. */
export async function sendPayoutMail(ctx: AppContext, p: Payout): Promise<void> {
  const lang = p.lang ?? 'en';
  const w = words(lang);
  const v = { price: amountIn({ minor: Number(p.send_minor), currency: p.send_currency }, lang), place: p.place && p.last4 ? w.t('mail.payout.place', { place: p.place, last4: p.last4 }) : w.t('mail.payout.page') };
  const what = p.status === 'sent' ? 'sent' : p.status === 'stopped' ? 'stopped' : 'failed';
  const body = what === 'sent' ? [w.t('mail.payout.sent', v), w.t('mail.payout.when')] : [w.t(what === 'stopped' ? 'mail.payout.stopped' : 'mail.payout.failed', v), w.t(what === 'stopped' ? 'mail.payout.ask' : 'mail.payout.fix')];
  await post(ctx, { kind: what === 'sent' ? 'payout-sent' : 'payout-stopped', key: p.id, userId: p.user_id, lang, said: { ready: { subject: w.t(what === 'sent' ? 'mail.payout.sentSubject' : 'mail.payout.notSubject'), body: [...body, ...(p.environment === 'test' ? [w.t('receipts.test')] : [])] } } });
}

type Line = { id: string; bundle_id: string | null; user_id: string; title: string; qty: number; option: string | null; seller_id: string | null; amount_minor: number; currency: string; charge_minor: number | string | null; charge_currency: string | null; tax_minor: number; lang: string | null; paid_at: string | Date; environment: string; status: string };
/** Every few minutes: a receipt for each payment, once everything in it is given. Free things have none. */
export async function sendReceipts(ctx: AppContext): Promise<{ sent: number }> {
  const COLS = 'id, bundle_id, user_id, title, qty, option, seller_id, amount_minor, currency, charge_minor, charge_currency, tax_minor, lang, paid_at, environment, status';
  const now = ctx.now().toISOString();
  let sent = 0;
  const single = await ctx.db.query<{ id: string }>("SELECT id FROM pay_orders WHERE bundle_id IS NULL AND receipt_at IS NULL AND status = 'paid' AND amount_minor > 0 ORDER BY paid_at LIMIT 200");
  const several = await ctx.db.query<{ id: string }>("SELECT id FROM pay_bundles b WHERE receipt_at IS NULL AND status = 'paid' AND amount_minor > 0 AND NOT EXISTS (SELECT 1 FROM pay_orders o WHERE o.bundle_id = b.id AND o.status IN ('waiting', 'expired', 'failed')) ORDER BY paid_at LIMIT 200");
  for (const [table, id] of [...single.map((o) => ['pay_orders', o.id] as const), ...several.map((b) => ['pay_bundles', b.id] as const)]) {
    // Written down first: a receipt sent twice worries people more than one that is in YuhWallet only.
    if (!(await ctx.db.query(`UPDATE ${table} SET receipt_at = $2 WHERE id = $1 AND receipt_at IS NULL RETURNING id`, [id, now])).length) continue;
    const lines = await ctx.db.query<Line>(`SELECT ${COLS} FROM pay_orders WHERE (id = $1 OR bundle_id = $1) AND status IN ('paid', 'needs-attention', 'refunding', 'refunded') ORDER BY id`, [id]);
    if (!lines[0]) continue;
    const lang = lines[0]!.lang ?? 'en';
    const w = words(lang);
    const sellers = await people(ctx.db, lines.flatMap((l) => (l.seller_id ? [l.seller_id] : [])), ctx.now());
    const total = { minor: lines.reduce((n, l) => n + chargeOf(l).minor, 0), currency: chargeOf(lines[0]!).currency };
    const body = [
      w.t('mail.receipt.body', { date: w.date(new Date(lines[0]!.paid_at).toISOString()), price: amountIn(total, lang) }),
      ...lines.map((l) => {
        const s = l.seller_id ? sellers.get(l.seller_id) : null;
        const c = chargeOf(l);
        return [`${l.qty > 1 ? `${l.qty} × ` : ''}${l.title}: ${amountIn(c, lang)}`, l.option, s?.username ? w.t('mail.receipt.seller', { name: `@${s.username}` }) : null, l.tax_minor ? w.t('receipts.tax', { price: amountIn({ minor: Math.round((l.tax_minor * c.minor) / l.amount_minor), currency: c.currency }, lang) }) : null, w.t('receipts.order', { id: l.id })].filter(Boolean).join('\n');
      }),
      ...(lines[0]!.environment === 'test' ? [w.t('receipts.test')] : []),
    ];
    // One that can't go now waits and is tried again by itself.
    const subject = w.t('mail.receipt.subject', { title: lines.length > 1 ? w.t('receipts.more', { title: lines[0]!.title, n: w.number(lines.length - 1) }) : lines[0]!.title });
    if ((await post(ctx, { kind: 'receipt', key: id, userId: lines[0]!.user_id, lang, said: { ready: { subject, body } } })) === 'sent') sent += 1;
  }
  return { sent };
}
