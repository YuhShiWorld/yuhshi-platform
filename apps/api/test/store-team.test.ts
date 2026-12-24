/** Apps for the people in a business (registers/store.v1.json team; src/store/team.ts). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { periodEnd } from '@yuhshi/registers/billing';
import { teamItem, teamItemId } from '@yuhshi/registers/store';
import { onOrderMoney } from '../src/market/orders';
import { sweepOrders as sweepPayments } from '../src/modules/billing';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
let files: MemoryFileStore;
const images = new TestImageScanner();
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  files = new MemoryFileStore();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: images }, siteOrigin: 'https://yuhshi.com', now: () => clock, files });
});
afterEach(async () => {
  onOrderMoney(null);
  await app.close();
  await db.close();
});

type T = { userId: string; sessionToken: string };
const call = (w: T, method: 'GET' | 'POST' | 'PUT', url: string, payload?: Record<string, unknown>) => app.inject({ method, url, headers: { authorization: `Bearer ${w.sessionToken}` }, ...(method === 'GET' ? {} : { payload: payload ?? {} }) });
async function member(name: string): Promise<T> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const who = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as T;
  await db.query("UPDATE users SET age_checked_at = $2, country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2 WHERE id = $1", [who.userId, clock.toISOString()]);
  return who;
}
/** An approved app; making and checking one is tested in store.test.ts. */
async function appBy(dev: T, id: string, price: object) {
  await db.query("INSERT INTO store_developers (user_id, name, rules_at) VALUES ($1, 'LinguaWorks', now()) ON CONFLICT DO NOTHING", [dev.userId]);
  await db.query("INSERT INTO market_sellers (user_id, identity_at, approved_at) VALUES ($1, now(), now()) ON CONFLICT DO NOTHING", [dev.userId]);
  const live = { kind: 'mini-app', category: 'business', name: id === 'app_paid1' ? 'Shift Planner' : 'Word Cards', line: 'Plan the week together', about: 'About this app.', uses: ['languages'], keeps: 'Your week', languages: ['en'], lite: true, offline: 'yes', price, family: false, address: null, returns: [], code_key: null, code_bytes: 1, icon: null, pictures: [] };
  await db.query("INSERT INTO store_apps (id, owner_id, code, kind, category, name, state, live, listed_at, created_at, updated_at) VALUES ($1, $2, $3, 'mini-app', 'business', $4, 'listed', $5, now(), now(), now())", [id, dev.userId, id === 'app_paid1' ? 'k7fq2m9x' : 'r4tw8hzn', live.name, JSON.stringify(live)]);
  return id;
}
async function set(price: object = { way: 'once', amount: 500 }, plan = true) {
  const [dev, ama, kofi, esi, out] = [await member('dev'), await member('ama'), await member('kofi'), await member('esi'), await member('out')];
  const id = await appBy(dev, 'app_paid1', price);
  await db.query("INSERT INTO orgs (id, owner_id, name, kind, created_at) VALUES ('org_1', $1, 'Okafor Foods', 'company', now())", [ama.userId]);
  await db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ('org_1', $1, 'owner', 'in', now()), ('org_1', $2, 'member', 'in', now()), ('org_1', $3, 'admin', 'in', now())", [ama.userId, kofi.userId, esi.userId]);
  if (plan) await givePlan(ama);
  return { dev, ama, kofi, esi, out, id };
}
async function givePlan(o: T) {
  await db.query("INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, status, environment, client_key, created_at) VALUES ('ord_plan', $1, 'org', 'org_1|team|monthly', 'x', 1, 'USD', 'paid', 'test', 'kkkkkkkk', now())", [o.userId]);
  await db.query("INSERT INTO org_plans (org_id, tier, period, seats, seat_minor, started_at, ends_at, order_id) VALUES ('org_1', 'team', 'yearly', 5, 1, $1, '2027-11-30', 'ord_plan')", [clock.toISOString()]);
}
const T1 = '/v1/store/teams/org_1';
const allow = (w: T, id: string, state: string | null = 'allowed') => call(w, 'PUT', `${T1}/apps/${id}`, { state });
const take = (w: T, id: string) => call(w, 'POST', `${T1}/apps/${id}/take`);
const page = async (w: T, id: string) => (await call(w, 'GET', `/v1/store/apps/${id}`)).json().app;
const price = async (w: T, item: string) => (await call(w, 'GET', `/v1/pay/price?kind=app&id=${encodeURIComponent(item)}`)).json();
let key = 0;
async function buy(w: T, item: string) {
  const seenMinor = (await price(w, item)).amountMinor;
  const o = (await call(w, 'POST', '/v1/pay/orders', { kind: 'app', id: item, key: `team-key-${++key}`, seenMinor })).json();
  pay.succeed((await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.partner_ref);
  await sweepPayments({ db, now: () => clock, files, environment: 'test', providers: { imageScan: images, payments: pay } } as unknown as AppContext);
  return (await call(w, 'GET', `/v1/pay/orders/${o.orderId}`)).json();
}

describe('apps for a business', () => {
  it('reads only its own way of asking for places', () => {
    expect(teamItem(teamItemId('app_a1', 'org_b2', 5, 2))).toEqual({ id: 'app_a1|org_b2|5|2', appId: 'app_a1', orgId: 'org_b2', n: 5 });
    for (const bad of ['app_a1', 'app_a1|org_b2|0|1', 'app_a1|org_b2|5', 'app_a1|org_b2|1001|1', 'app_a1|org_b2|5|1|1']) expect(teamItem(bad)).toBeNull();
  });

  it('is chosen by its owner or an admin, with a YuhOrg plan, and is nothing to anyone outside', async () => {
    const { ama, kofi, esi, out, id } = await set(undefined, false);
    expect((await allow(ama, id)).json()).toMatchObject({ field: 'plan' });
    await givePlan(ama);
    expect((await allow(kofi, id)).statusCode).toBe(403);
    expect((await allow(out, id)).statusCode).toBe(404);
    expect((await call(kofi, 'GET', T1)).statusCode).toBe(403);
    expect((await allow(ama, id, 'banned')).json()).toMatchObject({ field: 'state' });
    expect((await allow(esi, id)).json().item).toMatchObject({ state: 'allowed', places: 0, used: 0 });
    // What was paid for is the owner's alone.
    expect((await call(esi, 'GET', T1)).json().items[0]).not.toHaveProperty('lines');
    expect((await call(ama, 'GET', T1)).json().items[0]).toMatchObject({ next: 1, lines: [] });
    expect((await page(ama, id)).teams).toEqual([{ id: 'org_1', name: 'Okafor Foods' }]);
    expect((await page(kofi, id)).teams).toEqual([]);
  });

  it('sells its places in one payment to the owner alone, and each person takes one themselves', async () => {
    const { ama, kofi, esi, out, id } = await set();
    const two = teamItemId(id, 'org_1', 2, 1);
    expect((await price(ama, two)).message).toMatch(/Allow this app/);
    await allow(ama, id);
    expect((await price(esi, two)).message).toMatch(/Only the owner/);
    expect(await price(ama, two)).toMatchObject({ title: 'Shift Planner, Okafor Foods', amountMinor: 1000 });
    expect((await take(kofi, id)).statusCode).toBe(409);
    expect((await buy(ama, two)).status).toBe('paid');
    expect(await db.query('SELECT buyer_id, amount, seller_gets FROM market_orders')).toEqual([{ buyer_id: ama.userId, amount: 1000, seller_gets: 900 }]);
    // Paying gives nobody the app by itself, the owner included.
    expect(await db.query('SELECT 1 FROM store_installs')).toEqual([]);
    expect((await call(kofi, 'GET', '/v1/store/mine')).json().teams).toMatchObject([{ id: 'org_1', name: 'Okafor Foods', items: [{ id }] }]);
    expect((await page(kofi, id)).teamHas).toEqual({ id: 'org_1', name: 'Okafor Foods' });
    expect((await page(out, id)).teamHas).toBeNull();
    expect((await take(out, id)).statusCode).toBe(404);
    expect((await take(kofi, id)).statusCode).toBe(200);
    expect((await page(kofi, id)).install).toMatchObject({ mayUse: true, team: 'Okafor Foods', orderId: null, allowed: [] });
    expect((await take(esi, id)).statusCode).toBe(200);
    expect((await take(ama, id)).json().message).toMatch(/All the places are taken/);
    const seen = await call(ama, 'GET', T1);
    expect(seen.json().items[0]).toMatchObject({ places: 2, used: 2, next: 2, lines: [{ places: 2, until: null }] });
    for (const w of [kofi, esi]) expect(seen.body).not.toContain(w.userId);
    // Removing it, or leaving the team, frees the place.
    await call(kofi, 'POST', `/v1/store/apps/${id}/remove`);
    expect((await take(ama, id)).statusCode).toBe(200);
    await db.query("DELETE FROM org_people WHERE user_id = $1", [esi.userId]);
    expect((await page(esi, id)).install).toMatchObject({ mayUse: false, team: 'Okafor Foods' });
    expect((await call(ama, 'GET', T1)).json().items[0].used).toBe(1);
  });

  it('gives the last place to one person, and with fewer places those who came first keep theirs', async () => {
    const { ama, kofi, esi, id } = await set();
    await allow(ama, id);
    await buy(ama, teamItemId(id, 'org_1', 1, 1));
    expect((await Promise.all([take(kofi, id), take(esi, id)])).map((r) => r.statusCode).sort()).toEqual([200, 409]);
    await buy(ama, teamItemId(id, 'org_1', 1, 2));
    clock = new Date(clock.getTime() + 1000);
    const first = (await page(kofi, id)).install ? kofi : esi;
    const second = first === kofi ? esi : kofi;
    await take(second, id);
    expect((await page(second, id)).install.mayUse).toBe(true);
    expect((await call(esi, 'POST', `${T1}/refund`, { line: teamItemId(id, 'org_1', 1, 2) })).statusCode).toBe(403);
    expect((await call(ama, 'POST', `${T1}/refund`, { line: teamItemId(id, 'org_1', 1, 2) })).statusCode).toBe(200);
    expect((await page(first, id)).install.mayUse).toBe(true);
    expect((await page(second, id)).install.mayUse).toBe(false);
    expect((await call(ama, 'POST', `${T1}/refund`, { line: teamItemId(id, 'org_1', 1, 2) })).statusCode).toBe(409);
    clock = new Date(clock.getTime() + 15 * 86_400_000);
    expect((await call(ama, 'POST', `${T1}/refund`, { line: teamItemId(id, 'org_1', 1, 1) })).statusCode).toBe(409);
  });

  it('monthly places run their month, renew as the same places, and a month given back leaves the time before it', async () => {
    const { ama, kofi, id } = await set({ way: 'monthly', amount: 300 });
    await allow(ama, id);
    const item = teamItemId(id, 'org_1', 3, 1);
    await buy(ama, item);
    await take(kofi, id);
    const until = async () => (await call(ama, 'GET', T1)).json().items[0].lines[0].until;
    const month = periodEnd(clock, 'monthly');
    expect(await until()).toBe(month.toISOString());
    // Without its plan a business buys nothing new, and what it pays for goes on.
    clock = new Date(clock.getTime() + 27 * 86_400_000);
    await db.query('DELETE FROM org_plans');
    expect((await price(ama, teamItemId(id, 'org_1', 1, 2))).message).toMatch(/YuhOrg plan/);
    await buy(ama, item);
    expect(await until()).toBe(periodEnd(month, 'monthly').toISOString());
    expect((await call(ama, 'GET', T1)).json().items[0]).toMatchObject({ places: 3, lines: [{ places: 3 }] });
    await call(ama, 'POST', `${T1}/refund`, { line: item });
    expect(await until()).toBe(month.toISOString());
    await db.query('UPDATE org_app_places SET until = $1', [clock.toISOString()]);
    expect((await page(kofi, id)).install.mayUse).toBe(false);
    // Bought by themselves, their own takes over and their place is free.
    await db.query("UPDATE org_app_places SET until = '2027-06-01'");
    expect((await page(kofi, id)).install.mayUse).toBe(true);
    await buy(kofi, id);
    expect((await page(kofi, id)).install).toMatchObject({ mayUse: true, team: null });
    expect((await call(ama, 'GET', T1)).json().items[0].used).toBe(0);
  });

  it('an app marked as not for work says so and changes nobody’s own account', async () => {
    const { dev, ama, kofi, id } = await set();
    const free = await appBy(dev, 'app_free1', { free: true });
    await call(kofi, 'POST', `/v1/store/apps/${free}/add`);
    const answer = await allow(ama, free, 'not-for-work');
    expect(answer.json().item).toMatchObject({ state: 'not-for-work', used: 0 });
    expect(await page(kofi, free)).toMatchObject({ notForWork: ['Okafor Foods'], install: { mayUse: true } });
    expect((await take(kofi, free)).statusCode).toBe(404);
    // A free app that is allowed is offered to the team, needs no place and is theirs like any other.
    await allow(ama, free);
    expect((await call(ama, 'GET', '/v1/store/mine')).json().teams[0].items.map((a: { id: string }) => a.id)).toEqual([free]);
    expect((await take(ama, free)).statusCode).toBe(200);
    expect((await page(ama, free)).install).toMatchObject({ mayUse: true, team: null });
    // Marked later: the places paid for stop working, and work again when it is allowed.
    await allow(ama, id);
    await buy(ama, teamItemId(id, 'org_1', 1, 1));
    await take(kofi, id);
    await allow(ama, id, 'not-for-work');
    expect((await page(kofi, id)).install.mayUse).toBe(false);
    await allow(ama, id);
    expect((await page(kofi, id)).install.mayUse).toBe(true);
  });
});
