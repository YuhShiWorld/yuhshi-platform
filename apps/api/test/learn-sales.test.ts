/** Buying YuhShi Courses and YuhExplore places, and every way the money goes back (build session M4). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { sweepLearnSales } from '../src/learn-sales';
import { onOrderMoney, sweepOrders } from '../src/market/orders';
import { quote } from '../src/modules/billing';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
const ctx = (environment = 'test') => ({ db, now: () => clock, environment, providers: {} }) as unknown as AppContext;
const HOUR = 3_600_000;

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
});
afterEach(async () => {
  onOrderMoney(null);
  await app.close();
  await db.close();
});

type Who = { userId: string; h: { authorization: string } };
async function member(name: string, country = 'US'): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $3, display_name = $4, email_confirmed_at = $2, phone_confirmed_at = $2, age_checked_at = $2 WHERE id = $1', [r.userId, clock.toISOString(), country, name]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', u: Who, url: string, payload?: Record<string, unknown>) => app.inject({ method, url, headers: u.h, ...(payload ? { payload } : {}) });
const price = async (u: Who, kind: string, id: string) => (await call('GET', u, `/v1/pay/price?kind=${kind}&id=${id}`)).json();
let keys = 0;
const start = async (u: Who, kind: string, id: string) => (await call('POST', u, '/v1/pay/orders', { kind, id, key: `sale-key-${++keys}`, seenMinor: (await price(u, kind, id)).amountMinor })).json();
const pay = async (u: Who, orderId: string) => (await call('POST', u, `/v1/pay/orders/${orderId}/test-pay`)).json();
const buy = async (u: Who, kind: string, id: string) => pay(u, (await start(u, kind, id)).orderId);
const order = async (u: Who, n = 0) => (await call('GET', u, '/v1/market/orders')).json().orders[n];
const forward = async (hours: number) => {
  clock = new Date(clock.getTime() + hours * HOUR);
  // Signed in all along, so only the time moves.
  await db.query("UPDATE sessions SET expires_at = '2030-01-01'").catch(() => {});
};

async function course(t: Who, cents = 2000) {
  const ids = [];
  for (let i = 0; i < 3; i++) {
    const id = newId('video');
    ids.push(id);
    await db.query(
      `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, language, seconds, width, height, copies, created_at, posted_at)
       VALUES ($1, $2, 'lessons', 'posted', 'everyone', 'everyone', 'Greetings', 'en', 400, 1280, 720, '{}', $3, $3)`,
      [id, t.userId, clock.toISOString()],
    );
  }
  const id = (await call('POST', t, '/v1/learn/courses', { title: 'Twi, the whole way', subject: 'languages', lessons: ids, priceCents: cents })).json().course.id as string;
  await call('POST', t, `/v1/learn/courses/${id}/open`);
  await db.query("UPDATE learn_courses SET status = 'open', opened_at = $2 WHERE id = $1", [id, clock.toISOString()]);
  return id;
}
async function experience(h: Who, extra: Record<string, unknown> = {}, hours = 48) {
  const r = (await call('POST', h, '/v1/explore/experiences', { title: 'Jollof from my kitchen', kind: 'cook-along', minutes: 60, groupSize: 2, audience: 'public', priceCents: 1500, startsAt: new Date(clock.getTime() + hours * HOUR).toISOString(), ...extra })).json();
  return { id: r.experience.id as string, s: r.experience.sessions[0].id as string };
}
const session = async (u: Who, x: string, s: string) => (await call('GET', u, `/v1/explore/experiences/${x}`)).json().experience.sessions.find((q: { id: string }) => q.id === s);
const back = async (o: { id: string }) => (await db.query<{ step: string; money: string }>('SELECT step, money FROM market_orders WHERE id = $1', [o.id]))[0];

describe('buying a YuhShi Course', () => {
  it('opens at once, at the price where the learner lives, with an order they can report a problem on', async () => {
    const [ama, ana, ken] = [await member('ama'), await member('ana'), await member('ken', 'KE')];
    const id = await course(ama);
    expect(await price(ana, 'course', id)).toMatchObject({ ok: true, title: 'Twi, the whole way', amountMinor: 2000, owned: false });
    // The page and the checkout say the same price in every place, never more than the teacher's.
    const shown = (await call('GET', ken, `/v1/learn/courses/${id}`)).json().course.priceCents;
    expect(shown).toBeLessThan(2000);
    expect((await price(ken, 'course', id)).amountMinor).toBe(shown);
    expect((await call('GET', ama, `/v1/learn/courses/${id}`)).json().course.priceCents).toBe(2000);
    expect((await price(ama, 'course', id)).ok).toBe(false);

    expect(await buy(ana, 'course', id)).toMatchObject({ status: 'paid' });
    const o = await order(ana);
    expect((await call('GET', ana, `/v1/learn/courses/${id}`)).json().course).toMatchObject({ joined: true, bought: true, orderId: o.id });
    expect(o).toMatchObject({ kind: 'file', step: 'delivered', amount: 2000, reviewUntil: '2026-12-04T10:00:00.000Z' });
    expect((await call('GET', ama, '/v1/market/orders?as=seller')).json().orders[0]).toMatchObject({ id: o.id, sellerGets: 1700 });
    // Bought once, and not for sale again to someone who has it.
    expect((await start(ana, 'course', id)).ok).toBe(false);
  });

  it('through the teacher’s own link, the teacher keeps 90% for its days, and the price is the same', async () => {
    const [ama, ana, ken] = [await member('ama'), await member('ana'), await member('ken')];
    const id = await course(ama);
    const link = (await call('GET', ama, `/v1/learn/courses/${id}`)).json().course.link as string;
    const by = new URL(link).searchParams.get('by');
    expect((await call('GET', ana, `/v1/learn/courses/${id}`)).json().course.link).not.toContain('by=');
    const part = async (u: Who) => (await quote(ctx(), 'course', id, u.userId)) as { amountMinor: number; sellerMinor: number };
    await call('POST', ken, `/v1/learn/courses/${id}/came`, { by: 'wrong1' });
    await call('POST', ama, `/v1/learn/courses/${id}/came`, { by });
    expect(await part(ken)).toMatchObject({ amountMinor: 2000, sellerMinor: 1700 });
    await call('POST', ana, `/v1/learn/courses/${id}/came`, { by });
    expect(await part(ana)).toMatchObject({ amountMinor: 2000, sellerMinor: 1800 });
    expect(await db.query('SELECT user_id FROM learn_link_opens')).toEqual([{ user_id: ana.userId }]);
    await forward(30 * 24 + 1);
    expect(await part(ana)).toMatchObject({ sellerMinor: 1700 });
    await sweepLearnSales(ctx());
    expect(await db.query('SELECT 1 FROM learn_link_opens')).toEqual([]);
  });

  it('paid back after a problem, it is gone from the learner', async () => {
    const [ama, ana] = [await member('ama'), await member('ana')];
    const id = await course(ama);
    await buy(ana, 'course', id);
    const o = await order(ana);
    await call('POST', ana, `/v1/market/orders/${o.id}/problem`, { kind: 'not-as-described', note: 'There is no sound at all.' });
    await call('POST', ama, `/v1/market/orders/${o.id}/answer`, { refund: true });
    onOrderMoney({ release: async () => true, refund: async () => true });
    await sweepOrders(ctx());
    expect(await sweepLearnSales(ctx())).toMatchObject({ gone: 1 });
    expect((await call('GET', ana, `/v1/learn/courses/${id}`)).json().course).toMatchObject({ joined: false, bought: false });
  });

  it('with real money, nobody buys from someone whose identity and payout account are not checked', async () => {
    const [ama, ana] = [await member('ama'), await member('ana')];
    const id = await course(ama);
    expect(await quote(ctx('live'), 'course', id, ana.userId)).toMatchObject({ ok: false, code: 'notOpenYet' });
    await db.query('INSERT INTO market_sellers (user_id, identity_at, payout_at) VALUES ($1, now(), now())', [ama.userId]);
    expect(await quote(ctx('live'), 'course', id, ana.userId)).toMatchObject({ ok: true, amountMinor: 2000, sellerMinor: 1700 });
    // A paused seller sells nothing, and a course for people who keep up is not sold to anyone else.
    await db.query('UPDATE market_sellers SET paused_at = now()');
    expect((await quote(ctx(), 'course', id, ana.userId)).ok).toBe(false);
    await db.query('UPDATE market_sellers SET paused_at = NULL');
    await db.query("UPDATE learn_courses SET audience = 'connected' WHERE id = $1", [id]);
    expect((await quote(ctx(), 'course', id, ana.userId)).ok).toBe(false);
  });
});

describe('buying a place in YuhExplore', () => {
  it('gives the place, is received once the session has happened, and then has its days to report a problem', async () => {
    const [ama, ana] = [await member('ama'), await member('ana')];
    const { id, s } = await experience(ama);
    expect(await buy(ana, 'ticket', s)).toMatchObject({ status: 'paid' });
    const o = await order(ana);
    expect(o).toMatchObject({ kind: 'session', step: 'paid', way: 'place', amount: 1500 });
    expect(await session(ana, id, s)).toMatchObject({ booked: true, orderId: o.id, backUntil: '2026-12-02T10:00:00.000Z', moneyBack: false });
    expect(await session(ama, id, s)).not.toHaveProperty('orderId');
    expect((await price(ana, 'ticket', s)).owned).toBe(true);
    expect(await sweepLearnSales(ctx())).toEqual({ received: 0, back: 0, gone: 0 });
    await forward(48);
    await db.query('UPDATE explore_sessions SET started_at = $2 WHERE id = $1', [s, clock.toISOString()]);
    expect(await sweepLearnSales(ctx())).toMatchObject({ received: 0 });
    await forward(5);
    expect(await sweepLearnSales(ctx())).toMatchObject({ received: 1, back: 0 });
    expect(await sweepLearnSales(ctx())).toMatchObject({ received: 0, back: 0 });
    expect(await order(ana)).toMatchObject({ step: 'delivered', reviewUntil: new Date(clock.getTime() + 48 * HOUR).toISOString() });
    expect((await call('POST', ana, `/v1/market/orders/${o.id}/problem`, { kind: 'did-not-happen', note: 'Nobody spoke at all.' })).json().ok).toBe(true);
  });

  it('the last place taken while paying: the money goes back by itself', async () => {
    const [ama, ana, ken] = [await member('ama'), await member('ana'), await member('ken')];
    const { s } = await experience(ama, { groupSize: 1 });
    const [a, b] = [await start(ana, 'ticket', s), await start(ken, 'ticket', s)];
    expect((await pay(ana, a.orderId)).status).toBe('paid');
    expect(await pay(ken, b.orderId)).toMatchObject({ status: 'refunded', note: expect.stringContaining('last place') });
    expect((await call('GET', ken, '/v1/market/orders')).json().orders).toEqual([]);
  });

  it('a host who cancels, or never opens the room, pays everyone back in full', async () => {
    const [ama, ana, ken] = [await member('ama'), await member('ana'), await member('ken')];
    const { id, s } = await experience(ama);
    await buy(ana, 'ticket', s);
    await buy(ken, 'ticket', s);
    await call('POST', ama, `/v1/explore/sessions/${s}/cancel`);
    for (const u of [ana, ken]) expect(await back(await order(u))).toEqual({ step: 'cancelled', money: 'refund' });
    expect(await session(ana, id, s)).toMatchObject({ cancelled: true, moneyBack: true });
    // The cancelled place can't also be moved to another time for nothing.
    const other = (await call('POST', ama, `/v1/explore/experiences/${id}/sessions`, { startsAt: new Date(clock.getTime() + 90 * HOUR).toISOString() })).json().experience.sessions.at(-1).id;
    expect((await call('POST', ana, `/v1/explore/sessions/${s}/move`, { to: other })).json().ok).toBe(false);
    await buy(ana, 'ticket', other);
    await forward(100);
    expect(await sweepLearnSales(ctx())).toMatchObject({ received: 0, back: 1 });
    expect((await call('GET', ana, '/v1/market/orders')).json().orders.map((o: { money: string }) => o.money)).toEqual(['refund', 'refund']);
  });

  it('stopping an experience pays back every time ahead', async () => {
    const [ama, ana] = [await member('ama'), await member('ana')];
    const { id, s } = await experience(ama);
    await buy(ana, 'ticket', s);
    await call('DELETE', ama, `/v1/explore/experiences/${id}`);
    expect(await back(await order(ana))).toEqual({ step: 'cancelled', money: 'refund' });
  });

  it('a guest gets it all back until 24 hours before, then only by saying they know; the place itself can still move', async () => {
    const [ama, ana, ken] = [await member('ama'), await member('ana'), await member('ken')];
    const { id, s } = await experience(ama);
    await buy(ana, 'ticket', s);
    await buy(ken, 'ticket', s);
    const give = (u: Who, on: string, extra = {}) => call('POST', u, `/v1/explore/sessions/${on}/book`, { on: false, ...extra }).then((r) => r.json());
    expect((await give(ana, s)).ok).toBe(true);
    expect(await back(await order(ana))).toEqual({ step: 'cancelled', money: 'refund' });
    expect(await session(ana, id, s)).toMatchObject({ booked: false });
    await forward(30);
    expect(await give(ken, s)).toMatchObject({ ok: false, field: 'noMoney' });
    // Moved late: the money-back time that passed does not come back with the new time.
    const later = (await call('POST', ama, `/v1/explore/experiences/${id}/sessions`, { startsAt: new Date(clock.getTime() + 200 * HOUR).toISOString() })).json().experience.sessions.at(-1).id;
    expect((await call('POST', ken, `/v1/explore/sessions/${s}/move`, { to: later })).json().ok).toBe(true);
    const o = await order(ken);
    expect(await session(ken, id, later)).toMatchObject({ booked: true, orderId: o.id });
    expect(await give(ken, later)).toMatchObject({ ok: false, field: 'noMoney' });
    expect((await give(ken, later, { noMoney: true })).ok).toBe(true);
    expect((await back(o))!.money).toBe('held');
    // Paid is paid: they can take the place again while there is room.
    expect((await call('POST', ken, `/v1/explore/sessions/${later}/book`)).json().ok).toBe(true);
    // The host changes the time: not what they paid for any more, so it can all come back until it starts.
    await call('PUT', ama, `/v1/explore/sessions/${later}`, { startsAt: new Date(clock.getTime() + 20 * HOUR).toISOString() });
    expect((await give(ken, later)).ok).toBe(true);
    expect((await back(o))!.money).toBe('refund');
  });

  it('a late booking can be given up for an hour with all the money back, once, and never after it starts', async () => {
    const [ama, ana, ken, eve] = [await member('ama'), await member('ana'), await member('ken'), await member('eve')];
    const { id, s } = await experience(ama, { groupSize: 6 }, 5);
    const at = clock.getTime();
    const give = (u: Who, on: string) => call('POST', u, `/v1/explore/sessions/${on}/book`, { on: false }).then((r) => r.json());
    const more = async (hours: number) => (await call('POST', ama, `/v1/explore/experiences/${id}/sessions`, { startsAt: new Date(clock.getTime() + hours * HOUR).toISOString() })).json().experience.sessions.find((q: { startsAt: string }) => q.startsAt === new Date(clock.getTime() + hours * HOUR).toISOString()).id as string;
    const soon = await more(8);
    await buy(ana, 'ticket', s);
    await buy(ken, 'ticket', s);
    expect((await session(ana, id, s)).backUntil).toBe(new Date(at + HOUR).toISOString());
    await forward(59 / 60);
    expect((await give(ana, s)).ok).toBe(true);
    expect(await back(await order(ana))).toEqual({ step: 'cancelled', money: 'refund' });
    // Moving to another time that is near does not start the hour again.
    expect((await call('POST', ken, `/v1/explore/sessions/${s}/move`, { to: soon })).json().ok).toBe(true);
    expect((await session(ken, id, soon)).backUntil).toBe(new Date(at + HOUR).toISOString());
    await forward(2 / 60);
    expect(await give(ken, soon)).toMatchObject({ ok: false, field: 'noMoney' });
    // Booked 40 minutes before the start: the hour ends when it starts.
    await forward(4 - 61 / 60 + 20 / 60);
    await buy(eve, 'ticket', s);
    expect((await session(eve, id, s)).backUntil).toBe(new Date(at + 5 * HOUR).toISOString());
    await db.query('UPDATE explore_sessions SET started_at = $2 WHERE id = $1', [s, clock.toISOString()]);
    expect((await give(eve, s)).ok).toBe(false);
    expect((await back(await order(eve)))!.money).toBe('held');
  });

  it('a block before it starts takes the place away and pays it back, whoever blocked', async () => {
    const [ama, ana] = [await member('ama'), await member('ana')];
    const { s } = await experience(ama);
    await buy(ana, 'ticket', s);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [ama.userId, ana.userId]);
    expect(await sweepLearnSales(ctx())).toMatchObject({ back: 1 });
    expect(await back(await order(ana))).toEqual({ step: 'cancelled', money: 'refund' });
  });
});
