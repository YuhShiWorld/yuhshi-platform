/** Getting paid: who they are, where their money goes, and sending it once and never twice (registers/billing.v1.json payouts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestIdentityCheckProvider, TestImageScanner, TestPaymentsProvider, TestPayoutPartner, TestTextMessageProvider, vaultName, smileSignature } from '@yuhshi/providers';
import { entitlements, onPrice } from '../src/entitlements';
import { callbackPath } from '../src/partners';
import { forgetPayee, sweepPayouts } from '../src/payouts';
import { refreshRates } from '../src/rates';
import { takeBack } from '../src/refunds';
import { buildServer, type AppContext } from '../src/server';

// YuhStore's own prices stay out of this file, so the stand-in below can take their place.
vi.mock('../src/market/money', () => ({ marketMoneyModule: () => async () => undefined }));
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let out: TestPayoutPartner;
let id: TestIdentityCheckProvider;
let vault: MemoryVault;
let clock: Date;
let price = 10_000;
let seller = '';
let real = false;
let calls: Array<{ method: string; url: string; body: string }>;
let answer: (c: { method: string; url: string; body: string }) => { status?: number; json?: unknown };
const fetch = async (url: string, init?: { method?: string; body?: string }) => {
  const c = { method: init?.method ?? 'GET', url, body: init?.body ?? '' };
  calls.push(c);
  const a = answer(c);
  return { ok: (a.status ?? 200) < 300, status: a.status ?? 200, json: async () => a.json ?? {} } as unknown as Response;
};
onPrice('app', async (_c, x) => ({ title: `App ${x}`, amountMinor: price, sellerId: seller, sellerShare: 0.9 }));

const providers = () => ({ email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner(), identityCheck: id, ...(real ? {} : { payouts: out }) });
const ctx = () => ({ db, vault, fetch, siteOrigin: 'https://yuhshi.com', now: () => clock, providers: providers(), environment: 'test' }) as unknown as AppContext;
async function start() {
  await app?.close();
  app = await buildServer({ db, vault, fetch: fetch as never, providers: providers(), siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
}
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  price = 10_000;
  real = false;
  calls = [];
  answer = () => ({ status: 500 });
  db = await pgliteDb();
  await migrate(db);
  vault = new MemoryVault();
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  out = new TestPayoutPartner();
  id = new TestIdentityCheckProvider();
  await start();
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { userId: string; h: { authorization: string } };
async function member(email: string, country = 'RW'): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, real_name = 'Ama Mensah' WHERE id = $1", [r.userId, country, clock.toISOString()]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const rate = (currency: string, r: number) => db.query('INSERT INTO fx_rates (currency, rate, source, at) VALUES ($1, $2, $3, $4) ON CONFLICT (currency) DO UPDATE SET rate = $2, at = $4', [currency, r, 'flutterwave', clock.toISOString()]);
const confirm = (u: Who) => db.query('UPDATE sessions SET confirmed_until = $2, expires_at = $3 WHERE user_id = $1', [u.userId, new Date(clock.getTime() + 600_000).toISOString(), new Date(clock.getTime() + 90 * 86_400_000).toISOString()]);
async function later(hours: number, u: Who) {
  clock = new Date(clock.getTime() + hours * 3_600_000);
  await confirm(u);
}
const see = async (u: Who) => (await app.inject({ url: '/v1/me/getting-paid', headers: u.h })).json();
const post = (u: Who, what: string, body: object = {}) => app.inject({ method: 'POST', url: `/v1/me/getting-paid/${what}`, headers: u.h, payload: body });
const details = (u: Who, body: object = { place: 'MPS', account: '0788 123 456' }) => app.inject({ method: 'PUT', url: '/v1/me/getting-paid/details', headers: u.h, payload: body });
let n = 0;
/** Someone buys, and has received it. */
async function sale(u: Who, buyer = `buyer${++n}@example.com`): Promise<string> {
  seller = u.userId;
  const b = await member(buyer, 'US');
  const o = (await app.inject({ method: 'POST', url: '/v1/pay/orders', headers: b.h, payload: { key: `try-key-${++n}`, kind: 'app', id: `a${n}`, seenMinor: price, seenCurrency: 'USD' } })).json();
  pay.succeed((await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.partner_ref);
  await app.inject({ url: `/v1/pay/orders/${o.orderId}`, headers: b.h });
  await entitlements(ctx()).creditSeller({ userId: u.userId, kind: 'app', id: o.orderId, amount: price * 0.9, currency: 'USD' });
  return o.orderId;
}
async function known(u: Who) {
  await confirm(u);
  expect((await post(u, 'identity')).json().next).toContain('identity.test');
  id.set(id.lastRef(), 'match');
  expect((await see(u)).identity).toBe('passed');
}
/** Ready to be paid: checked, details given, a day gone by, and one sale of US$90 theirs. */
async function ready(country = 'RW', currency = 'RWF', r = 1400): Promise<Who> {
  const u = await member('ama@example.com', country);
  await known(u);
  expect((await details(u)).statusCode).toBe(200);
  await sale(u);
  await later(25, u);
  await rate(currency, r);
  return u;
}
let k = 0;
async function send(u: Who, more: object = {}) {
  const q = (await see(u)).quote;
  return post(u, 'payouts', { key: `send-key-${++k}`, sendMinor: q?.sendMinor ?? 0, lang: 'en', ...more });
}
async function staff(): Promise<Who> {
  const s = await member('staff@example.com');
  await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, $3)', [s.userId, ['connections'], clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  await confirm(s);
  return s;
}
const desk = async (s: Who) => (await app.inject({ url: '/internal/v1/payouts', headers: s.h })).json();
const decide = (s: Who, payout: string, did: 'send' | 'stop') => app.inject({ method: 'POST', url: `/internal/v1/payouts/${payout}`, headers: s.h, payload: { did, note: 'Looked at the sales.' } });
const ledger = async () => Object.fromEntries((await db.query<{ account: string; s: string | number }>('SELECT account, sum(amount_minor) AS s FROM pay_ledger GROUP BY account')).map((x) => [x.account.replace(/usr_[^:]+/, 'them'), Number(x.s)]));
const statuses = async (u: Who) => (await db.query<{ status: string }>('SELECT status FROM pay_seller_credits WHERE user_id = $1 ORDER BY order_id', [u.userId])).map((x) => x.status);

describe('before money can be sent', () => {
  it('says what is missing, and asks to confirm it is them before anything', async () => {
    const u = await member('ama@example.com');
    await db.query('UPDATE users SET real_name = NULL, phone_confirmed_at = NULL WHERE id = $1', [u.userId]);
    expect(await see(u)).toMatchObject({ open: true, setUp: 'form', needs: ['name', 'phone'], identity: 'none', payee: null });
    expect((await post(u, 'identity')).statusCode).toBe(409);
    await db.query("UPDATE users SET real_name = 'Ama Mensah', phone_confirmed_at = $2 WHERE id = $1", [u.userId, clock.toISOString()]);
    await db.query('UPDATE sessions SET confirmed_until = NULL');
    expect((await post(u, 'identity')).json().code).toBe('confirmNeeded');
    expect((await details(u)).json().code).toBe('confirmNeeded');
    await confirm(u);
    expect((await details(u)).json()).toMatchObject({ code: 'conflict', field: 'identity' });
  });
  it('the check belongs to the real name it was made for, and only yes or no is kept', async () => {
    const u = await member('ama@example.com');
    await known(u);
    const kept = await db.query('SELECT * FROM pay_identity');
    expect(kept).toMatchObject([{ status: 'passed', sealed_ref: null }]);
    expect(JSON.stringify(kept)).not.toContain('Mensah');
    expect((await db.query<{ identity_at: unknown }>('SELECT identity_at FROM market_sellers WHERE user_id = $1', [u.userId]))[0]!.identity_at).toBeTruthy();
    await db.query("UPDATE users SET real_name = 'Kofi Boateng' WHERE id = $1", [u.userId]);
    expect((await see(u)).identity).toBe('none');
  });
  it('someone else’s ID is a no, and trying is limited', async () => {
    const u = await member('ama@example.com');
    await confirm(u);
    for (let i = 0; i < 3; i++) {
      await post(u, 'identity');
      id.set(id.lastRef(), 'no-match');
      expect((await see(u)).identity).toBe('no-match');
    }
    expect((await post(u, 'identity')).statusCode).toBe(429);
  });
  it('the number is handed on and never kept: only its last digits', async () => {
    const u = await member('ama@example.com');
    await known(u);
    expect((await details(u, { place: 'MPS', account: '12' })).json().field).toBe('account');
    expect((await details(u, { place: 'NOPE', account: '0788123456' })).json().field).toBe('place');
    expect((await details(u, { place: 'RW1|9', account: '4001234567' })).json().field).toBe('branch');
    expect((await details(u, { place: 'RW1|9', branch: 'KGL1', account: '4001234567' })).json().payee).toMatchObject({ place: 'Bank of Kigali', last4: '4567' });
    expect((await details(u)).json().payee).toMatchObject({ place: 'Mobile money', last4: '3456', ready: true });
    expect(out.forgotten).toEqual(['there-RW1|9']);
    const all = JSON.stringify(await db.query('SELECT * FROM pay_payees'));
    for (const secret of ['788123456', '4001234567', 'there-']) expect(all).not.toContain(secret);
  });
  it('an account in another name is refused where the partner can say whose it is', async () => {
    const u = await member('ama@example.com', 'NG');
    await known(u);
    out.ownerName = 'KOFI BOATENG';
    const no = await details(u, { place: '044', account: '0690000040' });
    expect(no.statusCode).toBe(409);
    expect(no.body).not.toContain('KOFI');
    out.ownerName = 'MENSAH, AMA SERWAA';
    expect((await details(u, { place: '044', account: '0690000040' })).statusCode).toBe(200);
    expect((await db.query<{ name_checked: boolean }>('SELECT name_checked FROM pay_payees'))[0]!.name_checked).toBe(true);
  });
  it('nobody can look up other people’s accounts by trying', async () => {
    const u = await member('ama@example.com', 'NG');
    await known(u);
    out.ownerName = 'KOFI BOATENG';
    for (let i = 0; i < 10; i++) await details(u, { place: '044', account: `069000004${i}` });
    expect((await details(u, { place: '044', account: '0690000040' })).statusCode).toBe(429);
  });
});

describe('sending', () => {
  it('waits a day for new details, a new phone number, and after a recovery', async () => {
    const u = await member('ama@example.com');
    await rate('RWF', 1400);
    await known(u);
    await details(u);
    await sale(u);
    expect((await see(u)).payee.from).toBe('2026-12-02T10:00:00.000Z');
    expect((await send(u)).json().code).toBe('restricted');
    await later(25, u);
    await rate('RWF', 1400);
    await db.query('UPDATE users SET phone_confirmed_at = $2 WHERE id = $1', [u.userId, clock.toISOString()]);
    expect((await send(u)).json().code).toBe('restricted');
    await db.query("UPDATE users SET phone_confirmed_at = '2026-11-01', restricted_until = $2 WHERE id = $1", [u.userId, new Date(clock.getTime() + 3_600_000).toISOString()]);
    expect((await send(u)).json().code).toBe('restricted');
    expect(out.sent.size).toBe(0);
  });
  it('the first is looked at by a person, then sent once, in their own money, and written down', async () => {
    const u = await ready();
    const s = await staff();
    expect(await see(u)).toMatchObject({ ready: { usdMinor: 9000, currency: 'RWF', localMinor: 126_000 }, quote: { free: true, look: true, sendMinor: 126_000, sendCurrency: 'RWF' } });
    expect((await send(u)).json()).toMatchObject({ going: true, ready: { usdMinor: 0 }, payouts: [{ status: 'looking' }] });
    await sweepPayouts(ctx());
    expect(out.sent.size).toBe(0);
    const [item] = (await desk(s)).items;
    expect(item).toMatchObject({ why: 'first', realName: 'Ama Mensah', nameChecked: false, sales: 1, buyers: 1, sendMinor: 126_000, last4: '3456', canAct: true });
    expect((await decide(s, item.id, 'send')).json().items).toEqual([]);
    expect([...out.sent.values()]).toEqual([{ minor: 126_000, currency: 'RWF' }]);
    expect((await decide(s, item.id, 'send')).statusCode).toBe(404);
    expect(await statuses(u)).toEqual(['paid']);
    // Everything balances: the partner no longer holds the seller's part, and YuhShi's fee is what is left.
    expect(await ledger()).toMatchObject({ 'user:them:ready': 0, 'user:them:held': 0, 'provider:holding': 1000, 'yuhshi:fees': -1000 });
    expect(mail.last()!.text).toMatch(/We sent RWF\s?126,000 to Mobile money, ending in 3456/);
    expect((await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind LIKE 'payout%'", [u.userId])).map((x) => x.kind)).toEqual(['payout-sent']);
    // The same details again: nobody has to look.
    await sale(u);
    await later(1, u);
    expect((await send(u)).json().payouts[0].status).toBe('sent');
    expect(out.sent.size).toBe(2);
    // Paid out: a refund can't be taken from them any more.
    const o = (await db.query<{ id: string }>('SELECT id FROM pay_orders LIMIT 1'))[0]!.id;
    expect(await takeBack(ctx(), o, { message: 'Cancelled.', why: 'undone' })).toBe('paidOut');
  });
  it('one a month is free; after that the fee is shown first and comes off', async () => {
    const u = await ready();
    out.feeUnits = 1400;
    expect((await see(u)).quote).toMatchObject({ free: true, feeMinor: 100, sendMinor: 126_000 });
    await send(u);
    await decide(await staff(), (await see(u)).payouts[0].id, 'send');
    expect(await ledger()).toMatchObject({ 'yuhshi:payout-fees': 100, 'provider:holding': 900 });
    await sale(u);
    expect((await see(u)).quote).toMatchObject({ free: false, feeMinor: 100, sendMinor: 124_600 });
    // Shown one amount, never sent less.
    expect((await send(u, { sendMinor: 126_000 })).json()).toMatchObject({ code: 'conflict', field: 'changed' });
    await send(u);
    expect([...out.sent.values()].at(-1)).toEqual({ minor: 124_600, currency: 'RWF' });
    clock = new Date('2027-01-02T10:00:00.000Z');
    await confirm(u);
    await rate('RWF', 1400);
    await sale(u);
    expect((await see(u)).quote.free).toBe(true);
  });
  it('a double tap or a repeated ask is one payout', async () => {
    const u = await ready();
    const q = (await see(u)).quote;
    const body = { key: 'same-key-1', sendMinor: q.sendMinor };
    await Promise.all([post(u, 'payouts', body), post(u, 'payouts', body), post(u, 'payouts', { ...body, key: 'other-key-1' })]);
    expect(await db.query('SELECT id FROM pay_payouts')).toHaveLength(1);
  });
  it('no answer from the partner: asked again under the same number, never another', async () => {
    const u = await ready();
    const s = await staff();
    await send(u);
    out.noAnswer = true;
    const p = (await see(u)).payouts[0].id;
    await decide(s, p, 'send');
    expect(await statuses(u)).toEqual(['paying']);
    // It may have been done, so nobody can stop it or change where it goes.
    clock = new Date(clock.getTime() + 4 * 86_400_000);
    await confirm(u);
    await confirm(s);
    expect((await desk(s)).items).toMatchObject([{ why: 'slow', canAct: false }]);
    expect((await decide(s, p, 'stop')).statusCode).toBe(409);
    expect((await details(u)).statusCode).toBe(409);
    expect(await forgetPayee(ctx(), u.userId)).toBe('going');
    out.noAnswer = false;
    await Promise.all([sweepPayouts(ctx()), sweepPayouts(ctx())]);
    expect([...out.sent.keys()]).toEqual([`${p}-1`]);
    expect(await statuses(u)).toEqual(['paid']);
  });
  it('details that are wrong: the money is ready again, and they are told what to do', async () => {
    const u = await ready();
    const s = await staff();
    await send(u);
    out.result = { ref: '', status: 'failed', why: 'details' };
    await decide(s, (await see(u)).payouts[0].id, 'send');
    expect(await see(u)).toMatchObject({ ready: { usdMinor: 9000 }, going: false, payee: { problem: true }, payouts: [{ status: 'failed', why: 'details' }] });
    expect(mail.last()!.subject).toBe('Your money couldn’t be sent');
    expect((await send(u)).statusCode).toBe(409);
    expect((await ledger())['user:them:ready']).toBe(-9000);
    out.result = { ref: '', status: 'sent' };
    await details(u, { place: '044', account: '4001234567' });
    await later(25, u);
    await rate('RWF', 1400);
    // Other details: looked at again.
    expect((await send(u)).json().payouts[0].status).toBe('looking');
  });
  it('too little at the partner: tried again by itself under a new number, then a person', async () => {
    const u = await ready();
    const s = await staff();
    await send(u);
    const p = (await see(u)).payouts[0].id;
    out.result = { ref: '', status: 'failed', why: 'funds' };
    await decide(s, p, 'send');
    for (let i = 0; i < 5; i++) {
      await later(7, u);
      await sweepPayouts(ctx());
    }
    await confirm(s);
    expect((await desk(s)).items).toMatchObject([{ why: 'funds', canAct: true }]);
    expect((await see(u)).payouts[0].status).toBe('sending');
    out.result = { ref: '', status: 'sent' };
    await decide(s, p, 'send');
    expect(out.sent.size).toBe(1);
  });
  it('stopped by a person: the money stays theirs, and staff never decide on their own', async () => {
    const u = await ready();
    const s = await staff();
    await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, $3)', [u.userId, ['connections'], clock.toISOString()]);
    await db.query("UPDATE sessions SET method = 'passkey'");
    await send(u);
    const p = (await see(u)).payouts[0].id;
    expect((await decide(u, p, 'send')).statusCode).toBe(403);
    await decide(s, p, 'stop');
    expect(await see(u)).toMatchObject({ ready: { usdMinor: 9000 }, payouts: [{ status: 'stopped' }] });
    expect(mail.last()!.text).toContain('Someone at YuhShi stopped');
  });
  it('waits while Safety has paused the account, also after it was let go', async () => {
    const u = await ready();
    const s = await staff();
    await send(u);
    const p = (await see(u)).payouts[0].id;
    await db.query("INSERT INTO decisions (id, reviewer_id, target_id, outcome, rule, decided_at, until) VALUES ('dcs_1', $1, $2, 'suspension', 'fraud', $3, $4)", [s.userId, u.userId, clock.toISOString(), new Date(clock.getTime() + 86_400_000).toISOString()]);
    await decide(s, p, 'send');
    expect(out.sent.size).toBe(0);
    expect((await see(u)).held).toBe('paused');
    await later(25, u);
    await sweepPayouts(ctx());
    expect(out.sent.size).toBe(1);
  });
  it('no fresh rate: said, and nothing sent; under the minimum: not yet', async () => {
    const u = await ready();
    await db.query('DELETE FROM fx_rates');
    expect(await see(u)).toMatchObject({ waits: 'rate' });
    expect((await send(u)).statusCode).toBe(503);
    await db.query("UPDATE pay_seller_credits SET amount_minor = 900");
    await rate('RWF', 1400);
    expect((await see(u)).quote).toBeUndefined();
    expect((await send(u)).statusCode).toBe(409);
  });
  it('YuhPoints cashed out go the same way', async () => {
    const u = await ready();
    await db.query("INSERT INTO points_payouts (id, user_id, points, amount_minor, month, status, requested_at) VALUES ('pyo_x', $1, 1000, 1000, '2026-12', 'requested', $2)", [u.userId, clock.toISOString()]);
    expect((await see(u)).ready).toMatchObject({ usdMinor: 10_000, salesMinor: 9000, pointsMinor: 1000 });
    await send(u);
    await decide(await staff(), (await see(u)).payouts[0].id, 'send');
    expect((await db.query<{ status: string }>('SELECT status FROM points_payouts'))[0]!.status).toBe('paid');
    expect(await ledger()).toMatchObject({ 'yuhshi:points-cashed': 1000, 'provider:holding': 0 });
  });
});

describe('the partner’s own page', () => {
  it('is opened until it is finished, says who they are too, and is sent in dollars', async () => {
    out.setUp = 'page';
    out.ready = false;
    const u = await member('ama@example.com', 'US');
    await confirm(u);
    expect((await post(u, 'page')).json().next).toContain('payouts.test');
    expect(await see(u)).toMatchObject({ setUp: 'page', payee: { ready: false }, identity: 'none' });
    out.ready = true;
    expect(await see(u)).toMatchObject({ payee: { ready: true, from: '2026-12-02T10:00:00.000Z' }, identity: 'passed' });
    await sale(u);
    await later(25, u);
    expect((await see(u)).quote).toMatchObject({ sendMinor: 9000, sendCurrency: 'USD' });
  });
});

describe('the real partners', () => {
  async function connect(connector: string, countries: string[], fields: string[]) {
    for (const f of fields) await vault.put(vaultName(connector, 'test', f), `${f}-x`);
    await db.query('INSERT INTO connections (connector_id, environment, fields_set, countries, last_test_ok, last_test_at, updated_by, updated_at) VALUES ($1, $2, $3, $4, true, $5, $6, $5)', [connector, 'test', fields, countries, clock.toISOString(), 'usr_staff']);
  }
  it('Flutterwave in Rwanda, from the form to the money; not open where nobody pays out', async () => {
    real = true;
    const { connectors } = await import('@yuhshi/registers/partners');
    const fields = connectors.connectors.find((c) => c.id === 'flutterwave')!.fields.map((f) => f.id);
    await start();
    expect((await see(await member('us@example.com', 'US'))).open).toBe(false);
    await connect('flutterwave', ['RW'], fields);
    const u = await member('ama@example.com');
    await known(u);
    answer = (c) => {
      if (c.url.endsWith('/banks/RW')) return { json: { data: [{ id: 9, code: 'BK', name: 'Bank of Kigali', has_branches: true }, { id: 10, code: 'MTN', name: 'MTN' }] } };
      if (c.url.endsWith('/beneficiaries')) return { json: { data: { id: 77 } } };
      if (c.url.includes('/transfers/fee')) return { json: { data: [{ currency: 'RWF', fee: 200, fee_type: 'value' }] } };
      if (c.url.endsWith('/transfers') && c.method === 'POST') return { json: { data: { id: 501, status: 'NEW' } } };
      if (c.url.endsWith('/transfers/501')) return { json: { data: { id: 501, status: 'SUCCESSFUL' } } };
      if (c.url.includes('/transfers/rates')) return { json: { data: { source: { currency: 'RWF', amount: 1_400_000 }, destination: { currency: 'USD', amount: 1000 }, rate: 1400 } } };
      return { status: 500 };
    };
    const { places } = (await app.inject({ url: '/v1/me/getting-paid/places', headers: u.h })).json();
    expect(places.map((p: { name: string }) => p.name)).toEqual(['MTN MoMo', 'Other mobile money', 'Bank of Kigali']);
    expect((await details(u, { place: 'MTN', account: '0788 123 456' })).statusCode).toBe(200);
    expect(JSON.parse(calls.find((c) => c.url.endsWith('/beneficiaries'))!.body)).toEqual({ account_bank: 'MTN', account_number: '250788123456', beneficiary_name: 'Ama Mensah' });
    await sale(u);
    await later(25, u);
    expect((await refreshRates(ctx())).kept).toBe(1);
    await send(u);
    const p = (await see(u)).payouts[0].id;
    await decide(await staff(), p, 'send');
    expect(JSON.parse(calls.find((c) => c.method === 'POST' && c.url.endsWith('/transfers'))!.body)).toMatchObject({ beneficiary: 77, amount: 126_000, currency: 'RWF', reference: `${p}-1` });
    expect((await see(u)).payouts[0].status).toBe('sending');
    await later(1, u);
    await sweepPayouts(ctx());
    expect((await see(u)).payouts[0].status).toBe('sent');
  });
  it('Smile ID’s answer counts only when it is signed, and only for this check', async () => {
    await connect('smile-id', ['RW'], ['partnerId', 'apiKey']);
    const u = await member('ama@example.com');
    await confirm(u);
    await post(u, 'identity');
    const check = (await db.query<{ id: string }>('SELECT id FROM pay_identity'))[0]!.id;
    const timestamp = clock.toISOString();
    const body = { PartnerParams: { user_id: check }, ResultCode: '0810', FullName: 'Mensah Ama', timestamp };
    const call = (payload: object) => app.inject({ method: 'POST', url: `${callbackPath('smile-id')}/getting-paid`, payload });
    expect((await call({ ...body, signature: 'no' })).statusCode).toBe(401);
    expect((await see(u)).identity).toBe('checking');
    expect((await call({ ...body, signature: await smileSignature('apiKey-x', 'partnerId-x', timestamp) })).statusCode).toBe(200);
    expect((await see(u)).identity).toBe('passed');
  });
});
