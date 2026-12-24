/** Paid YuhEvents, YuhAddon Event Extras and recordings: buying, giving up, and every way the money goes back. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { sweepRecordings } from '../src/event-recordings';
import { sweepTickets } from '../src/event-tickets';
import { onOrderMoney, sweepOrders } from '../src/market/orders';
import { quote } from '../src/modules/billing';
import { buildServer, type AppContext } from '../src/server';

const HOUR = 3_600_000;
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let images: TestImageScanner;
let files: MemoryFileStore;
let vault: MemoryVault;
let clock: Date;
let recorder: { start: unknown; list: unknown };
let asked: string[];
const httpFetch = (async (url: string | URL, init?: RequestInit) => {
  const what = String(url).split('/').pop()!;
  asked.push(what);
  const body = what === 'StartRoomCompositeEgress' ? recorder.start : what === 'ListEgress' ? recorder.list : {};
  void init;
  return new Response(JSON.stringify(body ?? {}), { status: body === null ? 503 : 200 });
}) as unknown as typeof fetch;
const ctx = (environment = 'test') => ({ db, now: () => clock, environment, files, vault, httpFetch, providers: { payments: pay, email: mail, imageScan: images } }) as unknown as AppContext;

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  asked = [];
  recorder = { start: { egress_id: 'EG_1' }, list: {} };
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  vault = new MemoryVault();
  await vault.put('rooms/test/api', 'https://rooms.test');
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: images }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', files, vault, httpFetch });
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
  await db.query("UPDATE sessions SET expires_at = '2030-01-01' WHERE user_id = $1", [r.userId]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', u: Who, url: string, payload?: Record<string, unknown>) => app.inject({ method, url, headers: u.h, ...(payload ? { payload } : {}) });
const price = async (u: Who, id: string, kind = 'ticket') => (await call('GET', u, `/v1/pay/price?kind=${kind}&id=${id}`)).json();
let keys = 0;
const start = async (u: Who, id: string, kind = 'ticket') => (await call('POST', u, '/v1/pay/orders', { kind, id, key: `ticket-key-${++keys}`, seenMinor: (await price(u, id, kind)).amountMinor })).json();
const finish = async (u: Who, orderId: string) => (await call('POST', u, `/v1/pay/orders/${orderId}/test-pay`)).json();
const buy = async (u: Who, id: string, kind = 'ticket') => finish(u, (await start(u, id, kind)).orderId);
const forward = (hours: number) => void (clock = new Date(clock.getTime() + hours * HOUR));
const event = async (h: Who, more: Record<string, unknown> = {}, hours = 48): Promise<string> => {
  const r = (await call('POST', h, '/v1/events', { title: 'Kente weaving night', topic: 'workshop', startsAt: new Date(clock.getTime() + hours * HOUR).toISOString(), minutes: 60, audience: 'public', priceCents: 2000, ...more })).json();
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.event.id;
};
const view = async (u: Who, id: string) => (await call('GET', u, `/v1/events/${id}`)).json().event;
const moneyOf = async (u: Who) => (await db.query<{ step: string; money: string; status: string; why: string | null }>('SELECT o.step, o.money, p.status, p.note_why AS why FROM market_orders o JOIN pay_orders p ON p.id = o.payment_ref WHERE o.buyer_id = $1 ORDER BY o.created_at DESC', [u.userId]))[0];
const balanced = async () => expect((await db.query('SELECT posting FROM pay_ledger GROUP BY posting HAVING sum(amount_minor) <> 0')).length).toBe(0);

describe('tickets', () => {
  it('are bought in the checkout; the place is given only once it is paid, and the host keeps 90%', async () => {
    const [host, ana] = [await member('host'), await member('ana')];
    const id = await event(host);
    expect(await view(ana, id)).toMatchObject({ priceCents: 2000, youAreGoing: false, ticket: null, sales: null, extras: null });
    expect((await call('POST', ana, `/v1/events/${id}/going`, { on: true })).json()).toMatchObject({ ok: false, message: 'This event has tickets. Buy yours from its page.' });
    const o = await start(ana, id);
    expect((await view(ana, id)).youAreGoing).toBe(false);
    expect(await finish(ana, o.orderId)).toMatchObject({ status: 'paid' });
    expect(await view(ana, id)).toMatchObject({ youAreGoing: true, ticket: { moneyBack: false, backUntil: '2026-12-02T10:00:00.000Z' } });
    expect(await view(host, id)).toMatchObject({ sales: { tickets: 1, yoursMinor: 1800 }, counts: { going: 1 } });
    // One each: it can't be bought twice.
    expect((await price(ana, id)).ok).not.toBe(undefined);
    expect(await quote(ctx(), 'ticket', id, ana.userId)).toMatchObject({ ok: false });
    await balanced();
  });

  it('cost less where the price level is lower, and never more than the host set', async () => {
    const [host, ama] = [await member('host'), await member('ama', 'GH')];
    const id = await event(host);
    const here = (await view(ama, id)).priceCents;
    expect(here).toBeLessThan(2000);
    expect(here).toBeGreaterThan(0);
    expect(await quote(ctx(), 'ticket', id, ama.userId)).toMatchObject({ ok: true, priced: { amountMinor: here } });
  });

  it('have a price of US$1 to US$500 that never changes once someone is going', async () => {
    const [host, ana] = [await member('host'), await member('ana')];
    const bad = await call('POST', host, '/v1/events', { title: 'Too dear', topic: 'talk', startsAt: new Date(clock.getTime() + 48 * HOUR).toISOString(), minutes: 60, audience: 'public', priceCents: 60000 });
    expect(bad.json()).toMatchObject({ ok: false, field: 'priceCents' });
    const id = await event(host);
    expect((await call('PUT', host, `/v1/events/${id}`, { priceCents: 1500 })).json().event.priceCents).toBe(1500);
    await buy(ana, id);
    expect((await call('PUT', host, `/v1/events/${id}`, { priceCents: null })).json()).toMatchObject({ ok: false, field: 'priceCents' });
    expect((await call('PUT', host, `/v1/events/${id}`, { priceCents: 1500, title: 'Kente night' })).json().ok).toBe(true);
  });

  it('can’t be bought by the host, by someone blocked, for a hidden event, or before the host is checked with real money', async () => {
    const [host, ana, ben] = [await member('host'), await member('ana'), await member('ben')];
    const id = await event(host);
    const hidden = await event(host, { audience: 'keep-ups' });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [host.userId, ben.userId, clock.toISOString()]);
    for (const [who, what] of [[host, id], [ben, id], [ana, hidden]] as const) expect(await quote(ctx(), 'ticket', what, who.userId)).toMatchObject({ ok: false, code: 'notFound' });
    expect(await quote(ctx('live'), 'ticket', id, ana.userId)).toMatchObject({ ok: false, code: 'notOpenYet' });
    expect(await quote(ctx(), 'ticket', id, ana.userId)).toMatchObject({ ok: true });
  });

  it('the last one is sold once: whoever pays second gets the money back', async () => {
    const [host, ana, ben] = [await member('host'), await member('ana'), await member('ben')];
    const id = await event(host);
    for (let i = 0; i < 99; i++) {
      await db.query('INSERT INTO users (id, created_at) VALUES ($1, $2)', [`usr_f${i}`, clock.toISOString()]);
      await db.query('INSERT INTO yuh_event_people (event_id, user_id, going_at) VALUES ($1, $2, $3)', [id, `usr_f${i}`, clock.toISOString()]);
    }
    const [a, b] = [await start(ana, id), await start(ben, id)];
    expect(await finish(ana, a.orderId)).toMatchObject({ status: 'paid' });
    const late = await finish(ben, b.orderId);
    expect(['refunded', 'refunding', 'released']).toContain(late.status);
    expect((await view(ben, id))).toMatchObject({ youAreGoing: false, full: true, ticket: null });
    expect(await quote(ctx(), 'ticket', id, ben.userId)).toMatchObject({ ok: false, message: 'This event is full.' });
    await balanced();
  });

  it('given up a day before bring all the money back; later only with a clear yes, and the place can be taken again', async () => {
    const [host, ana] = [await member('host'), await member('ana')];
    const id = await event(host);
    await buy(ana, id);
    expect((await call('POST', ana, `/v1/events/${id}/going`, { on: false })).json().event).toMatchObject({ youAreGoing: false, ticket: null });
    await sweepOrders(ctx());
    expect(await moneyOf(ana)).toMatchObject({ step: 'refunded', money: 'refunded', status: 'refunded' });
    // Bought again, and too late this time.
    await buy(ana, id);
    forward(30);
    expect((await call('POST', ana, `/v1/events/${id}/going`, { on: false })).json()).toMatchObject({ ok: false, field: 'noMoney' });
    expect((await view(ana, id)).youAreGoing).toBe(true);
    expect((await call('POST', ana, `/v1/events/${id}/going`, { on: false, noMoney: true })).json().event).toMatchObject({ youAreGoing: false, ticket: { moneyBack: false } });
    expect((await call('POST', ana, `/v1/events/${id}/going`, { on: true })).json().event.youAreGoing).toBe(true);
    expect((await moneyOf(ana))!.money).toBe('held');
    await balanced();
  });

  it('a changed time makes the money come back until it starts', async () => {
    const [host, ana] = [await member('host'), await member('ana')];
    const id = await event(host);
    await buy(ana, id);
    forward(30);
    const to = new Date(clock.getTime() + 5 * HOUR).toISOString();
    await call('PUT', host, `/v1/events/${id}`, { startsAt: to });
    expect((await view(ana, id)).ticket.backUntil).toBe(to);
    forward(4);
    expect((await call('POST', ana, `/v1/events/${id}/going`, { on: false })).json().event.ticket).toBe(null);
  });

  it('all come back when the host cancels', async () => {
    const [host, ana, ben] = [await member('host'), await member('ana'), await member('ben')];
    const id = await event(host);
    await buy(ana, id);
    await buy(ben, id);
    forward(47);
    await call('POST', host, `/v1/events/${id}/cancel`);
    expect((await view(ana, id)).ticket.moneyBack).toBe(true);
    await sweepTickets(ctx());
    await sweepOrders(ctx());
    for (const u of [ana, ben]) expect(await moneyOf(u)).toMatchObject({ money: 'refunded', status: 'refunded' });
    expect((await view(host, id)).sales).toEqual({ tickets: 0, yoursMinor: 0 });
    await balanced();
  });

  it('come back by themselves when the host never opens the room, or a block comes before it starts', async () => {
    const [host, ana, ben] = [await member('host'), await member('ana'), await member('ben')];
    const id = await event(host);
    await buy(ana, id);
    await buy(ben, id);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [host.userId, ben.userId, clock.toISOString()]);
    expect(await sweepTickets(ctx())).toMatchObject({ back: 1, received: 0 });
    expect((await moneyOf(ben))!.money).toBe('refund');
    forward(49.5);
    expect(await sweepTickets(ctx())).toMatchObject({ back: 0 });
    forward(1);
    expect(await sweepTickets(ctx())).toMatchObject({ back: 1, received: 0 });
    expect((await moneyOf(ana))!.money).toBe('refund');
    expect(await sweepTickets(ctx())).toEqual({ received: 0, back: 0, extras: 0 });
  });

  it('are received once the event has happened, and after 2 quiet days the host’s part is ready', async () => {
    const [host, ana] = [await member('host'), await member('ana')];
    const id = await event(host);
    await buy(ana, id);
    forward(48);
    expect((await call('POST', host, `/v1/events/${id}/start`)).json().ok).toBe(true);
    expect((await call('POST', ana, `/v1/events/${id}/enter`)).json().ok).toBe(true);
    expect((await call('POST', ana, `/v1/events/${id}/going`, { on: false })).json().ok).toBe(false);
    expect(await sweepTickets(ctx())).toMatchObject({ received: 0, back: 0 });
    await call('POST', host, `/v1/events/${id}/end`);
    expect(await sweepTickets(ctx())).toMatchObject({ received: 1 });
    expect(await moneyOf(ana)).toMatchObject({ step: 'delivered', money: 'held' });
    await sweepOrders(ctx());
    expect((await moneyOf(ana))!.money).toBe('held');
    forward(49);
    await sweepOrders(ctx());
    expect((await moneyOf(ana))!.money).toBe('released');
    expect(await db.query('SELECT amount_minor, status FROM pay_seller_credits WHERE user_id = $1', [host.userId])).toEqual([{ amount_minor: 1800, status: 'ready' }]);
    await balanced();
  });

  it('show their price on the public page, and still open the event for someone who no longer keeps up', async () => {
    const [host, ana] = [await member('host'), await member('ana')];
    const id = await event(host);
    expect((await app.inject({ url: `/v1/public/events/${id}` })).json().event).toMatchObject({ priceCents: 2000 });
    await buy(ana, id);
    await db.query("UPDATE yuh_events SET audience = 'keep-ups' WHERE id = $1", [id]);
    expect((await view(ana, id)).youAreGoing).toBe(true);
    expect((await call('GET', await member('ben'), `/v1/events/${id}`)).statusCode).toBe(404);
  });
});

describe('YuhAddon Event Extras', () => {
  it('makes room for 1,000, once, for the host only', async () => {
    const [host, ana] = [await member('host'), await member('ana')];
    const id = await event(host, { priceCents: null });
    expect(await quote(ctx(), 'event-extras', id, ana.userId)).toMatchObject({ ok: false, code: 'notFound' });
    expect(await quote(ctx(), 'event-extras', id, host.userId)).toMatchObject({ ok: true, priced: { amountMinor: 999, title: 'YuhAddon Event Extras' } });
    expect((await call('PUT', host, `/v1/events/${id}`, { record: true })).json()).toMatchObject({ ok: false, field: 'record' });
    expect(await buy(host, id, 'event-extras')).toMatchObject({ status: 'paid' });
    expect(await view(host, id)).toMatchObject({ extras: true, counts: { capacity: 1000 } });
    expect(await quote(ctx(), 'event-extras', id, host.userId)).toMatchObject({ ok: false });
  });
  it('is paid back when the event is cancelled before it opened, and never after', async () => {
    const host = await member('host');
    const [a, b] = [await event(host), await event(host, {}, 1)];
    await buy(host, a, 'event-extras');
    await buy(host, b, 'event-extras');
    forward(1);
    await call('POST', host, `/v1/events/${b}/start`);
    await call('POST', host, `/v1/events/${b}/cancel`);
    await call('POST', host, `/v1/events/${a}/cancel`);
    expect(await sweepTickets(ctx())).toMatchObject({ extras: 1 });
    expect(await sweepTickets(ctx())).toMatchObject({ extras: 0 });
    expect((await db.query<{ item_id: string; status: string }>("SELECT item_id, status FROM pay_orders WHERE kind = 'event-extras'")).map((o) => [o.item_id === a, o.status]).sort()).toEqual([[false, 'paid'], [true, 'refunded']]);
    await balanced();
  });
});

describe('recording', () => {
  async function recorded() {
    const [host, ana] = [await member('host'), await member('ana')];
    const id = await event(host, {}, 1);
    await buy(host, id, 'event-extras');
    expect((await call('PUT', host, `/v1/events/${id}`, { record: true })).json().event.record).toBe(true);
    await buy(ana, id);
    expect((await view(ana, id)).record).toBe(true);
    forward(1);
    expect((await call('POST', host, `/v1/events/${id}/start`)).json().room.recording).toBe(true);
    await call('POST', ana, `/v1/events/${id}/enter`);
    await call('POST', host, `/v1/events/${id}/end`);
    return { host, ana, id };
  }
  const done = async (id: string) => {
    await files.put(`event-recordings/raw/${id}.mp4`, new Uint8Array(readFileSync(new URL('./fixtures/glint.mp4', import.meta.url))), 'video/mp4');
    recorder.list = { items: [{ egress_id: 'EG_1', status: 'EGRESS_COMPLETE', file_results: [{ filename: `event-recordings/raw/${id}.mp4` }] }] };
  };
  it('is checked first, then the host’s alone until it is shared with people who were going', async () => {
    const { host, ana, id } = await recorded();
    expect(asked.filter((x) => x.includes('Egress'))).toEqual(['StartRoomCompositeEgress', 'StopEgress']);
    expect((await view(host, id)).recording.status).toBe('recording');
    await done(id);
    expect(await sweepRecordings(ctx())).toMatchObject({ checked: 1 });
    expect((await view(host, id)).recording).toMatchObject({ status: 'ready', shared: false, sound: [] });
    expect(await files.has(`event-recordings/raw/${id}.mp4`)).toBe(false);
    const file = (u: Who) => call('GET', u, `/v1/events/${id}/recording`);
    expect((await file(host)).statusCode).toBe(200);
    expect((await file(ana)).statusCode).toBe(404);
    expect((await view(ana, id)).recording).toBe(null);
    await call('PUT', host, `/v1/events/${id}/recording`, { shared: true });
    expect((await file(ana)).statusCode).toBe(200);
    expect((await file(await member('ben'))).statusCode).toBe(404);
    forward(24 * 20);
    expect((await call('GET', ana, '/v1/events?view=recordings')).json().events.map((e: { id: string }) => e.id)).toEqual([id]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [host.userId, ana.userId, clock.toISOString()]);
    expect((await file(ana)).statusCode).toBe(404);
    expect((await call('GET', ana, '/v1/events?view=recordings')).json().events).toEqual([]);
  });
  it('goes after 30 days unless the host keeps it, and at once when they delete it', async () => {
    const { host, id } = await recorded();
    await done(id);
    await sweepRecordings(ctx());
    await call('PUT', host, `/v1/events/${id}/recording`, { keep: true });
    forward(24 * 31);
    expect(await sweepRecordings(ctx())).toMatchObject({ gone: 0 });
    expect((await call('DELETE', host, `/v1/events/${id}/recording`)).json().event.recording).toBe(null);
    expect((await call('GET', host, `/v1/events/${id}/recording`)).statusCode).toBe(404);
    expect(await files.has(`event-recordings/${host.userId}/${id}.mp4`)).toBe(false);
  });
  it('with a harmful picture never reaches anyone', async () => {
    const { host, id } = await recorded();
    await done(id);
    images.set(['child-sexual']);
    await sweepRecordings(ctx());
    expect((await view(host, id)).recording.status).toBe('removed');
    expect((await call('GET', host, `/v1/events/${id}/recording`)).statusCode).toBe(404);
    expect(await files.has(`evidence/${host.userId}/${id}`)).toBe(true);
  });
  it('that never arrives, or never started, says so', async () => {
    const { host, id } = await recorded();
    for (let i = 0; i < 30; i++) await sweepRecordings(ctx());
    expect((await view(host, id)).recording.status).toBe('failed');
    recorder.start = null;
    const second = await event(host, {}, 1);
    await buy(host, second, 'event-extras');
    await call('PUT', host, `/v1/events/${second}`, { record: true });
    forward(1);
    expect((await call('POST', host, `/v1/events/${second}/start`)).json()).toMatchObject({ ok: true, room: { recording: false } });
    await call('POST', host, `/v1/events/${second}/end`);
    expect((await view(host, second)).recording.status).toBe('failed');
  });
});
