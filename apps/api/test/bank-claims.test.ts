/** Payments a buyer asked their bank to take back (registers/billing.v1.json claims): the money, what was bought, and what staff do. */
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, vaultName, type BankClaim } from '@yuhshi/providers';
import { claimsStop, keepClaim, sweepClaims } from '../src/bank-claims';
import { entitlements, onPrice } from '../src/entitlements';
import { releaseGifts } from '../src/gift-shop';
import { placePaidOrder, sweepOrders as sweepMarket } from '../src/market/orders';
import { sweepOrders } from '../src/modules/billing';
import { readyMoney } from '../src/payouts';
import { takeBack } from '../src/refunds';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let vault: MemoryVault;
let clock: Date;
let seller = '';
onPrice('course', async (_ctx, id) => ({ title: `Course ${id}`, amountMinor: 2000, sellerId: seller, sellerShare: 0.9 }));
const givingOpen = () => true;
let answers: (url: string) => unknown = () => ({});
const fetch = (async (url: string) => ({ ok: true, status: 200, json: async () => answers(url) })) as never;
const ctx = () => ({ db, vault, fetch, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com', givingOpen }) as unknown as AppContext;
beforeEach(async () => {
  clock = new Date('2026-12-24T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  vault = new MemoryVault();
  app = await buildServer({ db, vault, fetch, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', givingOpen });
  seller = (await member('seller@example.com')).userId;
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { userId: string; h: { authorization: string } };
async function member(email: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2, age_checked_at = $2, created_at = '2026-06-01' WHERE id = $1", [r.userId, clock.toISOString()]);
  await db.query('INSERT INTO giving_settings (user_id, receiving, updated_at) VALUES ($1, true, now())', [r.userId]);
  await db.query("UPDATE sessions SET expires_at = '2028-01-01' WHERE user_id = $1", [r.userId]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
async function staff(email: string): Promise<Who> {
  const w = await member(email);
  await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, $3)', [w.userId, ['connections'], clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [w.userId]);
  return w;
}
const get = async (u: Who, url: string) => (await app.inject({ url, headers: u.h })).json();
const send = (u: Who, url: string, payload: object) => app.inject({ method: 'POST', url, headers: u.h, payload });
let n = 0;
const tryBuy = async (u: Who, kind: string, id: string) => {
  const p = await get(u, `/v1/pay/price?kind=${kind}&id=${id}`);
  return send(u, '/v1/pay/orders', { key: `claim-key-${++n}`, kind, id, seenMinor: p.amountMinor, seenCurrency: p.currency });
};
const row = async (id: string) => (await db.query<{ status: string; partner_ref: string; note_why: string | null; bank_asked_at: unknown }>('SELECT * FROM pay_orders WHERE id = $1', [id]))[0]!;
async function buy(u: Who, kind: string, id: string): Promise<{ id: string; ref: string }> {
  const o = (await tryBuy(u, kind, id)).json();
  const { partner_ref: ref } = await row(o.orderId);
  pay.succeed(ref);
  expect((await get(u, `/v1/pay/orders/${o.orderId}`)).status).toBe('paid');
  return { id: o.orderId, ref };
}
const received = (id: string) => entitlements(ctx()).creditSeller({ userId: seller, kind: 'course', id, amount: 1800, currency: 'USD' });
/** What the bank says now, told the way the partner's list tells it. */
async function bank(paymentRef: string, more: Partial<BankClaim> = {}) {
  const c: BankClaim = { ref: `test:du_${paymentRef}`, paymentRef, amount: null, state: 'answer', reason: 'fraud', asking: false, answerBy: new Date('2027-01-05T00:00:00.000Z'), ...more };
  pay.bank.set(c.ref, c);
  await keepClaim(ctx(), c);
  return c.ref;
}
const claim = async () => (await db.query<{ id: string; state: string; ended: string | null; part: boolean }>('SELECT * FROM pay_claims ORDER BY opened_at DESC, id DESC LIMIT 1'))[0]!;
const accounts = async () => Object.fromEntries((await db.query<{ account: string; n: string }>('SELECT account, sum(amount_minor) AS n FROM pay_ledger GROUP BY account HAVING sum(amount_minor) <> 0')).map((r) => [r.account.replace(seller, 'S').replace(/usr_[^:]+/, 'them'), Number(r.n)]));
const news = async (userId: string) => (await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind IN ('bank-asked', 'sale-asked') ORDER BY kind", [userId])).map((r) => r.kind);

describe('while the bank looks', () => {
  it('the seller’s part waits, the buyer can’t buy more, both are told, and nothing changes when it is said twice', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    await received(o.id);
    expect((await readyMoney(db, seller)).sales).toBe(1800);
    const ref = await bank(o.ref);
    await keepClaim(ctx(), pay.bank.get(ref)!);
    expect((await readyMoney(db, seller)).sales).toBe(0);
    expect(await claimsStop(db, u.userId, clock)).toBe('open');
    const no = (await tryBuy(u, 'course', 'c2')).json();
    expect(no).toMatchObject({ ok: false });
    expect(no.message).toContain('Your bank is looking');
    expect(await news(u.userId)).toEqual(['bank-asked']);
    expect(await news(seller)).toEqual(['sale-asked']);
    expect((await get(u, '/v1/me/receipts')).receipts[0].items[0]).toMatchObject({ bankLooks: true, status: 'paid' });
    expect(await entitlements(ctx()).owns(u.userId, 'course', 'c1')).toBe(true);
  });
  it('the same money is never given back twice', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    const ref = await bank(o.ref);
    expect(await takeBack(ctx(), o.id, { message: 'Cancelled.', why: 'undone' })).toBe('going');
    await sweepOrders(ctx());
    expect(pay.refunded(o.ref)).toBe(0);
    await keepClaim(ctx(), { ...pay.bank.get(ref)!, state: 'lost' });
    await sweepOrders(ctx());
    expect(pay.refunded(o.ref)).toBe(0);
    expect((await row(o.id)).status).toBe('refunded');
    expect(await accounts()).toEqual({});
  });
  it('a cancelled order is given back after all when the bank says no to the buyer', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    const ref = await bank(o.ref);
    await takeBack(ctx(), o.id, { message: 'Cancelled.', why: 'undone' });
    await keepClaim(ctx(), { ...pay.bank.get(ref)!, state: 'won' });
    await sweepOrders(ctx());
    expect(pay.refunded(o.ref)).toBe(2000);
    expect(await accounts()).toEqual({});
  });
  it('a bank that only asks has taken nothing, so giving it back is still possible', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    await bank(o.ref, { asking: true });
    expect(await takeBack(ctx(), o.id, { message: 'Cancelled.', why: 'undone' })).toBe('back');
    expect(pay.refunded(o.ref)).toBe(2000);
  });
  it('what is received meanwhile waits too', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    const ref = await bank(o.ref);
    await received(o.id);
    expect((await readyMoney(db, seller)).sales).toBe(0);
    await keepClaim(ctx(), { ...pay.bank.get(ref)!, state: 'won' });
    expect((await readyMoney(db, seller)).sales).toBe(1800);
    expect(await claimsStop(db, u.userId, clock)).toBeNull();
    expect((await row(o.id)).bank_asked_at).toBeNull();
  });
});

describe('the buyer keeps the money', () => {
  it('what was bought ends, the seller’s waiting part goes, and the books are even', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    const { order } = await placePaidOrder(db, clock, { kind: 'file', subjectId: 'c1', buyerId: u.userId, sellerId: seller, title: 'Course c1', way: 'course', terms: null, amount: 2000, currency: 'USD', sellerGets: 1800, paymentRef: o.id });
    await received(o.id);
    const ref = await bank(o.ref);
    await keepClaim(ctx(), { ...pay.bank.get(ref)!, state: 'lost' });
    expect(await accounts()).toEqual({});
    expect(await entitlements(ctx()).owns(u.userId, 'course', 'c1')).toBe(false);
    expect(await row(o.id)).toMatchObject({ status: 'refunded', note_why: 'bank' });
    await sweepMarket(ctx());
    expect((await db.query('SELECT money, step FROM market_orders WHERE id = $1', [order.id]))[0]).toMatchObject({ money: 'refunded', step: 'refunded' });
    expect(pay.refunded(o.ref)).toBe(0);
    // Whatever the partner says later changes nothing by itself.
    await keepClaim(ctx(), { ...pay.bank.get(ref)!, state: 'won' });
    expect((await claim()).ended).toBe('lost');
  });
  it('money a seller already has stays theirs, and the loss is YuhShi’s', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    await received(o.id);
    await db.query("UPDATE pay_seller_credits SET status = 'paid' WHERE order_id = $1", [o.id]);
    await bank(o.ref, { state: 'lost' });
    expect(await accounts()).toEqual({ 'user:S:ready': -1800, 'yuhshi:card-losses': 1800 });
  });
  it('a plan ends; one that only added time loses that time', async () => {
    const u = await member('ama@example.com');
    const plan = async () => (await db.query<{ pass_plan: string }>('SELECT pass_plan FROM users WHERE id = $1', [u.userId]))[0]!.pass_plan;
    const o = await buy(u, 'plan', 'plus:monthly');
    const first = (await db.query<{ ends_at: string }>('SELECT ends_at FROM pay_plans'))[0]!.ends_at;
    const more = await buy(u, 'plan', 'plus:monthly');
    await bank(more.ref, { state: 'lost' });
    expect(await plan()).toBe('plus');
    const now = (await db.query<{ ends_at: string }>('SELECT ends_at FROM pay_plans'))[0]!.ends_at;
    expect(Math.abs(new Date(now).getTime() - new Date(first).getTime())).toBeLessThan(4 * 86_400_000);
    expect(o.id).not.toBe(more.id);
    const v = await member('kofi@example.com');
    const p = await buy(v, 'plan', 'life');
    await bank(p.ref, { state: 'lost' });
    expect((await db.query('SELECT pass_plan FROM users WHERE id = $1', [v.userId]))[0]).toMatchObject({ pass_plan: 'free' });
    expect(await db.query("SELECT 1 FROM pay_plans WHERE user_id = $1", [v.userId])).toHaveLength(0);
  });
  it('gifts: unsent ones go, waiting ones don’t arrive, and what arrived stays', async () => {
    const [u, to] = [await member('ama@example.com'), await member('kofi@example.com')];
    const o = await buy(u, 'gift', 'gemspire:3');
    const give = async () => {
      const v = newId('video');
      await db.query(`INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 10, 720, 1280, '{}', $3, $3)`, [v, to.userId, clock.toISOString()]);
      return send(u, '/v1/gifts/send', { gift: 'gemspire', place: 'post', placeId: v, pay: 'bought' });
    };
    expect((await give()).statusCode).toBe(200);
    clock = new Date(clock.getTime() + 61 * 86_400_000);
    expect(await releaseGifts(ctx())).toEqual({ released: 1 });
    expect((await give()).statusCode).toBe(200);
    const ref = await bank(o.ref);
    expect((await give()).json().ok).toBe(false);
    clock = new Date(clock.getTime() + 61 * 86_400_000);
    expect(await releaseGifts(ctx())).toEqual({ released: 0 });
    await keepClaim(ctx(), { ...pay.bank.get(ref)!, state: 'lost' });
    expect((await db.query<{ status: string }>('SELECT status FROM gifts_given ORDER BY created_at')).map((g) => g.status)).toEqual(['given', 'returned']);
    expect((await db.query('SELECT left_qty FROM gift_lots'))[0]).toMatchObject({ left_qty: 0 });
    const a = await accounts();
    expect(a['yuhshi:card-losses']).toBe(-a['yuhshi:points-cashed']!);
    expect(Object.keys(a).sort()).toEqual(['yuhshi:card-losses', 'yuhshi:points-cashed']);
  });
  it('a part of it ends nothing; the part is YuhShi’s loss', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    await received(o.id);
    await bank(o.ref, { amount: { minor: 500, currency: 'USD' }, state: 'lost' });
    expect(await claim()).toMatchObject({ part: true, ended: 'lost' });
    expect((await readyMoney(db, seller)).sales).toBe(1800);
    expect(await accounts()).toMatchObject({ 'yuhshi:card-losses': 500, 'provider:holding': 1500 });
    expect((await row(o.id)).status).toBe('paid');
  });
  it('money YuhShi had given back before is a loss, and nobody loses anything more', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    await takeBack(ctx(), o.id, { message: 'Cancelled.', why: 'undone' });
    await bank(o.ref, { state: 'lost' });
    expect(await accounts()).toEqual({ 'yuhshi:card-losses': 2000, 'provider:holding': -2000 });
  });
  it('after two in a year paying is off, until a person opens it', async () => {
    const u = await member('ama@example.com');
    for (const id of ['c1', 'c2']) await bank((await buy(u, 'course', id)).ref, { state: 'lost' });
    expect(await claimsStop(db, u.userId, clock)).toBe('often');
    const s = await staff('staff@example.com');
    const seen = await get(s, '/internal/v1/claims');
    expect(seen.off).toEqual([{ id: u.userId, username: null }]);
    expect((await send(s, `/internal/v1/claims/people/${u.userId}/open`, { note: 'x' })).statusCode).toBe(422);
    expect((await send(s, `/internal/v1/claims/people/${u.userId}/open`, { note: 'Their card was stolen; new card now.' })).json().off).toEqual([]);
    expect(await claimsStop(db, u.userId, clock)).toBeNull();
  });
});

describe('what staff do', () => {
  it('the facts come from the order alone, go once, and the bank then decides', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    const ref = await bank(o.ref);
    const s = await staff('staff@example.com');
    const item = (await get(s, '/internal/v1/claims')).items[0];
    expect(item).toMatchObject({ state: 'answer', reason: 'fraud', amountMinor: 2000, currency: 'USD', answerBy: '2027-01-05T00:00:00.000Z', canAccept: true, things: [{ title: 'Course c1' }] });
    expect(item.facts.join(' ')).toContain('an online course from another member, "Course c1", 20.00 USD, paid on 24 December 2026');
    expect(item.facts.join(' ')).not.toMatch(/ama@example|usr_/);
    const url = `/internal/v1/claims/${(await claim()).id}`;
    expect((await send(s, url, { did: 'answer', note: 'no' })).statusCode).toBe(422);
    const done = (await send(s, url, { did: 'answer', note: 'The course was opened many times.', more: 'The course was opened on four days.' })).json();
    expect(done.items[0].state).toBe('waiting');
    expect(pay.answers).toHaveLength(1);
    expect(pay.answers[0]!.lines.at(-1)).toBe('The course was opened on four days.');
    expect((await send(s, url, { did: 'answer', note: 'Once more.' })).statusCode).toBe(409);
    expect(done.steps[0]).toMatchObject({ did: 'answer', note: 'The course was opened many times.' });
    await keepClaim(ctx(), { ...pay.bank.get(ref)!, state: 'won' });
    expect((await get(s, '/internal/v1/claims')).ended[0]).toMatchObject({ how: 'won' });
  });
  it('letting the buyer keep it ends it at once', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    await bank(o.ref);
    const s = await staff('staff@example.com');
    expect((await send(s, `/internal/v1/claims/${(await claim()).id}`, { did: 'accept', note: 'The seller never handed it over.' })).json().items).toEqual([]);
    expect((await row(o.id)).status).toBe('refunded');
    expect(await accounts()).toEqual({});
  });
  it('a partner that doesn’t take it changes nothing', async () => {
    const u = await member('ama@example.com');
    await bank((await buy(u, 'course', 'c1')).ref);
    const s = await staff('staff@example.com');
    pay.claims.answer = async () => { throw new Error('no answer'); };
    const url = `/internal/v1/claims/${(await claim()).id}`;
    expect((await send(s, url, { did: 'answer', note: 'Facts sent.' })).statusCode).toBe(503);
    expect((await get(s, '/internal/v1/claims')).items[0].state).toBe('answer');
    expect(await db.query('SELECT 1 FROM pay_claim_looks')).toHaveLength(0);
  });
  it('nobody decides on their own payment or sale, and only the right staff see it', async () => {
    const s = await staff('staff@example.com');
    await bank((await buy(s, 'course', 'c1')).ref);
    expect((await send(s, `/internal/v1/claims/${(await claim()).id}`, { did: 'accept', note: 'Mine, thank you.' })).statusCode).toBe(403);
    expect((await app.inject({ url: '/internal/v1/claims', headers: (await member('kofi@example.com')).h })).statusCode).toBe(404);
  });
  it('one that ended without a word waits for a person, once', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    const ref = await bank(o.ref, { state: 'look' });
    const s = await staff('staff@example.com');
    const url = `/internal/v1/claims/${(await claim()).id}`;
    expect((await send(s, url, { did: 'answer', note: 'Facts sent.' })).statusCode).toBe(409);
    expect((await send(s, url, { did: 'won', note: 'The dashboard shows the money is back.' })).json().items).toEqual([]);
    await keepClaim(ctx(), pay.bank.get(ref)!);
    expect(await claim()).toMatchObject({ ended: 'won' });
    expect((await row(o.id)).status).toBe('paid');
  });
});

describe('how YuhShi hears of it', () => {
  it('the hour finds what no notice told, and follows the open ones', async () => {
    const u = await member('ama@example.com');
    const o = await buy(u, 'course', 'c1');
    const c: BankClaim = { ref: 'test:du_9', paymentRef: o.ref, amount: null, state: 'answer', reason: 'other', asking: false, answerBy: null };
    pay.bank.set(c.ref, c);
    expect(await sweepClaims(ctx())).toEqual({ looked: 1, problems: 0 });
    pay.claims.since = async () => [];
    pay.bank.set(c.ref, { ...c, state: 'lost' });
    expect(await sweepClaims(ctx())).toEqual({ looked: 1, problems: 0 });
    expect(await claim()).toMatchObject({ ended: 'lost' });
  });
  it('a signed notice makes YuhShi ask the partner; a payment it doesn’t know waits for a person', async () => {
    await vault.put(vaultName('stripe', 'test', 'secretKey'), 'sk_test_x');
    await vault.put(vaultName('stripe', 'test', 'webhookSecret'), 'whsec_x');
    await db.query("INSERT INTO connections (connector_id, environment, fields_set, countries, last_test_ok, last_test_at, updated_by, updated_at) VALUES ('stripe', 'test', $1, $2, true, now(), 'usr_staff', now())", [['secretKey', 'webhookSecret'], ['US']]);
    const raw = JSON.stringify({ data: { object: { object: 'dispute', id: 'du_7' } } });
    const t = Math.floor(clock.getTime() / 1000);
    const post = (sig: string) => app.inject({ method: 'POST', url: '/webhooks/stripe', headers: { 'content-type': 'application/json', 'stripe-signature': sig }, payload: raw });
    pay.bank.set('stripe:du_7', { ref: 'stripe:du_7', paymentRef: null, amount: { minor: 900, currency: 'USD' }, state: 'answer', reason: 'other', asking: false, answerBy: null });
    expect((await post(`t=${t},v1=bad`)).statusCode).toBe(403);
    expect(await db.query('SELECT 1 FROM pay_claims')).toHaveLength(0);
    expect((await post(`t=${t},v1=${createHmac('sha256', 'whsec_x').update(`${t}.${raw}`).digest('hex')}`)).statusCode).toBe(200);
    const s = await staff('staff@example.com');
    expect((await get(s, '/internal/v1/claims')).items[0]).toMatchObject({ buyer: null, things: [], facts: [], amountMinor: 900 });
    expect((await send(s, `/internal/v1/claims/${(await claim()).id}`, { did: 'answer', note: 'Facts sent.' })).statusCode).toBe(409);
  });
});
