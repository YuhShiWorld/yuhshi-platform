/** YuhAds (registers/ads.v1.json): money, checks, who sees an ad, what it costs, staff, and what the clock does. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auction, lowestCents, unitMilli } from '@yuhshi/registers/ads';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { countMissions, moneyOf, sweepAds } from '../src/ads';
import type { PageResponse } from '../src/safe-fetch';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
let pages: Record<string, string>;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', vault: new MemoryVault(), siteOrigin: 'https://yuhshi.com', pageFetch: fetchPage, files: { remove: async () => undefined } }) as unknown as AppContext;
const fetchPage = async (url: string): Promise<PageResponse> => {
  const html = pages[url];
  if (html === undefined) throw new Error('no page');
  return { status: 200, type: 'text/html', bytes: Buffer.from(html), location: null };
};
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  pages = { 'https://okafor.example/shop': '<title>Okafor</title><p>Cloth</p>' };
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', pageFetch: fetchPage });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; h: { authorization: string } };
async function member(email: string, country = 'US', plan = 'free'): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, pass_plan = $4, created_at = '2026-10-01' WHERE id = $1", [r.userId, country, clock.toISOString(), plan]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(payload ? { payload } : {}) });
async function staff(): Promise<Who> {
  const s = await member('staff@example.com');
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', $2)", [s.userId, clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  return s;
}
let n = 0;
async function addMoney(w: Who, org: string, cents: number) {
  const id = `${org}|money|${cents}`;
  const p = (await call(w, 'GET', `/v1/pay/price?kind=ads&id=${encodeURIComponent(id)}`)).json();
  const o = (await call(w, 'POST', '/v1/pay/orders', { kind: 'ads', id, key: `ads-key-${++n}`, seenMinor: p.amountMinor })).json();
  pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
  expect((await call(w, 'GET', `/v1/pay/orders/${o.orderId}`)).json()).toMatchObject({ status: 'paid', amountMinor: cents });
  return o.orderId as string;
}
const png = async (width: number, height: number) => Buffer.from(await encodePng({ width, height, data: new Uint8Array(width * height * 4).fill(180) })).toString('base64');
const make = async (w: Who, org: string, format = 'break', more: object = {}) => {
  const { ad } = (await call(w, 'POST', '/v1/ads', { org, format, name: 'Cloth', lang: 'en' })).json();
  const r = await call(w, 'PUT', `/v1/ads/${ad.id}`, { headline: 'Cloth made by hand', words: 'Handwoven in Lagos, sent as patterns.', subject: 'clothes', link: 'https://okafor.example/shop', ...more });
  expect(r.statusCode, r.body).toBe(200);
  const [x, y] = format === 'window' ? [1280, 720] : [720, 720];
  const p = await call(w, 'POST', `/v1/ads/${ad.id}/picture`, { data: await png(x!, y!) });
  expect(p.statusCode, p.body).toBe(201);
  return ad.id as string;
};
const org = async (w: Who, name = 'Okafor Textiles') => (await call(w, 'POST', '/v1/orgs', { name, kind: 'company', country: 'NG' })).json().id as string;
const sendIt = async (w: Who, id: string) => (await call(w, 'POST', `/v1/ads/${id}/send`, {})).json().ad;
const approve = (s: Who, id: string) => call(s, 'POST', `/internal/v1/ads/${id}`, { did: 'approve' });
const one = async (w: Who, place = 'hop', more: object = {}) => (await call(w, 'POST', '/v1/ads/one', { place, lang: 'en', ...more })).json().ad;
const did = (w: Who, show: string, d: 'seen' | 'tap') => call(w, 'POST', `/v1/ads/shows/${show}`, { did: d });
async function running(format = 'break', more: object = {}): Promise<{ o: Who; s: Who; id: string; org: string }> {
  const o = await member('owner@example.com');
  const s = await staff();
  const oid = await org(o);
  await addMoney(o, oid, 1000);
  const id = await make(o, oid, format, more);
  expect(await sendIt(o, id)).toMatchObject({ state: 'team' });
  expect((await approve(s, id)).statusCode).toBe(200);
  return { o, s, id, org: oid };
}

describe('making an ad', () => {
  it('is for the owner and admins of a business; anyone else finds nothing', async () => {
    const o = await member('owner@example.com');
    const x = await member('x@example.com');
    const id = await org(o);
    const ad = await make(o, id);
    for (const [m, url, b] of [['GET', `/v1/ads?org=${id}`], ['GET', `/v1/ads/${ad}`], ['PUT', `/v1/ads/${ad}`, { name: 'Mine' }], ['DELETE', `/v1/ads/${ad}`], ['POST', '/v1/ads', { org: id, format: 'break' }], ['GET', `/v1/ads/${ad}/picture`]] as const) expect((await call(x, m, url, b)).statusCode, url).toBe(404);
  });
  it('keeps to the sizes, lengths and lowest prices', async () => {
    const o = await member('owner@example.com');
    const id = await make(o, await org(o), 'window');
    const put = async (b: object) => (await call(o, 'PUT', `/v1/ads/${id}`, b)).json();
    expect(await put({ headline: 'x'.repeat(41) })).toMatchObject({ field: 'headline' });
    expect(await put({ words: 'x'.repeat(126) })).toMatchObject({ field: 'words' });
    expect(await put({ bidCents: 599 })).toMatchObject({ field: 'bidCents' });
    expect(await put({ payBy: 'clicks', bidCents: 29 })).toMatchObject({ field: 'bidCents' });
    expect(await put({ dailyCents: 499 })).toMatchObject({ field: 'dailyCents' });
    expect(await put({ link: 'http://okafor.example' })).toMatchObject({ field: 'link' });
    expect(await put({ link: 'https://wa.me/123' })).toMatchObject({ field: 'link' });
    expect(await put({ countries: ['XX'] })).toMatchObject({ field: 'countries' });
    expect((await call(o, 'POST', `/v1/ads/${id}/picture`, { data: await png(720, 720) })).json()).toMatchObject({ field: 'data' });
  });
  it('a business where prices are lower can use less a day', async () => {
    const o = await member('owner@example.com', 'NG');
    const id = await org(o);
    const least = (await call(o, 'GET', `/v1/ads?org=${id}`)).json().leastDaily;
    expect(least).toBeLessThan(500);
    expect(least).toBeGreaterThan(0);
  });
  it('only promotes what its maker made', async () => {
    const o = await member('owner@example.com');
    const x = await member('x@example.com');
    const ev = (await call(x, 'POST', '/v1/events', { title: 'Drum night', topic: 'music', startsAt: '2026-12-10T18:00:00.000Z', minutes: 60, audience: 'public' })).json();
    const evId = ev.event?.id ?? ev.id;
    const { ad } = (await call(o, 'POST', '/v1/ads', { org: await org(o), format: 'event' })).json();
    expect((await call(o, 'PUT', `/v1/ads/${ad.id}`, { thing: { kind: 'event', id: evId } })).json()).toMatchObject({ field: 'thing' });
  });
});

describe('the checks', () => {
  it('say what has to change, and nothing runs until it did', async () => {
    const o = await member('owner@example.com');
    const id = await make(o, await org(o));
    const why = async (b: object) => {
      await call(o, 'PUT', `/v1/ads/${id}`, b);
      const a = await sendIt(o, id);
      return [a.state, a.checks.filter((c: { state: string }) => c.state === 'fix').map((c: { id: string; why: string }) => `${c.id}:${c.why}`)];
    };
    expect(await why({ words: 'Pay outside YuhMPay for a discount.' })).toEqual(['fix', ['scams:scam']]);
    expect(await why({ words: 'Message me on WhatsApp +234 803 555 0123' })).toEqual(['fix', ['scams:contact']]);
    expect(await why({ words: 'A guaranteed result.' })).toEqual(['fix', ['claims:claim']]);
    expect(await why({ words: 'The best casino in town.' })).toEqual(['fix', ['claims:notAllowed']]);
    expect(await why({ words: 'From YuhShi for you.' })).toEqual(['fix', ['words:brand']]);
    pages['https://okafor.example/shop'] = '<form><input name="p" type="password"></form>';
    expect(await why({ words: 'Handwoven in Lagos.' })).toEqual(['fix', ['landing:password']]);
    delete pages['https://okafor.example/shop'];
    expect(await why({ headline: 'Cloth' })).toEqual(['fix', ['landing:closed']]);
  });
  it('a first ad and a new web page go to a person; the next ad to the same page runs at once', async () => {
    const { o, org: oid } = await running();
    const next = await make(o, oid);
    expect(await sendIt(o, next)).toMatchObject({ state: 'running' });
    pages['https://other.example/'] = '<p>Hi</p>';
    await call(o, 'PUT', `/v1/ads/${next}`, { link: 'https://other.example/' });
    expect(await sendIt(o, next)).toMatchObject({ state: 'team', checks: expect.arrayContaining([{ id: 'landing', state: 'team', why: 'newPage' }]) });
  });
  it('any change to the words stops a running ad; a new price does not', async () => {
    const { o, id } = await running();
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { bidCents: 900 })).json().ad.state).toBe('running');
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { headline: 'Another line' })).json().ad.state).toBe('draft');
    expect(await one(await member('v@example.com'))).toBeNull();
  });
  it('staff can’t decide on their own business’s ad, or let through what a check refuses', async () => {
    const s = await staff();
    const id = await make(s, await org(s, 'Staff Shop'));
    await sendIt(s, id);
    expect((await approve(s, id)).statusCode).toBe(403);
    const o = await member('owner@example.com');
    const ad = await make(o, await org(o));
    await sendIt(o, ad);
    pages['https://okafor.example/shop'] = '<input type="password">';
    expect((await approve(s, ad)).statusCode).toBe(409);
    expect((await call(s, 'POST', `/internal/v1/ads/${ad}`, { did: 'decline' })).json()).toMatchObject({ field: 'reason' });
    expect((await call(s, 'POST', `/internal/v1/ads/${ad}`, { did: 'decline', reason: 'landing', note: 'It asks for a password.' })).statusCode).toBe(200);
    expect((await call(o, 'GET', `/v1/ads/${ad}`)).json().ad).toMatchObject({ state: 'declined', reason: 'landing', note: 'It asks for a password.' });
  });
});

describe('who sees an ad', () => {
  it('Free members after their first week, where the business isn’t their own and nobody blocked anyone', async () => {
    const { o, id } = await running();
    const v = await member('v@example.com');
    expect(await one(v)).toMatchObject({ id, by: 'Okafor Textiles', headline: 'Cloth made by hand', host: 'okafor.example' });
    expect(await one(o)).toBeNull();
    for (const plan of ['plus', 'max', 'team']) expect(await one(await member(`${plan}@example.com`, 'US', plan)), plan).toBeNull();
    const fresh = await member('new@example.com');
    await db.query('UPDATE users SET created_at = $2 WHERE id = $1', [fresh.userId, new Date(clock.getTime() - 6 * 86_400_000).toISOString()]);
    expect(await one(fresh)).toBeNull();
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [v.userId, o.userId, clock.toISOString()]);
    expect(await one(v)).toBeNull();
  });
  it('fits the place, the country, the language and the topic of what is open, and nothing else', async () => {
    const { o, id } = await running('window', { countries: ['NG', 'GH'], languages: ['en'] });
    const v = await member('v@example.com', 'US');
    expect(await one(v, 'country', { country: 'NG' })).toMatchObject({ id });
    expect(await one(v, 'country', { country: 'BR' })).toBeNull();
    expect(await one(v, 'country', { country: 'NG', lang: 'fr' })).toBeNull();
    expect(await one(v, 'hop')).toBeNull();
    await call(o, 'POST', `/v1/ads/${id}/pause`, { on: true });
    expect(await one(v, 'country', { country: 'NG' })).toBeNull();
  });
  it('a search ad shows only for its own words, and hiding it keeps it away', async () => {
    const { id } = await running('search', { searchWords: ['woven cloth', 'ankara'] });
    const v = await member('v@example.com');
    expect(await one(v, 'search', { query: 'Ankara dress' })).toMatchObject({ id });
    expect(await one(v, 'market', { query: 'woven cloth from Lagos' })).toMatchObject({ id });
    expect(await one(v, 'search', { query: 'cloth' })).toBeNull();
    expect(await one(v, 'market')).toBeNull();
    await call(v, 'POST', `/v1/ads/${id}/hide`, {});
    expect(await one(v, 'search', { query: 'ankara' })).toBeNull();
  });
  it('one person sees an ad at most 3 times a day', async () => {
    await running();
    const v = await member('v@example.com');
    for (let i = 0; i < 3; i++) await did(v, (await one(v)).show, 'seen');
    expect(await one(v)).toBeNull();
    clock = new Date(clock.getTime() + 86_400_000);
    await db.query('UPDATE sessions SET expires_at = $1', [new Date(clock.getTime() + 86_400_000).toISOString()]);
    expect(await one(v)).not.toBeNull();
  });
  it('switched off in a country, no ad shows there', async () => {
    await running();
    const v = await member('v@example.com', 'KE');
    expect(await one(v)).not.toBeNull();
    await db.query("INSERT INTO feature_switches (feature, place, is_on, changed_at) VALUES ('yuhads', 'KE', false, $1)", [clock.toISOString()]);
    expect(await one(v)).toBeNull();
  });
});

describe('what it costs', () => {
  it('counts a view and a tap once, only for the person it was shown to', async () => {
    const { o, id, org: oid } = await running();
    const v = await member('v@example.com');
    const x = await member('x@example.com');
    const a = await one(v);
    expect((await did(x, a.show, 'seen')).statusCode).toBe(404);
    for (let i = 0; i < 3; i++) await did(v, a.show, 'seen');
    expect((await did(v, a.show, 'tap')).json()).toMatchObject({ link: 'https://okafor.example/shop' });
    // $6 for 1,000 views: 0.6 cents for one.
    expect((await moneyOf(db, oid, clock)).leftMilli).toBe(1_000_000 - 600);
    // One person is too few to say how many.
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.results).toMatchObject({ views: 1, clicks: 1, reached: null });
  });
  it('a tap costs 30 cents, and less where prices are lower', async () => {
    const { org: oid } = await running('break', { payBy: 'clicks', dailyCents: 1000 });
    const v = await member('v@example.com');
    const a = await one(v);
    await did(v, a.show, 'seen');
    expect((await moneyOf(db, oid, clock)).leftMilli).toBe(1_000_000);
    await did(v, a.show, 'tap');
    expect((await moneyOf(db, oid, clock)).leftMilli).toBe(970_000);
    const ng = await member('ng@example.com', 'NG');
    await did(ng, (await one(ng)).show, 'tap');
    const left = (await moneyOf(db, oid, clock)).leftMilli;
    expect(left).toBeLessThan(970_000);
    expect(left).toBeGreaterThan(940_000);
  });
  it('the higher one shows and pays only what it takes to win from another business', async () => {
    const { s, org: oid } = await running('break', { bidCents: 2000 });
    const r = await member('rival@example.com');
    const rid = await org(r, 'Boateng Film Company');
    await addMoney(r, rid, 1000);
    const theirs = await make(r, rid, 'break', { bidCents: 700 });
    await sendIt(r, theirs);
    await approve(s, theirs);
    const v = await member('v@example.com');
    const a = await one(v);
    expect(a.id).not.toBe(theirs);
    await did(v, a.show, 'seen');
    expect((await moneyOf(db, oid, clock)).leftMilli).toBe(1_000_000 - 700);
  });
  it('two ads of one business never raise each other’s price (owner, 2026-12-29)', async () => {
    const { o, org: oid, id } = await running('break', { bidCents: 700 });
    const best = await make(o, oid, 'break', { bidCents: 2000 });
    await sendIt(o, best);
    const v = await member('v@example.com');
    const a = await one(v);
    expect([a.id, a.id === id]).toEqual([best, false]);
    await did(v, a.show, 'seen');
    // Nobody else wants the place: the lowest price for a view, not the 700 of its own other ad.
    const low = unitMilli('views', lowestCents('views'), 1);
    expect(low).toBeLessThan(700);
    expect((await moneyOf(db, oid, clock)).leftMilli).toBe(1_000_000 - low);
  });
  it('by hand: the price comes from other businesses alone', () => {
    const b = (id: string, org: string, cents: number) => ({ id, org, pay: 'views' as const, cents, views: 0, clicks: 0 });
    const low = lowestCents('views');
    expect(auction([b('a', 'o1', 2000), b('b', 'o1', 1500), b('c', 'o2', 900)], 1, 0)).toMatchObject({ ad: { id: 'a' }, milli: 900 });
    expect(auction([b('a', 'o1', 2000), b('b', 'o1', 1500)], 1, 0)!.milli).toBe(low);
    // The next best is another business's: it is what counts, as before.
    expect(auction([b('a', 'o1', 2000), b('c', 'o2', 1800), b('b', 'o1', 1500)], 1, 0)!.milli).toBe(1800);
  });
  it('stops by itself when the day or the money is used, and says so once before', async () => {
    const { o, org: oid, id } = await running('break', { payBy: 'clicks', dailyCents: 500 });
    await db.query('UPDATE ad_money SET left_milli = 230000 WHERE org_id = $1', [oid]);
    const v = await member('v@example.com');
    await did(v, (await one(v)).show, 'tap');
    await did(v, (await one(v)).show, 'tap');
    expect(await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'ad-money'", [o.userId])).toHaveLength(1);
    expect(await db.query('SELECT 1 FROM ad_money WHERE told AND told_at IS NOT NULL')).toHaveLength(1);
    await db.query('UPDATE ad_money SET left_milli = 20000 WHERE org_id = $1', [oid]);
    expect(await one(v)).toBeNull();
    await db.query('UPDATE ad_money SET left_milli = 900000 WHERE org_id = $1', [oid]);
    await db.query('UPDATE ad_days SET milli = 480000 WHERE ad_id = $1', [id]);
    expect(await one(v)).toBeNull();
  });
  it('unused money goes back, the used part is income, and the ledger balances', async () => {
    const { o, org: oid } = await running();
    const v = await member('v@example.com');
    await did(v, (await one(v)).show, 'seen');
    await did(v, (await one(v)).show, 'seen');
    await sweepAds(ctx());
    expect((await call(o, 'POST', '/v1/ads/money/back', { org: oid })).statusCode).toBe(200);
    expect(await moneyOf(db, oid, clock)).toEqual({ leftMilli: 0, backCents: 0 });
    const r = (await db.query<{ s: string; b: number }>("SELECT status AS s, back_usd_minor AS b FROM pay_orders WHERE kind = 'ads'"))[0]!;
    expect(['refunding', 'refunded']).toContain(r.s);
    expect(Number(r.b)).toBe(998);
    const by = await db.query<{ account: string; n: string }>("SELECT account, sum(amount_minor) AS n FROM pay_ledger GROUP BY account");
    const sum = (a: string) => Number(by.find((x) => x.account === a)?.n ?? 0);
    expect(sum('yuhshi:ads-unused')).toBe(0);
    expect(sum('yuhshi:ads')).toBe(-2);
    expect((await call(o, 'POST', '/v1/ads/money/back', { org: oid })).statusCode).toBe(409);
  });
  it('closing the business stops its ads and gives the money back', async () => {
    const { o, org: oid } = await running();
    await db.query('UPDATE sessions SET confirmed_until = $2 WHERE user_id = $1', [o.userId, new Date(clock.getTime() + 600_000).toISOString()]);
    expect((await call(o, 'DELETE', `/v1/orgs/${oid}`)).statusCode).toBe(200);
    expect(await one(await member('v@example.com'))).toBeNull();
    expect((await db.query<{ s: string }>("SELECT status AS s FROM pay_orders WHERE kind = 'ads'"))[0]!.s).toMatch(/refund/);
    await sweepAds(ctx());
    expect(await db.query('SELECT 1 FROM ads')).toEqual([]);
  });
});

describe('the clock', () => {
  it('stops an ad whose page now asks for a password, and one several people reported', async () => {
    const { o, id } = await running();
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    pages['https://okafor.example/shop'] = '<input type=password>';
    await sweepAds(ctx());
    expect((await db.query<{ state: string }>('SELECT state FROM ads WHERE id = $1', [id]))[0]!.state).toBe('fix');
    expect(await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'ad-answered'", [o.userId])).toHaveLength(2);
    await db.query("UPDATE ads SET state = 'running' WHERE id = $1", [id]);
    for (const e of ['a', 'b', 'c']) {
      const r = await member(`${e}@example.com`);
      await db.query("INSERT INTO reports (id, reporter_id, subject_kind, subject_id, reason, queue, created_at) VALUES ($1, $2, 'ad', $3, 'scam', 'standard', $4)", [newId('report'), r.userId, id, clock.toISOString()]);
    }
    await sweepAds(ctx());
    expect((await db.query<{ state: string }>('SELECT state FROM ads WHERE id = $1', [id]))[0]!.state).toBe('team');
  });
  it('keeps no person’s id with what they saw, and clears it', async () => {
    const { id } = await running();
    const v = await member('v@example.com');
    await did(v, (await one(v)).show, 'seen');
    const kept = JSON.stringify([await db.query('SELECT * FROM ad_reach'), await db.query('SELECT * FROM ad_shows'), await db.query('SELECT * FROM ad_days')]);
    expect(kept).not.toContain(v.userId);
    clock = new Date(clock.getTime() + 32 * 86_400_000);
    await sweepAds(ctx());
    expect(await db.query('SELECT 1 FROM ad_shows')).toEqual([]);
    expect(await db.query('SELECT 1 FROM ad_reach')).toEqual([]);
    expect(await db.query('SELECT 1 FROM ad_days WHERE ad_id = $1', [id])).toHaveLength(1);
  });
});

/** One posted video, as the posting module leaves it. */
async function video(w: Who, more: { seconds?: number; wide?: boolean; topic?: string; visibility?: string; format?: string } = {}) {
  const id = newId('video', clock.getTime() + ++n);
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at, posted_at, topic) VALUES ($1, $2, $3, 'posted', $4, 'everyone', 'Weaving in Lagos', $5, $6, $7, $8, $9, $9, $10)",
    [id, w.userId, more.format ?? 'glints', more.visibility ?? 'everyone', more.seconds ?? 20, more.wide ? 1280 : 720, more.wide ? 720 : 1280, JSON.stringify({ main: { key: 'secret/main.mp4', bytes: 900000, height: 720 }, small: null }), clock.toISOString(), more.topic ?? null]);
  return id;
}

describe('every format from launch day (owner, 2026-12-24)', () => {
  it('a sponsored YuhGlint uses one of the maker’s own posted videos, 5 seconds to 3 minutes, and stops with it', async () => {
    const o = await member('owner@example.com');
    const s = await staff();
    const g = await org(o);
    await addMoney(o, g, 5000);
    const { ad } = (await call(o, 'POST', '/v1/ads', { org: g, format: 'glint', name: 'Weave', lang: 'en' })).json();
    const put = (video_: string) => call(o, 'PUT', `/v1/ads/${ad.id}`, { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', subject: 'clothes', link: 'https://okafor.example/shop', video: video_ });
    const other = await member('other@example.com');
    for (const bad of [await video(other), await video(o, { seconds: 200 }), await video(o, { seconds: 3 }), await video(o, { wide: true }), await video(o, { visibility: 'keep-ups' })]) expect((await put(bad)).json()).toMatchObject({ field: 'video' });
    const good = await video(o);
    expect((await put(good)).json().ad).toMatchObject({ video: { id: good, live: true }, missing: [] });
    expect((await call(o, 'GET', `/v1/ads/videos?org=${g}&format=glint`)).json().videos.map((v: { id: string }) => v.id)).toEqual([good]);
    expect(await sendIt(o, ad.id)).toMatchObject({ state: 'team' });
    expect((await approve(s, ad.id)).statusCode).toBe(200);
    const shown = await one(other, 'sets');
    expect(shown).toMatchObject({ format: 'glint', video: { id: good, seconds: 20 } });
    // Never where the file is kept.
    expect(JSON.stringify(shown)).not.toContain('secret');
    expect((await did(other, shown.show, 'seen')).statusCode).toBe(200);
    await db.query("UPDATE video_posts SET visibility = 'only-me' WHERE id = $1", [good]);
    expect(await one(other, 'sets')).toBeNull();
    expect((await call(o, 'GET', `/v1/ads/${ad.id}`)).json().ad).toMatchObject({ state: 'ended', reason: 'gone' });
  });

  it('a country window can have a moving picture in place of a photo, wide ones only', async () => {
    const o = await member('owner@example.com');
    const g = await org(o);
    const { ad } = (await call(o, 'POST', '/v1/ads', { org: g, format: 'window', name: 'Weave', lang: 'en' })).json();
    const put = (v: string | null) => call(o, 'PUT', `/v1/ads/${ad.id}`, { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', subject: 'clothes', link: 'https://okafor.example/shop', video: v });
    expect((await put(await video(o))).json()).toMatchObject({ field: 'video' });
    expect((await put(await video(o, { wide: true }))).json().ad.missing).toEqual([]);
    expect((await put(null)).json().ad.missing).toEqual(['picture']);
  });

  it('a sponsored mission starts from 500 dollars and is paid for each person who finishes it, once', async () => {
    const o = await member('owner@example.com');
    const s = await staff();
    const g = await org(o);
    const { ad } = (await call(o, 'POST', '/v1/ads', { org: g, format: 'mission', name: 'Weave', lang: 'en' })).json();
    expect(ad).toMatchObject({ payBy: 'done', bidCents: 15 });
    const put = (more: object) => call(o, 'PUT', `/v1/ads/${ad.id}`, { headline: 'Show the cloth you grew up with', words: 'Film the cloth of your home and say what it means.', subject: 'clothes', ...more });
    const early = await member('early@example.com');
    await video(early, { topic: 'Grandma’s cloth' });
    expect((await put({ tag: 'grandma’s cloth', reward: 'A mention from our weavers' })).json()).toMatchObject({ field: 'tag' });
    expect((await put({ tag: 'What we eat', reward: 'A mention from our weavers' })).json()).toMatchObject({ field: 'tag' });
    expect((await put({ payBy: 'views' })).json()).toMatchObject({ field: 'payBy' });
    expect((await put({ tag: '#Cloth of my home', reward: 'A mention from our weavers', dailyCents: 500 })).json().ad.missing).toEqual(['picture']);
    expect((await call(o, 'POST', `/v1/ads/${ad.id}/picture`, { data: await png(720, 720) })).statusCode).toBe(201);
    await addMoney(o, g, 5000);
    expect((await call(o, 'POST', `/v1/ads/${ad.id}/send`, {})).json()).toMatchObject({ field: 'money' });
    await addMoney(o, g, 50000);
    expect(await sendIt(o, ad.id)).toMatchObject({ state: 'team' });
    await approve(s, ad.id);
    const a = await member('a@example.com');
    const b = await member('b@example.com', 'NG');
    const shown = await one(a, 'missions');
    expect(shown).toMatchObject({ format: 'mission', tag: 'Cloth of my home', reward: 'A mention from our weavers' });
    // Showing and tapping it are free.
    await did(a, shown.show, 'tap');
    const left = async () => (await moneyOf(db, g, clock)).leftMilli;
    expect(await left()).toBe(55_000_000);
    clock = new Date(clock.getTime() + 60_000);
    await video(a, { topic: 'Cloth of my home' });
    await video(a, { topic: 'Cloth of my home', format: 'yarns' });
    await video(o, { topic: 'Cloth of my home' });
    await video(early, { topic: 'Cloth of my home', visibility: 'keep-ups' });
    expect(await countMissions(ctx())).toBe(1);
    expect(await left()).toBe(55_000_000 - 15_000);
    expect(await countMissions(ctx())).toBe(0);
    // Less where prices are lower.
    await video(b, { topic: 'Cloth of my home' });
    await sweepAds(ctx());
    expect(await left()).toBeGreaterThan(55_000_000 - 30_000);
    expect((await call(o, 'GET', `/v1/ads/${ad.id}`)).json().ad.results).toMatchObject({ done: 2, views: 1, clicks: 1 });
    // Counted by the ad's own code, never by who.
    expect(JSON.stringify(await db.query('SELECT * FROM ad_done'))).not.toContain('usr_');
  });
});
