/** Kept ways to pay, renewing by itself, and receipts by email (registers/billing.v1.json renewals, receipts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, vaultName, type PaymentsProvider } from '@yuhshi/providers';
import { entitlements, onPaid, onPrice } from '../src/entitlements';
import { sweepOrders, sweepPlans, sweepReceipts, sweepRenewing } from '../src/modules/billing';
import { forgetWays } from '../src/renewals';
import { buildServer, type AppContext } from '../src/server';

// YuhStore's own prices stay out of this file, so the stand-in below can take their place.
vi.mock('../src/market/money', () => ({ marketMoneyModule: () => async () => undefined }));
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
// An app of M3's that costs by the month, and stops being sold.
let sold = true;
let appPrice = 500;
const given: Array<{ order: string; until: string | undefined }> = [];
onPrice('app', async (_ctx, id) => (sold ? { title: `App ${id}`, amountMinor: appPrice, sellerId: seller, sellerShare: 0.9, renews: true } : { refuse: 'Gone.', why: 'gone' as const }));
onPaid('app', async ({ order }) => void given.push({ order: order.orderId, until: order.until?.toISOString() }));

let payments: PaymentsProvider;
const ctx = () => ({ db, vault, fetch, siteOrigin: 'https://yuhshi.com', now: () => clock, providers: { payments, email: mail }, environment: 'test' }) as unknown as AppContext;
async function start(p: PaymentsProvider) {
  payments = p;
  await app?.close();
  app = await buildServer({ db, vault, fetch: fetch as never, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
}
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  sold = true;
  appPrice = 500;
  given.length = 0;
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
const rate = (currency: string, r: number, at = clock) => db.query('INSERT INTO fx_rates (currency, rate, source, at) VALUES ($1, $2, $3, $4) ON CONFLICT (currency) DO UPDATE SET rate = $2, at = $4', [currency, r, 'flutterwave', at.toISOString()]);
const get = async (u: Who, url: string) => (await app.inject({ url, headers: u.h })).json();
let n = 0;
async function order(u: Who, body: object) {
  return app.inject({ method: 'POST', url: '/v1/pay/orders', headers: u.h, payload: { key: `try-key-${++n}`, ...body } });
}
const row = async (id: string) => (await db.query<Record<string, never> & { status: string; partner_ref: string; amount_minor: number; charge_minor: number; charge_currency: string; back_ref: string | null }>('SELECT * FROM pay_orders WHERE id = $1', [id]))[0]!;
const ref = async (id: string) => (await row(id)).partner_ref;


const run = () => sweepRenewing(ctx());
/** Days pass; everyone is still signed in. */
async function days(d: number) {
  clock = new Date(clock.getTime() + d * 86_400_000);
  await db.query('UPDATE sessions SET expires_at = $1, confirmed_until = NULL', [new Date(clock.getTime() + 90 * 86_400_000).toISOString()]);
}
const confirm = (u: Who) => db.query('UPDATE sessions SET confirmed_until = $2 WHERE user_id = $1', [u.userId, new Date(clock.getTime() + 600_000).toISOString()]);
async function buyIt(u: Who, kind: string, id: string, choice: object = {}) {
  const p = await get(u, `/v1/pay/price?kind=${kind}&id=${encodeURIComponent(id)}`);
  const o = (await order(u, { kind, id, seenMinor: p.amountMinor, seenCurrency: p.currency, ...choice })).json();
  if (o.status !== 'waiting') return o;
  test.succeed(await ref(o.orderId));
  return get(u, `/v1/pay/orders/${o.orderId}`);
}
const paying = (u: Who) => get(u, '/v1/me/paying');
const set = (u: Who, body: object) => app.inject({ method: 'PUT', url: '/v1/me/paying/renewals', headers: u.h, payload: body });
const mails = (subject: RegExp) => mail.outbox.filter((m) => subject.test(m.subject));
const notices = async (u: Who) => (await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind IN ('renews-soon', 'ends-soon', 'renewed', 'renew-failed') ORDER BY at, id", [u.userId])).map((x) => x.kind);
const planEnds = async (u: Who) => (await get(u, '/v1/pay/plans')).endsAt?.slice(0, 10);

describe('nothing happens without being asked for', () => {
  it('a plain payment keeps nothing and renews nothing; its end is said once', async () => {
    const u = await member('ama@example.com');
    expect(await get(u, '/v1/pay/price?kind=plan&id=plus:monthly')).toMatchObject({ canKeep: true, ways: [], renews: 'monthly', eachMinor: 999 });
    await buyIt(u, 'plan', 'plus:monthly');
    const p = await paying(u);
    expect(p.ways).toEqual([]);
    expect(p.renewals).toMatchObject([{ kind: 'plan', id: 'plus:monthly', on: false, endsAt: '2027-01-01T10:00:00.000Z' }]);
    await days(23);
    await run();
    expect(await notices(u)).toEqual([]);
    await days(1);
    await run();
    await run();
    expect(await notices(u)).toEqual(['ends-soon']);
    expect(mails(/ends on/)).toHaveLength(1);
    await days(8);
    await run();
    await sweepPlans(ctx());
    expect(test.charged).toEqual([]);
    expect(await entitlements(ctx()).planOf(u.userId)).toBe('free');
    expect((await paying(u)).renewals).toEqual([]);
  });
  it('a country where nothing can be kept offers nothing, and asking anyway keeps nothing', async () => {
    test.savesWays = false;
    const u = await member('ama@example.com');
    expect((await get(u, '/v1/pay/price?kind=plan&id=plus:monthly')).canKeep).toBe(false);
    expect((await buyIt(u, 'plan', 'plus:monthly', { renew: true })).status).toBe('paid');
    expect(await paying(u)).toMatchObject({ ways: [], renewals: [{ on: false }] });
  });
});

describe('renewing by itself', () => {
  it('tells first, charges exactly that, adds the time, and sends a receipt', async () => {
    await rate('NGN', 1500);
    const u = await member('ama@example.com', 'NG');
    await buyIt(u, 'plan', 'plus:monthly', { renew: true, lang: 'en' });
    const p = await paying(u);
    expect(p.ways).toMatchObject([{ brand: 'Visa', last4: '4242', expires: '2030-04', over: false }]);
    expect(p.renewals).toMatchObject([{ on: true, chargeAt: '2026-12-29T10:00:00.000Z' }]);
    // Nothing of the card is readable in the database.
    expect(JSON.stringify(await db.query('SELECT * FROM pay_ways'))).not.toContain('way-');
    await days(24);
    await rate('NGN', 1500);
    await run();
    expect(await notices(u)).toEqual(['renews-soon']);
    const told = (await paying(u)).renewals[0];
    expect(mails(/renews on Dec 29/)[0]!.text).toMatch(/On Dec 29, 2026 we charge .+ to Visa ending in 4242/);
    // The rate moves: what they were told stands.
    await days(3);
    await rate('NGN', 1700);
    await run();
    expect(test.charged).toEqual([]);
    await days(1);
    await run();
    await run();
    expect(test.charged).toHaveLength(1);
    expect(test.charged[0]!.amount).toEqual({ minor: told.amountMinor, currency: 'NGN' });
    expect(await planEnds(u)).toBe('2027-02-01');
    expect(await notices(u)).toEqual(['renews-soon', 'renewed']);
    expect((await paying(u)).renewals).toMatchObject([{ on: true, endsAt: '2027-02-01T10:00:00.000Z', chargeAt: '2027-01-29T10:00:00.000Z' }]);
    await sweepReceipts(ctx());
    await sweepReceipts(ctx());
    expect(mails(/receipt: YuhPass Plus/)).toHaveLength(2);
    expect(mails(/receipt/)[0]!.from).toContain('receipts@');
    // And the month after, again.
    await days(27);
    await run();
    await days(4);
    await run();
    expect(test.charged).toHaveLength(2);
    expect(await planEnds(u)).toBe('2027-03-01');
  });
  it('stops at once, also after being told, and removing the card stops it too', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:monthly', { renew: true });
    await days(25);
    await run();
    expect((await set(u, { kind: 'plan', id: 'plus:monthly', on: false })).json().renewals).toMatchObject([{ on: false }]);
    await days(5);
    await run();
    expect(test.charged).toEqual([]);
    // On again needs them to confirm it's them.
    const way = (await paying(u)).ways[0].id;
    expect((await set(u, { kind: 'plan', id: 'plus:monthly', on: true, wayId: way })).json().code).toBe('confirmNeeded');
    await confirm(u);
    expect((await set(u, { kind: 'plan', id: 'plus:monthly', on: true, wayId: way })).json().renewals).toMatchObject([{ on: true, amountMinor: 999, chargeAt: clock.toISOString() }]);
    const after = (await app.inject({ method: 'DELETE', url: `/v1/me/paying/ways/${way}`, headers: u.h })).json();
    expect(after).toMatchObject({ ways: [], renewals: [{ on: false }] });
    expect(test.forgotten).toHaveLength(1);
    expect(await db.query('SELECT 1 FROM pay_ways WHERE sealed IS NOT NULL')).toEqual([]);
    await days(1);
    await run();
    expect(test.charged).toEqual([]);
  });
  it('waits while the service is switched off where they are, and goes on when it is on again', async () => {
    const u = await member('ama@example.com', 'NG');
    await buyIt(u, 'plan', 'plus:monthly', { renew: true });
    const set = (on: boolean) => db.query("INSERT INTO feature_switches (feature, place, is_on, changed_at) VALUES ('yuhpass', 'NG', $1, now()) ON CONFLICT (feature, place) DO UPDATE SET is_on = $1", [on]);
    await set(false);
    await days(24);
    await run();
    expect(await notices(u)).toEqual([]);
    expect((await paying(u)).renewals).toMatchObject([{ on: true }]);
    await set(true);
    await run();
    expect(await notices(u)).toEqual(['renews-soon']);
    await set(false);
    await days(4);
    await run();
    expect(test.charged).toEqual([]);
    await set(true);
    await run();
    expect(test.charged).toHaveLength(1);
  });
  it('tries twice, a day apart, then says so once and never charges again', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:monthly', { renew: true });
    test.savedCharge = 'failed';
    await days(24);
    await run();
    await days(4);
    await run();
    await run();
    expect(test.charged).toHaveLength(1);
    await days(1);
    await run();
    expect(test.charged).toHaveLength(1);
    expect(await notices(u)).toEqual(['renews-soon']);
    await days(1);
    await run();
    expect(test.charged).toHaveLength(2);
    await run();
    expect(await notices(u)).toEqual(['renews-soon', 'renew-failed']);
    expect(mails(/couldn.t be renewed/)).toHaveLength(1);
    expect((await paying(u)).renewals).toMatchObject([{ on: false, problem: 'declined' }]);
    test.savedCharge = 'succeeded';
    await days(0.5);
    await run();
    expect(test.charged).toHaveLength(2);
    expect(await planEnds(u)).toBe('2027-01-01');
  });
  it('no answer from the partner: asked again with the same key, so nobody is charged twice', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:monthly', { renew: true });
    await days(24);
    await run();
    await days(4);
    test.savedCharge = 'no-answer';
    await run();
    clock = new Date(clock.getTime() + 3_600_000);
    test.savedCharge = 'succeeded';
    await run();
    await run();
    expect(test.charged).toHaveLength(1);
    expect(await planEnds(u)).toBe('2027-02-01');
  });
  it('a charge the partner confirms later still gives the time', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:monthly', { renew: true });
    await days(24);
    await run();
    await days(4);
    test.savedCharge = 'processing';
    await run();
    expect((await paying(u)).renewals[0].going).toBe(true);
    await days(1.2);
    await run();
    expect(test.charged).toHaveLength(1);
    test.succeed(`saved-${test.charged[0]!.key}`);
    await sweepOrders(ctx());
    expect(await planEnds(u)).toBe('2027-02-01');
  });
  it('waits while an account was just recovered', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:monthly', { renew: true });
    await days(24);
    await run();
    await days(4);
    await db.query('UPDATE users SET restricted_until = $2 WHERE id = $1', [u.userId, new Date(clock.getTime() + 3_600_000).toISOString()]);
    await run();
    expect(test.charged).toEqual([]);
    await days(0.5);
    await run();
    expect(test.charged).toHaveLength(1);
  });
  it('another plan is another price, so it is off until switched on again', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:monthly', { renew: true });
    await buyIt(u, 'plan', 'pro:monthly');
    expect((await paying(u)).renewals).toMatchObject([{ id: 'pro:monthly', on: false }]);
  });
  it('a year is told 30 days before', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:yearly', { renew: true });
    await days(334);
    await run();
    expect(await notices(u)).toEqual([]);
    await days(2);
    await run();
    expect(await notices(u)).toEqual(['renews-soon']);
  });
});

describe('monthly apps and packs', () => {
  it('run until their day, renew with `until`, and never cost more than was told', async () => {
    const u = await member('ama@example.com');
    const owns = () => entitlements(ctx()).owns(u.userId, 'app', 'a1');
    await buyIt(u, 'app', 'a1', { renew: true });
    expect(given).toMatchObject([{ until: '2027-01-01T10:00:00.000Z' }]);
    expect((await app.inject({ url: '/v1/pay/price?kind=app&id=a1', headers: u.h })).json().owned).toBe(true);
    await days(24);
    await run();
    appPrice = 900;
    await days(4);
    await run();
    expect(test.charged[0]!.amount.minor).toBe(500);
    expect(given[1]).toMatchObject({ until: '2027-02-01T10:00:00.000Z' });
    expect((await db.query<{ seller_minor: number }>('SELECT seller_minor FROM pay_orders WHERE id = $1', [given[1]!.order]))[0]!.seller_minor).toBe(450);
    // Told the new price before the next one.
    await days(27);
    await run();
    expect((await paying(u)).renewals[0].amountMinor).toBe(900);
    expect(await owns()).toBe(true);
    sold = false;
    await days(4);
    await run();
    expect((await paying(u)).renewals[0]).toMatchObject({ on: false, problem: 'gone' });
    await days(4);
    expect(await owns()).toBe(false);
  });
  it('can be paid by hand again near the end, and the time is added', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'app', 'a1');
    const again = await app.inject({ url: '/v1/pay/price?kind=app&id=a1', headers: u.h });
    expect(again.json().amountMinor).toBeUndefined();
    await days(26);
    await buyIt(u, 'app', 'a1');
    expect(given[1]).toMatchObject({ until: '2027-02-01T10:00:00.000Z' });
  });
});

describe('paying with a kept way', () => {
  it('needs them to confirm it is them, then pays without a page', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:monthly', { keep: true });
    const p = await get(u, '/v1/pay/price?kind=hours&id=liveHours');
    expect(p.ways).toMatchObject([{ last4: '4242' }]);
    const what = { kind: 'hours', id: 'liveHours', seenMinor: p.amountMinor, wayId: p.ways[0].id, key: 'one-and-the-same' };
    expect((await order(u, what)).json().code).toBe('confirmNeeded');
    await confirm(u);
    const o = (await order(u, what)).json();
    expect(o).toMatchObject({ status: 'paid', next: null });
    expect((await order(u, what)).json().orderId).toBe(o.orderId);
    expect(test.charged).toHaveLength(1);
  });
  it('and renews with it when they ask, without keeping it a second time', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'hours', 'liveHours', { keep: true }).catch(() => null);
    await buyIt(u, 'plan', 'plus:monthly', { keep: true });
    const way = (await paying(u)).ways[0].id;
    await confirm(u);
    const p = await get(u, '/v1/pay/price?kind=plan&id=pro:monthly');
    expect((await order(u, { kind: 'plan', id: 'pro:monthly', seenMinor: p.amountMinor, wayId: way, renew: true })).json().status).toBe('paid');
    expect(await paying(u)).toMatchObject({ ways: [{ id: way }], renewals: [{ id: 'pro:monthly', on: true, wayId: way }] });
  });
  it('declined: nothing is charged and nothing is given', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:monthly', { keep: true });
    const way = (await paying(u)).ways[0].id;
    await confirm(u);
    test.savedCharge = 'failed';
    const p = await get(u, '/v1/pay/price?kind=hours&id=liveHours');
    expect((await order(u, { kind: 'hours', id: 'liveHours', seenMinor: p.amountMinor, wayId: way })).json().status).toBe('failed');
    expect(await db.query('SELECT 1 FROM pub_hour_credits')).toEqual([]);
  });
  it('never someone else’s, and never one that has ended', async () => {
    const [a, b] = [await member('a@example.com'), await member('b@example.com')];
    await buyIt(a, 'plan', 'plus:monthly', { keep: true });
    const way = (await paying(a)).ways[0].id;
    await confirm(b);
    expect((await order(b, { kind: 'plan', id: 'plus:monthly', seenMinor: 999, wayId: way })).json().field).toBe('way');
    expect((await app.inject({ method: 'DELETE', url: `/v1/me/paying/ways/${way}`, headers: b.h })).statusCode).toBe(200);
    expect((await paying(a)).ways).toHaveLength(1);
    await db.query("UPDATE pay_ways SET expires = '2026-11'");
    await confirm(a);
    expect((await paying(a)).ways[0].over).toBe(true);
    expect((await order(a, { kind: 'hours', id: 'liveHours', seenMinor: 899, wayId: way })).json().field).toBe('way');
  });
  it('the same card kept again is one card, and what renews goes on with it', async () => {
    const u = await member('ama@example.com');
    await buyIt(u, 'plan', 'plus:monthly', { renew: true });
    await buyIt(u, 'hours', 'liveHours', { keep: true });
    const p = await paying(u);
    expect(p.ways).toHaveLength(1);
    expect(p.renewals).toMatchObject([{ on: true, wayId: p.ways[0].id }]);
    await forgetWays(ctx(), u.userId);
    expect(await paying(u)).toEqual({ ok: true, ways: [], renewals: [] });
  });
});
