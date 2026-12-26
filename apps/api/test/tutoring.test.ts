/** Tutoring: one-to-one lessons at the times a tutor is free, what they cost, and every way the money goes back. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { onOrderMoney, sweepOrders } from '../src/market/orders';
import { sweepTutoring } from '../src/modules/tutoring';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, environment: 'test', providers: {} }) as unknown as AppContext;
const HOUR = 3_600_000;
beforeEach(async () => {
  clock = new Date('2026-12-07T10:00:00.000Z'); // a Monday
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
async function member(name: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET country = 'US', display_name = $3, email_confirmed_at = $2, phone_confirmed_at = $2, age_checked_at = $2 WHERE id = $1", [r.userId, clock.toISOString(), name]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', u: Who, url: string, payload?: Record<string, unknown>) => app.inject({ method, url, headers: u.h, ...(payload ? { payload } : {}) });
let keys = 0;
const order = async (u: Who, id: string) => {
  const p = (await call('GET', u, `/v1/pay/price?kind=ticket&id=${id}`)).json();
  return (await call('POST', u, '/v1/pay/orders', { kind: 'ticket', id, key: `tutor-key-${++keys}`, seenMinor: p.amountMinor })).json();
};
const pay = async (u: Who, orderId: string) => (await call('POST', u, `/v1/pay/orders/${orderId}/test-pay`)).json();
const forward = async (hours: number) => {
  clock = new Date(clock.getTime() + hours * HOUR);
  await db.query("UPDATE sessions SET expires_at = '2030-01-01'");
};
const money = async () => (await db.query<{ step: string; money: string }>('SELECT step, money FROM market_orders ORDER BY created_at DESC'))[0];
const notes = async (u: Who) => (await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind LIKE 'tutoring-%' ORDER BY at, kind", [u.userId])).map((r) => r.kind);
const OFFER = { title: 'Everyday Swahili, from the first word', about: 'We talk from minute one.', subject: 'languages', level: 'beginner', teaches: 'sw', speaks: ['en', 'sw'], minutes: 60, priceCents: 1500, audience: 'public' };
/** Free on Wednesdays, 14:00 to 17:00 in Nairobi: 11:00 to 14:00 UTC. */
async function tutor(u: Who, over: Record<string, unknown> = {}) {
  expect((await call('PUT', u, '/v1/tutoring/week', { zone: 'Africa/Nairobi', week: [{ day: 3, from: '14:00', to: '17:00' }] })).json()).toMatchObject({ ok: true });
  return (await call('POST', u, '/v1/tutoring/offers', { ...OFFER, ...over })).json().offer.id as string;
}
const T1 = '2026-12-09T11:00:00.000Z';
const T2 = '2026-12-09T12:30:00.000Z';
const book = (u: Who, id: string, startsAt = T1, wish = '') => call('POST', u, `/v1/tutoring/offers/${id}/lessons`, { startsAt, wish });
const mine = async (u: Who) => (await call('GET', u, '/v1/tutoring/lessons')).json().lessons;

describe('tutoring', () => {
  it('offers a tutor’s own hours as real times, and gives each time once', async () => {
    const [zuri, ama, kofi] = [await member('zuri'), await member('ama'), await member('kofi')];
    const id = await tutor(zuri, { priceCents: null });
    const list = (await call('GET', ama, '/v1/tutoring/offers?subject=languages&teaches=sw')).json().offers;
    expect(list).toMatchObject([{ id, next: T1, freeNow: true, priceCents: null, tutor: { displayName: 'zuri' } }]);
    expect((await call('GET', ama, `/v1/tutoring/offers/${id}`)).json().times.slice(0, 5)).toEqual([T1, '2026-12-09T11:30:00.000Z', '2026-12-09T12:00:00.000Z', T2, '2026-12-09T13:00:00.000Z']);
    expect((await book(ama, id, T1, 'I’m going to Mombasa in May.')).json().lesson).toMatchObject({ startsAt: T1, youTeach: false, wish: 'I’m going to Mombasa in May.', with: { displayName: 'zuri' }, paid: false });
    expect((await book(kofi, id, '2026-12-09T11:30:00.000Z')).statusCode).toBe(409);
    expect((await book(kofi, id, '2026-12-09T09:00:00.000Z')).statusCode).toBe(409);
    expect((await call('GET', kofi, `/v1/tutoring/offers/${id}`)).json().times[0]).toBe('2026-12-09T12:00:00.000Z');
    expect(await notes(zuri)).toEqual(['tutoring-booked']);
    expect(await mine(zuri)).toMatchObject([{ youTeach: true, with: { displayName: 'ama' } }]);
    // Nobody else ever sees it, and nobody learns from themselves.
    const l = (await mine(ama))[0].id;
    for (const path of ['', '/times', '/room', '/pass']) expect((await call('GET', kofi, `/v1/tutoring/lessons/${l}${path}`)).statusCode).toBe(404);
    expect((await book(zuri, id, T2)).statusCode).toBe(409);
  });
  it('refuses contact details, hours that don’t fit, and people who haven’t checked their age', async () => {
    const zuri = await member('zuri');
    expect((await call('PUT', zuri, '/v1/tutoring/week', { zone: 'Africa/Nairobi', week: [{ day: 3, from: '14:00', to: '14:10' }] })).json()).toMatchObject({ field: 'week' });
    expect((await call('PUT', zuri, '/v1/tutoring/week', { zone: 'Mars/Base', week: [] })).json()).toMatchObject({ field: 'zone' });
    expect((await call('POST', zuri, '/v1/tutoring/offers', { ...OFFER, about: 'WhatsApp me on +254 712 345 678' })).json()).toMatchObject({ field: 'about' });
    expect((await call('POST', zuri, '/v1/tutoring/offers', { ...OFFER, priceCents: 20 })).json()).toMatchObject({ field: 'priceCents' });
    await db.query('UPDATE users SET age_checked_at = NULL WHERE id = $1', [zuri.userId]);
    expect((await call('POST', zuri, '/v1/tutoring/offers', OFFER)).json()).toMatchObject({ code: 'ageCheckNeeded' });
  });
  it('keeps a paid time while someone pays, and is theirs once it is paid', async () => {
    const [zuri, ama, kofi] = [await member('zuri'), await member('ama'), await member('kofi')];
    const id = await tutor(zuri);
    const kept = (await book(ama, id)).json();
    expect(kept).toMatchObject({ ok: true, pay: { kind: 'ticket' }, keptMinutes: 15 });
    expect(await mine(ama)).toEqual([]);
    expect((await book(kofi, id)).statusCode).toBe(409);
    const o = await order(ama, kept.pay.id);
    expect(await pay(ama, o.orderId)).toMatchObject({ ok: true });
    expect(await mine(ama)).toMatchObject([{ id: kept.pay.id, paid: true, backUntil: '2026-12-08T11:00:00.000Z' }]);
    expect((await mine(zuri))[0].orderId).toBeUndefined();
    expect(await money()).toEqual({ step: 'paid', money: 'held' });
    // The seller's part is YuhLearn's: 85%.
    expect((await db.query<{ amount: number; seller_gets: number; way: string }>('SELECT amount, seller_gets, way FROM market_orders'))[0]).toMatchObject({ amount: 1500, seller_gets: 1275, way: 'lesson' });
  });
  it('lets a kept time go after a while, and gives the money back when someone else took it meanwhile', async () => {
    const [zuri, ama, kofi] = [await member('zuri'), await member('ama'), await member('kofi')];
    const id = await tutor(zuri);
    const kept = (await book(ama, id)).json();
    const o = await order(ama, kept.pay.id);
    await forward(0.5);
    const other = (await book(kofi, id)).json();
    await pay(kofi, (await order(kofi, other.pay.id)).orderId);
    await pay(ama, o.orderId);
    expect(await mine(ama)).toEqual([]);
    expect((await mine(kofi)).length).toBe(1);
    expect((await db.query<{ status: string }>('SELECT status FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.status).toMatch(/refund/);
  });
  it('makes someone’s first lesson with a tutor free, once', async () => {
    const [zuri, ama] = [await member('zuri'), await member('ama')];
    const id = await tutor(zuri, { firstFree: true });
    expect((await call('GET', ama, `/v1/tutoring/offers/${id}`)).json().offer).toMatchObject({ freeNow: true, firstFree: true, priceCents: 1500 });
    expect((await book(ama, id)).json().lesson).toMatchObject({ paid: false });
    expect((await book(ama, id, T2)).json()).toMatchObject({ pay: { kind: 'ticket' } });
    // Giving the free one up doesn't bring another.
    await call('POST', ama, `/v1/tutoring/lessons/${(await mine(ama))[0].id}/cancel`);
    expect((await call('GET', ama, `/v1/tutoring/offers/${id}`)).json().offer.freeNow).toBe(false);
  });
  it('gives all the money back when the tutor cancels, or the learner does in time; later only when they know', async () => {
    const [zuri, ama] = [await member('zuri'), await member('ama')];
    const id = await tutor(zuri);
    const buy = async (at = T1) => {
      const k = (await book(ama, id, at)).json();
      await pay(ama, (await order(ama, k.pay.id)).orderId);
      return k.pay.id as string;
    };
    await call('POST', zuri, `/v1/tutoring/lessons/${await buy()}/cancel`);
    expect(await money()).toEqual({ step: 'cancelled', money: 'refund' });
    expect(await notes(ama)).toEqual(['tutoring-changed']);
    await forward(0.01);
    await call('POST', ama, `/v1/tutoring/lessons/${await buy()}/cancel`);
    expect(await money()).toEqual({ step: 'cancelled', money: 'refund' });
    await forward(0.01);
    const last = await buy();
    await forward(26);
    expect((await call('POST', ama, `/v1/tutoring/lessons/${last}/cancel`)).json()).toMatchObject({ ok: false, field: 'noMoney' });
    expect((await call('POST', ama, `/v1/tutoring/lessons/${last}/cancel`, { noMoney: true })).json().lesson).toMatchObject({ cancelled: 'learner' });
    expect(await money()).toEqual({ step: 'delivered', money: 'held' });
  });
  it('moves with its payment to another free time, and never brings back a money-back time that has passed', async () => {
    const [zuri, ama] = [await member('zuri'), await member('ama')];
    const id = await tutor(zuri);
    const k = (await book(ama, id)).json().pay.id as string;
    await pay(ama, (await order(ama, k)).orderId);
    const next = '2026-12-16T11:00:00.000Z';
    expect((await call('GET', ama, `/v1/tutoring/lessons/${k}/times`)).json().times).toContain(next);
    expect((await call('POST', ama, `/v1/tutoring/lessons/${k}/move`, { startsAt: '2026-12-10T11:00:00.000Z' })).statusCode).toBe(409);
    expect((await call('POST', zuri, `/v1/tutoring/lessons/${k}/move`, { startsAt: next })).statusCode).toBe(403);
    await forward(26);
    expect((await call('POST', ama, `/v1/tutoring/lessons/${k}/move`, { startsAt: next })).json().lesson).toMatchObject({ startsAt: next, backUntil: '2026-12-08T11:00:00.000Z' });
    expect((await call('GET', ama, `/v1/tutoring/offers/${id}`)).json().times).not.toContain(next);
  });
  it('reminds both, puts both in the room from the start, and pays the tutor once it happened', async () => {
    const [zuri, ama] = [await member('zuri'), await member('ama')];
    const id = await tutor(zuri);
    const k = (await book(ama, id)).json().pay.id as string;
    await pay(ama, (await order(ama, k)).orderId);
    await forward(26);
    expect(await sweepTutoring(ctx())).toMatchObject({ reminded: 2 });
    expect(await sweepTutoring(ctx())).toMatchObject({ reminded: 0 });
    await forward(23);
    expect((await call('POST', ama, `/v1/tutoring/lessons/${k}/enter`)).statusCode).toBe(409);
    expect((await call('POST', zuri, `/v1/tutoring/lessons/${k}/start`)).json().room).toMatchObject({ youOnStage: true, live: true });
    expect((await call('POST', ama, `/v1/tutoring/lessons/${k}/enter`)).json().room).toMatchObject({ youOnStage: true, youAreHost: false });
    // Out and in again: still seen and heard, as the page says.
    await call('POST', ama, `/v1/tutoring/lessons/${k}/leave`);
    expect((await call('POST', ama, `/v1/tutoring/lessons/${k}/enter`)).json().room.youOnStage).toBe(true);
    expect(await notes(ama)).toContain('tutoring-live');
    expect((await call('PUT', zuri, `/v1/tutoring/lessons/${k}/after`, { after: 'Greetings, then the numbers to 20.' })).json()).toMatchObject({ ok: true });
    expect((await call('PUT', ama, `/v1/tutoring/lessons/${k}/after`, { after: 'x' })).statusCode).toBe(403);
    await call('POST', zuri, `/v1/tutoring/lessons/${k}/end`);
    expect(await sweepTutoring(ctx())).toMatchObject({ received: 1 });
    expect(await mine(ama)).toMatchObject([{ happened: true, after: 'Greetings, then the numbers to 20.' }]);
    await forward(49);
    await sweepOrders(ctx());
    expect(await money()).toEqual({ step: 'paid-out', money: 'released' });
  });
  it('gives the money back by itself when the tutor never came, or when one blocks the other', async () => {
    const [zuri, ama] = [await member('zuri'), await member('ama')];
    const id = await tutor(zuri);
    const k = (await book(ama, id)).json().pay.id as string;
    await pay(ama, (await order(ama, k)).orderId);
    const k2 = (await book(ama, id, T2)).json().pay.id as string;
    await forward(0.01);
    await pay(ama, (await order(ama, k2)).orderId);
    await forward(51.2);
    expect(await sweepTutoring(ctx())).toMatchObject({ back: 1, received: 0 });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [zuri.userId, ama.userId, clock.toISOString()]);
    await db.query('UPDATE tutor_lessons SET starts_at = $2 WHERE id = $1', [k2, new Date(clock.getTime() + HOUR).toISOString()]);
    expect(await sweepTutoring(ctx())).toMatchObject({ back: 1 });
    expect((await db.query<{ money: string }>('SELECT money FROM market_orders')).map((o) => o.money)).toEqual(['refund', 'refund']);
    expect((await call('GET', ama, '/v1/tutoring/offers')).json().offers).toEqual([]);
    expect(await mine(ama)).toEqual([]);
  });
  it('doesn’t clash with anything else the tutor hosts, and a break stops new lessons only', async () => {
    const [zuri, ama] = [await member('zuri'), await member('ama')];
    const id = await tutor(zuri, { priceCents: null });
    await call('POST', zuri, '/v1/explore/experiences', { title: 'Chapati from my kitchen', kind: 'cook-along', minutes: 60, groupSize: 2, audience: 'public', startsAt: T1 });
    expect((await call('GET', ama, `/v1/tutoring/offers/${id}`)).json().times[0]).toBe('2026-12-09T12:00:00.000Z');
    await book(ama, id, T2);
    expect((await call('POST', zuri, '/v1/explore/experiences', { title: 'Ugali from my kitchen', kind: 'cook-along', minutes: 60, groupSize: 2, audience: 'public', startsAt: T2 })).statusCode).toBe(409);
    await call('PUT', zuri, '/v1/tutoring/week', { zone: 'Africa/Nairobi', week: [{ day: 3, from: '14:00', to: '17:00' }], paused: true });
    expect((await call('GET', ama, '/v1/tutoring/offers')).json().offers).toEqual([]);
    expect(await mine(ama)).toHaveLength(1);
    // Someone it is only for: people who keep up both ways.
    await call('PUT', zuri, `/v1/tutoring/offers/${id}`, { ...OFFER, audience: 'keep-ups' });
    expect((await call('GET', await member('kofi'), `/v1/tutoring/offers/${id}`)).statusCode).toBe(404);
  });
});
