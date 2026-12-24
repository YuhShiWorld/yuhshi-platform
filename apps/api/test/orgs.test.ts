/** YuhBusiness: a business, its people, its seats and its YuhOrg plan (registers/business.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { entitlements } from '../src/entitlements';
import { leaveAllOrgs, endOrgPlans } from '../src/orgs';
import { sweepPlans, sweepRenewing } from '../src/modules/billing';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com' }) as unknown as AppContext;
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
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
const mutual = async (a: Who, b: Who) => {
  for (const [x, y] of [[a, b], [b, a]] as const) await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [x.userId, y.userId, clock.toISOString()]);
};
const call = (w: Who, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(payload ? { payload } : {}) });
const confirm = (w: Who) => db.query("UPDATE sessions SET confirmed_until = $2 WHERE user_id = $1", [w.userId, new Date(clock.getTime() + 600_000).toISOString()]);
async function days(n: number) {
  clock = new Date(clock.getTime() + n * 86_400_000);
  await db.query('UPDATE sessions SET expires_at = $1', [new Date(clock.getTime() + 86_400_000).toISOString()]);
}
let n = 0;
async function buy(w: Who, id: string): Promise<{ status: string; amountMinor: number }> {
  const p = (await call(w, 'GET', `/v1/pay/price?kind=org&id=${encodeURIComponent(id)}`)).json();
  const o = (await call(w, 'POST', '/v1/pay/orders', { kind: 'org', id, key: `org-key-${++n}`, seenMinor: p.amountMinor })).json();
  if (o.status === 'waiting') pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
  return (await call(w, 'GET', `/v1/pay/orders/${o.orderId}`)).json();
}
const price = async (w: Who, id: string) => (await call(w, 'GET', `/v1/pay/price?kind=org&id=${encodeURIComponent(id)}`)).json();
const planOf = (w: Who) => entitlements(ctx()).planOf(w.userId);
const make = async (w: Who, name = 'Casa Azul Studio') => (await call(w, 'POST', '/v1/orgs', { name, kind: 'media', country: 'BR', about: 'Short films about food.' })).json() as { id: string };
const see = async (w: Who, id: string) => (await call(w, 'GET', `/v1/orgs/${id}`)).json();
async function team(): Promise<{ o: Who; a: Who; b: Who; id: string }> {
  const [o, a, b] = [await member('owner@example.com'), await member('ana@example.com'), await member('ben@example.com')];
  await mutual(o, a);
  await mutual(o, b);
  const { id } = await make(o);
  await call(o, 'PUT', `/v1/orgs/${id}/seats`, { seats: 3 });
  await buy(o, `${id}|team|monthly`);
  return { o, a, b, id };
}
const join = async (o: Who, w: Who, id: string) => {
  expect((await call(o, 'POST', `/v1/orgs/${id}/people`, { userId: w.userId })).statusCode).toBe(200);
  expect((await call(w, 'POST', `/v1/orgs/${id}/answer`, { yes: true })).json()).toMatchObject({ joined: true });
};

describe('a business', () => {
  it('is made by an age-checked adult, up to 3, with a name that can’t look like YuhShi', async () => {
    const o = await member('owner@example.com');
    expect((await call(o, 'POST', '/v1/orgs', { name: 'YuhShi Support', kind: 'company' })).json()).toMatchObject({ field: 'name' });
    expect((await call(o, 'POST', '/v1/orgs', { name: 'Call +1 202 555 0123', kind: 'company' })).json()).toMatchObject({ field: 'name' });
    for (const name of ['One', 'Two', 'Three']) await make(o, name);
    expect((await call(o, 'POST', '/v1/orgs', { name: 'Four', kind: 'company' })).statusCode).toBe(409);
    await db.query('UPDATE users SET age_checked_at = NULL');
    expect((await call(o, 'POST', '/v1/orgs', { name: 'Five', kind: 'company' })).json()).toMatchObject({ field: 'age' });
  });
  it('is nothing to anyone outside it', async () => {
    const { id, a } = await team();
    for (const [m, url, body] of [['GET', `/v1/orgs/${id}`], ['GET', `/v1/orgs/${id}/plans`], ['PUT', `/v1/orgs/${id}/seats`, { seats: 9 }], ['DELETE', `/v1/orgs/${id}`]] as const) expect((await call(a, m, url, body)).statusCode).toBe(404);
    expect((await call(a, 'GET', `/v1/pay/price?kind=org&id=${encodeURIComponent(`${id}|team|monthly`)}`)).statusCode).toBe(404);
  });
});

describe('YuhOrg', () => {
  it('costs the locked price for each seat, in the owner’s price band', async () => {
    const o = await member('owner@example.com');
    const { id } = await make(o);
    await call(o, 'PUT', `/v1/orgs/${id}/seats`, { seats: 3 });
    expect(await price(o, `${id}|team|monthly`)).toMatchObject({ amountMinor: 7500, renews: 'monthly', eachMinor: 7500 });
    expect(await price(o, `${id}|business|yearly`)).toMatchObject({ amountMinor: 112_200 });
    await call(o, 'PUT', `/v1/orgs/${id}/seats`, { seats: 21 });
    expect((await call(o, 'GET', `/v1/orgs/${id}/plans`)).json().items.find((i: { id: string }) => i.id === `${id}|team|monthly`)).toMatchObject({ note: expect.stringMatching(/2 to 20 seats/) });
    await call(o, 'PUT', `/v1/orgs/${id}/seats`, { seats: 1 });
    expect((await price(o, `${id}|team|monthly`)).message).toMatch(/2 to 20 seats/);
  });
  it('gives every seat Max’s features and nothing of anyone’s own is lost', async () => {
    const { o, a, b, id } = await team();
    expect(await planOf(o)).toBe('team');
    await db.query("INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, status, environment, client_key, created_at) VALUES ('ord_x', $1, 'plan', 'plus:monthly', 'x', 1, 'USD', 'paid', 'test', 'k', now())", [a.userId]);
    await db.query("INSERT INTO pay_plans (user_id, plan, period, started_at, ends_at, paid_minor, order_id) VALUES ($1, 'plus', 'monthly', $2, '2027-01-20', 999, 'ord_x')", [a.userId, clock.toISOString()]);
    await db.query("UPDATE users SET pass_plan = 'plus' WHERE id = $1", [a.userId]);
    // Given by YuhShi without a payment.
    await db.query("UPDATE users SET pass_plan = 'pro' WHERE id = $1", [b.userId]);
    await join(o, a, id);
    await join(o, b, id);
    expect([await planOf(a), await planOf(b)]).toEqual(['team', 'team']);
    expect(await entitlements(ctx()).owns(a.userId, 'plan', 'max')).toBe(true);
    expect((await call(a, 'GET', '/v1/pay/plans')).json()).toMatchObject({ plan: 'team', seatIn: 'Casa Azul Studio' });
    expect((await call(a, 'DELETE', `/v1/orgs/${id}/people/me`)).statusCode).toBe(200);
    expect(await planOf(a)).toBe('plus');
    expect((await call(o, 'DELETE', `/v1/orgs/${id}/people/${b.userId}`)).statusCode).toBe(200);
    expect(await planOf(b)).toBe('pro');
  });
  it('someone’s own Max stays Max', async () => {
    const { o, a, id } = await team();
    await db.query("INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, status, environment, client_key, created_at) VALUES ('ord_x', $1, 'plan', 'max:monthly', 'x', 1, 'USD', 'paid', 'test', 'k', now())", [a.userId]);
    await db.query("INSERT INTO pay_plans (user_id, plan, period, started_at, ends_at, paid_minor, order_id) VALUES ($1, 'max', 'monthly', $2, '2026-12-20', 3499, 'ord_x')", [a.userId, clock.toISOString()]);
    await db.query("UPDATE users SET pass_plan = 'max' WHERE id = $1", [a.userId]);
    await join(o, a, id);
    expect(await planOf(a)).toBe('max');
    await days(20);
    await sweepPlans(ctx());
    expect(await planOf(a)).toBe('team');
  });
  it('more seats are paid for the days that are left; fewer start with the next period', async () => {
    const { o, id } = await team();
    await days(15.5);
    // Half of a 31-day month is left: half of $25 for each seat.
    expect((await price(o, `${id}|seats|2`)).amountMinor).toBe(2500);
    expect((await call(o, 'PUT', `/v1/orgs/${id}/seats`, { seats: 5 })).json()).toMatchObject({ field: 'add' });
    await buy(o, `${id}|seats|2`);
    expect(await see(o, id)).toMatchObject({ plan: { seats: 5 }, seatsNext: 5 });
    expect((await price(o, `${id}|seats|16`)).message).toMatch(/up to 20 seats/);
    expect((await call(o, 'PUT', `/v1/orgs/${id}/seats`, { seats: 2 })).json()).toMatchObject({ plan: { seats: 5 }, seatsNext: 2 });
    expect((await buy(o, `${id}|team|monthly`)).amountMinor).toBe(5000);
    expect(await see(o, id)).toMatchObject({ plan: { seats: 5, laterSeats: 2, endsAt: '2027-02-01T10:00:00.000Z' } });
    await days(20);
    expect((await see(o, id)).plan).toMatchObject({ seats: 2, laterSeats: null });
  });
  it('moving to Business takes off what is unused; moving back waits', async () => {
    const { o, id } = await team();
    await days(15.5);
    expect(await price(o, `${id}|business|monthly`)).toMatchObject({ amountMinor: 3 * 3900 - 3750, eachMinor: 3 * 3900 });
    await buy(o, `${id}|business|monthly`);
    expect(await planOf(o)).toBe('business');
    expect((await price(o, `${id}|team|monthly`)).message).toMatch(/when your plan ends/);
    expect((await call(o, 'GET', '/v1/me/paying')).json().renewals.map((r: { id: string }) => r.id)).toEqual([`${id}|business|monthly`]);
  });
  it('ends on its day; the team stays and works again with a new plan', async () => {
    const { o, a, id } = await team();
    await join(o, a, id);
    await days(31);
    expect(await endOrgPlans(db, clock)).toEqual({ ended: 1 });
    expect([await planOf(o), await planOf(a)]).toEqual(['free', 'free']);
    expect(await see(a, id)).toMatchObject({ plan: null, people: [{ role: 'owner' }, { role: 'member' }] });
    await buy(o, `${id}|team|monthly`);
    expect(await planOf(a)).toBe('team');
  });
  it('tells its owner before it ends, like any plan', async () => {
    const { o } = await team();
    await days(25);
    await sweepRenewing(ctx());
    expect((await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind = 'ends-soon'", [o.userId]))).toHaveLength(1);
  });
});

describe('the team', () => {
  it('only takes people who keep up both ways, say yes themselves, and fit the seats', async () => {
    const { o, a, b, id } = await team();
    const [c, d] = [await member('c@example.com'), await member('d@example.com')];
    await mutual(o, d);
    expect((await call(o, 'POST', `/v1/orgs/${id}/people`, { userId: c.userId })).statusCode).toBe(403);
    await call(o, 'POST', `/v1/orgs/${id}/people`, { userId: a.userId });
    expect(await planOf(a)).toBe('free');
    expect((await call(a, 'GET', '/v1/orgs')).json().orgs).toMatchObject([{ id, asked: true, owner: { userId: o.userId } }]);
    expect((await call(a, 'GET', `/v1/orgs/${id}`)).statusCode).toBe(404);
    await call(o, 'POST', `/v1/orgs/${id}/people`, { userId: b.userId });
    expect((await call(o, 'POST', `/v1/orgs/${id}/people`, { userId: d.userId })).json()).toMatchObject({ field: 'seats' });
    expect((await call(b, 'POST', `/v1/orgs/${id}/answer`, { yes: false })).json()).toMatchObject({ joined: false });
    expect((await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1", [a.userId])).map((x) => x.kind)).toContain('org-invite');
  });
  it('a member sees the team and never the price, the end or the owner’s orders; roles only do what they may', async () => {
    const { o, a, b, id } = await team();
    await join(o, a, id);
    await join(o, b, id);
    const seen = await see(a, id);
    expect(seen.selling).toBeUndefined();
    expect(seen.plan).toEqual({ tier: 'team', period: 'monthly', seats: 3 });
    expect((await call(a, 'DELETE', `/v1/orgs/${id}/people/${b.userId}`)).statusCode).toBe(403);
    await call(o, 'PUT', `/v1/orgs/${id}/people/${a.userId}`, { role: 'admin' });
    expect((await call(a, 'PUT', `/v1/orgs/${id}/people/${b.userId}`, { role: 'admin' })).statusCode).toBe(403);
    expect((await call(a, 'DELETE', `/v1/orgs/${id}/people/${o.userId}`)).statusCode).toBe(403);
    expect((await call(a, 'GET', `/v1/orgs/${id}/plans`)).statusCode).toBe(403);
    expect((await call(a, 'DELETE', `/v1/orgs/${id}/people/${b.userId}`)).statusCode).toBe(200);
    expect((await call(o, 'DELETE', `/v1/orgs/${id}/people/me`)).statusCode).toBe(409);
  });
  it('can be handed over after confirming it’s you; the time that is paid goes with it', async () => {
    const { o, a, id } = await team();
    await join(o, a, id);
    expect((await call(o, 'PUT', `/v1/orgs/${id}/people/${a.userId}`, { role: 'owner' })).json().code).toBe('confirmNeeded');
    await confirm(o);
    expect((await call(o, 'PUT', `/v1/orgs/${id}/people/${a.userId}`, { role: 'owner' })).json()).toMatchObject({ role: 'admin' });
    expect((await call(o, 'GET', '/v1/me/paying')).json().renewals).toEqual([]);
    expect((await call(a, 'GET', '/v1/me/paying')).json().renewals).toMatchObject([{ id: `${id}|team|monthly`, on: false, endsAt: '2027-01-01T10:00:00.000Z' }]);
    await buy(a, `${id}|team|monthly`);
    expect((await see(a, id)).plan.endsAt).toBe('2027-02-01T10:00:00.000Z');
    expect((await call(a, 'GET', '/v1/me/paying')).json().renewals).toMatchObject([{ endsAt: '2027-02-01T10:00:00.000Z' }]);
  });
  it('an owner who leaves YuhShi hands it to an admin; without one it closes', async () => {
    const { o, a, b, id } = await team();
    await join(o, a, id);
    await join(o, b, id);
    await call(o, 'PUT', `/v1/orgs/${id}/people/${b.userId}`, { role: 'admin' });
    expect(await leaveAllOrgs(db, o.userId, clock)).toEqual([{ orgId: id, to: b.userId }]);
    expect(await see(b, id)).toMatchObject({ role: 'owner', used: 2 });
    expect(await planOf(a)).toBe('team');
    expect(await leaveAllOrgs(db, b.userId, clock)).toEqual([]);
    expect(await planOf(a)).toBe('free');
    expect(await db.query('SELECT 1 FROM orgs')).toEqual([]);
  });
  it('closes only after confirming, and everyone has their own plan again', async () => {
    const { o, a, id } = await team();
    await join(o, a, id);
    expect((await call(o, 'DELETE', `/v1/orgs/${id}`)).json().code).toBe('confirmNeeded');
    await confirm(o);
    expect((await call(o, 'DELETE', `/v1/orgs/${id}`)).statusCode).toBe(200);
    expect([await planOf(o), await planOf(a)]).toEqual(['free', 'free']);
  });
});
