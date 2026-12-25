/**
 * The real payment partners (connectors register, L4, L18, G2): Stripe, Flutterwave, dLocal and Razorpay. Each one opens
 * the partner's own page to pay on, says how a payment stands, gives money back and checks its own signed notices. YuhShi
 * never sees a card or bank detail. The API chooses the partner for a country (`apps/api/src/pay-partners.ts`) and keeps
 * the keys in the vault. `fetch` is passed in so tests run offline. Errors are plain words and never hold a key.
 */
import type { Money } from '@yuhshi/contracts';
import { currencyDigits } from '@yuhshi/registers';
import { claimMoney, claimPdf, claimReason, unixDate, type BankClaim, type ClaimState } from './bank-claims';
import { PartnerRefused, type PaymentIntent, type PaymentsProvider, type RefundStatus, type SavedWay } from './payments';

export type PayFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface PaymentPartner extends PaymentsProvider {
  /** Checks a notice's signature and says which payment it is about. Its words are never believed: YuhShi asks again. */
  notice(raw: string, headers: Record<string, string | undefined>, now: Date): Promise<{ ok: false } | { ok: true; ref: string | null; /** The bank's claim it is about, instead of a payment. */ claim?: string }>;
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

export type Data = Record<string, any>;

export const major = (m: Money): number => Number((m.minor / 10 ** currencyDigits(m.currency)).toFixed(currencyDigits(m.currency)));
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
export const idOf = (partner: string, ref: string): string => {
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

const BRANDS: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', verve: 'Verve', discover: 'Discover', diners: 'Diners Club', jcb: 'JCB', unionpay: 'UnionPay' };
const brandOf = (b: unknown): string | null => (typeof b === 'string' && b ? (BRANDS[b.toLowerCase()] ?? b) : null);
const digits4 = (d: unknown): string | null => (/^\d{4}$/.test(String(d ?? '')) ? String(d) : null);
const monthOf = (year: unknown, month: unknown): string | null => {
  const [y, m] = [Number(year), Number(month)];
  return y > 0 && m >= 1 && m <= 12 ? `${y < 100 ? 2000 + y : y}-${String(m).padStart(2, '0')}` : null;
};
/** dLocal's and Razorpay's pages can't keep a way to pay yet: there, people are asked to pay each time. */
const NO_SAVING: Pick<PaymentsProvider, 'canSave' | 'savedFrom' | 'chargeSaved' | 'forgetSaved'> = {
  canSave: async () => false,
  savedFrom: async (): Promise<SavedWay | null> => null,
  chargeSaved: async () => {
    throw new PartnerRefused('this partner can’t charge a kept way to pay');
  },
  forgetSaved: async () => undefined,
};

/** One call. A clear no (4xx, but not "too many" or "busy") is `PartnerRefused`; anything else is unknown. */
export async function ask(partner: string, fetch: PayFetch, url: string, init: Parameters<PayFetch>[1]): Promise<Data> {
  const res = await fetch(url, init);
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new PartnerRefused(`${partner}: the partner refused the keys`);
    if (res.status >= 400 && res.status < 500 && ![408, 409, 425, 429].includes(res.status)) {
      const no = new PartnerRefused(`${partner}: the partner refused the request (${res.status})`);
      const why = (await Promise.resolve().then(() => res.json()).catch(() => null)) as { error?: { code?: unknown }; message?: unknown } | null;
      const code = why?.error?.code ?? why?.message;
      no.code = typeof code === 'string' ? code.slice(0, 200) : null;
      throw no;
    }
    throw new Error(`${partner}: the partner answered with an error (${res.status})`);
  }
  const data = (await res.json()) as unknown;
  if (!data || typeof data !== 'object') throw new Error(`${partner}: the partner sent an answer YuhShi could not read`);
  return data as Data;
}

/** Null when the partner says there is no such thing; keys and faults are still thrown. */
const orNull = async (p: Promise<Data>): Promise<Data | null> =>
  p.catch((err: unknown) => {
    if (err instanceof PartnerRefused && !err.message.includes('keys')) return null;
    throw err;
  });
const rowsOf = (d: unknown): Data[] => (Array.isArray(d) ? (d as Data[]) : []);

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

const STRIPE_CLAIM: Record<string, ClaimState> = { warning_needs_response: 'answer', needs_response: 'answer', warning_under_review: 'waiting', under_review: 'waiting', warning_closed: 'won', won: 'won', lost: 'lost' };

export function stripePayments(creds: { secretKey: string; webhookSecret: string }, s: PartnerSetup): PaymentPartner {
  const call = (method: 'GET' | 'POST', path: string, form?: Record<string, string | number>, extra: Record<string, string> = {}) =>
    ask('stripe', s.fetch, `https://api.stripe.com/v1/${path}`, {
      method,
      headers: { authorization: `Bearer ${creds.secretKey}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...extra },
      ...(form ? { body: new URLSearchParams(Object.entries(form).map(([k, v]) => [k, String(v)])).toString() } : {}),
    });
  /** A page's payment, or a kept way's, which has no page. */
  const session = async (ref: string): Promise<Data> => {
    const id = encodeURIComponent(idOf('stripe', ref));
    if (!id.startsWith('pi_')) return call('GET', `checkout/sessions/${id}?expand[]=payment_intent`);
    const pi = await call('GET', `payment_intents/${id}`);
    return { payment_intent: pi, currency: pi.currency, amount_total: pi.amount };
  };
  const refundWords = (status: unknown): RefundStatus => (status === 'succeeded' ? 'succeeded' : status === 'failed' || status === 'canceled' ? 'failed' : 'pending');
  /** Stripe names the payment inside its page; YuhShi knows the page. A kept way's payment has no page. */
  const claimOf = async (d: Data): Promise<BankClaim> => {
    const pi = typeof d.payment_intent === 'string' ? d.payment_intent : ((d.payment_intent as Data | null)?.id as string | undefined);
    const page = pi ? rowsOf((await call('GET', `checkout/sessions?payment_intent=${encodeURIComponent(pi)}&limit=1`)).data)[0]?.id : null;
    const status = String(d.status);
    return {
      ref: `stripe:${d.id}`,
      paymentRef: page ? `stripe:${page}` : pi ? `stripe:${pi}` : null,
      amount: Number(d.amount) > 0 && typeof d.currency === 'string' ? fromStripe(Number(d.amount), d.currency) : null,
      state: STRIPE_CLAIM[status] ?? 'look',
      reason: claimReason(d.reason),
      asking: status.startsWith('warning'),
      answerBy: unixDate((d.evidence_details as Data | undefined)?.due_by),
    };
  };
  const claimPath = (ref: string) => `disputes/${encodeURIComponent(idOf('stripe', ref))}`;
  return {
    name: 'stripe',
    claims: {
      async get(ref) {
        const d = await orNull(call('GET', claimPath(ref)));
        return d?.id ? claimOf(d) : null;
      },
      async since(from) {
        const d = await call('GET', `disputes?limit=100&created[gte]=${Math.floor(from.getTime() / 1000)}`);
        const out: BankClaim[] = [];
        for (const x of rowsOf(d.data)) out.push(await claimOf(x));
        return out;
      },
      answer: async (a) => void (await call('POST', claimPath(a.ref), { 'evidence[product_description]': a.what.slice(0, 5000), 'evidence[uncategorized_text]': a.lines.join('\n').slice(0, 20_000), submit: 'true' }, { 'idempotency-key': a.key })),
      accept: async (ref) => (await call('POST', `${claimPath(ref)}/close`, {}), true),
    },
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
          // Kept with the partner for later, because the person asked for it.
          ...(i.save ? { customer_creation: 'always', 'payment_intent_data[setup_future_usage]': 'off_session' } : {}),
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
    canSave: async () => true,
    async savedFrom(ref) {
      const pi = (await session(ref)).payment_intent as Data | null;
      if (typeof pi?.customer !== 'string' || typeof pi.payment_method !== 'string') return null;
      const m = await call('GET', `payment_methods/${encodeURIComponent(pi.payment_method)}`);
      // Paid another way than by card: only kept when the partner attached it to this buyer.
      if (m.customer !== pi.customer) return null;
      const c = m.card as Data | undefined;
      return { token: `${pi.customer}|${pi.payment_method}`, brand: brandOf(c?.brand), last4: digits4(c?.last4), expires: monthOf(c?.exp_year, c?.exp_month) };
    },
    async chargeSaved(i) {
      const [customer, method] = i.token.split('|');
      let d: Data;
      try {
        d = await call('POST', 'payment_intents', { amount: toStripe(i.amount), currency: i.amount.currency.toLowerCase(), customer: customer!, payment_method: method!, off_session: 'true', confirm: 'true', description: i.description.slice(0, 250), ...(i.hold ? { capture_method: 'manual' } : {}) }, { 'idempotency-key': i.idempotencyKey });
      } catch (err) {
        // 402: declined, or the bank wants its owner to confirm. The other refusals are certain too: nothing was charged.
        if (err instanceof PartnerRefused && !err.message.includes('keys')) return { ref: '', amount: i.amount, status: 'failed' };
        throw err;
      }
      const status = d.status === 'succeeded' ? 'succeeded' : d.status === 'requires_capture' ? 'authorised' : d.status === 'processing' ? 'processing' : 'failed';
      return { ref: `stripe:${d.id}`, amount: i.amount, status };
    },
    async forgetSaved(_partner, token) {
      await call('POST', `payment_methods/${encodeURIComponent(token.split('|')[1]!)}/detach`, {}).catch((err: unknown) => {
        // Gone at the partner already.
        if (!(err instanceof PartnerRefused) || err.message.includes('keys')) throw err;
      });
    },
    async notice(raw, headers, now) {
      const parts = (headers['stripe-signature'] ?? '').split(',').map((p) => p.split('=') as [string, string]);
      const t = parts.find(([k]) => k === 't')?.[1];
      if (!t || Math.abs(now.getTime() / 1000 - Number(t)) > 300) return { ok: false };
      const mine = await hmacHex(creds.webhookSecret, `${t}.${raw}`);
      if (!parts.some(([k, v]) => k === 'v1' && !!v && same(v, mine))) return { ok: false };
      const o = parse(raw)?.data?.object as Data | undefined;
      if (o?.object === 'dispute' && typeof o.id === 'string') return { ok: true, ref: null, claim: `stripe:${o.id}` };
      return { ok: true, ref: (o?.object === 'checkout.session' || o?.object === 'payment_intent') && typeof o.id === 'string' ? `stripe:${o.id}` : null };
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
  const CLAIM: Record<string, ClaimState> = { initiated: 'answer', pending: 'answer', accepted: 'lost', declined: 'waiting', won: 'won', reversed: 'won', lost: 'lost' };
  /** Flutterwave names the amount, not the currency: it is the payment's own. */
  const claimOf = (d: Data): BankClaim => {
    const due = d.due_date ? new Date(String(d.due_date)) : null;
    return { ref: `flutterwave:${d.id}`, paymentRef: typeof d.tx_ref === 'string' && d.tx_ref ? `flutterwave:${d.tx_ref}` : null, amount: claimMoney(d.amount, d.currency), state: CLAIM[String(d.status).toLowerCase()] ?? 'look', reason: claimReason(d.comment), asking: false, answerBy: due && !Number.isNaN(due.getTime()) ? due : null };
  };
  const claimList = async (page: number) => rowsOf((await call('GET', `chargebacks?page=${page}`)).data);
  const claimPut = (ref: string, action: 'accept' | 'decline', comment: string) =>
    ask('flutterwave', s.fetch, `https://api.flutterwave.com/v3/chargebacks/${encodeURIComponent(idOf('flutterwave', ref))}`, { method: 'PUT', headers: { authorization: `Bearer ${creds.secretKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ action, comment }) });
  return {
    name: 'flutterwave',
    claims: {
      // Flutterwave shows them only as a list, newest first.
      async get(ref) {
        for (let page = 1; page <= 5; page += 1) {
          const rows = await claimList(page);
          const d = rows.find((x) => String(x.id) === idOf('flutterwave', ref));
          if (d) return claimOf(d);
          if (!rows.length) return null;
        }
        return null;
      },
      since: async (from) => (await claimList(1)).filter((d) => !d.created_at || new Date(String(d.created_at)) >= from).map(claimOf),
      answer: async (a) => void (await claimPut(a.ref, 'decline', a.lines.join(' ').slice(0, 2000))),
      accept: async (ref) => (await claimPut(ref, 'accept', 'The buyer keeps the money.'), true),
    },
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
    canSave: async () => true,
    async savedFrom(ref) {
      const c = (await transaction(ref))?.card as Data | undefined;
      const [month, year] = String(c?.expiry ?? '').split('/');
      return typeof c?.token === 'string' && c.token ? { token: c.token, brand: brandOf(c.type), last4: digits4(c.last_4digits), expires: monthOf(year, month) } : null;
    },
    async chargeSaved(i) {
      const ref = `flutterwave:${i.idempotencyKey}`;
      // Flutterwave has no key against charging twice, so our own reference is looked for first, and a charge without an
      // answer is followed, never sent again.
      const before = await transaction(ref);
      if (before) return this.getIntent(ref);
      try {
        const d = await call('POST', 'tokenized-charges', { token: i.token, currency: i.amount.currency, country: i.country, amount: major(i.amount), email: i.buyer.email, tx_ref: i.idempotencyKey, narration: i.description.slice(0, 100) });
        const s = (d.data as Data | undefined)?.status;
        return { ref, amount: i.amount, status: s === 'successful' ? 'succeeded' : s === 'failed' ? 'failed' : 'processing' };
      } catch (err) {
        if (err instanceof PartnerRefused) {
          if (err.message.includes('keys')) throw err;
          return { ref, amount: i.amount, status: 'failed' };
        }
        return { ref, amount: i.amount, status: 'processing' };
      }
    },
    // Flutterwave has no way to delete one: YuhShi deletes its only copy of the key.
    forgetSaved: async () => undefined,
    async notice(raw, headers) {
      if (!same(headers['verif-hash'] ?? '', creds.webhookHash)) return { ok: false };
      const said = parse(raw);
      const about = said?.data as Data | undefined;
      if (String(said?.event ?? said?.type ?? '').startsWith('chargeback') && about?.id) return { ok: true, ref: null, claim: `flutterwave:${about.id}` };
      const ref = about?.tx_ref;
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
  const CLAIM: Record<string, ClaimState> = { PENDING: 'answer', INQUIRY: 'answer', DISPUTE_RECEIVED: 'waiting', IN_DISPUTE: 'waiting', COMPLETED: 'lost', DISPUTE_LOST: 'lost', REVERSAL: 'won' };
  return {
    ...NO_SAVING,
    name: 'dlocal',
    claims: {
      async get(ref) {
        const d = await orNull(call('GET', `chargebacks/${encodeURIComponent(idOf('dlocal', ref))}`));
        if (!d?.id) return null;
        return { ref: `dlocal:${d.id}`, paymentRef: typeof d.payment_id === 'string' ? `dlocal:${d.payment_id}` : null, amount: claimMoney(d.amount, d.currency), state: CLAIM[String(d.status)] ?? 'look', reason: claimReason(d.reason_description, d.reason_code), asking: d.status === 'INQUIRY', answerBy: null };
      },
      // dLocal has no list of them: its notices, sent again until they are thanked, are the only word.
      since: async () => [],
      answer: async (a) => void (await call('POST', `chargebacks/dispute/${encodeURIComponent(idOf('dlocal', a.ref))}`, { filename: 'yuhshi-answer.pdf', content: btoa(claimPdf('YuhShi: about this payment', a.lines)) })),
      // Not answering is how dLocal is told: after its last day the buyer keeps the money.
      accept: async () => false,
    },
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
      // A bank's claim and a refund both name their payment; only a claim has these.
      if (typeof d?.id === 'string' && d.payment_id && ('chargeback_date' in d || 'chargeback_stage' in d || /^CHAR/i.test(d.id) || (typeof d.status === 'string' && !['PENDING', 'COMPLETED'].includes(d.status) && d.status in CLAIM))) return { ok: true, ref: null, claim: `dlocal:${d.id}` };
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
  const CLAIM: Record<string, ClaimState> = { open: 'answer', under_review: 'waiting', won: 'won', lost: 'lost' };
  const claimPath = (ref: string) => `disputes/${encodeURIComponent(idOf('razorpay', ref))}`;
  const claimOf = async (d: Data): Promise<BankClaim> => {
    // Razorpay names the payment; YuhShi knows the link it was paid through.
    const paid = typeof d.payment_id === 'string' ? rowsOf((await call('GET', `payment_links?payment_id=${encodeURIComponent(d.payment_id)}`)).payment_links)[0]?.id : null;
    const why = d.reason as Data | undefined;
    return { ref: `razorpay:${d.id}`, paymentRef: paid ? `razorpay:${paid}` : null, amount: claimMoney(d.amount, d.currency, true), state: CLAIM[String(d.status)] ?? 'look', reason: claimReason(d.reason_code, d.reason_description, why?.code, why?.description, why?.category), asking: d.phase === 'retrieval', answerBy: unixDate(d.respond_by) };
  };
  return {
    ...NO_SAVING,
    name: 'razorpay',
    claims: {
      async get(ref) {
        const d = await orNull(call('GET', claimPath(ref)));
        return d?.id ? claimOf(d) : null;
      },
      async since(from) {
        const out: BankClaim[] = [];
        for (const x of rowsOf((await call('GET', `disputes?count=100&from=${Math.floor(from.getTime() / 1000)}`)).items)) out.push(await claimOf(x));
        return out;
      },
      async answer(a) {
        // Razorpay takes an answer only with a document, so the facts go as one and in words.
        const edge = `yuhshi${a.key.replace(/\W/g, '')}`;
        const doc = await ask('razorpay', s.fetch, 'https://api.razorpay.com/v1/documents', {
          method: 'POST',
          headers: { authorization: auth, 'content-type': `multipart/form-data; boundary=${edge}` },
          body: `--${edge}\r\ncontent-disposition: form-data; name="purpose"\r\n\r\ndispute_evidence\r\n--${edge}\r\ncontent-disposition: form-data; name="file"; filename="yuhshi-answer.pdf"\r\ncontent-type: application/pdf\r\n\r\n${claimPdf('YuhShi: about this payment', a.lines)}\r\n--${edge}--\r\n`,
        });
        if (typeof doc.id !== 'string') throw new Error('razorpay: the document came back without a number');
        await ask('razorpay', s.fetch, `https://api.razorpay.com/v1/${claimPath(a.ref)}/contest`, { method: 'PATCH', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify({ summary: a.lines.join(' ').slice(0, 1000), explanation_letter: [doc.id], action: 'submit' }) });
      },
      // No words may be sent with it: Razorpay refuses any body.
      accept: async (ref) => (await call('POST', `${claimPath(ref)}/accept`), true),
    },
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
      const about = parse(raw)?.payload as Data | undefined;
      const claim = about?.dispute?.entity?.id;
      if (typeof claim === 'string') return { ok: true, ref: null, claim: `razorpay:${claim}` };
      const id = about?.payment_link?.entity?.id;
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
