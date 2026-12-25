/** Paying through the real partners, offline: which one, in which money, their notices, and giving money back (registers/billing.v1.json rates, refunds). */
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, PartnerRefused, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, vaultName, type PaymentsProvider } from '@yuhshi/providers';
import { entitlements, onPrice } from '../src/entitlements';
import { sweepOrders } from '../src/modules/billing';
import { partnerPayments } from '../src/pay-partners';
import { inLocal, localMoney, refreshRates } from '../src/rates';
import { takeBack } from '../src/refunds';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let test: TestPaymentsProvider;
let vault: MemoryVault;
let clock: Date;
type Call = { method: string; url: string; headers: Record<string, string>; body: string };
let calls: Call[];
let answer: (c: Call) => { status?: number; json?: unknown };
const fetch = async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
  const c = { method: init?.method ?? 'GET', url, headers: init?.headers ?? {}, body: init?.body ?? '' };
  calls.push(c);
  const a = answer(c);
  const status = a.status ?? 200;
  return { ok: status < 300, status, json: async () => a.json ?? {} } as unknown as Response;
};
let seller = '';
onPrice('course', async (_ctx, id) => ({ title: `Course ${id}`, amountMinor: id === 'tiny' ? 3 : 1999, sellerId: seller, sellerShare: 0.9, taxMinor: 100 }));

let payments: PaymentsProvider;
const ctx = () => ({ db, vault, fetch, siteOrigin: 'https://yuhshi.com', now: () => clock, providers: { payments }, environment: 'test' }) as unknown as AppContext;
async function start(p: PaymentsProvider) {
  payments = p;
  await app?.close();
  app = await buildServer({ db, vault, fetch: fetch as never, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
}
beforeEach(async () => {
  clock = new Date('2026-12-23T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  vault = new MemoryVault();
  mail = new TestEmailProvider();
  test = new TestPaymentsProvider();
  calls = [];
  answer = () => ({ status: 500 });
  await start(test);
  seller = (await member('seller@example.com')).userId;
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { userId: string; h: { authorization: string } };
async function member(email: string, country = 'US'): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3 WHERE id = $1', [r.userId, country, clock.toISOString()]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
async function staff(email: string): Promise<Who> {
  const w = await member(email);
  await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, $3)', [w.userId, ['connections'], clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [w.userId]);
  return w;
}
const rate = (currency: string, r: number, at = clock) => db.query('INSERT INTO fx_rates (currency, rate, source, at) VALUES ($1, $2, $3, $4) ON CONFLICT (currency) DO UPDATE SET rate = $2, at = $4', [currency, r, 'flutterwave', at.toISOString()]);
async function connect(id: string, countries: string[], fields: Record<string, string>) {
  for (const [f, v] of Object.entries(fields)) await vault.put(vaultName(id, 'test', f), v);
  await db.query('INSERT INTO connections (connector_id, environment, fields_set, countries, last_test_ok, last_test_at, updated_by, updated_at) VALUES ($1, $2, $3, $4, true, $5, $6, $5)', [id, 'test', Object.keys(fields), countries, clock.toISOString(), 'usr_staff']);
}
const get = async (u: Who, url: string) => (await app.inject({ url, headers: u.h })).json();
let n = 0;
async function order(u: Who, body: object) {
  return app.inject({ method: 'POST', url: '/v1/pay/orders', headers: u.h, payload: { key: `try-key-${++n}`, ...body } });
}
/** The checkout, as the app does it: look at the price, then pay exactly that. */
async function begin(u: Who, id = 'c1') {
  const p = await get(u, `/v1/pay/price?kind=course&id=${id}`);
  return (await order(u, { kind: 'course', id, seenMinor: p.amountMinor, seenCurrency: p.currency })).json();
}
async function bought(u: Who, id = 'c1') {
  const o = await begin(u, id);
  test.succeed(o.partnerRef ?? (await ref(o.orderId)));
  return get(u, `/v1/pay/orders/${o.orderId}`);
}
const row = async (id: string) => (await db.query<Record<string, never> & { status: string; partner_ref: string; amount_minor: number; charge_minor: number; charge_currency: string; back_ref: string | null }>('SELECT * FROM pay_orders WHERE id = $1', [id]))[0]!;
const ref = async (id: string) => (await row(id)).partner_ref;
const accounts = async () => Object.fromEntries((await db.query<{ account: string; n: string }>('SELECT account, sum(amount_minor) AS n FROM pay_ledger GROUP BY account HAVING sum(amount_minor) <> 0')).map((r) => [r.account.replace(seller, 'S'), Number(r.n)]));
const minutes = (m: number) => { clock = new Date(clock.getTime() + m * 60_000); };

describe('the buyer’s own money', () => {
  it('whole numbers where small change means nothing, and never rounded to free', () => {
    expect(inLocal(1999, { currency: 'NGN', rate: 1520.4 })).toBe(3039300);
    expect(inLocal(1999, { currency: 'EUR', rate: 0.86 })).toBe(1719);
    expect(inLocal(1999, { currency: 'RWF', rate: 1452.7 })).toBe(29039);
    expect(inLocal(999, { currency: 'KWD', rate: 0.3071 })).toBe(3068);
    expect(inLocal(1, { currency: 'JPY', rate: 15 })).toBe(1);
    expect(inLocal(0, { currency: 'NGN', rate: 1520.4 })).toBe(0);
    expect(inLocal(1999, { currency: 'USD', rate: 1 })).toBe(1999);
  });
  it('is shown, charged and given back in it, while the ledger stays in dollars', async () => {
    await rate('NGN', 1520.4);
    const u = await member('ama@example.com', 'NG');
    expect(await get(u, '/v1/pay/rate')).toMatchObject({ currency: 'NGN', rate: 1520.4 });
    expect(await get(u, '/v1/pay/price?kind=course&id=c1')).toMatchObject({ amountMinor: 3039300, currency: 'NGN', usdMinor: 1999 });
    const o = await bought(u);
    expect(o).toMatchObject({ status: 'paid', amountMinor: 3039300, currency: 'NGN' });
    expect(await row(o.orderId)).toMatchObject({ amount_minor: 1999, currency: 'USD', charge_currency: 'NGN' });
    expect(await accounts()).toEqual({ 'provider:holding': 1999, 'user:S:held': -1799, 'yuhshi:fees': -200 });
    const receipt = (await get(u, '/v1/me/receipts')).receipts[0];
    expect(receipt).toMatchObject({ currency: 'NGN', amountMinor: 3039300 });
    expect(receipt.items[0].taxMinor).toBe(Math.round((100 * 3039300) / 1999));
    expect(await takeBack(ctx(), o.orderId, { message: 'Cancelled.', why: 'undone' })).toBe('back');
    expect(test.refunded(await ref(o.orderId))).toBe(3039300);
    expect(await accounts()).toEqual({});
  });
  it('the plan’s old price less what is left is exactly what is paid', async () => {
    await rate('EUR', 0.8637);
    const u = await member('lena@example.com', 'DE');
    const p = await get(u, '/v1/pay/price?kind=plan&id=plus:monthly');
    const o = (await order(u, { kind: 'plan', id: 'plus:monthly', seenMinor: p.amountMinor, seenCurrency: 'EUR' })).json();
    test.succeed(await ref(o.orderId));
    await get(u, `/v1/pay/orders/${o.orderId}`);
    const up = await get(u, '/v1/pay/price?kind=plan&id=pro:monthly');
    expect(up.fullMinor - up.creditMinor).toBe(up.amountMinor);
    const plans = await get(u, '/v1/pay/plans');
    expect(plans.currency).toBe('EUR');
    expect(plans.items.find((i: { id: string }) => i.id === 'pro:monthly')).toMatchObject({ amountMinor: up.amountMinor, fullMinor: up.fullMinor });
  });
  it('the price pages on yuhshi.com get a country’s money without signing in, and dollars where the rate is too old', async () => {
    const at = (c: string) => app.inject({ url: `/v1/public/money/${c}` });
    await rate('NGN', 1520.4);
    expect((await at('ng')).json()).toEqual({ ok: true, currency: 'NGN', rate: 1520.4 });
    expect((await at('US')).json()).toMatchObject({ currency: 'USD', rate: 1 });
    await rate('NGN', 1520.4, new Date(clock.getTime() - 30 * 86_400_000));
    expect((await at('NG')).json()).toMatchObject({ currency: 'USD', rate: 1 });
    expect((await at('ZZ')).statusCode).toBe(404);
  });
  it('what was seen must be the same amount in the same money', async () => {
    const u = await member('ama@example.com', 'NG');
    // No rate yet: dollars. Then one arrives between looking and paying.
    expect(await get(u, '/v1/pay/price?kind=course&id=c1')).toMatchObject({ amountMinor: 1999, currency: 'USD' });
    await rate('NGN', 1520.4);
    for (const seen of [{ seenMinor: 1999, seenCurrency: 'USD' }, { seenMinor: 1999 }, { seenMinor: 3039300 }, { seenMinor: 3039300, seenCurrency: 'USD' }]) {
      const r = await order(u, { kind: 'course', id: 'c1', ...seen });
      expect([r.statusCode, r.json().field]).toEqual([409, 'price']);
    }
    expect((await order(u, { kind: 'course', id: 'c1', seenMinor: 3039300, seenCurrency: 'NGN' })).statusCode).toBe(200);
  });
  it('several things add up in it, and a new rate is never shown as a new price', async () => {
    await rate('NGN', 1520.4);
    const u = await member('ama@example.com', 'NG');
    const add = (id: string) => app.inject({ method: 'POST', url: '/v1/me/cart/changes', headers: u.h, payload: { changes: [{ kind: 'course', id, qty: 1, state: 'in', at: clock.toISOString() }] } });
    await add('c1');
    await add('c2');
    let cart = await get(u, '/v1/me/cart?opened=1');
    expect(cart).toMatchObject({ currency: 'NGN', totalMinor: 6078600, usdMinor: 3998, smallestMinor: 76000 });
    await rate('NGN', 1600);
    cart = await get(u, '/v1/me/cart');
    expect(cart.items.some((i: object) => 'wasMinor' in i)).toBe(false);
    const items = cart.items.map((i: { kind: string; id: string }) => ({ kind: i.kind, id: i.id, qty: 1 }));
    const o = (await order(u, { items, seenMinor: cart.totalMinor, seenCurrency: 'NGN' })).json();
    const paid = (await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_bundles WHERE id = $1', [o.orderId]))[0]!.partner_ref;
    test.succeed(paid);
    const done = await get(u, `/v1/pay/orders/${o.orderId}`);
    expect(done).toMatchObject({ status: 'paid', amountMinor: cart.totalMinor, currency: 'NGN' });
    expect(done.items.reduce((s: number, i: { amountMinor: number }) => s + i.amountMinor, 0)).toBe(cart.totalMinor);
    // One of them goes back on its own, for exactly its line.
    expect(await takeBack(ctx(), done.items[0].orderId, { message: 'Cancelled.', why: 'undone' })).toBe('back');
    expect(test.refunded(paid)).toBe(done.items[0].amountMinor);
  });
  it('too small says the least a partner takes in it', async () => {
    await rate('NGN', 1520.4);
    const u = await member('ama@example.com', 'NG');
    expect(await get(u, '/v1/pay/price?kind=course&id=tiny')).toMatchObject({ small: true, smallestMinor: 76000 });
  });
});

describe('exchange rates', () => {
  const asks = () => calls.filter((c) => c.url.includes('rates') || c.url.includes('fx_quotes') || c.url.includes('exchanges')).map((c) => new URL(c.url).host);
  it('come from the country’s own partner, and the next fills what it doesn’t know', async () => {
    await connect('flutterwave', ['NG', 'GH'], { secretKey: 'a', webhookHash: 'b' });
    await connect('stripe', ['NG', 'GH', 'DE', 'US'], { secretKey: 'a', webhookSecret: 'b' });
    answer = (c) => (c.url.includes('source_currency=NGN') ? { json: { data: { source: { amount: 1520400 } } } } : c.url.includes('fx_quotes') ? { json: { rates: { eur: { exchange_rate: 1.25 }, ghs: { exchange_rate: 0.08 } } } } : { status: 400 });
    expect(await refreshRates(ctx())).toEqual({ kept: 3, doubted: [], failed: [] });
    expect(await db.query('SELECT currency, source FROM fx_rates ORDER BY currency')).toEqual([{ currency: 'EUR', source: 'stripe' }, { currency: 'GHS', source: 'stripe' }, { currency: 'NGN', source: 'flutterwave' }]);
    expect(await localMoney(db, clock, 'NG')).toEqual({ currency: 'NGN', rate: 1520.4 });
    // Not asked again until half a day later.
    calls = [];
    minutes(60);
    await refreshRates(ctx());
    expect(asks()).toEqual([]);
    minutes(11 * 60);
    await refreshRates(ctx());
    expect(asks().length).toBeGreaterThan(0);
  });
  it('too old: dollars. A jump is doubted until the last one is too old', async () => {
    await connect('flutterwave', ['NG'], { secretKey: 'a', webhookHash: 'b' });
    await rate('NGN', 1500);
    minutes(13 * 60);
    answer = () => ({ json: { data: { source: { amount: 15000000 } } } });
    expect(await refreshRates(ctx())).toMatchObject({ kept: 0, doubted: ['NGN'] });
    expect((await localMoney(db, clock, 'NG')).rate).toBe(1500);
    minutes(12 * 60);
    expect((await localMoney(db, clock, 'NG')).currency).toBe('USD');
    expect(await refreshRates(ctx())).toMatchObject({ kept: 1 });
    expect((await localMoney(db, clock, 'NG')).rate).toBe(15000);
  });
  it('a partner that is down changes nothing', async () => {
    await connect('flutterwave', ['NG'], { secretKey: 'a', webhookHash: 'b' });
    expect(await refreshRates(ctx())).toEqual({ kept: 0, doubted: [], failed: ['flutterwave'] });
  });
});

describe('the partner of the country', () => {
  let sessions = 0;
  const link = (c: Call) => (c.url.includes('flutterwave') ? { json: { data: { link: 'https://checkout.flutterwave.com/x' } } } : { json: { id: `cs_${++sessions}`, url: 'https://checkout.stripe.com/x' } });
  beforeEach(async () => {
    await connect('flutterwave', ['NG'], { secretKey: 'fk', webhookHash: 'fh' });
    await connect('stripe', ['NG', 'US'], { secretKey: 'sk', webhookSecret: 'wh' });
    await start(partnerPayments({ db, vault, environment: 'test', fetch, siteOrigin: 'https://yuhshi.com' }));
  });
  it('local ways to pay first, then cards; the next one when it can’t', async () => {
    const [ng, us] = [await member('ama@example.com', 'NG'), await member('zoe@example.com', 'US')];
    answer = link;
    expect((await begin(ng)).next).toContain('flutterwave');
    expect((await begin(us)).next).toContain('stripe');
    answer = (c) => (c.url.includes('flutterwave') ? { status: 500 } : link(c));
    const o = await begin(ng, 'c2');
    expect(o.next).toContain('stripe');
    expect(await ref(o.orderId)).toBe(`stripe:cs_${sessions}`);
    answer = () => ({ status: 500 });
    const r = await order(ng, { kind: 'course', id: 'c3', seenMinor: 1999, seenCurrency: 'USD' });
    expect([r.statusCode, r.json().code]).toEqual([503, 'unavailable']);
  });
  it('a signed notice makes YuhShi ask the partner; the notice alone never pays for anything', async () => {
    const u = await member('ama@example.com', 'NG');
    answer = link;
    const o = await begin(u);
    const raw = JSON.stringify({ event: 'charge.completed', data: { tx_ref: o.orderId, status: 'successful', amount: 19.99 } });
    const send = (hash: string) => app.inject({ method: 'POST', url: '/webhooks/flutterwave', headers: { 'content-type': 'application/json', 'verif-hash': hash }, payload: raw });
    answer = () => ({ status: 400 });
    expect((await send('wrong')).statusCode).toBe(403);
    expect((await send('fh')).statusCode).toBe(200);
    expect((await row(o.orderId)).status).toBe('waiting');
    answer = () => ({ status: 500 });
    // The partner sends it again when YuhShi couldn't finish.
    expect((await send('fh')).statusCode).toBe(503);
    answer = () => ({ json: { data: { id: 7, amount: 19.99, currency: 'USD', status: 'successful' } } });
    expect((await send('fh')).statusCode).toBe(200);
    expect((await send('fh')).statusCode).toBe(200);
    expect((await row(o.orderId)).status).toBe('paid');
    expect(await entitlements(ctx()).owns(u.userId, 'course', 'c1')).toBe(true);
    expect((await app.inject({ method: 'POST', url: '/webhooks/razorpay', headers: { 'content-type': 'application/json' }, payload: '{}' })).statusCode).toBe(404);
  });
  it('Stripe’s notice is checked over its exact words', async () => {
    const raw = '{ "data": {"object":{"object":"checkout.session","id":"cs_none"}} }';
    const t = Math.floor(clock.getTime() / 1000);
    const sig = `t=${t},v1=${createHmac('sha256', 'wh').update(`${t}.${raw}`).digest('hex')}`;
    const send = (payload: string) => app.inject({ method: 'POST', url: '/webhooks/stripe', headers: { 'content-type': 'application/json; charset=utf-8', 'stripe-signature': sig }, payload });
    expect((await send(raw)).statusCode).toBe(200);
    expect((await send(raw.replace(/ /g, ''))).statusCode).toBe(403);
  });
  it('a wrong amount gives nothing', async () => {
    const u = await member('ama@example.com', 'NG');
    answer = link;
    const o = await begin(u);
    answer = () => ({ json: { data: { id: 7, amount: 0.02, currency: 'USD', status: 'successful' } } });
    expect((await get(u, `/v1/pay/orders/${o.orderId}`)).status).toBe('needs-attention');
    expect(await entitlements(ctx()).owns(u.userId, 'course', 'c1')).toBe(false);
  });
});

describe('giving money back', () => {
  const because = { message: 'The host cancelled this.', why: 'undone' as const };
  it('undoes the seller’s part, also once it was ready, and never what was paid out', async () => {
    const u = await member('ama@example.com');
    const a = await bought(u, 'c1');
    await entitlements(ctx()).creditSeller({ userId: seller, kind: 'course', id: a.orderId, amount: 1799, currency: 'USD' });
    expect(await takeBack(ctx(), a.orderId, because)).toBe('back');
    expect(await takeBack(ctx(), a.orderId, because)).toBe('back');
    expect(await accounts()).toEqual({});
    expect(await entitlements(ctx()).owns(u.userId, 'course', 'c1')).toBe(false);
    await expect(entitlements(ctx()).creditSeller({ userId: seller, kind: 'course', id: a.orderId, amount: 1799, currency: 'USD' })).rejects.toThrow('not paid');
    const b = await bought(u, 'c2');
    await entitlements(ctx()).creditSeller({ userId: seller, kind: 'course', id: b.orderId, amount: 1799, currency: 'USD' });
    await db.query("UPDATE pay_seller_credits SET status = 'paid' WHERE order_id = $1", [b.orderId]);
    expect(await takeBack(ctx(), b.orderId, because)).toBe('paidOut');
    expect((await row(b.orderId)).status).toBe('paid');
  });
  it('is followed until the partner has done it', async () => {
    const u = await member('ama@example.com');
    const o = await bought(u);
    test.refunds = 'pending';
    expect(await takeBack(ctx(), o.orderId, because)).toBe('going');
    await sweepOrders(ctx());
    expect((await row(o.orderId)).status).toBe('refunding');
    expect(await accounts()).toEqual({ 'provider:holding': 1999, 'yuhshi:to-give-back': -1999 });
    test.refunds = 'succeeded';
    await sweepOrders(ctx());
    expect((await row(o.orderId)).status).toBe('refunded');
    expect(await accounts()).toEqual({});
    expect(test.refunded(await ref(o.orderId))).toBe(1999);
  });
  it('no answer: asked again where that is safe, never where it isn’t', async () => {
    const u = await member('ama@example.com');
    let asked = 0;
    const real = test.refund.bind(test);
    const quiet = async () => { asked += 1; throw new Error('no answer'); };
    const a = await bought(u, 'c1');
    test.refund = quiet;
    expect(await takeBack(ctx(), a.orderId, because)).toBe('going');
    await sweepOrders(ctx());
    expect(asked).toBe(2);
    test.refund = real;
    await sweepOrders(ctx());
    expect((await row(a.orderId)).status).toBe('refunded');

    asked = 0;
    const b = await bought(u, 'c2');
    test.safeRepeats = false;
    test.refund = quiet;
    await takeBack(ctx(), b.orderId, because);
    await sweepOrders(ctx());
    minutes(11);
    await sweepOrders(ctx());
    await sweepOrders(ctx());
    expect(asked).toBe(1);
    expect((await row(b.orderId)).status).toBe('needs-attention');
  });
  it('a clear no is asked again, and after a day a person looks', async () => {
    const u = await member('ama@example.com');
    const o = await bought(u);
    test.safeRepeats = false;
    let asked = 0;
    test.refund = async () => { asked += 1; throw new PartnerRefused('too little in the balance'); };
    await takeBack(ctx(), o.orderId, because);
    minutes(60);
    await sweepOrders(ctx());
    expect(asked).toBe(2);
    minutes(24 * 60);
    await sweepOrders(ctx());
    expect(asked).toBe(2);
    expect((await row(o.orderId)).status).toBe('needs-attention');
  });
});

describe('Payments in the Console', () => {
  const act = (s: Who, id: string, body: object) => app.inject({ method: 'POST', url: `/internal/v1/payments/${id}`, headers: s.h, payload: body });
  it('is for staff only, and gives back exactly what arrived, once', async () => {
    const s = await staff('staff@example.com');
    const u = await member('ama@example.com');
    expect((await app.inject({ url: '/internal/v1/payments', headers: u.h })).statusCode).toBe(404);
    const o = await begin(u);
    const r = await ref(o.orderId);
    test.succeed(r);
    (await test.getIntent(r)).amount = { minor: 1500, currency: 'USD' };
    await get(u, `/v1/pay/orders/${o.orderId}`);
    const list = await get(s, '/internal/v1/payments');
    expect(list.items).toMatchObject([{ id: o.orderId, title: 'Course c1', why: 'given', canGiveBack: true, amountMinor: 1999 }]);
    expect((await act(s, o.orderId, { did: 'back', note: '' })).statusCode).toBe(422);
    const done = (await act(s, o.orderId, { did: 'back', note: 'They paid 15 dollars, not 19.99.' })).json();
    expect(done.items).toEqual([]);
    expect(done.steps).toMatchObject([{ id: o.orderId, did: 'back', note: 'They paid 15 dollars, not 19.99.' }]);
    expect(test.refunded(r)).toBe(1500);
    expect((await row(o.orderId)).status).toBe('refunded');
    expect((await act(s, o.orderId, { did: 'back', note: 'Once more, please.' })).statusCode).toBe(404);
  });
  it('a refund nobody is sure about is only closed by hand', async () => {
    const s = await staff('staff@example.com');
    const u = await member('ama@example.com');
    const o = await bought(u);
    test.safeRepeats = false;
    test.refund = async () => { throw new Error('no answer'); };
    await takeBack(ctx(), o.orderId, { message: 'Cancelled.', why: 'undone' });
    minutes(11);
    await sweepOrders(ctx());
    expect((await get(s, '/internal/v1/payments')).items).toMatchObject([{ why: 'back', canGiveBack: false }]);
    expect((await act(s, o.orderId, { did: 'back', note: 'Try it again.' })).statusCode).toBe(409);
    expect((await act(s, o.orderId, { did: 'settled', note: 'Seen in the partner’s dashboard as done.' })).json().items).toEqual([]);
    expect((await row(o.orderId)).status).toBe('refunded');
    expect(await accounts()).toEqual({});
  });
  it('nobody looks at their own payment', async () => {
    const s = await staff('staff@example.com');
    const o = await begin(s);
    await db.query("UPDATE pay_orders SET status = 'needs-attention' WHERE id = $1", [o.orderId]);
    expect((await act(s, o.orderId, { did: 'settled', note: 'All is fine here.' })).statusCode).toBe(403);
  });
});
