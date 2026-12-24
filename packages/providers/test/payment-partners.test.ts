/** The payment partners' connections, offline: what is asked of each partner, and how its answers and notices are read. */
// @ts-expect-error -- this package has no Node types; only its tests use Node's own signing, to check ours against it.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { claimPdf, claimReason, fromStripe, PartnerRefused, paymentPartner, toStripe, type PaymentPartner } from '../src';

type Call = { method: string; url: string; headers: Record<string, string>; body: string };
const NOW = new Date('2026-12-23T20:00:00.000Z');
const KEYS: Record<string, Record<string, string>> = {
  stripe: { secretKey: 'sk_test_hidden', webhookSecret: 'whsec_hidden' },
  flutterwave: { secretKey: 'FLWSECK_hidden', webhookHash: 'hash_hidden' },
  dlocal: { login: 'login1', transKey: 'trans_hidden', secretKey: 'dl_hidden' },
  razorpay: { keyId: 'rzp_1', keySecret: 'rz_hidden', webhookSecret: 'rzwh_hidden' },
};
function make(id: string, answer: (c: Call) => unknown | { status: number }): { p: PaymentPartner; calls: Call[] } {
  const calls: Call[] = [];
  const p = paymentPartner(id, KEYS[id]!, {
    environment: 'test', noticeUrl: `https://api.yuhshi.com/webhooks/${id}`, now: () => NOW,
    fetch: async (url, init) => {
      const c = { method: init.method, url, headers: init.headers, body: init.body ?? '' };
      calls.push(c);
      const a = answer(c) as { status?: unknown };
      const status = typeof a.status === 'number' ? a.status : 200;
      return { ok: status < 300, status, json: async () => a };
    },
  })!;
  return { p, calls };
}
const naira = { idempotencyKey: 'ord_1', amount: { minor: 1520400, currency: 'NGN' }, description: 'Cloth patterns', country: 'NG', returnUrl: 'https://app.yuhshi.com/profile/wallet?order=ord_1', buyer: { name: 'Ama', email: 'ama@example.com' } };
const hex = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex');

describe('every partner', () => {
  it('needs all its keys', () => {
    for (const [id, keys] of Object.entries(KEYS))
      for (const k of Object.keys(keys)) expect(paymentPartner(id, { ...keys, [k]: '' }, { environment: 'test', noticeUrl: '', fetch: async () => { throw new Error('no'); } })).toBeNull();
    expect(paymentPartner('paypal', {}, { environment: 'test', noticeUrl: '', fetch: async () => { throw new Error('no'); } })).toBeNull();
  });
  it('tells a clear no from no answer, and never repeats a key in its words', async () => {
    for (const id of Object.keys(KEYS)) {
      for (const [status, refused] of [[400, true], [401, true], [402, true], [429, false], [409, false], [500, false]] as const) {
        const err = await make(id, () => ({ status })).p.createIntent(naira).then(() => null, (e: Error) => e);
        expect(err, `${id} ${status}`).toBeInstanceOf(Error);
        expect(err instanceof PartnerRefused, `${id} ${status}`).toBe(refused);
        expect(err!.message).not.toMatch(/hidden|sk_|FLW/);
      }
    }
  });
  it('refuses another partner’s payment', async () => {
    for (const id of Object.keys(KEYS)) await expect(make(id, () => ({})).p.getIntent('other:1')).rejects.toThrow('another partner');
  });
});

describe('Stripe', () => {
  it('counts each currency the way Stripe does', () => {
    expect(toStripe({ minor: 999, currency: 'USD' })).toBe(999);
    expect(toStripe({ minor: 15000, currency: 'RWF' })).toBe(15000);
    expect(toStripe({ minor: 37000, currency: 'UGX' })).toBe(3700000);
    expect(toStripe({ minor: 1230, currency: 'KWD' })).toBe(1230);
    for (const m of [{ minor: 999, currency: 'USD' }, { minor: 15000, currency: 'RWF' }, { minor: 37000, currency: 'UGX' }, { minor: 1230, currency: 'KWD' }]) expect(fromStripe(toStripe(m), m.currency.toLowerCase())).toEqual(m);
  });
  it('opens a page, only holding the money when asked, once however often it is asked', async () => {
    const { p, calls } = make('stripe', () => ({ id: 'cs_1', url: 'https://checkout.stripe.com/c/cs_1' }));
    expect(await p.createIntent({ ...naira, hold: true })).toMatchObject({ ref: 'stripe:cs_1', status: 'requires-action', next: { kind: 'redirect', url: 'https://checkout.stripe.com/c/cs_1' } });
    const f = new URLSearchParams(calls[0]!.body);
    expect(calls[0]!.headers['idempotency-key']).toBe('ord_1');
    expect([f.get('line_items[0][price_data][currency]'), f.get('line_items[0][price_data][unit_amount]'), f.get('payment_intent_data[capture_method]'), f.get('adaptive_pricing[enabled]')]).toEqual(['ngn', '1520400', 'manual', 'false']);
    await p.createIntent(naira);
    expect(calls[1]!.body).not.toContain('capture_method');
  });
  it('reads how a payment stands', async () => {
    const at = async (d: object) => { const { status, amount } = await make('stripe', () => ({ currency: 'ngn', amount_total: 5, ...d })).p.getIntent('stripe:cs_1'); return [status, amount.minor]; };
    expect(await at({ status: 'open', payment_intent: null })).toEqual(['requires-action', 5]);
    expect(await at({ status: 'expired', payment_intent: null })).toEqual(['failed', 5]);
    expect(await at({ payment_intent: { status: 'succeeded', amount_received: 1520400, currency: 'ngn' } })).toEqual(['succeeded', 1520400]);
    expect(await at({ payment_intent: { status: 'requires_capture', amount_capturable: 9, currency: 'ngn' } })).toEqual(['authorised', 9]);
    expect(await at({ payment_intent: { status: 'processing', amount: 9, currency: 'ngn' } })).toEqual(['processing', 9]);
    expect(await at({ payment_intent: { status: 'requires_payment_method', currency: 'ngn' } })).toEqual(['requires-action', 5]);
  });
  it('takes part of what it holds, lets all of it go, and knows when it already did', async () => {
    const held = (c: Call) => (c.url.includes('/capture') ? { status: 'succeeded' } : c.url.includes('/cancel') ? { status: 'canceled' } : { payment_intent: { id: 'pi_1', status: 'requires_capture' } });
    const a = make('stripe', held);
    expect(await a.p.take({ idempotencyKey: 'pay_1:take', ref: 'stripe:cs_1', amount: { minor: 500, currency: 'NGN' } })).toEqual({ status: 'succeeded' });
    expect(a.calls[1]).toMatchObject({ url: 'https://api.stripe.com/v1/payment_intents/pi_1/capture', body: 'amount_to_capture=500' });
    const b = make('stripe', held);
    expect(await b.p.take({ idempotencyKey: 'k', ref: 'stripe:cs_1', amount: { minor: 0, currency: 'NGN' } })).toEqual({ status: 'succeeded' });
    expect(b.calls[1]!.url).toContain('/cancel');
    const c = make('stripe', () => ({ payment_intent: { id: 'pi_1', status: 'succeeded' } }));
    expect(await c.p.take({ idempotencyKey: 'k', ref: 'stripe:cs_1', amount: { minor: 5, currency: 'NGN' } })).toEqual({ status: 'succeeded' });
    expect(c.calls).toHaveLength(1);
  });
  it('believes only a signed, fresh notice', async () => {
    const { p } = make('stripe', () => ({}));
    const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: { object: 'checkout.session', id: 'cs_1' } } });
    const t = Math.floor(NOW.getTime() / 1000);
    const sig = (at: number, secret = 'whsec_hidden') => ({ 'stripe-signature': `t=${at},v1=${'0'.repeat(64)},v1=${hex(secret, `${at}.${raw}`)}` });
    expect(await p.notice(raw, sig(t), NOW)).toEqual({ ok: true, ref: 'stripe:cs_1' });
    expect(await p.notice(`${raw} `, sig(t), NOW)).toEqual({ ok: false });
    expect(await p.notice(raw, sig(t, 'wrong'), NOW)).toEqual({ ok: false });
    expect(await p.notice(raw, sig(t - 301), NOW)).toEqual({ ok: false });
    expect(await p.notice(raw, {}, NOW)).toEqual({ ok: false });
  });
  it('knows what a dollar buys', async () => {
    const { p, calls } = make('stripe', () => ({ rates: { eur: { exchange_rate: 1.25 }, ngn: { exchange_rate: 0.0005 } } }));
    const r = await p.rates!(['EUR', 'NGN']);
    expect([r.get('EUR'), Math.round(r.get('NGN')!)]).toEqual([0.8, 2000]);
    expect(calls[0]!.body).toContain('to_currency=usd');
  });
});

describe('Flutterwave', () => {
  const paid = { data: { id: 77, tx_ref: 'ord_1', amount: 15204, currency: 'NGN', status: 'successful' } };
  it('opens a page in whole money, with the buyer’s email', async () => {
    const { p, calls } = make('flutterwave', () => ({ status: 'success', data: { link: 'https://checkout.flutterwave.com/v3/hosted/pay/x' } }));
    expect(await p.createIntent(naira)).toMatchObject({ ref: 'flutterwave:ord_1', next: { url: 'https://checkout.flutterwave.com/v3/hosted/pay/x' } });
    expect(JSON.parse(calls[0]!.body)).toMatchObject({ tx_ref: 'ord_1', amount: 15204, currency: 'NGN', customer: { email: 'ama@example.com' } });
    const { buyer: _b, ...noBuyer } = naira;
    await expect(p.createIntent(noBuyer)).rejects.toBeInstanceOf(PartnerRefused);
  });
  it('reads how a payment stands; before anyone paid there is nothing there', async () => {
    expect(await make('flutterwave', () => paid).p.getIntent('flutterwave:ord_1')).toMatchObject({ status: 'succeeded', amount: { minor: 1520400, currency: 'NGN' } });
    expect((await make('flutterwave', () => ({ status: 400 })).p.getIntent('flutterwave:ord_1')).status).toBe('requires-action');
    // Wrong keys are not "nobody paid".
    await expect(make('flutterwave', () => ({ status: 401 })).p.getIntent('flutterwave:ord_1')).rejects.toThrow('keys');
  });
  it('gives money back and follows it', async () => {
    const { p, calls } = make('flutterwave', (c) => (c.method === 'POST' ? { data: { id: 9, status: 'pending' } } : c.url.includes('refunds/9') ? { data: { status: 'completed-mpgs' } } : paid));
    expect(await p.refund({ idempotencyKey: 'ord_1:back', ref: 'flutterwave:ord_1', amount: { minor: 520050, currency: 'NGN' } })).toEqual({ ref: 'flutterwave:9', status: 'pending' });
    expect(calls[1]!.url).toBe('https://api.flutterwave.com/v3/transactions/77/refund');
    expect(JSON.parse(calls[1]!.body).amount).toBe(5200.5);
    expect(await p.refundStatus('flutterwave:9')).toBe('succeeded');
    expect(p.repeatsRefundsSafely('flutterwave:ord_1')).toBe(false);
  });
  it('believes only a notice with the shared secret', async () => {
    const { p } = make('flutterwave', () => ({}));
    const raw = JSON.stringify({ event: 'charge.completed', data: { tx_ref: 'ord_1' } });
    expect(await p.notice(raw, { 'verif-hash': 'hash_hidden' }, NOW)).toEqual({ ok: true, ref: 'flutterwave:ord_1' });
    for (const h of [{}, { 'verif-hash': '' }, { 'verif-hash': 'hash_hiddem' }]) expect(await p.notice(raw, h, NOW)).toEqual({ ok: false });
  });
  it('knows what a dollar costs, and leaves out what it can’t change', async () => {
    const { p } = make('flutterwave', (c) => (c.url.includes('source_currency=NGN') ? { data: { rate: 0.00066, source: { currency: 'NGN', amount: 1520400 }, destination: { currency: 'USD', amount: 1000 } } } : { status: 400 }));
    expect([...(await p.rates!(['NGN', 'XYZ']))]).toEqual([['NGN', 1520.4]]);
  });
});

describe('dLocal', () => {
  it('signs every request and opens a page', async () => {
    const { p, calls } = make('dlocal', () => ({ id: 'D-1', status: 'PENDING', redirect_url: 'https://pay.dlocal.com/x' }));
    expect(await p.createIntent({ ...naira, country: 'KE', amount: { minor: 129000, currency: 'KES' } })).toMatchObject({ ref: 'dlocal:D-1' });
    const c = calls[0]!;
    expect(c.url).toBe('https://sandbox.dlocal.com/payments');
    expect(c.headers.authorization).toBe(`V2-HMAC-SHA256, Signature: ${hex('dl_hidden', `login1${NOW.toISOString()}${c.body}`)}`);
    expect(JSON.parse(c.body)).toMatchObject({ amount: 1290, currency: 'KES', country: 'KE', payment_method_flow: 'REDIRECT', order_id: 'ord_1' });
  });
  it('reads how payments and refunds stand', async () => {
    for (const [said, is] of [['PAID', 'succeeded'], ['PENDING', 'requires-action'], ['REJECTED', 'failed'], ['CANCELLED', 'failed'], ['NEW-WORD', 'processing']]) expect((await make('dlocal', () => ({ status: said, amount: 1290, currency: 'KES' })).p.getIntent('dlocal:D-1')).status).toBe(is);
    for (const [said, is] of [['SUCCESS', 'succeeded'], ['PENDING', 'pending'], ['REJECTED', 'failed']]) expect(await make('dlocal', () => ({ status: said })).p.refundStatus('dlocal:R-1')).toBe(is);
  });
  it('believes only a signed notice', async () => {
    const { p } = make('dlocal', () => ({}));
    const raw = '{"id":"D-1","status":"PAID"}';
    const h = { 'x-date': NOW.toISOString(), authorization: `V2-HMAC-SHA256, Signature: ${hex('dl_hidden', `login1${NOW.toISOString()}${raw}`)}` };
    expect(await p.notice(raw, h, NOW)).toEqual({ ok: true, ref: 'dlocal:D-1' });
    expect(await p.notice(raw.replace('PAID', 'PAIR'), h, NOW)).toEqual({ ok: false });
    // A refund's notice names its payment.
    const back = '{"id":"R-1","payment_id":"D-1"}';
    expect(await p.notice(back, { ...h, authorization: `V2-HMAC-SHA256, Signature: ${hex('dl_hidden', `login1${NOW.toISOString()}${back}`)}` }, NOW)).toEqual({ ok: true, ref: 'dlocal:D-1' });
  });
});

describe('Razorpay', () => {
  it('opens a page, reads it and gives money back once', async () => {
    const { p, calls } = make('razorpay', (c) => (c.url.endsWith('/payment_links') ? { id: 'plink_1', short_url: 'https://rzp.io/i/x' } : c.method === 'POST' ? { id: 'rfnd_1', status: 'processed' } : { id: 'plink_1', status: 'paid', amount: 85000, amount_paid: 85000, currency: 'INR', payments: [{ payment_id: 'pay_1', status: 'captured' }] }));
    const i = await p.createIntent({ ...naira, country: 'IN', amount: { minor: 85000, currency: 'INR' } });
    expect(i.ref).toBe('razorpay:plink_1');
    expect(await p.getIntent(i.ref)).toMatchObject({ status: 'succeeded', amount: { minor: 85000, currency: 'INR' } });
    expect(await p.refund({ idempotencyKey: 'ord_12345678:back', ref: i.ref, amount: { minor: 85000, currency: 'INR' } })).toEqual({ ref: 'razorpay:rfnd_1', status: 'succeeded' });
    expect(calls.at(-1)).toMatchObject({ url: 'https://api.razorpay.com/v1/payments/pay_1/refund', headers: { 'x-refund-idempotency': 'ord_12345678-back' } });
  });
  it('believes only a signed notice', async () => {
    const { p } = make('razorpay', () => ({}));
    const raw = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'plink_1' } } } });
    expect(await p.notice(raw, { 'x-razorpay-signature': hex('rzwh_hidden', raw) }, NOW)).toEqual({ ok: true, ref: 'razorpay:plink_1' });
    expect(await p.notice(raw, { 'x-razorpay-signature': hex('other', raw) }, NOW)).toEqual({ ok: false });
  });
});

describe('ways to pay that are kept', () => {
  const token = 'cus_1|pm_1';
  const charge = { idempotencyKey: 'ord_2', partner: 'stripe', token, amount: { minor: 1520400, currency: 'NGN' }, description: 'YuhPass Plus', country: 'NG', buyer: naira.buyer };
  it('Stripe keeps one only when asked, and tells its brand and last four digits', async () => {
    const { p, calls } = make('stripe', (c) => (c.url.includes('payment_methods') ? { id: 'pm_1', customer: 'cus_1', card: { brand: 'visa', last4: '4242', exp_month: 4, exp_year: 2030 } } : c.method === 'POST' ? { id: 'cs_1', url: 'https://x' } : { payment_intent: { id: 'pi_1', customer: 'cus_1', payment_method: 'pm_1' } }));
    await p.createIntent(naira);
    await p.createIntent({ ...naira, save: true });
    expect(calls[0]!.body).not.toContain('setup_future_usage');
    expect(new URLSearchParams(calls[1]!.body).get('payment_intent_data[setup_future_usage]')).toBe('off_session');
    expect(await p.savedFrom('stripe:cs_1')).toEqual({ token, brand: 'Visa', last4: '4242', expires: '2030-04' });
    expect(await make('stripe', () => ({ payment_intent: { id: 'pi_1', customer: null, payment_method: 'pm_1' } })).p.savedFrom('stripe:cs_1')).toBeNull();
  });
  it('Stripe charges it once for one key; declined is a certain no, wrong keys and no answer are not', async () => {
    const { p, calls } = make('stripe', () => ({ id: 'pi_9', status: 'succeeded' }));
    expect(await p.chargeSaved(charge)).toMatchObject({ ref: 'stripe:pi_9', status: 'succeeded' });
    expect(calls[0]).toMatchObject({ url: 'https://api.stripe.com/v1/payment_intents', headers: { 'idempotency-key': 'ord_2' } });
    expect(Object.fromEntries(new URLSearchParams(calls[0]!.body))).toMatchObject({ customer: 'cus_1', payment_method: 'pm_1', off_session: 'true', confirm: 'true', amount: '1520400' });
    expect((await make('stripe', () => ({ status: 402 })).p.chargeSaved(charge)).status).toBe('failed');
    for (const status of [401, 500]) await expect(make('stripe', () => ({ status })).p.chargeSaved(charge)).rejects.toThrow();
    // A payment without a page is read by its own number.
    const later = make('stripe', () => ({ id: 'pi_9', status: 'succeeded', amount: 1520400, amount_received: 1520400, currency: 'ngn' }));
    expect(await later.p.getIntent('stripe:pi_9')).toMatchObject({ status: 'succeeded', amount: { minor: 1520400, currency: 'NGN' } });
    expect(later.calls[0]!.url).toContain('/payment_intents/pi_9');
  });
  it('Flutterwave looks for our own number first, and never sends a charge again that had no answer', async () => {
    const f = { ...charge, partner: 'flutterwave', token: 'flw-t1nf-x' };
    const fresh = make('flutterwave', (c) => (c.method === 'POST' ? { data: { status: 'successful' } } : { status: 400 }));
    expect((await fresh.p.chargeSaved(f)).status).toBe('succeeded');
    expect(JSON.parse(fresh.calls[1]!.body)).toMatchObject({ token: 'flw-t1nf-x', amount: 15204, currency: 'NGN', country: 'NG', email: 'ama@example.com', tx_ref: 'ord_2' });
    const known = make('flutterwave', () => ({ data: { id: 5, amount: 15204, currency: 'NGN', status: 'successful' } }));
    expect((await known.p.chargeSaved(f)).status).toBe('succeeded');
    expect(known.calls.every((c) => c.method === 'GET')).toBe(true);
    const quiet = make('flutterwave', (c) => (c.method === 'POST' ? { status: 500 } : { status: 400 }));
    expect(await quiet.p.chargeSaved(f)).toMatchObject({ ref: 'flutterwave:ord_2', status: 'processing' });
    expect(await make('flutterwave', () => ({ data: { card: { token: 'flw-t', type: 'VERVE', last_4digits: '1234', expiry: '09/29' } } })).p.savedFrom('flutterwave:ord_1')).toEqual({ token: 'flw-t', brand: 'Verve', last4: '1234', expires: '2029-09' });
  });
  it('dLocal and Razorpay say they can’t', async () => {
    for (const id of ['dlocal', 'razorpay']) {
      expect(await make(id, () => ({})).p.canSave('KE')).toBe(false);
      await expect(make(id, () => ({})).p.chargeSaved(charge)).rejects.toBeInstanceOf(PartnerRefused);
    }
  });
});

describe('payments a bank asks back', () => {
  const said = (c: Call) => c.url.replace(/^https:\/\/[^/]+\//, `${c.method} `);
  const answer = { key: 'bcl_1-1', what: 'an online course: Cloth', lines: ['Order ord_1: an online course, "Cloth (قماش)", USD 20.00.', 'It was handed over.'] };
  it('Stripe: finds the page it was paid on, answers in words, and closes', async () => {
    const { p, calls } = make('stripe', (c) => (c.url.includes('checkout/sessions?') ? { data: [{ id: 'cs_1' }] } : { id: 'du_1', payment_intent: 'pi_1', amount: 2000, currency: 'usd', status: 'needs_response', reason: 'product_not_received', evidence_details: { due_by: 1798700000 } }));
    expect(await p.claims.get('stripe:du_1')).toEqual({ ref: 'stripe:du_1', paymentRef: 'stripe:cs_1', amount: { minor: 2000, currency: 'USD' }, state: 'answer', reason: 'not-received', asking: false, answerBy: new Date(1798700000000) });
    await p.claims.answer({ ref: 'stripe:du_1', ...answer });
    const sent = new URLSearchParams(calls.at(-1)!.body);
    expect(sent.get('submit')).toBe('true');
    expect(sent.get('evidence[uncategorized_text]')).toContain('It was handed over.');
    expect(calls.at(-1)!.headers['idempotency-key']).toBe('bcl_1-1');
    expect(await p.claims.accept('stripe:du_1')).toBe(true);
    expect(said(calls.at(-1)!)).toBe('POST v1/disputes/du_1/close');
    const asks = make('stripe', () => ({ id: 'du_2', payment_intent: 'pi_2', amount: 5, currency: 'usd', status: 'warning_needs_response', reason: 'general', data: [] }));
    expect(await asks.p.claims.get('stripe:du_2')).toMatchObject({ paymentRef: 'stripe:pi_2', asking: true, reason: 'other', answerBy: null });
    expect(await make('stripe', () => ({ id: 'du_3', status: 'prevented' })).p.claims.get('stripe:du_3')).toMatchObject({ state: 'look', paymentRef: null, amount: null });
    expect(await make('stripe', () => ({ status: 404 })).p.claims.get('stripe:du_4')).toBeNull();
    await expect(make('stripe', () => ({ status: 401 })).p.claims.get('stripe:du_4')).rejects.toThrow('keys');
  });
  it('Flutterwave: looks through its list, and its amount has no currency', async () => {
    const { p, calls } = make('flutterwave', (c) => ({ data: c.url.endsWith('page=1') ? [{ id: 7, status: 'initiated', tx_ref: 'ord_9' }] : c.url.endsWith('page=2') ? [{ id: 8, status: 'won', amount: 500, tx_ref: 'ord_1', due_date: '2026-12-28T10:00:00.000Z' }] : [] }));
    expect(await p.claims.get('flutterwave:8')).toEqual({ ref: 'flutterwave:8', paymentRef: 'flutterwave:ord_1', amount: null, state: 'won', reason: 'other', asking: false, answerBy: new Date('2026-12-28T10:00:00.000Z') });
    expect(await p.claims.get('flutterwave:99')).toBeNull();
    await p.claims.answer({ ref: 'flutterwave:7', ...answer });
    expect(said(calls.at(-1)!)).toBe('PUT v3/chargebacks/7');
    expect(JSON.parse(calls.at(-1)!.body)).toMatchObject({ action: 'decline' });
    expect(await p.notice(JSON.stringify({ event: 'chargeback.initiated', data: { id: 7, tx_ref: 'ord_9' } }), { 'verif-hash': 'hash_hidden' }, NOW)).toEqual({ ok: true, ref: null, claim: 'flutterwave:7' });
  });
  it('dLocal: sends a document, and tells a claim’s notice from a refund’s', async () => {
    const { p, calls } = make('dlocal', () => ({ id: 'CHAR1', payment_id: 'PAY1', amount: 1000, currency: 'UYU', status: 'DISPUTE_LOST', reason_description: 'Fraud' }));
    expect(await p.claims.get('dlocal:CHAR1')).toMatchObject({ paymentRef: 'dlocal:PAY1', amount: { minor: 100000, currency: 'UYU' }, state: 'lost', reason: 'fraud' });
    await p.claims.answer({ ref: 'dlocal:CHAR1', ...answer });
    expect(said(calls.at(-1)!)).toBe('POST chargebacks/dispute/CHAR1');
    expect(atob(JSON.parse(calls.at(-1)!.body).content)).toMatch(/^%PDF-1\.4[\s\S]*Order ord_1[\s\S]*%%EOF\n$/);
    expect(await p.claims.accept('dlocal:CHAR1')).toBe(false);
    const notice = (body: object) => {
      const raw = JSON.stringify(body);
      const date = NOW.toISOString();
      return p.notice(raw, { 'x-date': date, authorization: `V2-HMAC-SHA256, Signature: ${hex('dl_hidden', `login1${date}${raw}`)}` }, NOW);
    };
    expect(await notice({ id: 'CHAR1', payment_id: 'PAY1', status: 'PENDING' })).toEqual({ ok: true, ref: null, claim: 'dlocal:CHAR1' });
    expect(await notice({ id: 'REF1', payment_id: 'PAY1', status: 'SUCCESS' })).toEqual({ ok: true, ref: 'dlocal:PAY1' });
  });
  it('Razorpay: finds the link, sends the document first, then the answer', async () => {
    const { p, calls } = make('razorpay', (c) => (c.url.includes('payment_links?') ? { payment_links: [{ id: 'plink_1' }] } : c.url.endsWith('/documents') ? { id: 'doc_1' } : { id: 'disp_1', payment_id: 'pay_1', amount: '10000', currency: 'INR', status: 'open', phase: 'chargeback', reason_code: 'credit_not_processed', respond_by: 1798700000 }));
    expect(await p.claims.get('razorpay:disp_1')).toMatchObject({ paymentRef: 'razorpay:plink_1', amount: { minor: 10000, currency: 'INR' }, state: 'answer', reason: 'no-refund' });
    await p.claims.answer({ ref: 'razorpay:disp_1', ...answer });
    expect(calls.slice(-2).map(said)).toEqual(['POST v1/documents', 'PATCH v1/disputes/disp_1/contest']);
    expect(calls.at(-2)!.body).toContain('dispute_evidence');
    expect(JSON.parse(calls.at(-1)!.body)).toMatchObject({ action: 'submit', explanation_letter: ['doc_1'] });
    await p.claims.accept('razorpay:disp_1');
    expect(calls.at(-1)!.body).toBe('');
    const raw = JSON.stringify({ payload: { payment: {}, dispute: { entity: { id: 'disp_1' } } } });
    expect(await p.notice(raw, { 'x-razorpay-signature': hex('rzwh_hidden', raw) }, NOW)).toEqual({ ok: true, ref: null, claim: 'razorpay:disp_1' });
  });
  it('the document has only letters every reader has, and long answers run over pages', () => {
    const pdf = claimPdf('About (this)', Array.from({ length: 90 }, (_, i) => `Línea ${i} — “ok”`));
    expect(pdf).toMatch(/^[\x09-\x7e]+$/);
    expect(pdf).toContain('/Count 4');
    expect(pdf).toContain('(About \\(this\\))');
    const start = Number(pdf.match(/startxref\n(\d+)/)![1]);
    expect(pdf.slice(start, start + 4)).toBe('xref');
    expect(claimReason('unrecognized')).toBe('fraud');
    expect(claimReason('duplicate')).toBe('twice');
    expect(claimReason('product_unacceptable')).toBe('not-right');
    expect(claimReason(null)).toBe('other');
  });
});
