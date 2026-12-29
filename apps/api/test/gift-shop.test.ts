/** The Gift Shop: YuhGifts bought with money, sent, given back while unused, and reaching people after the safety hold. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { refundLots, releaseGifts } from '../src/gift-shop';
import { sweepOrders } from '../src/modules/billing';
import { balances } from '../src/modules/points';
import { readyMoney } from '../src/payouts';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
let closed: Set<string>;
const givingOpen = (c: string | null, kind: string) => !!c && !closed.has(`${c}:${kind}`) && !closed.has(c);
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com', givingOpen }) as unknown as AppContext;
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  closed = new Set();
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', givingOpen });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { userId: string; h: { authorization: string } };
/** A member who can buy and receive. `days`: how old the account is. */
async function member(email: string, o: { days?: number; plan?: string; country?: string } = {}): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, pass_plan = $3, email_confirmed_at = $4, phone_confirmed_at = $4, age_checked_at = $4, created_at = $5 WHERE id = $1', [r.userId, o.country ?? 'US', o.plan ?? 'free', clock.toISOString(), new Date(clock.getTime() - (o.days ?? 90) * 86_400_000).toISOString()]);
  await db.query('INSERT INTO giving_settings (user_id, receiving, updated_at) VALUES ($1, true, now())', [r.userId]);
  await db.query('UPDATE sessions SET expires_at = $2 WHERE user_id = $1', [r.userId, '2027-12-01T00:00:00.000Z']);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const later = (days: number) => void (clock = new Date(clock.getTime() + days * 86_400_000));
const get = async (u: Who, url: string) => (await app.inject({ url, headers: u.h })).json();
const post = (u: Who, url: string, payload: object) => app.inject({ method: 'POST', url, headers: u.h, payload });
let n = 0;
async function order(u: Who, id: string) {
  const p = await get(u, `/v1/pay/price?kind=gift&id=${id}`);
  return (await post(u, '/v1/pay/orders', { key: `gift-key-${++n}`, kind: 'gift', id, seenMinor: p.amountMinor, seenCurrency: p.currency })).json();
}
const refOf = async (id: string) => (await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [id]))[0]!.partner_ref;
async function finish(u: Who, orderId: string) {
  pay.succeed(await refOf(orderId));
  return get(u, `/v1/pay/orders/${orderId}`);
}
async function buy(u: Who, id: string) {
  const o = await order(u, id);
  return o.orderId ? finish(u, o.orderId) : o;
}
const shop = (u: Who) => get(u, '/v1/gifts/shop');
async function glint(owner: Who) {
  const id = newId('video');
  await db.query(
    `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at)
     VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 10, 720, 1280, '{"main":{"bytes":1000,"width":720,"height":1280}}', $3, $3)`,
    [id, owner.userId, clock.toISOString()],
  );
  return id;
}
const send = async (u: Who, gift: string, to: Who, more: object = {}) => post(u, '/v1/gifts/send', { gift, place: 'post', placeId: await glint(to), pay: 'bought', ...more });
const ledger = async () => {
  const sums: Record<string, number> = {};
  for (const x of await db.query<{ account: string; amount_minor: number }>('SELECT account, amount_minor FROM pay_ledger')) {
    const a = x.account.replace(/usr_[^:]+/, 'them');
    sums[a] = (sums[a] ?? 0) + x.amount_minor;
  }
  return sums;
};

describe('buying', () => {
  it('sells the smallest pack that keeps payment costs small, keeps it unused, and is not income yet', async () => {
    const u = await member('ama@example.com');
    const s = await shop(u);
    expect(s).toMatchObject({ stop: null, roomMinor: 100_000, mine: [], prices: { wingspark: { eachCents: 10, pack: 50 }, gemspire: { eachCents: 199, pack: 3 } } });
    expect(s.prices.thanks).toBeUndefined();
    expect((await get(u, '/v1/pay/price?kind=gift&id=wingspark:10')).code).toBeDefined();
    expect((await get(u, '/v1/pay/price?kind=gift&id=thanks:50')).code).toBeDefined();
    expect(await get(u, '/v1/pay/price?kind=gift&id=wingspark:50')).toMatchObject({ title: 'Wingspark × 50', amountMinor: 500 });
    expect((await buy(u, 'wingspark:50')).status).toBe('paid');
    expect((await shop(u)).mine).toMatchObject([{ gift: 'wingspark', left: 50, refundable: 50, until: '2026-12-15T10:00:00.000Z' }]);
    expect((await get(u, '/v1/gifts/wingspark/offer')).owned).toBe(50);
    expect(await ledger()).toMatchObject({ 'yuhshi:gifts-unused': -500, 'yuhshi:sales-gift': 0 });
  });
  it('asks for the age check, and is closed where the country is', async () => {
    const u = await member('ama@example.com');
    await db.query('UPDATE users SET age_checked_at = NULL WHERE id = $1', [u.userId]);
    expect((await get(u, '/v1/pay/price?kind=gift&id=worldlet:1')).missing).toContain('age');
    expect((await order(u, 'worldlet:1')).orderId).toBeUndefined();
    await db.query('UPDATE users SET age_checked_at = now() WHERE id = $1', [u.userId]);
    closed.add('US:buy');
    expect((await shop(u)).stop).toBe('country-closed');
    expect((await order(u, 'worldlet:1')).orderId).toBeUndefined();
  });
  it('a new account’s, a day’s and their own limit hold, also for two payments at once', async () => {
    const u = await member('new@example.com', { days: 2 });
    expect((await shop(u)).roomMinor).toBe(10_000);
    const [a, b] = [await order(u, 'worldlet:2'), await order(u, 'worldlet:1')];
    expect((await finish(u, a.orderId)).status).toBe('paid');
    const second = await finish(u, b.orderId);
    expect(second.status).toBe('refunded');
    expect((await shop(u)).mine).toMatchObject([{ left: 2 }]);
    expect(await ledger()).toMatchObject({ 'yuhshi:gifts-unused': -9998, 'yuhshi:to-give-back': 0 });
    const old = await member('old@example.com');
    await db.query('UPDATE giving_settings SET monthly_limit_minor = 6000 WHERE user_id = $1', [old.userId]);
    expect((await shop(old)).roomMinor).toBe(6000);
    expect((await order(old, 'worldlet:2')).orderId).toBeUndefined();
    await db.query("UPDATE giving_settings SET paused_until = '2027-02-01' WHERE user_id = $1", [old.userId]);
    expect((await shop(old)).stop).toBe('paused');
  });
  it('someone who wants a day to think can pay only after it, and never by itself', async () => {
    const u = await member('ama@example.com');
    await db.query('UPDATE giving_settings SET cooling_off = true WHERE user_id = $1', [u.userId]);
    expect((await order(u, 'worldlet:1')).orderId).toBeUndefined();
    await post(u, '/v1/gifts/waits', { id: 'worldlet:1' });
    expect((await shop(u)).waits).toMatchObject([{ id: 'worldlet:1', ready: false }]);
    later(0.5);
    await post(u, '/v1/gifts/waits', { id: 'worldlet:1' });
    later(0.6);
    expect((await shop(u)).waits).toMatchObject([{ ready: true }]);
    expect((await buy(u, 'worldlet:1')).status).toBe('paid');
    expect((await shop(u)).waits).toEqual([]);
    await post(u, '/v1/gifts/waits', { id: 'worldlet:1' });
    later(9);
    expect((await order(u, 'worldlet:1')).orderId).toBeUndefined();
  });
});

describe('giving unused ones back', () => {
  it('only what is left of a purchase, once, the way it was paid', async () => {
    const [u, to] = [await member('ama@example.com'), await member('kofi@example.com')];
    await buy(u, 'wingspark:50');
    expect((await send(u, 'wingspark', to)).json()).toMatchObject({ sent: true, owned: 49 });
    await Promise.all([post(u, '/v1/gifts/refunds', { gift: 'wingspark' }), post(u, '/v1/gifts/refunds', { gift: 'wingspark' })]);
    await sweepOrders(ctx());
    const o = (await db.query<{ status: string; back_minor: number }>('SELECT status, back_minor FROM pay_orders'))[0]!;
    expect(o).toMatchObject({ status: 'refunded' });
    expect(Number(o.back_minor)).toBe(490);
    expect((await shop(u)).mine).toEqual([]);
    expect((await get(u, '/v1/me/receipts')).receipts[0]).toMatchObject({ amountMinor: 500, backMinor: 490 });
    expect(await ledger()).toMatchObject({ 'yuhshi:gifts-unused': -10, 'yuhshi:to-give-back': 0, 'provider:receivable': 10 });
    expect((await send(u, 'wingspark', to)).statusCode).toBe(409);
    // What was given back counts as not bought.
    expect((await shop(u)).roomMinor).toBe(99_990);
  });
  it('for two weeks; after that they stay usable', async () => {
    const [u, to] = [await member('ama@example.com'), await member('kofi@example.com')];
    await buy(u, 'worldlet:1');
    later(15);
    expect((await shop(u)).mine).toMatchObject([{ left: 1, refundable: 0, until: null }]);
    expect((await post(u, '/v1/gifts/refunds', { gift: 'worldlet' })).statusCode).toBe(409);
    expect((await send(u, 'worldlet', to, { confirm: true })).json().sent).toBe(true);
  });
});

describe('what reaches the receiver', () => {
  it('waits for the safety hold (longer for their first), then arrives as points that can be cashed out', async () => {
    const [u, to] = [await member('ama@example.com'), await member('kofi@example.com')];
    await buy(u, 'gemspire:5');
    expect((await send(u, 'gemspire', to)).json()).toMatchObject({ sent: true, held: false });
    expect((await shop(to)).coming).toMatchObject([{ gift: 'gemspire', readyAt: '2027-01-30T10:00:00.000Z', points: 1691 }]);
    expect((await balances(db, to.userId)).cashable).toBe(0);
    later(59);
    expect((await releaseGifts(ctx())).released).toBe(0);
    later(1.1);
    expect((await Promise.all([releaseGifts(ctx()), releaseGifts(ctx())])).reduce((a, b) => a + b.released, 0)).toBe(1);
    expect((await balances(db, to.userId)).cashable).toBe(1691);
    expect(await ledger()).toMatchObject({ 'yuhshi:gifts-unused': -796, 'yuhshi:gift-share': -30, 'yuhshi:points-cashed': -169 });
    // The fourth and later ones wait two weeks.
    for (let i = 0; i < 3; i++) await send(u, 'gemspire', to);
    const coming = (await shop(to)).coming as Array<{ readyAt: string }>;
    expect(coming.map((c) => Math.round((new Date(c.readyAt).getTime() - clock.getTime()) / 86_400_000)).sort((a, b) => a - b)).toEqual([14, 60, 60]);
  });
  it('as cash for someone who chose it on Pro and above, and goes out with Getting paid', async () => {
    const [u, to] = [await member('ama@example.com'), await member('kofi@example.com', { plan: 'max' })];
    await db.query("UPDATE giving_settings SET gift_choice = 'cash' WHERE user_id = $1", [to.userId]);
    await buy(u, 'worldlet:2');
    expect((await send(u, 'worldlet', to)).json().needsConfirm).toBe(true);
    await send(u, 'worldlet', to, { confirm: true });
    expect((await shop(to)).coming).toMatchObject([{ cashMinor: 4499 }]);
    // Where turning gifts into cash isn't open, they arrive as points.
    closed.add('US:convert');
    await send(u, 'worldlet', to, { confirm: true });
    later(61);
    await releaseGifts(ctx());
    expect(await readyMoney(db, to.userId)).toMatchObject({ gifts: 4499 });
    expect((await balances(db, to.userId)).cashable).toBe(44_991);
  });
  it('a gift someone must look at goes back to its giver unspent, or reaches the other person', async () => {
    const [u, to, staff] = [await member('ama@example.com'), await member('kofi@example.com'), await member('staff@example.com')];
    await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [staff.userId]);
    await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [staff.userId]);
    await buy(u, 'gemspire:3');
    await buy(to, 'gemspire:3');
    await send(to, 'gemspire', u);
    // Back and forth within a week: looked at, never refused.
    const r = (await send(u, 'gemspire', to)).json();
    expect(r).toMatchObject({ sent: true, held: true, owned: 2 });
    expect((await shop(to)).coming).toMatchObject([{ checked: true }]);
    expect((await get(staff, '/internal/v1/gifts/held')).items).toMatchObject([{ points: 1990 }]);
    later(70);
    await releaseGifts(ctx());
    expect((await balances(db, to.userId)).cashable).toBe(0);
    await Promise.all([post(staff, `/internal/v1/gifts/${r.sendId}/return`, {}), post(staff, `/internal/v1/gifts/${r.sendId}/return`, {})]);
    expect((await shop(u)).mine).toMatchObject([{ left: 3, refundable: 3 }]);
    const again = (await send(u, 'gemspire', to)).json();
    expect(again.held).toBe(false);
  });
  it('to a room: half each to the host and the speaker, from one gift', async () => {
    const [u, host, speaker] = [await member('ama@example.com'), await member('kofi@example.com'), await member('lena@example.com')];
    const room = newId('room');
    await db.query('INSERT INTO go_rooms (id, host_id, started_at) VALUES ($1, $2, $3)', [room, host.userId, clock.toISOString()]);
    for (const x of [u, host, speaker]) await db.query("INSERT INTO go_room_people (room_id, user_id, state, invited_at, joined_at) VALUES ($1, $2, 'in', $3, $3)", [room, x.userId, clock.toISOString()]);
    await buy(u, 'orbitwink:15');
    const r = await post(u, '/v1/gifts/send', { gift: 'orbitwink', place: 'group-call', placeId: room, to: 'room', speakerId: speaker.userId, pay: 'bought' });
    expect(r.json()).toMatchObject({ sent: true, owned: 14 });
    expect((await db.query<{ v: number }>('SELECT value_minor AS v FROM gifts_given ORDER BY id')).map((x) => x.v)).toEqual([25, 25]);
  });
  it('the last one can’t be sent twice', async () => {
    const [u, to] = [await member('ama@example.com'), await member('kofi@example.com')];
    await buy(u, 'worldlet:1');
    const place = await glint(to);
    const both = await Promise.all([1, 2].map(() => post(u, '/v1/gifts/send', { gift: 'worldlet', place: 'post', placeId: place, pay: 'bought', confirm: true })));
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await db.query('SELECT id FROM gifts_given')).toHaveLength(1);
  });

  it('a culture gift is sold and sent like the others once it is open, and its money goes back when it is taken down', async () => {
    const [ama, kofi, staff] = [await member('ama@x.com'), await member('kofi@x.com'), await member('staff@x.com')];
    const id = newId('lens');
    const add = (status: string) => db.query("INSERT INTO culture_lenses (id, name, places, origin, meaning, artist, way, aspect, status, made_by, changed_at) VALUES ($1, 'Test basket', '{RW}', 'A test place', 'A test meaning', 'A test artist', 'gift', 1, $2, 'x', now()) ON CONFLICT (id) DO UPDATE SET status = $2", [id, status]);
    await add('waiting');
    expect((await get(ama, '/v1/gifts/culture')).gifts).toEqual([]);
    expect((await get(ama, `/v1/gifts/${id}/offer`)).ok).toBe(false);
    expect((await shop(ama)).prices[id]).toBeUndefined();
    await add('open');
    expect((await get(ama, '/v1/gifts/culture')).gifts).toMatchObject([{ id, name: 'Test basket', places: ['RW'] }]);
    const { pack, eachCents } = (await shop(ama)).prices[id];
    expect(eachCents).toBe(99);
    expect(await buy(ama, `${id}:${pack}`)).toMatchObject({ status: 'paid' });
    expect((await send(ama, id, kofi)).statusCode).toBe(200);
    // Taken down by staff (the Console's own door is tested with the lenses): not sold, not sent, the rest given back, its name kept.
    await add('down');
    expect((await send(ama, id, kofi)).statusCode).toBe(404);
    expect((await order(ama, `${id}:${pack}`)).ok).toBe(false);
    expect((await get(kofi, '/v1/gifts/culture'))).toMatchObject({ gifts: [], had: [{ id, name: 'Test basket' }] });
    expect(await refundLots(ctx(), 'l.gift_id = $1 AND l.circle_id IS NULL', [id])).toBe(pack - 1);
    expect((await shop(ama)).mine).toEqual([]);
    expect((await get(staff, '/v1/gifts/culture')).had).toEqual([]);
  });
});
