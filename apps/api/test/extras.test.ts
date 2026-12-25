/** YuhAddon Storage and YuhAddon Gift Pass (registers/kept-files.v1.json, registers/gift-pass.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { accountName, planPrices } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { listPriceCents } from '@yuhshi/registers/billing';
import { giftPass as R, giftPassItem } from '@yuhshi/registers/gift-pass';
import { keptFiles as K, storageItem } from '@yuhshi/registers/kept-files';
import { keepClaim } from '../src/bank-claims';
import { bandOf } from '../src/billing-plans';
import { sweepGiftPasses } from '../src/gift-pass';
import { keptOf, noRoomFor } from '../src/kept-files';
import { sweepOrders, sweepPlans, sweepRenewing } from '../src/modules/billing';
import { buildServer, type AppContext } from '../src/server';

const GB = K.gigabyte;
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
async function member(name: string, country = 'US', plan = 'free'): Promise<Who> {
  const email = `${name}@example.com`;
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, pass_plan = $4 WHERE id = $1', [r.userId, country, clock.toISOString(), plan]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const mutual = async (a: Who, b: Who) => {
  for (const [x, y] of [[a, b], [b, a]] as const) await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [x.userId, y.userId, clock.toISOString()]);
};
const call = (w: Who, method: 'GET' | 'POST', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(payload ? { payload } : {}) });
async function days(n: number) {
  clock = new Date(clock.getTime() + n * 86_400_000);
  await db.query('UPDATE sessions SET expires_at = $1', [new Date(clock.getTime() + 86_400_000).toISOString()]);
}
let n = 0;
async function buy(w: Who, kind: string, id: string) {
  const p = (await call(w, 'GET', `/v1/pay/price?kind=${kind}&id=${encodeURIComponent(id)}`)).json();
  const r = await call(w, 'POST', '/v1/pay/orders', { kind, id, key: `extra-key-${++n}`, seenMinor: p.amountMinor });
  const o = r.json();
  if (!o.ok) return { ...o, price: p };
  const ref = (await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r;
  pay.succeed(ref);
  return { ...(await call(w, 'GET', `/v1/pay/orders/${o.orderId}`)).json(), ref, price: p };
}
const video = (w: Who, id: string, gb: number, format = 'sagas', more = '') =>
  db.query(`INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at${more ? ', deleted_at' : ''}) VALUES ($1, $2, $3, 'posted', 'everyone', 'everyone', $1, 600, 1280, 720, $4, $5${more ? ', $5' : ''})`, [id, w.userId, format, JSON.stringify({ main: { key: id, bytes: gb * GB }, small: { key: `${id}s`, bytes: GB } }), clock.toISOString()]);
const ledger = async () => Object.fromEntries((await db.query<{ account: string; n: string }>('SELECT account, sum(amount_minor) AS n FROM pay_ledger GROUP BY account HAVING sum(amount_minor) <> 0')).map((r) => [r.account, Number(r.n)]));
const planOf = async (w: Who) => (await db.query<{ p: string }>('SELECT pass_plan AS p FROM users WHERE id = $1', [w.userId]))[0]!.p;
const endOf = async (w: Who) => new Date((await db.query<{ e: string }>('SELECT ends_at AS e FROM pay_plans WHERE user_id = $1', [w.userId]))[0]!.e).toISOString();
const kinds = async (w: Who) => (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 ORDER BY at', [w.userId])).map((x) => x.kind);

describe('Your storage', () => {
  it('counts only big files that stay, each once, and never YuhYarns or what is deleted', async () => {
    const w = await member('ama');
    await video(w, 'v1', 2);
    await video(w, 'v2', 1, 'yarns');
    await video(w, 'v3', 1, 'glints', 'deleted');
    const s = (await call(w, 'GET', '/v1/me/storage')).json();
    expect(s).toMatchObject({ mine: { videos: 2 * GB, market: 0, recordings: 0 }, used: 2 * GB, planGb: 5, addedGb: 0, limit: 5 * GB, shared: false });
    expect(s.largest).toEqual([{ kind: 'videos', id: 'v1', title: 'v1', bytes: 2 * GB }]);
  });
  it('counts a replay or recording only once it is kept', async () => {
    const w = await member('ama');
    const at = clock.toISOString();
    await db.query("INSERT INTO pub_streams (id, host_id, audience, started_at, counted_at, replay_status, replay_until, replay_bytes) VALUES ('p1', $1, 'everyone', $2, $2, 'ready', $2, $3)", [w.userId, at, 3 * GB]);
    expect((await keptOf(db, w.userId, clock)).used).toBe(0);
    await video(w, 'v1', 3);
    expect((await call(w, 'POST', '/v1/pub/replays/p1/keep')).json()).toMatchObject({ ok: false, field: 'storage' });
    await db.query("UPDATE video_posts SET deleted_at = $1", [at]);
    expect((await call(w, 'POST', '/v1/pub/replays/p1/keep')).statusCode).toBe(200);
    expect((await keptOf(db, w.userId, clock)).mine.recordings).toBe(3 * GB);
  });
  it('adds up what is bought, at the price of the country, and lets big files wait when a month ends, deleting nothing', async () => {
    const w = await member('ama');
    await video(w, 'v1', 5);
    expect(await noRoomFor(ctx(), w.userId, 1)).toMatch(/full/);
    const o = await buy(w, 'storage', 'storage:100');
    expect(o).toMatchObject({ status: 'paid', title: 'YuhAddon Storage, 100 GB', amountMinor: planPrices.addon.storage.monthly, price: { renews: 'monthly' } });
    await buy(w, 'storage', 'storage:200');
    expect(await keptOf(db, w.userId, clock)).toMatchObject({ addedGb: 300, limit: 305 * GB });
    expect(await noRoomFor(ctx(), w.userId, 200 * GB)).toBeNull();
    // The same size again comes after the month that runs.
    await buy(w, 'storage', 'storage:100');
    expect((await keptOf(db, w.userId, clock)).addedGb).toBe(300);
    await days(32);
    await sweepRenewing(ctx());
    expect((await keptOf(db, w.userId, clock)).addedGb).toBe(100);
    await days(40);
    expect(await keptOf(db, w.userId, clock)).toMatchObject({ used: 5 * GB, addedGb: 0 });
    expect(await noRoomFor(ctx(), w.userId, 1)).toMatch(/Everything you have stays/);
    expect((await call(await member('chidi', 'NG'), 'GET', '/v1/me/storage')).json().sizes[0].amountMinor).toBe(listPriceCents(199, bandOf('NG')));
  });
  it('is one storage for a whole family, and a seat in a business has what Max has', async () => {
    const [o, a] = [await member('owner', 'US', 'fam'), await member('ana', 'US', 'fam')];
    await db.query("INSERT INTO pay_family (owner_id, member_id, state, at) VALUES ($1, $2, 'in', $3)", [o.userId, a.userId, clock.toISOString()]);
    await video(o, 'v1', 1500);
    await video(a, 'v2', 499);
    for (const w of [o, a]) expect(await keptOf(db, w.userId, clock)).toMatchObject({ used: 1999 * GB, limit: 2000 * GB, shared: true });
    expect((await keptOf(db, a.userId, clock)).mine.videos).toBe(499 * GB);
    expect(await noRoomFor(ctx(), a.userId, 2 * GB)).toMatch(/family/);
    expect((await keptOf(db, (await member('ben', 'US', 'team')).userId, clock)).planGb).toBe(1000);
  });
  it('refuses a new video at the first piece, says so, and ends with the bank’s money', async () => {
    const w = await member('ama');
    await db.query("UPDATE users SET real_name = 'Ama Mensah', display_name = 'Ama' WHERE id = $1", [w.userId]);
    await video(w, 'v1', 4.5);
    const send = (total: number) => app.inject({ method: 'POST', url: `/v1/videos/uploads/pieces?format=sagas&set=set-abcdefgh&n=0&total=${total}`, headers: { ...w.h, 'content-type': 'application/x-yuhshi-piece' }, payload: Buffer.alloc(16, 1) });
    expect((await send(GB)).json()).toMatchObject({ ok: false, code: 'conflict', field: 'storage' });
    expect((await send(1000)).statusCode).toBe(201);
    const o = await buy(w, 'storage', 'storage:100');
    expect((await send(GB)).statusCode).toBe(201);
    await keepClaim(ctx(), { ref: 'test:claim', paymentRef: o.ref, amount: null, state: 'lost', reason: 'fraud', asking: false, answerBy: null });
    expect((await send(GB)).json()).toMatchObject({ field: 'storage' });
    expect(await ledger()).toEqual({});
  });
  it('sells only its own sizes', () => {
    expect(storageItem('storage:100')).toBe(100);
    for (const id of ['storage:1', 'storage:', '100', 'storage:100:2']) expect(storageItem(id), id).toBeNull();
  });
});

describe('Gift Pass', () => {
  const give = (a: Who, b: Who, what = 'plus:monthly') => buy(a, 'gift-pass', `${what}:${b.userId}`);
  const act = (w: Who, id: string, did: string) => call(w, 'POST', `/v1/me/gift-passes/${id}`, { did });
  it('costs what the plan costs where the receiver lives, waits for their yes and then starts', async () => {
    const [a, b] = [await member('ama'), await member('ben', 'NG')];
    expect((await give(a, b)).message).toMatch(/keep up/);
    await mutual(a, b);
    const o = await give(a, b);
    expect(o).toMatchObject({ status: 'paid', amountMinor: listPriceCents(planPrices.pass.plus.monthly, bandOf('NG')), price: { option: expect.stringContaining('YuhPass Plus') } });
    expect(await planOf(b)).toBe('free');
    expect(await kinds(b)).toEqual(['gift-pass']);
    const got = (await call(b, 'GET', '/v1/me/gift-passes')).json();
    expect(got.got).toHaveLength(1);
    expect(JSON.stringify(got)).not.toMatch(/amount|price/i);
    expect((await give(a, b)).message).toMatch(/still waits/);
    expect((await act(a, o.orderId, 'use')).statusCode).toBe(404);
    expect((await act(b, o.orderId, 'use')).statusCode).toBe(200);
    expect(await planOf(b)).toBe('plus');
    expect(await endOf(b)).toBe('2027-01-01T10:00:00.000Z');
    expect((await act(b, o.orderId, 'use')).statusCode).toBe(404);
    expect((await call(a, 'GET', '/v1/me/gift-passes')).json().given[0]).toMatchObject({ state: 'used' });
    expect(await ledger()).toEqual({ [accountName('provider', 'receivable')]: o.amountMinor, [accountName('yuhshi', 'sales-gift-pass')]: -o.amountMinor });
    // It never renews: told once that it ends, then back to YuhPass Free.
    await days(27);
    await sweepRenewing(ctx());
    expect(await kinds(b)).toEqual(['gift-pass', 'ends-soon']);
    await days(6);
    await sweepRenewing(ctx());
    await sweepPlans(ctx());
    expect(await planOf(b)).toBe('free');
    expect(await db.query("SELECT 1 FROM pay_orders WHERE by_itself")).toEqual([]);
  });
  it('adds to the same plan, turns a smaller one into extra days, and waits behind a bigger one', async () => {
    const [a, b] = [await member('ama'), await member('ben')];
    await mutual(a, b);
    await buy(b, 'plan', 'plus:monthly');
    await act(b, (await give(a, b)).orderId, 'use');
    expect(await endOf(b)).toBe('2027-02-01T10:00:00.000Z');
    await act(b, (await give(a, b, 'pro:yearly')).orderId, 'use');
    expect(await planOf(b)).toBe('pro');
    // Two months of Plus at US$9.99 are worth 36 days of a year of Pro at US$199.99.
    expect(await endOf(b)).toBe('2028-01-06T10:00:00.000Z');
    expect((await give(a, b)).message).toMatch(/right now/);
    const c = await member('chi');
    await mutual(a, c);
    const o = await give(a, c);
    await buy(c, 'plan', 'max:monthly');
    expect((await act(c, o.orderId, 'use')).json().message).toMatch(/already has everything/);
    expect((await call(c, 'GET', '/v1/me/gift-passes')).json().got).toHaveLength(1);
  });
  it('gives all the money back when it isn’t wanted, is taken back, or nobody answers in time', async () => {
    const [a, b] = [await member('ama'), await member('ben')];
    await mutual(a, b);
    const status = async (id: string) => (await db.query<{ s: string }>('SELECT status AS s FROM pay_orders WHERE id = $1', [id]))[0]!.s;
    const one = await give(a, b);
    expect((await act(b, one.orderId, 'back')).statusCode).toBe(404);
    expect((await act(b, one.orderId, 'no')).statusCode).toBe(200);
    expect(await kinds(b)).toEqual([]);
    const two = await give(a, b);
    expect((await act(a, two.orderId, 'back')).statusCode).toBe(200);
    const three = await give(a, b);
    await days(R.openDays - 1);
    expect(await sweepGiftPasses(ctx())).toEqual({ returned: 0 });
    await days(2);
    expect((await act(b, three.orderId, 'use')).statusCode).toBe(404);
    expect(await sweepGiftPasses(ctx())).toEqual({ returned: 1 });
    await sweepOrders(ctx());
    for (const o of [one, two, three]) expect(await status(o.orderId)).toBe('refunded');
    expect(await ledger()).toEqual({});
    // Taking it back oneself needs no notice; and a no looks the same as no answer.
    expect(await kinds(a)).toEqual(['gift-pass-back', 'gift-pass-back']);
    expect((await call(a, 'GET', '/v1/me/gift-passes')).json().given.map((g: { state: string }) => g.state)).toEqual(['back', 'back', 'back']);
  });
  it('comes back after a block, and a bank’s decision never takes time from the receiver', async () => {
    const [a, b, c] = [await member('ama'), await member('ben'), await member('chi')];
    await mutual(a, b);
    await mutual(a, c);
    await give(a, b);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [b.userId, a.userId, clock.toISOString()]);
    expect(await sweepGiftPasses(ctx())).toEqual({ returned: 1 });
    const o = await give(a, c);
    await act(c, o.orderId, 'use');
    await keepClaim(ctx(), { ref: 'test:claim', paymentRef: o.ref, amount: null, state: 'lost', reason: 'fraud', asking: false, answerBy: null });
    expect(await planOf(c)).toBe('plus');
    expect(await ledger()).toEqual({});
  });
  it('is only for Plus, Pro and Max, and never for yourself', async () => {
    const a = await member('ama');
    expect(giftPassItem('plus:monthly:usr_1')).toEqual({ tier: 'plus', period: 'monthly', to: 'usr_1' });
    for (const id of ['fam:monthly:usr_1', 'life:once:usr_1', 'plus:monthly', 'plus:monthly:u:x']) expect(giftPassItem(id), id).toBeNull();
    expect((await give(a, a)).ok).toBe(false);
  });
});
