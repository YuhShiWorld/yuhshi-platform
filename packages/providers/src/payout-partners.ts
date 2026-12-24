/**
 * Paying people out (connectors register, role "payouts"; registers/billing.v1.json payouts). Stripe has its own page
 * where someone says who they are and where their money goes; for Flutterwave they give a bank account or a mobile money
 * number, which is handed on to it and never kept by YuhShi. `fetch` is passed in so tests run offline.
 */
import type { Money } from '@yuhshi/contracts';
import { currencyDigits } from '@yuhshi/registers';
import { PartnerRefused } from './payments';
import { ask, idOf, major, type Data, type PartnerSetup } from './payment-partners';

/** A bank or a mobile money service. `branches`: the branch has to be said too. */
export type PayoutPlace = { id: string; name: string; kind: 'bank' | 'mobile'; branches: boolean };
export type PayoutStatus = 'pending' | 'sent' | 'failed';
/**
 * Why it wasn't done: too little at the partner, something wrong in the details, or refused before it began, which can
 * be the partner's settings as easily as the person's details, so a person at YuhShi looks.
 */
export type PayoutResult = { ref: string; status: PayoutStatus; why?: 'funds' | 'details' | 'refused' };

export interface PayoutPartner {
  readonly name: string;
  readonly setUp: 'page' | 'form';
  /** 'page': an account at the partner for this person, the page to finish it on, and how it stands. */
  openAccount(input: { userId: string; country: string; email: string }): Promise<string>;
  accountPage(token: string, returnUrl: string): Promise<string>;
  accountStands(token: string): Promise<{ ready: boolean; identity: boolean }>;
  /** 'form': where money can go in a country, and handing the details on. `owner`: the name on the account, where the partner can say. */
  places(country: string): Promise<PayoutPlace[]>;
  branches(placeId: string, country: string): Promise<Array<{ id: string; name: string }>>;
  owner(input: { place: string; account: string }): Promise<string | null>;
  remember(input: { country: string; place: string; branch?: string; account: string; name: string }): Promise<string>;
  forget(token: string): Promise<void>;
  /** What sending costs; null when the partner doesn't say beforehand. */
  fee(amount: Money): Promise<Money | null>;
  /** Sends it. The same key can never pay twice. */
  send(input: { key: string; token: string; amount: Money; name: string; note: string }): Promise<PayoutResult>;
  payoutStatus(ref: string): Promise<PayoutResult>;
}

/** Flutterwave says it only in words. */
const NO_FUNDS = /insufficient|balance|funds/i;
const NOT_HERE = async (): Promise<never> => {
  throw new PartnerRefused('this partner does that another way');
};

export function stripePayouts(creds: { secretKey: string }, s: PartnerSetup): PayoutPartner {
  const call = (method: 'GET' | 'POST' | 'DELETE', path: string, form?: Record<string, string>, extra: Record<string, string> = {}) =>
    ask('stripe', s.fetch, `https://api.stripe.com/v1/${path}`, {
      method,
      headers: { authorization: `Bearer ${creds.secretKey}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...extra },
      ...(form ? { body: new URLSearchParams(form).toString() } : {}),
    });
  return {
    name: 'stripe',
    setUp: 'page',
    async openAccount({ userId, country, email }) {
      // Someone who only receives money: the "recipient" agreement, which works across borders. In the partner's home
      // country that agreement doesn't exist, and the ordinary one is used.
      const form = { type: 'express', country, email, 'capabilities[transfers][requested]': 'true', 'metadata[yuhshi]': userId };
      const d = await call('POST', 'accounts', { ...form, 'tos_acceptance[service_agreement]': 'recipient' }, { 'idempotency-key': `${userId}:${country}:recipient` }).catch((err: unknown) => {
        if (!(err instanceof PartnerRefused) || err.message.includes('keys')) throw err;
        return call('POST', 'accounts', form, { 'idempotency-key': `${userId}:${country}:full` });
      });
      if (typeof d.id !== 'string') throw new Error('stripe: no account came back');
      return d.id;
    },
    async accountPage(token, returnUrl) {
      const d = await call('POST', 'account_links', { account: token, refresh_url: returnUrl, return_url: returnUrl, type: 'account_onboarding' });
      if (typeof d.url !== 'string') throw new Error('stripe: no page came back');
      return d.url;
    },
    async accountStands(token) {
      const d = await call('GET', `accounts/${encodeURIComponent(token)}`);
      const can = (d.capabilities as Data | undefined)?.transfers === 'active';
      return { ready: d.payouts_enabled === true && can, identity: d.payouts_enabled === true && d.details_submitted === true };
    },
    places: async () => [],
    branches: async () => [],
    owner: async () => null,
    remember: NOT_HERE,
    // The person's own account with Stripe stays theirs; YuhShi only forgets its number.
    forget: async () => undefined,
    fee: async () => null,
    async send(i) {
      // Stripe forgets a repeated request after a day or so, so what was sent under this number is looked for first.
      const before = await call('GET', `transfers?limit=1&transfer_group=${encodeURIComponent(i.key)}`);
      const there = (Array.isArray(before.data) ? (before.data as Data[]) : []).find((t) => t.transfer_group === i.key);
      if (there) return { ref: `stripe:${there.id}`, status: 'sent' };
      let why: PayoutResult['why'] = 'refused';
      const d = await call('POST', 'transfers', { amount: String(i.amount.minor), currency: i.amount.currency.toLowerCase(), destination: i.token, description: i.note, transfer_group: i.key }, { 'idempotency-key': i.key }).catch((err: unknown) => {
        if (!(err instanceof PartnerRefused) || err.message.includes('keys')) throw err;
        if (err.code === 'balance_insufficient') why = 'funds';
        return null;
      });
      return d ? { ref: `stripe:${d.id}`, status: 'sent' } : { ref: '', status: 'failed', why };
    },
    async payoutStatus(ref) {
      const d = await call('GET', `transfers/${encodeURIComponent(idOf('stripe', ref))}`);
      return { ref, status: d.reversed === true ? 'failed' : 'sent' };
    },
  };
}

/** `mobile`: the mobile money services of each country, from Flutterwave's own list (registers/billing.v1.json payouts.mobile). */
export function flutterwavePayouts(creds: { secretKey: string }, s: PartnerSetup & { mobile: Record<string, Record<string, string>> }): PayoutPartner {
  const call = (method: 'GET' | 'POST' | 'DELETE', path: string, body?: Data) =>
    ask('flutterwave', s.fetch, `https://api.flutterwave.com/v3/${path}`, { method, headers: { authorization: `Bearer ${creds.secretKey}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const read = (ref: string, d: Data): PayoutResult => {
    const status = String(d.status).toUpperCase();
    if (status === 'SUCCESSFUL') return { ref, status: 'sent' };
    if (status !== 'FAILED') return { ref, status: 'pending' };
    return { ref, status: 'failed', why: NO_FUNDS.test(String(d.complete_message ?? '')) ? 'funds' : 'details' };
  };
  const byReference = async (key: string): Promise<PayoutResult | null> => {
    const d = await call('GET', `transfers?reference=${encodeURIComponent(key)}`);
    const t = (Array.isArray(d.data) ? (d.data as Data[]) : []).find((x) => x.reference === key);
    return t ? read(`flutterwave:${t.id}`, t) : null;
  };
  return {
    name: 'flutterwave',
    setUp: 'form',
    openAccount: NOT_HERE,
    accountPage: NOT_HERE,
    accountStands: async () => ({ ready: true, identity: false }),
    async places(country) {
      const mobile = Object.entries(s.mobile[country] ?? {}).map(([id, name]) => ({ id, name, kind: 'mobile' as const, branches: false }));
      const seen = new Set(mobile.map((m) => m.id.toLowerCase()));
      const d = await call('GET', `banks/${encodeURIComponent(country)}`);
      const banks = (Array.isArray(d.data) ? (d.data as Data[]) : [])
        .filter((b) => typeof b.code === 'string' && typeof b.name === 'string' && !seen.has(b.code.toLowerCase()))
        // The bank's own number goes along: its branches are asked for with it.
        .map((b) => ({ id: b.has_branches ? `${b.code}|${b.id}` : String(b.code), name: String(b.name), kind: 'bank' as const, branches: b.has_branches === true }));
      return [...mobile, ...banks];
    },
    async branches(placeId) {
      const id = placeId.split('|')[1];
      if (!id) return [];
      const d = await call('GET', `banks/${encodeURIComponent(id)}/branches`);
      return (Array.isArray(d.data) ? (d.data as Data[]) : []).map((b) => ({ id: String(b.branch_code), name: String(b.branch_name) }));
    },
    async owner({ place, account }) {
      const d = await call('POST', 'accounts/resolve', { account_number: account, account_bank: place.split('|')[0] });
      const name = (d.data as Data | undefined)?.account_name;
      return typeof name === 'string' && name ? name : null;
    },
    async remember(i) {
      const d = await call('POST', 'beneficiaries', { account_bank: i.place.split('|')[0], account_number: i.account, beneficiary_name: i.name });
      const id = (d.data as Data | undefined)?.id;
      if (!id) throw new Error('flutterwave: the details came back without a number');
      return JSON.stringify({ id, ...(i.branch ? { branch: i.branch } : {}) });
    },
    async forget(token) {
      await call('DELETE', `beneficiaries/${encodeURIComponent(String((JSON.parse(token) as Data).id))}`).catch((err: unknown) => {
        if (!(err instanceof PartnerRefused) || err.message.includes('keys')) throw err;
      });
    },
    async fee(amount) {
      const d = await call('GET', `transfers/fee?amount=${major(amount)}&currency=${amount.currency}`);
      const f = (Array.isArray(d.data) ? (d.data as Data[]) : [])[0];
      if (!f || !(Number(f.fee) >= 0)) return null;
      const cost = f.fee_type === 'percentage' ? (major(amount) * Number(f.fee)) / 100 : Number(f.fee);
      return { minor: Math.ceil(cost * 10 ** currencyDigits(amount.currency)), currency: String(f.currency ?? amount.currency) };
    },
    async send(i) {
      const t = JSON.parse(i.token) as Data;
      try {
        const d = await call('POST', 'transfers', { beneficiary: t.id, ...(t.branch ? { destination_branch_code: t.branch } : {}), amount: major(i.amount), currency: i.amount.currency, beneficiary_name: i.name, narration: i.note.slice(0, 100), reference: i.key });
        return read(`flutterwave:${(d.data as Data).id}`, d.data as Data);
      } catch (err) {
        if (err instanceof PartnerRefused && err.message.includes('keys')) throw err;
        // Refused, perhaps because this very one is there already, or no answer: only what the partner has under our
        // own number counts. Nothing there after a clear refusal: it was not sent.
        const there = await byReference(i.key);
        if (there) return there;
        if (err instanceof PartnerRefused) return { ref: '', status: 'failed', why: NO_FUNDS.test(err.code ?? '') ? 'funds' : 'refused' };
        throw err;
      }
    },
    payoutStatus: async (ref) => read(ref, (await call('GET', `transfers/${encodeURIComponent(idOf('flutterwave', ref))}`)).data as Data),
  };
}

/** For tests and laptops: nobody is paid. */
export class TestPayoutPartner implements PayoutPartner {
  readonly name = 'test';
  setUp: 'page' | 'form' = 'form';
  ready = true;
  ownerName: string | null = null;
  feeUnits: number | null = 0;
  result: PayoutResult = { ref: '', status: 'sent' };
  noAnswer = false;
  readonly sent = new Map<string, Money>();
  readonly forgotten: string[] = [];
  openAccount = async (i: { userId: string }) => `acct_${i.userId}`;
  accountPage = async (token: string) => `https://payouts.test/${token}`;
  accountStands = async () => ({ ready: this.ready, identity: this.ready });
  places = async (): Promise<PayoutPlace[]> => [{ id: 'MPS', name: 'Mobile money', kind: 'mobile', branches: false }, { id: '044', name: 'Access Bank', kind: 'bank', branches: false }, { id: 'RW1|9', name: 'Bank of Kigali', kind: 'bank', branches: true }];
  branches = async () => [{ id: 'KGL1', name: 'Nyarugenge' }];
  owner = async () => this.ownerName;
  remember = async (i: { place: string }) => `there-${i.place}`;
  forget = async (token: string) => void this.forgotten.push(token);
  fee = async (a: Money): Promise<Money | null> => (this.feeUnits === null ? null : { minor: this.feeUnits, currency: a.currency });
  async send(i: { key: string; amount: Money }): Promise<PayoutResult> {
    if (this.noAnswer) throw new Error('no answer');
    if (this.result.status !== 'failed') this.sent.set(i.key, i.amount);
    return { ...this.result, ref: `test:${i.key}` };
  }
  payoutStatus = async (ref: string) => ({ ...this.result, ref });
}
