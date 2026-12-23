/**
 * The real payment partners (connectors register, L4, L18, G2): Stripe, Flutterwave, dLocal and Razorpay. Each one opens
 * the partner's own page to pay on, says how a payment stands, gives money back and checks its own signed notices. YuhShi
 * never sees a card or bank detail. The API chooses the partner for a country (`apps/api/src/pay-partners.ts`) and keeps
 * the keys in the vault. `fetch` is passed in so tests run offline. Errors are plain words and never hold a key.
 */
import type { Money } from '@yuhshi/contracts';
import { PartnerRefused, type PaymentIntent, type PaymentsProvider, type RefundStatus } from './payments';

export type PayFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface PaymentPartner extends PaymentsProvider {
  /** Checks a notice's signature and says which payment it is about. Its words are never believed: YuhShi asks again. */
  notice(raw: string, headers: Record<string, string | undefined>, now: Date): Promise<{ ok: false } | { ok: true; ref: string | null }>;
  /** How much of each currency one US dollar buys at this partner, for showing prices and charging alike. */
  rates?(currencies: readonly string[]): Promise<Map<string, number>>;
}
export interface PartnerSetup {
  fetch: PayFetch;
  environment: 'test' | 'live';
  /** Where this partner sends its notices. */
  noticeUrl: string;
  now?: () => Date;
}

type Data = Record<string, any>;

/** Digits after the point in a currency (2 for NGN, 0 for JPY and RWF, 3 for KWD). */
export const currencyDigits = (currency: string): number => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
const major = (m: Money): number => Number((m.minor / 10 ** currencyDigits(m.currency)).toFixed(currencyDigits(m.currency)));
const fromMajor = (amount: unknown, currency: string): Money => ({ minor: Math.round(Number(amount) * 10 ** currencyDigits(currency)), currency });
const enc = new TextEncoder();
const hmacHex = async (secret: string, text: string): Promise<string> => {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
};
/** Compares two signatures in the same time wherever they differ. An empty one never matches. */
const same = (a: string, b: string): boolean => {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
const idOf = (partner: string, ref: string): string => {
  if (!ref.startsWith(`${partner}:`)) throw new Error(`${partner}: this payment belongs to another partner`);
  return ref.slice(partner.length + 1);
};
const parse = (raw: string): Data | null => {
  try {
    const d = JSON.parse(raw) as unknown;
    return d && typeof d === 'object' ? (d as Data) : null;
  } catch {
    return null;
  }
};

/** One call. A clear no (4xx, but not "too many" or "busy") is `PartnerRefused`; anything else is unknown. */
async function ask(partner: string, fetch: PayFetch, url: string, init: Parameters<PayFetch>[1]): Promise<Data> {
  const res = await fetch(url, init);
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new PartnerRefused(`${partner}: the partner refused the keys`);
    if (res.status >= 400 && res.status < 500 && ![408, 409, 425, 429].includes(res.status)) throw new PartnerRefused(`${partner}: the partner refused the request (${res.status})`);
    throw new Error(`${partner}: the partner answered with an error (${res.status})`);
  }
  const data = (await res.json()) as unknown;
  if (!data || typeof data !== 'object') throw new Error(`${partner}: the partner sent an answer YuhShi could not read`);
  return data as Data;
}

// ---------- Stripe ----------

/** Currencies Stripe counts in whole units, and those it counts in hundredths although they have no smaller unit. */
const STRIPE_WHOLE = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const stripeDigits = (currency: string) => (STRIPE_WHOLE.has(currency) ? 0 : currencyDigits(currency) === 3 ? 3 : 2);
export const toStripe = (m: Money): number => Math.round((m.minor * 10 ** stripeDigits(m.currency)) / 10 ** currencyDigits(m.currency));
export const fromStripe = (amount: number, currency: string): Money => {
  const c = currency.toUpperCase();
  return { minor: Math.round((amount * 10 ** currencyDigits(c)) / 10 ** stripeDigits(c)), currency: c };
};
/** Stripe's exchange rates are a public preview, asked for with this version; without them another partner's are used. */
const STRIPE_RATES_VERSION = '2026-02-25.preview';

export function stripePayments(creds: { secretKey: string; webhookSecret: string }, s: PartnerSetup): PaymentPartner {
  const call = (method: 'GET' | 'POST', path: string, form?: Record<string, string | number>, extra: Record<string, string> = {}) =>
    ask('stripe', s.fetch, `https://api.stripe.com/v1/${path}`, {
      method,
      headers: { authorization: `Bearer ${creds.secretKey}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...extra },
      ...(form ? { body: new URLSearchParams(Object.entries(form).map(([k, v]) => [k, String(v)])).toString() } : {}),
    });
  const session = (ref: string) => call('GET', `checkout/sessions/${encodeURIComponent(idOf('stripe', ref))}?expand[]=payment_intent`);
  const refundWords = (status: unknown): RefundStatus => (status === 'succeeded' ? 'succeeded' : status === 'failed' || status === 'canceled' ? 'failed' : 'pending');
  return {
    name: 'stripe',
    async createIntent(i) {
      const c = i.amount.currency.toLowerCase();
      const d = await call(
        'POST',
        'checkout/sessions',
        {
          mode: 'payment',
          'line_items[0][quantity]': 1,
          'line_items[0][price_data][currency]': c,
          'line_items[0][price_data][unit_amount]': toStripe(i.amount),
          'line_items[0][price_data][product_data][name]': i.description.slice(0, 250),
          success_url: i.returnUrl,
          cancel_url: i.returnUrl,
          client_reference_id: i.idempotencyKey,
          // YuhShi has already set the buyer's own currency, so the page must not change it again.
          'adaptive_pricing[enabled]': 'false',
          ...(i.buyer?.email ? { customer_email: i.buyer.email } : {}),
          ...(i.hold ? { 'payment_intent_data[capture_method]': 'manual' } : {}),
        },
        { 'idempotency-key': i.idempotencyKey },
      );
      if (typeof d.id !== 'string' || typeof d.url !== 'string') throw new Error('stripe: no payment page came back');
      return { ref: `stripe:${d.id}`, amount: i.amount, status: 'requires-action', next: { kind: 'redirect', url: d.url } };
    },
    async getIntent(ref) {
      const d = await session(ref);
      const pi = (d.payment_intent && typeof d.payment_intent === 'object' ? d.payment_intent : null) as Data | null;
      const cur = String(pi?.currency ?? d.currency ?? 'usd');
      const of = (status: PaymentIntent['status'], amount: unknown): PaymentIntent => ({ ref, status, amount: fromStripe(Number(amount ?? 0), cur) });
      if (pi?.status === 'succeeded') return of('succeeded', pi.amount_received);
      if (pi?.status === 'requires_capture') return of('authorised', pi.amount_capturable);
      if (pi?.status === 'processing') return of('processing', pi.amount);
      if (pi?.status === 'canceled' || d.status === 'expired') return of('failed', d.amount_total);
      return of('requires-action', d.amount_total);
    },
    async take(i) {
      const pi = (await session(i.ref)).payment_intent as Data | null;
      if (!pi?.id) return { status: 'failed' };
      // Done already, on an earlier try whose answer was lost.
      if (pi.status === 'succeeded') return { status: 'succeeded' };
      if (pi.status === 'canceled') return { status: i.amount.minor ? 'failed' : 'succeeded' };
      const done = i.amount.minor
        ? await call('POST', `payment_intents/${pi.id}/capture`, { amount_to_capture: toStripe(i.amount) }, { 'idempotency-key': i.idempotencyKey })
        : await call('POST', `payment_intents/${pi.id}/cancel`, {}, { 'idempotency-key': i.idempotencyKey });
      return { status: done.status === 'succeeded' || (!i.amount.minor && done.status === 'canceled') ? 'succeeded' : 'pending' };
    },
    async refund(i) {
      const pi = (await session(i.ref)).payment_intent as Data | null;
      if (!pi?.id) throw new PartnerRefused('stripe: this was never paid');
      const d = await call('POST', 'refunds', { payment_intent: pi.id, amount: toStripe(i.amount) }, { 'idempotency-key': i.idempotencyKey });
      return { ref: `stripe:${d.id}`, status: refundWords(d.status) };
    },
    refundStatus: async (ref) => refundWords((await call('GET', `refunds/${encodeURIComponent(idOf('stripe', ref))}`)).status),
    repeatsRefundsSafely: () => true,
    async notice(raw, headers, now) {
      const parts = (headers['stripe-signature'] ?? '').split(',').map((p) => p.split('=') as [string, string]);
      const t = parts.find(([k]) => k === 't')?.[1];
      if (!t || Math.abs(now.getTime() / 1000 - Number(t)) > 300) return { ok: false };
      const mine = await hmacHex(creds.webhookSecret, `${t}.${raw}`);
      if (!parts.some(([k, v]) => k === 'v1' && !!v && same(v, mine))) return { ok: false };
      const o = parse(raw)?.data?.object as Data | undefined;
      return { ok: true, ref: o?.object === 'checkout.session' && typeof o.id === 'string' ? `stripe:${o.id}` : null };
    },
    async rates(currencies) {
      const form = new URLSearchParams([['to_currency', 'usd'], ['lock_duration', 'none'], ...currencies.map((c) => ['from_currencies[]', c.toLowerCase()])] as [string, string][]);
      const d = await ask('stripe', s.fetch, 'https://api.stripe.com/v1/fx_quotes', { method: 'POST', headers: { authorization: `Bearer ${creds.secretKey}`, 'content-type': 'application/x-www-form-urlencoded', 'stripe-version': STRIPE_RATES_VERSION }, body: form.toString() });
      const out = new Map<string, number>();
      for (const [c, r] of Object.entries((d.rates ?? {}) as Record<string, Data>)) if (Number(r?.exchange_rate) > 0) out.set(c.toUpperCase(), 1 / Number(r.exchange_rate));
      return out;
    },
  };
}

// ---------- Flutterwave ----------

export function flutterwavePayments(creds: { secretKey: string; webhookHash: string }, s: PartnerSetup): PaymentPartner {
  const call = (method: 'GET' | 'POST', path: string, body?: Data) =>
    ask('flutterwave', s.fetch, `https://api.flutterwave.com/v3/${path}`, { method, headers: { authorization: `Bearer ${creds.secretKey}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  /** The transaction for our own reference; null while nobody has paid on the page. */
  const transaction = async (ref: string): Promise<Data | null> => {
    try {
      const d = await call('GET', `transactions/verify_by_reference?tx_ref=${encodeURIComponent(idOf('flutterwave', ref))}`);
      return d.data && typeof d.data === 'object' ? (d.data as Data) : null;
    } catch (err) {
      if (err instanceof PartnerRefused && !err.message.includes('keys')) return null;
      throw err;
    }
  };
  const refundWords = (status: unknown): RefundStatus => (String(status).startsWith('completed') ? 'succeeded' : status === 'failed' ? 'failed' : 'pending');
  return {
    name: 'flutterwave',
    async createIntent(i) {
      if (!i.buyer?.email) throw new PartnerRefused('flutterwave: a buyer’s email is needed');
      const d = await call('POST', 'payments', {
        tx_ref: i.idempotencyKey,
        amount: major(i.amount),
        currency: i.amount.currency,
        redirect_url: i.returnUrl,
        customer: { email: i.buyer.email, name: i.buyer.name },
        customizations: { title: 'YuhShi', description: i.description.slice(0, 200) },
      });
      const url = (d.data as Data | undefined)?.link;
      if (typeof url !== 'string') throw new Error('flutterwave: no payment page came back');
      return { ref: `flutterwave:${i.idempotencyKey}`, amount: i.amount, status: 'requires-action', next: { kind: 'redirect', url } };
    },
    async getIntent(ref) {
      const t = await transaction(ref);
      if (!t) return { ref, status: 'requires-action', amount: { minor: 0, currency: 'USD' } };
      const amount = fromMajor(t.amount, String(t.currency));
      return { ref, amount, status: t.status === 'successful' ? 'succeeded' : t.status === 'failed' ? 'failed' : 'processing' };
    },
    // Flutterwave's page can't hold money, so a payment there is always taken at once.
    take: async () => ({ status: 'failed' }),
    async refund(i) {
      const t = await transaction(i.ref);
      if (!t?.id) throw new PartnerRefused('flutterwave: this was never paid');
      const d = await call('POST', `transactions/${t.id}/refund`, { amount: major(i.amount), comments: i.idempotencyKey });
      const r = d.data as Data | undefined;
      if (!r?.id) throw new Error('flutterwave: the refund came back without a number');
      return { ref: `flutterwave:${r.id}`, status: refundWords(r.status) };
    },
    refundStatus: async (ref) => refundWords(((await call('GET', `refunds/${encodeURIComponent(idOf('flutterwave', ref))}`)).data as Data | undefined)?.status),
    repeatsRefundsSafely: () => false,
    async notice(raw, headers) {
      if (!same(headers['verif-hash'] ?? '', creds.webhookHash)) return { ok: false };
      const ref = (parse(raw)?.data as Data | undefined)?.tx_ref;
      return { ok: true, ref: typeof ref === 'string' ? `flutterwave:${ref}` : null };
    },
    async rates(currencies) {
      const out = new Map<string, number>();
      for (const c of currencies) {
        // What 1,000 US dollars cost in this currency.
        const d = await call('GET', `transfers/rates?amount=1000&destination_currency=USD&source_currency=${c}`).catch((err: unknown) => {
          if (err instanceof PartnerRefused && !err.message.includes('keys')) return null;
          throw err;
        });
        const cost = Number((d?.data as Data | undefined)?.source?.amount);
        if (cost > 0) out.set(c, cost / 1000);
      }
      return out;
    },
  };
}

// ---------- dLocal ----------

export function dlocalPayments(creds: { login: string; transKey: string; secretKey: string }, s: PartnerSetup): PaymentPartner {
  const base = s.environment === 'live' ? 'https://api.dlocal.com' : 'https://sandbox.dlocal.com';
  const sign = async (date: string, body: string) => `V2-HMAC-SHA256, Signature: ${await hmacHex(creds.secretKey, `${creds.login}${date}${body}`)}`;
  const call = async (method: 'GET' | 'POST', path: string, body?: Data) => {
    const date = (s.now?.() ?? new Date()).toISOString();
    const text = body ? JSON.stringify(body) : '';
    return ask('dlocal', s.fetch, `${base}/${path}`, {
      method,
      headers: { 'x-date': date, 'x-login': creds.login, 'x-trans-key': creds.transKey, 'x-version': '2.1', 'user-agent': 'YuhShi/1.0', authorization: await sign(date, text), 'content-type': 'application/json' },
      ...(body ? { body: text } : {}),
    });
  };
  const STATUS: Record<string, PaymentIntent['status']> = { PAID: 'succeeded', PENDING: 'requires-action', VERIFIED: 'requires-action', REJECTED: 'failed', CANCELLED: 'failed', EXPIRED: 'failed' };
  const refundWords = (status: unknown): RefundStatus => (status === 'SUCCESS' ? 'succeeded' : status === 'REJECTED' || status === 'CANCELLED' ? 'failed' : 'pending');
  return {
    name: 'dlocal',
    async createIntent(i) {
      const d = await call('POST', 'payments', {
        amount: major(i.amount),
        currency: i.amount.currency,
        country: i.country,
        payment_method_flow: 'REDIRECT',
        payer: { name: i.buyer?.name ?? '', email: i.buyer?.email ?? '' },
        order_id: i.idempotencyKey,
        description: i.description.slice(0, 100),
        notification_url: s.noticeUrl,
        callback_url: i.returnUrl,
      });
      if (typeof d.id !== 'string' || typeof d.redirect_url !== 'string') throw new Error('dlocal: no payment page came back');
      return { ref: `dlocal:${d.id}`, amount: i.amount, status: 'requires-action', next: { kind: 'redirect', url: d.redirect_url } };
    },
    async getIntent(ref) {
      const d = await call('GET', `payments/${encodeURIComponent(idOf('dlocal', ref))}`);
      return { ref, amount: fromMajor(d.amount, String(d.currency)), status: STATUS[String(d.status)] ?? 'processing' };
    },
    // dLocal's page can't hold money, so a payment there is always taken at once.
    take: async () => ({ status: 'failed' }),
    async refund(i) {
      const d = await call('POST', 'refunds', { payment_id: idOf('dlocal', i.ref), amount: major(i.amount), currency: i.amount.currency, order_refund_id: i.idempotencyKey, notification_url: s.noticeUrl });
      if (typeof d.id !== 'string') throw new Error('dlocal: the refund came back without a number');
      return { ref: `dlocal:${d.id}`, status: refundWords(d.status) };
    },
    refundStatus: async (ref) => refundWords((await call('GET', `refunds/${encodeURIComponent(idOf('dlocal', ref))}`)).status),
    repeatsRefundsSafely: () => false,
    async notice(raw, headers) {
      const date = headers['x-date'];
      if (!date || !same(headers.authorization ?? '', await sign(date, raw))) return { ok: false };
      const d = parse(raw);
      const id = d?.payment_id ?? d?.id;
      return { ok: true, ref: typeof id === 'string' ? `dlocal:${id}` : null };
    },
    async rates(currencies) {
      const out = new Map<string, number>();
      for (const c of currencies) {
        const d = await call('GET', `currency-exchanges?from=USD&to=${c}`).catch((err: unknown) => {
          if (err instanceof PartnerRefused && !err.message.includes('keys')) return null;
          throw err;
        });
        if (Number(d?.rate) > 0) out.set(c, Number(d!.rate));
      }
      return out;
    },
  };
}

// ---------- Razorpay ----------

export function razorpayPayments(creds: { keyId: string; keySecret: string; webhookSecret: string }, s: PartnerSetup): PaymentPartner {
  const auth = `Basic ${btoa(`${creds.keyId}:${creds.keySecret}`)}`;
  const call = (method: 'GET' | 'POST', path: string, body?: Data, extra: Record<string, string> = {}) =>
    ask('razorpay', s.fetch, `https://api.razorpay.com/v1/${path}`, { method, headers: { authorization: auth, ...(body ? { 'content-type': 'application/json' } : {}), ...extra }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const link = (ref: string) => call('GET', `payment_links/${encodeURIComponent(idOf('razorpay', ref))}`);
  const refundWords = (status: unknown): RefundStatus => (status === 'processed' ? 'succeeded' : status === 'failed' ? 'failed' : 'pending');
  return {
    name: 'razorpay',
    async createIntent(i) {
      const d = await call('POST', 'payment_links', {
        amount: i.amount.minor,
        currency: i.amount.currency,
        accept_partial: false,
        reference_id: i.idempotencyKey,
        description: i.description.slice(0, 200),
        customer: { name: i.buyer?.name ?? '', email: i.buyer?.email ?? '' },
        notify: { sms: false, email: false },
        reminder_enable: false,
        callback_url: i.returnUrl,
        callback_method: 'get',
      });
      if (typeof d.id !== 'string' || typeof d.short_url !== 'string') throw new Error('razorpay: no payment page came back');
      return { ref: `razorpay:${d.id}`, amount: i.amount, status: 'requires-action', next: { kind: 'redirect', url: d.short_url } };
    },
    async getIntent(ref) {
      const d = await link(ref);
      const currency = String(d.currency || 'INR');
      if (d.status === 'paid') return { ref, status: 'succeeded', amount: { minor: Number(d.amount_paid), currency } };
      return { ref, status: d.status === 'cancelled' || d.status === 'expired' ? 'failed' : 'requires-action', amount: { minor: Number(d.amount), currency } };
    },
    // A Razorpay payment link can't hold money, so a payment there is always taken at once.
    take: async () => ({ status: 'failed' }),
    async refund(i) {
      const paid = ((await link(i.ref)).payments as Data[] | null)?.find((p) => p.status === 'captured' || p.payment_id);
      if (!paid?.payment_id) throw new PartnerRefused('razorpay: this was never paid');
      const d = await call('POST', `payments/${encodeURIComponent(paid.payment_id)}/refund`, { amount: i.amount.minor }, { 'x-refund-idempotency': i.idempotencyKey.replace(/[^\w-]/g, '-') });
      return { ref: `razorpay:${d.id}`, status: refundWords(d.status) };
    },
    refundStatus: async (ref) => refundWords((await call('GET', `refunds/${encodeURIComponent(idOf('razorpay', ref))}`)).status),
    repeatsRefundsSafely: () => true,
    async notice(raw, headers) {
      if (!same(headers['x-razorpay-signature'] ?? '', await hmacHex(creds.webhookSecret, raw))) return { ok: false };
      const id = (parse(raw)?.payload as Data | undefined)?.payment_link?.entity?.id;
      return { ok: true, ref: typeof id === 'string' ? `razorpay:${id}` : null };
    },
  };
}

/** The partner by its name in the connectors register, or null when it has no payment connection yet. */
export function paymentPartner(id: string, keys: Record<string, string>, s: PartnerSetup): PaymentPartner | null {
  const has = (...k: string[]) => k.every((x) => !!keys[x]);
  if (id === 'stripe' && has('secretKey', 'webhookSecret')) return stripePayments({ secretKey: keys.secretKey!, webhookSecret: keys.webhookSecret! }, s);
  if (id === 'flutterwave' && has('secretKey', 'webhookHash')) return flutterwavePayments({ secretKey: keys.secretKey!, webhookHash: keys.webhookHash! }, s);
  if (id === 'dlocal' && has('login', 'transKey', 'secretKey')) return dlocalPayments({ login: keys.login!, transKey: keys.transKey!, secretKey: keys.secretKey! }, s);
  if (id === 'razorpay' && has('keyId', 'keySecret', 'webhookSecret')) return razorpayPayments({ keyId: keys.keyId!, keySecret: keys.keySecret!, webhookSecret: keys.webhookSecret! }, s);
  return null;
}
