/** YuhPartners: links, whose customer a payment is, the shares, and what a partner may see (registers/yuhpartners.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { accountName } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, type BankClaim } from '@yuhshi/providers';
import { countsUntil, linkDays, monthStart, shareOf } from '@yuhshi/registers/yuhpartners';
import { keepClaim } from '../src/bank-claims';
import { sweepShares } from '../src/partner-shares';
import { readyMoney } from '../src/payouts';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com' }) as unknown as AppContext;
beforeEach(async () => {
  clock = new Date('2026-12-05T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock } as unknown as Parameters<typeof buildServer>[0]);
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { id: string; h: { authorization: string } };
async function member(name: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $3, country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2, age_checked_at = $2 WHERE id = $1", [r.userId, clock.toISOString(), name]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', now())", [name, r.userId]);
  await db.query("UPDATE sessions SET expires_at = '2030-01-01' WHERE user_id = $1", [r.userId]);
  return { id: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
async function staffer(): Promise<Who> {
  const s = await member('esi');
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', now())", [s.id]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.id]);
  return s;
}
const call = (w: Who | null, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, ...(w ? { headers: w.h } : {}), ...(payload ? { payload } : {}) });
const get = async (w: Who | null, url: string) => (await call(w, 'GET', url)).json();
const WORDS = 'I teach Twi on my own site, https://twiwithama.com, and my students ask me where to practise.';
const ask = (w: Who, programme: string, more: object = {}) => call(w, 'POST', '/v1/partners', { programme, words: WORDS, rules: true, ...more });
async function decide(s: Who, did: string, more: object = {}, person?: string) {
  const i = (await get(s, '/internal/v1/yuhpartners')).items.find((x: { person: string }) => !person || x.person === person);
  return call(s, 'POST', `/internal/v1/yuhpartners/${i.id}`, { did, at: i.at, ...more });
}
let n = 0;
async function buy(w: Who, kind: string, id: string): Promise<{ id: string; ref: string }> {
  const p = await get(w, `/v1/pay/price?kind=${kind}&id=${encodeURIComponent(id)}`);
  const o = (await call(w, 'POST', '/v1/pay/orders', { kind, id, key: `partner-key-${++n}`, seenMinor: p.amountMinor })).json();
  const ref = (await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r;
  pay.succeed(ref);
  expect((await get(w, `/v1/pay/orders/${o.orderId}`)).status).toBe('paid');
  return { id: o.orderId, ref };
}
const business = async (w: Who, name: string) => ((await call(w, 'POST', '/v1/orgs', { name, kind: 'media', country: 'US', about: 'Films about food.' })).json() as { id: string }).id;
/** A partner who is in, and their code. */
async function partner(s: Who, name: string, programme = 'affiliate'): Promise<Who & { code: string }> {
  const w = await member(name);
  const orgId = programme === 'reseller' ? await business(w, `${name} Agency`) : undefined;
  expect((await ask(w, programme, { orgId })).statusCode).toBe(200);
  expect((await decide(s, 'approve', {}, name)).statusCode).toBe(200);
  return { ...w, code: (await get(w, '/v1/partners')).places[0].link.split('/').pop() };
}
const through = (w: Who, code: string) => call(w, 'POST', '/v1/partners/through', { code });
const to = (iso: string) => void (clock = new Date(iso));
const shares = () => db.query<{ part: string; base_minor: number; amount_minor: number; state: string }>('SELECT part, base_minor, amount_minor, state FROM partner_shares ORDER BY due_at, part');
const ready = async (w: Who) => (await readyMoney(db, w.id)).sales;
const even = async () => expect(await db.query('SELECT posting FROM pay_ledger GROUP BY posting HAVING sum(amount_minor) <> 0')).toEqual([]);

describe('the rules in numbers', () => {
  it('are the approved ones, never rounded up', () => {
    expect([shareOf('affiliate', 1499), shareOf('reseller', 7499), shareOf('integration', 9999)]).toEqual([374, 1499, 0]);
    expect(linkDays).toBe(90);
    expect(countsUntil('affiliate', new Date('2026-12-05T10:00:00Z'))?.toISOString()).toBe('2027-12-05T10:00:00.000Z');
    expect(countsUntil('reseller', new Date())).toBeNull();
    expect(monthStart(new Date('2027-01-31T23:59:59Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('becoming a partner', () => {
  it('is asked for, answered by a person, and gives a link only then', async () => {
    const [ama, s] = [await member('ama'), await staffer()];
    expect((await ask(ama, 'friend')).json().field).toBe('programme');
    expect((await ask(ama, 'affiliate', { words: 'Hi' })).json().field).toBe('words');
    expect((await ask(ama, 'affiliate', { words: 'Call me on +1 202 555 0123 and I will tell everybody about it' })).json().field).toBe('words');
    expect((await ask(ama, 'affiliate', { rules: false })).json().field).toBe('rules');
    expect((await ask(ama, 'reseller')).json().field).toBe('orgId');
    expect((await ask(ama, 'affiliate')).json()).toMatchObject({ places: [{ programme: 'affiliate', state: 'waiting', link: null, percent: 25 }], months: [] });
    expect((await decide(s, 'decline')).json().field).toBe('reason');
    await decide(s, 'decline', { reason: 'unclear', note: 'Where do you teach?' });
    expect((await get(ama, '/v1/partners')).places[0]).toMatchObject({ state: 'declined', reason: 'unclear', note: 'Where do you teach?', link: null });
    clock = new Date(clock.getTime() + 60_000);
    await ask(ama, 'affiliate');
    await decide(s, 'approve');
    const [p] = (await get(ama, '/v1/partners')).places;
    expect(p).toMatchObject({ state: 'in', reason: null, note: null, link: expect.stringMatching(/^https:\/\/yuhshi\.com\/partner\/[2-9a-z]{8}$/) });
    expect((await ask(ama, 'affiliate')).statusCode).toBe(409);
    expect(await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'partner-answered'", [ama.id])).toHaveLength(2);
    // The page behind the link: the name and the share, never an id.
    const page = await call(null, 'GET', `/v1/public/partners/${p.link.split('/').pop()}`);
    expect(page.json().partner).toEqual({ name: 'ama', programme: 'affiliate', percent: 25 });
    expect((await call(null, 'GET', '/v1/public/partners/zzzz2222')).statusCode).toBe(404);
    expect((await call(ama, 'GET', '/internal/v1/yuhpartners')).statusCode).toBe(404);
  });
  it('is never decided by the person themself, nor on a page that has changed', async () => {
    const s = await staffer();
    await ask(s, 'integration');
    const [i] = (await get(s, '/internal/v1/yuhpartners')).items;
    expect(i.canAct).toBe(false);
    expect((await decide(s, 'approve')).statusCode).toBe(403);
    const ama = await member('ama');
    await ask(ama, 'integration');
    // Building something together is answered in words.
    expect((await decide(s, 'approve', {}, 'ama')).json().field).toBe('note');
    expect((await decide(s, 'approve', { note: 'We write to you in YuhSupport this week.', at: '2020-01-01T00:00:00.000Z' }, 'ama')).statusCode).toBe(409);
    expect((await decide(s, 'approve', { note: 'We write to you in YuhSupport this week.' }, 'ama')).statusCode).toBe(200);
    expect((await get(ama, '/v1/partners')).places[0]).toMatchObject({ state: 'in', link: null });
  });
});

describe('an affiliate', () => {
  it('has a quarter of the first year, a month at a time, from 30 days on, and never learns who', async () => {
    const s = await staffer();
    const ama = await partner(s, 'ama');
    const kofi = await member('kofi');
    expect((await through(kofi, ama.code)).statusCode).toBe(200);
    expect((await get(kofi, '/v1/partners/through')).through).toMatchObject({ name: 'ama', percent: 25, paid: false });
    await buy(kofi, 'plan', 'plus:monthly');
    expect(await shares()).toEqual([{ part: 'partner', base_minor: 999, amount_minor: 249, state: 'waiting' }]);
    expect((await get(kofi, '/v1/partners/through')).through).toMatchObject({ paid: true, until: '2027-12-05T10:00:00.000Z' });
    // Paid on 5 December: old enough on 4 January, so it is added on 1 February.
    for (const day of ['2026-12-31T23:00:00Z', '2027-01-20T10:00:00Z', '2027-01-31T23:00:00Z']) {
      to(day);
      expect(await sweepShares(ctx())).toEqual({ added: 0, dropped: 0 });
    }
    to('2027-02-01T00:30:00Z');
    expect(await sweepShares(ctx())).toEqual({ added: 1, dropped: 0 });
    expect(await sweepShares(ctx())).toEqual({ added: 0, dropped: 0 });
    expect(await ready(ama)).toBe(249);
    await even();
    expect(await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'partner-share'", [ama.id])).toHaveLength(1);
    const seen = await call(ama, 'GET', '/v1/partners');
    expect(seen.json()).toMatchObject({ months: [{ month: '2027-02', usdMinor: 249 }], places: [{ paying: null }] });
    expect(seen.body).not.toContain('kofi');
    expect(seen.body).not.toContain(kofi.id);
    // After the first year nothing more is counted.
    to('2027-12-06T10:00:00Z');
    await db.query('DELETE FROM pay_plans');
    await buy(kofi, 'plan', 'pro:monthly');
    expect(await shares()).toHaveLength(1);
    // How many pay is said from five on.
    for (let i = 0; i < 5; i++) await db.query('INSERT INTO partner_customers (org_id, place_id, first_at) SELECT $1, id, now() FROM partners', [`org_${i}`]);
    expect((await get(ama, '/v1/partners')).places[0].paying).toBe(5);
  });
  it('only for someone new to paying, in time, from another person, and by the newest link', async () => {
    const s = await staffer();
    const [ama, yaw] = [await partner(s, 'ama'), await partner(s, 'yaw')];
    // Her own link.
    expect((await through(ama, ama.code)).statusCode).toBe(404);
    // Someone who has paid before.
    const old = await member('old');
    await buy(old, 'plan', 'plus:monthly');
    await through(old, ama.code);
    expect((await get(old, '/v1/partners/through')).through).toBeNull();
    // The newest link.
    const kofi = await member('kofi');
    await through(kofi, ama.code);
    await through(kofi, yaw.code);
    expect((await get(kofi, '/v1/partners/through')).through.name).toBe('yaw');
    // Too late.
    const late = await member('late');
    await through(late, ama.code);
    clock = new Date(clock.getTime() + 91 * 86_400_000);
    expect((await get(late, '/v1/partners/through')).through).toBeNull();
    await buy(late, 'plan', 'plus:monthly');
    expect(await shares()).toEqual([]);
  });
  it('earns nothing more once the customer ends it, and is not told', async () => {
    const s = await staffer();
    const ama = await partner(s, 'ama');
    const kofi = await member('kofi');
    await through(kofi, ama.code);
    await buy(kofi, 'plan', 'plus:monthly');
    await call(kofi, 'DELETE', '/v1/partners/through');
    expect((await get(kofi, '/v1/partners/through')).through).toBeNull();
    clock = new Date(clock.getTime() + 25 * 86_400_000);
    await buy(kofi, 'plan', 'plus:monthly');
    expect(await shares()).toHaveLength(1);
    // The same link doesn't start it again.
    await through(kofi, ama.code);
    expect((await get(kofi, '/v1/partners/through')).through).toBeNull();
    expect(await db.query('SELECT 1 FROM notifications WHERE user_id = $1', [ama.id])).toHaveLength(1);
  });
  it('has no share of money that went back, and keeps what was sent before a bank took it', async () => {
    const s = await staffer();
    const ama = await partner(s, 'ama');
    const [one, two, three] = [await member('one'), await member('two'), await member('three')];
    const orders = [];
    for (const w of [one, two, three]) {
      await through(w, ama.code);
      orders.push(await buy(w, 'plan', 'plus:monthly'));
    }
    await db.query("UPDATE pay_orders SET status = 'refunded' WHERE id = $1", [orders[0]!.id]);
    const bank = async (o: { ref: string }, state: BankClaim['state']) => {
      const c: BankClaim = { ref: `test:du_${o.ref}`, paymentRef: o.ref, amount: null, state, reason: 'fraud', asking: false, answerBy: null };
      pay.bank.set(c.ref, c);
      await keepClaim(ctx(), c);
    };
    await bank(orders[1]!, 'answer');
    to('2027-02-01T00:30:00Z');
    // The second waits for the bank.
    expect(await sweepShares(ctx())).toEqual({ added: 1, dropped: 1 });
    expect(await ready(ama)).toBe(249);
    await bank(orders[1]!, 'lost');
    to('2027-03-01T00:30:00Z');
    expect(await sweepShares(ctx())).toEqual({ added: 0, dropped: 0 });
    // The third is asked back after it was added: it waits, and then ends with it.
    await bank(orders[2]!, 'answer');
    expect(await ready(ama)).toBe(0);
    await bank(orders[2]!, 'won');
    expect(await ready(ama)).toBe(249);
    // Sent already: hers.
    await db.query("UPDATE pay_seller_credits SET status = 'paid' WHERE part <> ''");
    pay.bank.clear();
    const again: BankClaim = { ref: 'test:du_again', paymentRef: orders[2]!.ref, amount: null, state: 'lost', reason: 'fraud', asking: false, answerBy: null };
    await keepClaim(ctx(), again);
    await even();
    expect(await db.query("SELECT sum(amount_minor)::int AS n FROM pay_ledger WHERE account = $1", [accountName('user', 'ready', ama.id)])).toEqual([{ n: -249 }]);
  });
  it('who is paused earns nothing new and what waits is held; ended for breaking the rules, it is gone', async () => {
    const s = await staffer();
    const ama = await partner(s, 'ama');
    const [kofi, efua] = [await member('kofi'), await member('efua')];
    await through(kofi, ama.code);
    await through(efua, ama.code);
    await buy(kofi, 'plan', 'plus:monthly');
    await decide(s, 'pause', { reason: 'spam' });
    expect((await call(null, 'GET', `/v1/public/partners/${ama.code}`)).statusCode).toBe(404);
    await buy(efua, 'plan', 'plus:monthly');
    to('2027-02-01T00:30:00Z');
    expect(await sweepShares(ctx())).toEqual({ added: 0, dropped: 0 });
    await decide(s, 'end', { reason: 'spam' });
    expect(await shares()).toEqual([expect.objectContaining({ state: 'dropped' })]);
    expect((await ask(ama, 'affiliate')).statusCode).toBe(409);
  });
  it('who leaves still gets the shares of payments already made', async () => {
    const s = await staffer();
    const ama = await partner(s, 'ama');
    const kofi = await member('kofi');
    await through(kofi, ama.code);
    await buy(kofi, 'plan', 'plus:monthly');
    const [p] = (await get(ama, '/v1/partners')).places;
    expect((await call(kofi, 'POST', `/v1/partners/${p.id}/leave`)).statusCode).toBe(409);
    expect((await call(ama, 'POST', `/v1/partners/${p.id}/leave`)).json().places[0].state).toBe('ended');
    to('2027-02-01T00:30:00Z');
    expect(await sweepShares(ctx())).toEqual({ added: 1, dropped: 0 });
  });
});

describe('a reseller', () => {
  it('has a fifth of what a business it brought pays, for as long as it stays, and of the ads that were really shown', async () => {
    const s = await staffer();
    const ama = await partner(s, 'ama', 'reseller');
    const o = await member('client');
    await through(o, ama.code);
    const org = await business(o, 'Casa Azul');
    expect((await get(o, `/v1/partners/through?org=${org}`)).through).toMatchObject({ name: 'ama Agency', percent: 20 });
    // Their own YuhPass isn't a reseller's.
    await buy(o, 'plan', 'plus:monthly');
    expect(await shares()).toEqual([]);
    await buy(o, 'org', `${org}|team|monthly`);
    expect(await shares()).toEqual([{ part: 'partner', base_minor: 5000, amount_minor: 1000, state: 'waiting' }]);
    expect((await get(o, `/v1/partners/through?org=${org}`)).through).toMatchObject({ paid: true, until: null });
    const ads = await buy(o, 'ads', `${org}|money|5000`);
    expect(await shares()).toHaveLength(1);
    // Shown so far: 12 dollars in December, 8 more in January; what isn't used is never counted.
    await db.query('UPDATE ad_money SET posted_cents = 1200, left_milli = 3800000 WHERE order_id = $1', [ads.id]);
    to('2027-01-01T00:30:00Z');
    expect(await sweepShares(ctx())).toEqual({ added: 1, dropped: 0 });
    expect(await ready(ama)).toBe(240);
    await db.query('UPDATE ad_money SET posted_cents = 2000 WHERE order_id = $1', [ads.id]);
    expect(await sweepShares(ctx())).toEqual({ added: 0, dropped: 0 });
    to('2027-02-01T00:30:00Z');
    expect(await sweepShares(ctx())).toEqual({ added: 2, dropped: 0 });
    expect(await ready(ama)).toBe(240 + 160 + 1000);
    await even();
    expect((await get(ama, '/v1/partners')).months).toEqual([{ month: '2027-02', usdMinor: 1160 }, { month: '2027-01', usdMinor: 240 }]);
    // Years later, still.
    to('2029-02-01T00:30:00Z');
    await db.query('DELETE FROM org_plans');
    await buy(o, 'org', `${org}|team|monthly`);
    expect(await shares()).toHaveLength(4);
    // Only its owner sees or ends it.
    expect((await call(ama, 'GET', `/v1/partners/through?org=${org}`)).statusCode).toBe(404);
  });
});
