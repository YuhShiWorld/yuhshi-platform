/** Gift Circles, thank-you notes and the album of thanks (registers/gift-circles.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, testTranslator } from '@yuhshi/providers';
import { giftCircles as R, giftsTogether, partsFor, progressOf, putChoices } from '@yuhshi/registers/gift-circles';
import { sweepCircles } from '../src/gift-circles';
import { gather } from '../src/leave/download';
import { releaseGifts } from '../src/gift-shop';
import { balances } from '../src/modules/points';
import { buildServer, type AppContext } from '../src/server';

const FIVE = giftsTogether().find((g) => g.giftValueUsd === 5)!.id;
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
let closed: Set<string>;
const givingOpen = (c: string | null, kind: string) => !!c && !closed.has(`${c}:${kind}`);
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com', givingOpen }) as unknown as AppContext;
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  closed = new Set();
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner(), translate: testTranslator() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', givingOpen });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { userId: string; h: { authorization: string } };
async function member(name: string, o: { points?: number; cashable?: number; country?: string; plan?: string } = {}): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, pass_plan = $3, display_name = $4, email_confirmed_at = $5, phone_confirmed_at = $5, age_checked_at = $5, created_at = $6 WHERE id = $1', [r.userId, o.country ?? 'US', o.plan ?? 'free', name, clock.toISOString(), '2026-08-01T00:00:00.000Z']);
  await db.query('INSERT INTO giving_settings (user_id, receiving, updated_at) VALUES ($1, true, $2)', [r.userId, clock.toISOString()]);
  await db.query('UPDATE sessions SET expires_at = $2 WHERE user_id = $1', [r.userId, '2027-12-01T00:00:00.000Z']);
  for (const [n, source] of [[o.points, 'plan-monthly'], [o.cashable, 'gift-paid']] as const) if (n) await db.query("INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, $4, 'test', $5, $6)", [newId('points'), r.userId, n, source, newId('points'), clock.toISOString()]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const later = (days: number) => void (clock = new Date(clock.getTime() + days * 86_400_000));
const get = async (u: Who, url: string) => (await app.inject({ url, headers: u.h })).json();
const post = async (u: Who, url: string, payload: object = {}) => (await app.inject({ method: 'POST', url, headers: u.h, payload })).json();
const keeps = async (a: Who, b: Who) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a.userId, b.userId, clock.toISOString()]);
const kinds = async (w: Who) => (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 ORDER BY at, kind', [w.userId])).map((x) => x.kind);
const ledger = async () => Object.fromEntries((await db.query<{ account: string; n: string }>('SELECT account, sum(amount_minor) AS n FROM pay_ledger GROUP BY account HAVING sum(amount_minor) <> 0')).map((r) => [r.account.replace(/usr_[^:]+/, 'them'), Number(r.n)]));
const has = async (w: Who) => {
  const b = await balances(db, w.userId);
  return b.spending + b.cashable;
};
let n = 0;
async function payPart(u: Who, circle: string, parts: number) {
  const id = `circle:${circle}:${parts}`;
  const p = await get(u, `/v1/pay/price?kind=gift&id=${id}`);
  if (!p.amountMinor) return p;
  const o = await post(u, '/v1/pay/orders', { key: `circle-key-${++n}`, kind: 'gift', id, seenMinor: p.amountMinor, seenCurrency: p.currency });
  if (!o.orderId) return o;
  pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
  return { ...(await get(u, `/v1/pay/orders/${o.orderId}`)), price: p, orderId: o.orderId };
}
/** Ama begins a circle for Zara and asks Kofi and Esi. */
async function world(o: { gift?: string; parts?: number; points?: number } = {}) {
  const [ama, kofi, esi, zara] = [await member('ama', { points: o.points ?? 50_000 }), await member('kofi', { points: o.points ?? 50_000 }), await member('esi', { points: o.points ?? 50_000 }), await member('zara')];
  for (const f of [kofi, esi]) await Promise.all([keeps(ama, f), keeps(f, ama)]);
  await keeps(ama, zara);
  const r = await post(ama, '/v1/gift-circles', { gift: o.gift ?? FIVE, to: zara.userId, reason: 'live', parts: o.parts ?? 5, days: 7, ask: [kofi.userId, esi.userId] });
  return { ama, kofi, esi, zara, id: r.circle?.id as string, r };
}
const fifty = giftsTogether().find((g) => g.giftValueUsd === 50)!.id;

describe('the rules', () => {
  it('only bigger gifts, parts that aren’t tiny, and never all of it alone', () => {
    expect(giftsTogether().every((g) => g.giftValueUsd >= R.circle.fromUsd)).toBe(true);
    expect(partsFor('wingspark')).toEqual([]);
    for (const g of giftsTogether()) expect(partsFor(g.id).length).toBeGreaterThan(0);
    expect(putChoices(5, 0, 5)).toEqual([1, 2, 3, 4]);
    expect(putChoices(1, 4, 5)).toEqual([]);
    expect([0, 1, 5, 8, 10].map((x) => progressOf(x, 10))).toEqual(['none', 'some', 'half', 'most', 'full']);
  });
});

describe('beginning a circle', () => {
  it('asks people once, and the person it is for hears nothing and can’t find it', async () => {
    const { ama, kofi, zara, id, r } = await world();
    expect(r.circle).toMatchObject({ gift: FIVE, state: 'open', yours: true, joined: true, progress: 'none', mine: 0, parts: 5 });
    expect(r.circle.asked).toHaveLength(2);
    expect(await kinds(kofi)).toEqual(['circle-ask']);
    expect(await kinds(zara)).toEqual([]);
    expect((await get(zara, '/v1/gift-circles')).circles).toEqual([]);
    expect((await get(zara, `/v1/gift-circles/${id}`)).code).toBe('notFound');
    expect((await get(kofi, `/v1/gift-circles/${id}`)).circle.asked).toBeUndefined();
    // A no is told to nobody, and they aren't asked again.
    await post(kofi, `/v1/gift-circles/${id}`, { did: 'leave' });
    await post(ama, `/v1/gift-circles/${id}/ask`, { ids: [kofi.userId] });
    expect(await kinds(kofi)).toEqual(['circle-ask']);
    expect((await get(kofi, '/v1/gift-circles')).circles).toEqual([]);
  });
  it('only for someone you keep up with who receives gifts, with friends, and never the person themselves', async () => {
    const { ama, kofi, esi, zara } = await world();
    const make = (over: object) => post(ama, '/v1/gift-circles', { gift: FIVE, to: zara.userId, reason: 'live', parts: 5, days: 7, ask: [kofi.userId], ...over });
    expect((await make({ gift: 'wingspark' })).field).toBe('gift');
    expect((await make({ parts: 7 })).field).toBe('gift');
    expect((await make({ reason: 'money' })).field).toBe('reason');
    expect((await make({ days: 60 })).field).toBe('days');
    expect((await make({ ask: [zara.userId] })).field).toBe('ask');
    expect((await make({ ask: [] })).field).toBe('ask');
    expect((await make({ to: ama.userId })).field).toBe('to');
    await db.query('UPDATE giving_settings SET receiving = false WHERE user_id = $1', [zara.userId]);
    expect((await make({})).field).toBe('to');
    expect((await get(ama, '/v1/gift-circles/people')).receivers.map((p: { userId: string }) => p.userId).sort()).toEqual([kofi.userId, esi.userId].sort());
    expect((await db.query('SELECT 1 FROM gift_circles')).length).toBe(1);
  });
});

describe('putting in and giving', () => {
  it('goes by itself when every part is in, as one gift, and nobody is told who gave how much', async () => {
    const { ama, kofi, esi, zara, id } = await world();
    expect((await post(ama, `/v1/gift-circles/${id}/put`, { parts: 3 })).circle).toMatchObject({ mine: 3, progress: 'half' });
    expect(await has(ama)).toBe(50_000 - 3000);
    const seen = await get(kofi, `/v1/gift-circles/${id}`);
    expect(seen.circle).toMatchObject({ mine: 0, progress: 'half' });
    expect(JSON.stringify(seen)).not.toMatch(/"parts":3|\b3000\b/);
    expect((await post(kofi, `/v1/gift-circles/${id}/put`, { parts: 3 })).field).toBe('parts');
    await post(kofi, `/v1/gift-circles/${id}/put`, { parts: 1 });
    expect(await kinds(zara)).toEqual([]);
    expect((await post(esi, `/v1/gift-circles/${id}/put`, { parts: 1 })).circle).toMatchObject({ state: 'given', progress: 'full' });
    expect(await kinds(zara)).toEqual(['circle-gift']);
    expect(await kinds(kofi)).toEqual(['circle-ask', 'circle-given']);
    // 85% of 5,000 YuhPoints, to spend, as with any gift from bonus points.
    expect(await balances(db, zara.userId)).toMatchObject({ spending: 4250, cashable: 0 });
    const album = (await get(zara, '/v1/gift-album')).gifts;
    expect(album).toHaveLength(1);
    expect(album[0]).toMatchObject({ gift: FIVE, circle: true, reason: 'live', thanked: null });
    expect(album[0].from).toHaveLength(3);
    expect(JSON.stringify(album)).not.toMatch(/points|received|minor|spending/i);
    // Nor from Download my data: each side has only its own.
    const [theirs, mine] = [(await gather(db, zara.userId)).gifts_given!, (await gather(db, ama.userId)).gifts_given!];
    expect(theirs).toHaveLength(3);
    for (const g of theirs) expect(Object.keys(g)).not.toEqual(expect.arrayContaining(['received']));
    expect(JSON.stringify(theirs)).not.toMatch(/received|value_minor|from_spending/);
    expect(JSON.stringify(mine)).not.toMatch(/received|cash_minor/);
  });
  it('someone who has too few YuhPoints, or would give all of it alone, can’t', async () => {
    const { ama, id } = await world({ points: 500 });
    expect((await post(ama, `/v1/gift-circles/${id}/put`, { parts: 1 })).field).toBe('points');
    expect((await post(ama, `/v1/gift-circles/${id}/put`, { parts: 5 })).field).toBe('parts');
    expect(await has(ama)).toBe(500);
  });
  it('with money too: each pays only their part, it waits, and it reaches the receiver as one sum', async () => {
    const { ama, kofi, esi, zara, id } = await world({ gift: fifty, parts: 10 });
    const paid = await payPart(ama, id, 4);
    expect(paid).toMatchObject({ status: 'paid', price: { amountMinor: 4 * Math.round(paid.price.amountMinor / 4) } });
    const each = paid.price.amountMinor / 4;
    expect(await ledger()).toMatchObject({ 'yuhshi:gifts-unused': -4 * each });
    // It isn't a gift of theirs to send or give back in the shop.
    expect((await get(ama, '/v1/gifts/shop')).mine).toEqual([]);
    expect((await post(ama, '/v1/gifts/refunds', { gift: fifty })).ok).toBe(false);
    await payPart(kofi, id, 5);
    expect((await post(esi, `/v1/gift-circles/${id}/put`, { parts: 1 })).circle.state).toBe('given');
    const coming = (await get(zara, '/v1/gifts/shop')).coming;
    expect(coming).toMatchObject([{ gift: fifty, from: null, together: true }]);
    later(61);
    await releaseGifts(ctx());
    const l = await ledger();
    expect(l['yuhshi:gifts-unused']).toBeUndefined();
    expect(Object.values(l).reduce((a, b) => a + b, 0)).toBe(0);
    expect((await balances(db, zara.userId)).cashable).toBe(Math.round(4 * each * 10 * 0.85) + Math.round(5 * each * 10 * 0.85));
  });
  it('a part too small to pay on its own is for YuhPoints only', async () => {
    const { ama, id } = await world();
    expect((await get(ama, `/v1/gift-circles/${id}`)).circle.choices).toMatchObject([{ n: 1, points: 1000, amountMinor: null }, { n: 2 }, { n: 3 }, { n: 4 }]);
    expect((await payPart(ama, id, 1)).ok).not.toBe(true);
  });
  it('two payments for the last place: one is in, the other’s money goes back', async () => {
    const { ama, kofi, esi, id } = await world({ gift: fifty, parts: 4 });
    await payPart(ama, id, 2);
    const url = `/v1/pay/price?kind=gift&id=circle:${id}:2`;
    const orders = [];
    for (const u of [kofi, esi]) {
      const p = await get(u, url);
      orders.push([u, (await post(u, '/v1/pay/orders', { key: `last-${++n}-key`, kind: 'gift', id: `circle:${id}:2`, seenMinor: p.amountMinor, seenCurrency: p.currency })).orderId] as const);
    }
    const said = [];
    for (const [u, o] of orders) {
      pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o]))[0]!.r);
      said.push((await get(u, `/v1/pay/orders/${o}`)).status);
    }
    expect(said).toEqual(['paid', 'refunded']);
  });
});

describe('everything goes back', () => {
  it('when its time is over and it isn’t full, YuhPoints and money alike', async () => {
    const { ama, kofi, zara, id } = await world({ gift: fifty, parts: 10 });
    const paid = await payPart(ama, id, 2);
    await post(kofi, `/v1/gift-circles/${id}/put`, { parts: 2 });
    expect(await has(kofi)).toBeLessThan(50_000);
    later(7.01);
    expect((await post(kofi, `/v1/gift-circles/${id}/put`, { parts: 1 })).code).toBe('notFound');
    expect(await sweepCircles(ctx())).toEqual({ ended: 1 });
    expect(await has(kofi)).toBe(50_000);
    expect((await get(ama, `/v1/pay/orders/${paid.orderId}`)).status).toBe('refunded');
    expect((await ledger())['yuhshi:gifts-unused']).toBeUndefined();
    expect(await kinds(ama)).toEqual(['circle-ended']);
    expect(await kinds(zara)).toEqual([]);
    expect(await sweepCircles(ctx())).toEqual({ ended: 0 });
  });
  it('when someone takes theirs back, or whoever began it ends it', async () => {
    const { ama, kofi, id } = await world();
    await post(kofi, `/v1/gift-circles/${id}/put`, { parts: 2 });
    expect((await post(kofi, `/v1/gift-circles/${id}`, { did: 'back' })).circle).toMatchObject({ mine: 0, progress: 'none', joined: true });
    expect(await has(kofi)).toBe(50_000);
    await post(kofi, `/v1/gift-circles/${id}/put`, { parts: 2 });
    expect((await post(kofi, `/v1/gift-circles/${id}`, { did: 'end' })).code).toBe('notFound');
    expect((await post(ama, `/v1/gift-circles/${id}`, { did: 'end' })).circle.state).toBe('ended');
    expect(await has(kofi)).toBe(50_000);
  });
  it('only their part when a block came between, for all when the receiver switched gifts off', async () => {
    const { ama, kofi, esi, zara, id } = await world();
    await post(kofi, `/v1/gift-circles/${id}/put`, { parts: 2 });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [zara.userId, kofi.userId, clock.toISOString()]);
    await post(ama, `/v1/gift-circles/${id}/put`, { parts: 2 });
    expect((await post(esi, `/v1/gift-circles/${id}/put`, { parts: 1 })).circle).toMatchObject({ state: 'open', mine: 1 });
    expect(await has(kofi)).toBe(50_000);
    await db.query('UPDATE giving_settings SET receiving = false WHERE user_id = $1', [zara.userId]);
    later(8);
    await sweepCircles(ctx());
    expect([await has(ama), await has(esi)]).toEqual([50_000, 50_000]);
    expect(await kinds(zara)).toEqual([]);
  });
  it('a part held for a look goes back whole when staff return it', async () => {
    const { ama, kofi, zara, id } = await world({ gift: fifty, parts: 4 });
    // Zara gave to Ama a day ago: the usual sign that a person looks at.
    await db.query("INSERT INTO gifts_given (id, send_id, gift_id, giver_id, recipient_id, place, place_id, status, created_at) VALUES ('g0', 's0', 'thanks', $1, $2, 'post', 'v', 'given', $3)", [zara.userId, ama.userId, clock.toISOString()]);
    const mine = await payPart(ama, id, 2);
    await payPart(kofi, id, 2);
    const held = await db.query<{ send_id: string; giver_id: string }>("SELECT send_id, giver_id FROM gifts_given WHERE status = 'held'");
    expect(held.map((h) => h.giver_id)).toEqual([ama.userId]);
    const s = await member('staff');
    await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', $2)", [s.userId, clock.toISOString()]);
    await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
    expect((await post(s, `/internal/v1/gifts/${held[0]!.send_id}/return`)).ok).toBe(true);
    await sweepCircles(ctx());
    expect((await get(ama, `/v1/pay/orders/${mine.orderId}`)).status).toBe('refunded');
  });
});

describe('thank you', () => {
  it('one note reaches everyone who gave, in their language, and never asks for more', async () => {
    const { ama, kofi, esi, zara, id } = await world();
    for (const [u, k] of [[ama, 2], [kofi, 2], [esi, 1]] as const) await post(u, `/v1/gift-circles/${id}/put`, { parts: k });
    expect((await post(zara, `/v1/gift-album/${id}/thanks`, { words: '' })).field).toBe('words');
    expect((await post(zara, `/v1/gift-album/${id}/thanks`, { words: 'Thank you! Send me gifts again' })).field).toBe('words');
    expect((await post(zara, `/v1/gift-album/${id}/thanks`, { words: 'Call me on +44 7911 123456' })).field).toBe('words');
    expect((await post(kofi, `/v1/gift-album/${id}/thanks`, { words: 'Merci' })).code).toBe('notFound');
    expect((await post(zara, `/v1/gift-album/${id}/thanks`, { words: 'Merci, vous êtes merveilleux' })).ok).toBe(true);
    expect((await post(zara, `/v1/gift-album/${id}/thanks`, { words: 'Merci' })).code).toBe('conflict');
    expect((await get(zara, '/v1/gift-album')).gifts[0].thanked).toBe('Merci, vous êtes merveilleux');
    const got = (await get(kofi, '/v1/gift-album?side=thanks')).thanks;
    expect(got).toMatchObject([{ words: 'Merci, vous êtes merveilleux', gift: FIVE }]);
    expect(await kinds(kofi)).toContain('gift-thanks');
    expect((await post(kofi, '/v1/gift-album/translate', { to: 'en' })).said).toMatchObject([{ id: got[0].id, from: 'fr' }]);
    // Taken out of an album, and back again; the other givers keep theirs.
    await post(kofi, `/v1/gift-album/${got[0].id}/out`);
    expect((await get(kofi, '/v1/gift-album?side=thanks')).thanks).toEqual([]);
    expect((await get(esi, '/v1/gift-album?side=thanks')).thanks).toHaveLength(1);
    await post(kofi, `/v1/gift-album/${got[0].id}/out`, { out: false });
    expect((await get(kofi, '/v1/gift-album?side=thanks')).thanks).toHaveLength(1);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, zara.userId, clock.toISOString()]);
    expect((await get(kofi, '/v1/gift-album?side=thanks')).thanks).toEqual([]);
    expect((await get(zara, '/v1/gift-album')).gifts[0].from).toHaveLength(2);
    expect((await app.inject({ method: 'DELETE', url: `/v1/gift-album/${id}/thanks`, headers: zara.h })).json().ok).toBe(true);
    expect((await get(esi, '/v1/gift-album?side=thanks')).thanks).toEqual([]);
  });
});
