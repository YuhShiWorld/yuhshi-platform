/** YuhAds, everything for a whole business (registers/ads.v1.json rules, busy, worth, photos, copy, together, always, readyAnswers, leads, needs, file; owner, 2026-12-30). Figures by hand first. */
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { countShow, pickAd, sweepAds, type Asked } from '../src/ads';
import { ads as R, dailyOn, lowestCents, MILLI, needsNow, placeCents, placesOf, readRule, ruleDaily, ruleHolds, shapesOf, spanCents, type AdGoal, type NeedsOf } from '@yuhshi/registers/ads';
import { copyName } from '../src/ads-copy';
import { endBusy, runRules } from '../src/ads-rules';
import type { PageResponse } from '../src/safe-fetch';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
let pages: Record<string, string>;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com', pageFetch: fetchPage, files: { remove: async () => undefined }, vault: { get: async () => null } }) as unknown as AppContext;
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
  const [x, y] = ['window', 'letter', 'vista'].includes(format) ? [1280, 720] : [720, 720];
  const p = await call(w, 'POST', `/v1/ads/${ad.id}/picture`, { data: await png(x!, y!) });
  expect(p.statusCode, p.body).toBe(201);
  return ad.id as string;
};
const org = async (w: Who, name = 'Okafor Textiles') => (await call(w, 'POST', '/v1/orgs', { name, kind: 'company', country: 'NG' })).json().id as string;

/** A running ad put straight in the database, for many at once. */
async function runs(o: string, maker: string, more: Record<string, unknown> = {}): Promise<string> {
  const id = newId('ad', clock.getTime());
  const all: Record<string, unknown> = { id, org_id: o, maker_id: maker, name: 'x', format: 'photo', thing_kind: 'link', link: 'https://okafor.example/shop', link_host: 'okafor.example', headline: 'Cloth', words: 'Handwoven', lang: 'en', subject: 'clothes', pay_by: 'views', bid_cents: 600, daily_cents: 500, starts_on: '2026-12-01', state: 'running', key: 'k'.repeat(48), created_at: clock.toISOString(), updated_at: clock.toISOString(), ...more };
  const k = Object.keys(all);
  await db.query(`INSERT INTO ads (${k.join(', ')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(all));
  return id;
}
const ask = (more: Partial<Asked> = {}): Asked => ({ place: 'home', country: null, topic: null, query: null, lang: 'en', hour: 12, weekday: 2, device: 'phone', near: null, ...more });

const row = async (id: string) => (await db.query<{ views: string; clicks: string; milli: string; places: string; watched: string }>('SELECT coalesce(sum(views),0) AS views, coalesce(sum(clicks),0) AS clicks, coalesce(sum(milli),0) AS milli, coalesce(sum(places),0) AS places, coalesce(sum(watched),0) AS watched FROM ad_days WHERE ad_id = $1', [id]))[0]!;
/** The person's own code for an ad made with runs(). */
const code = (userId: string) => createHmac('sha256', 'k'.repeat(48)).update(userId).digest('hex').slice(0, 32);
async function show(ad: string, who: Who, milli: number, payBy = 'clicks'): Promise<string> {
  const id = newId('adShow', clock.getTime());
  await db.query('INSERT INTO ad_shows (id, ad_id, who, pay_by, milli, at) VALUES ($1, $2, $3, $4, $5, $6)', [id, ad, code(who.userId), payBy, milli, clock.toISOString()]);
  return id;
}
const campaign = async (o: string, goal: AdGoal) => {
  const id = newId('adCampaign', clock.getTime());
  await db.query('INSERT INTO ad_campaigns (id, org_id, name, goal, created_at, updated_at) VALUES ($1, $2, $3, $3, $4, $4)', [id, o, goal, clock.toISOString()]);
  return id;
};
const view = async (w: Who, id: string) => (await call(w, 'GET', `/v1/ads/${id}`)).json().ad;

const day = async (ad: string, on: string, views: number, clicks: number, cents: number, more: Record<string, number> = {}) => {
  const all: Record<string, unknown> = { ad_id: ad, day: on, views, clicks, milli: cents * MILLI, ...more };
  await db.query(`INSERT INTO ad_days (${Object.keys(all).join(', ')}) VALUES (${Object.keys(all).map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(all));
};
const later = (days: number) => void (clock = new Date(clock.getTime() + days * 86_400_000));
const old = { decided_at: '2026-10-01T00:00:00.000Z', learn_at: '2026-10-01T00:00:00.000Z' };

describe('the sums, by hand', () => {
  it('a rule about cost needs three times its amount used, or five results', () => {
    const f = { usedCents: 0, tired: false };
    expect(ruleHolds({ when: 'costOver', cents: 100 }, { ...f, spentCents: 299, results: 0 })).toBe(false);
    expect(ruleHolds({ when: 'costOver', cents: 100 }, { ...f, spentCents: 300, results: 0 })).toBe(true);
    expect(ruleHolds({ when: 'costOver', cents: 100 }, { ...f, spentCents: 300, results: 3 })).toBe(false);
    expect(ruleHolds({ when: 'costOver', cents: 100 }, { ...f, spentCents: 301, results: 3 })).toBe(true);
    expect(ruleHolds({ when: 'costUnder', cents: 100 }, { ...f, spentCents: 100, results: 4 })).toBe(false);
    expect(ruleHolds({ when: 'costUnder', cents: 100 }, { ...f, spentCents: 499, results: 5 })).toBe(true);
    expect(ruleHolds({ when: 'used', cents: 100 }, { ...f, spentCents: 0, results: 0, usedCents: 100 })).toBe(true);
    expect(ruleHolds({ when: 'tired', cents: null }, { ...f, spentCents: 0, results: 0, tired: true })).toBe(true);
  });
  it('a step is a fifth, never under the least nor over the most', () => {
    expect([ruleDaily('less', 1000, 100, null), ruleDaily('less', 110, 100, null), ruleDaily('more', 1000, 100, 5000), ruleDaily('more', 1000, 100, 1100), ruleDaily('more', 1000, 100, 900)]).toEqual([800, 100, 1200, 1100, 1000]);
  });
  it('a rule only does what fits, and using more always has a most', () => {
    expect(readRule({ when: 'costOver', cents: 50, days: 3, does: 'more', mostCents: 900 })).toEqual({ wrong: 'does' });
    expect(readRule({ when: 'costUnder', cents: 50, days: 3, does: 'more' })).toEqual({ wrong: 'mostCents' });
    expect(readRule({ when: 'costUnder', cents: 50, days: 2, does: 'tell' })).toEqual({ wrong: 'days' });
    expect(readRule({ when: 'tired', cents: 9, does: 'pause' })).toEqual({ rule: { when: 'tired', cents: null, days: 1, does: 'pause', mostCents: null } });
  });
  it('busy days: the amount of a day, and the most of all days', () => {
    const busy = { from: '2026-12-24', to: '2026-12-26', cents: 900 };
    expect([dailyOn(300, busy, '2026-12-23'), dailyOn(300, busy, '2026-12-24'), dailyOn(300, busy, '2026-12-27')]).toEqual([300, 900, 300]);
    expect(spanCents(300, busy, '2026-12-20', '2026-12-29')).toBe(10 * 300 + 3 * 600);
    expect(spanCents(300, busy, '2026-12-26', '2026-12-26')).toBe(900);
    expect(spanCents(300, busy, '2027-01-01', '2027-01-02')).toBe(600);
  });
  it('a place worth half offers half, never under the lowest price', () => {
    const low = lowestCents('clicks');
    expect(placeCents('clicks', low * 10, { home: 50 }, 'home')).toBe(low * 5);
    expect(placeCents('clicks', low * 10, { home: 50 }, 'market')).toBe(low * 10);
    expect(placeCents('clicks', low, { home: 25 }, 'home')).toBe(low);
  });
  it('what needs the business: the most important first, and only what is sure', () => {
    const a = (id: string, x: Partial<NeedsOf> = {}): NeedsOf => ({ id, format: 'photo', state: 'running', paused: false, asks: 0, dailyCents: 500, todayCents: 0, views: 0, headlines: 0, photos: 1, video: false, campaign: null, ...x });
    const o = { leftCents: 100, manages: true };
    expect(needsNow([a('1')], o)).toEqual([]);
    expect(needsNow([a('1', { views: 500 }), a('2', { state: 'fix' }), a('3', { todayCents: 475 }), a('4', { asks: 1 })], o).map((x) => [x.need, x.id])).toEqual([['fix', '2'], ['answer', '4'], ['full', '3'], ['photos', '1']]);
    expect(needsNow([a('1')], { ...o, leftCents: 0 })[0]).toEqual({ need: 'money', id: null });
    expect(needsNow([a('1', { paused: true, todayCents: 500 })], { ...o, leftCents: 0 })).toEqual([]);
    expect(needsNow([a('1', { campaign: { paused: false, dailyCents: null, totalCents: 1000, usedCents: 1000 }, todayCents: 500 })], o)).toEqual([{ need: 'total', id: '1' }]);
    // Someone who only makes ads isn't sent to money or questions they can't open.
    expect(needsNow([a('1', { asks: 2 })], { leftCents: 0, manages: false })).toEqual([]);
  });
  it('a copy gets the next free name, never longer than a name may be', () => {
    expect(copyName('Cloth', new Set(['Cloth']))).toBe('Cloth 2');
    expect(copyName('Cloth 2', new Set(['Cloth', 'Cloth 2', 'Cloth 3']))).toBe('Cloth 4');
    expect(copyName('x'.repeat(R.limits.nameMax), new Set())).toHaveLength(R.limits.nameMax);
  });
});

describe('rules', () => {
  const rule = (w: Who, o: string, more: object) => call(w, 'POST', '/v1/ads/rules', { org: o, days: 3, ...more });
  it('pauses an ad whose result costs too much, once, tells the owner and writes down what it did', async () => {
    const amara = await member('amara@example.com');
    const o = await org(amara);
    const bad = await runs(o, amara.userId, old);
    const good = await runs(o, amara.userId, old);
    await day(bad, '2026-12-01', 5000, 2, 400);
    await day(good, '2026-12-01', 5000, 40, 400);
    expect((await rule(amara, o, { when: 'costOver', cents: 100, does: 'pause' })).statusCode).toBe(201);
    expect((await rule(amara, o, { when: 'costOver', cents: 100, does: 'pause' })).statusCode).toBe(409);
    expect(await runRules(ctx())).toBe(1);
    expect(await runRules(ctx())).toBe(0);
    expect([(await view(amara, bad)).paused, (await view(amara, good)).paused]).toEqual([true, false]);
    const l = (await call(amara, 'GET', `/v1/ads/rules?org=${o}`)).json();
    expect(l.done).toEqual([{ adId: bad, name: 'x', day: '2026-12-01', did: 'pause', wasCents: null, nowCents: null }]);
    expect((await db.query("SELECT 1 FROM notifications WHERE kind = 'ad-rule' AND user_id = $1", [amara.userId])).length).toBe(1);
  });
  it('waits while an ad is learning', async () => {
    const amara = await member('amara@example.com');
    const o = await org(amara);
    const a = await runs(o, amara.userId, { decided_at: clock.toISOString(), learn_at: clock.toISOString() });
    await day(a, '2026-12-01', 10, 0, 400);
    await rule(amara, o, { when: 'costOver', cents: 100, does: 'pause' });
    expect(await runRules(ctx())).toBe(0);
    later(R.learning.days + 1);
    await day(a, clock.toISOString().slice(0, 10), 10, 0, 400);
    expect(await runRules(ctx())).toBe(1);
  });
  it('uses more a step a day, never over the most, and its writer can no longer be the second person', async () => {
    const amara = await member('amara@example.com');
    const o = await org(amara);
    await db.query('INSERT INTO ad_second (org_id, from_cents) VALUES ($1, 5000)', [o]);
    const a = await runs(o, amara.userId, { ...old, bid_way: 'most', pay_by: 'clicks', bid_cents: 50 });
    await rule(amara, o, { when: 'costUnder', cents: 100, does: 'more', mostCents: 700 });
    const daily: number[] = [];
    for (let i = 0; i < 3; i++) {
      await day(a, clock.toISOString().slice(0, 10), 1000, 20, 100);
      await runRules(ctx());
      daily.push((await view(amara, a)).dailyCents);
      later(1);
    }
    expect(daily).toEqual([600, 700, 700]);
    // The price of "most results" follows the amount.
    expect((await view(amara, a)).bidCents).toBe(70);
    expect((await db.query<{ raisers: string[] }>('SELECT raisers FROM ad_second WHERE org_id = $1', [o]))[0]!.raisers).toEqual([amara.userId]);
  });
  it('tells again only after a week, and one campaign’s rule leaves the others alone', async () => {
    const amara = await member('amara@example.com');
    const o = await org(amara);
    const c = await campaign(o, 'traffic');
    const a = await runs(o, amara.userId, { ...old, campaign_id: c });
    const b = await runs(o, amara.userId, old);
    for (const x of [a, b]) await day(x, '2026-12-01', 5000, 100, 900);
    expect((await rule(amara, o, { when: 'used', cents: 500, does: 'tell', campaign: c })).statusCode).toBe(201);
    expect(await runRules(ctx())).toBe(1);
    later(6);
    expect(await runRules(ctx())).toBe(0);
    later(1);
    expect(await runRules(ctx())).toBe(1);
  });
  it('is the owner’s and the managers’ alone, can be switched off and deleted', async () => {
    const amara = await member('amara@example.com');
    const other = await member('kofi@example.com');
    const o = await org(amara);
    const a = await runs(o, amara.userId, old);
    await day(a, '2026-12-01', 100, 0, 900);
    const { rules } = (await rule(amara, o, { when: 'used', cents: 500, does: 'pause' })).json();
    for (const [m, u] of [['GET', `/v1/ads/rules?org=${o}`], ['PUT', `/v1/ads/rules/${rules[0].id}`], ['DELETE', `/v1/ads/rules/${rules[0].id}`], ['GET', `/v1/ads/inbox?org=${o}`], ['GET', `/v1/ads/always?org=${o}`], ['GET', `/v1/ads/file?org=${o}&from=2026-12-01&to=2026-12-01`]] as const) expect((await call(other, m, u, m === 'PUT' ? { on: false } : undefined)).statusCode, u).toBe(404);
    await call(amara, 'PUT', `/v1/ads/rules/${rules[0].id}`, { on: false });
    expect(await runRules(ctx())).toBe(0);
    expect((await call(amara, 'DELETE', `/v1/ads/rules/${rules[0].id}`)).json().rules).toEqual([]);
  });
});

describe('money: a whole campaign, busy days, places worth less', () => {
  async function shop() {
    const amara = await member('amara@example.com');
    const zoe = await member('zoe@example.com');
    const o = await org(amara);
    await addMoney(amara, o, 5000);
    return { amara, zoe, o };
  }
  it('a campaign never uses one cent more than its whole amount', async () => {
    const { amara, zoe, o } = await shop();
    const c = await campaign(o, 'traffic');
    expect((await call(amara, 'PUT', `/v1/ads/campaigns/${c}`, { totalCents: 1 })).statusCode).toBe(422);
    expect((await call(amara, 'PUT', `/v1/ads/campaigns/${c}`, { totalCents: 1000 })).statusCode).toBe(200);
    const a = await runs(o, amara.userId, { campaign_id: c, pay_by: 'clicks', bid_cents: 50, daily_cents: 5000 });
    await day(a, '2026-11-20', 100, 9, 980);
    // 20 cents are left: a tap for 25 takes nothing, one for 20 does, and then nothing shows any more.
    await countShow(ctx(), zoe.userId, await show(a, zoe, 25 * MILLI), 'tap');
    expect(Number((await row(a)).milli)).toBe(980 * MILLI);
    await countShow(ctx(), zoe.userId, await show(a, zoe, 20 * MILLI), 'tap');
    expect(Number((await row(a)).milli)).toBe(1000 * MILLI);
    expect(await pickAd(ctx(), zoe.userId, ask())).toBeNull();
    expect((await call(amara, 'GET', `/v1/ads?org=${o}`)).json().campaigns[0]).toMatchObject({ totalCents: 1000, usedCents: 1000 });
    await call(amara, 'PUT', `/v1/ads/campaigns/${c}`, { totalCents: null });
    expect((await pickAd(ctx(), zoe.userId, ask()))!.ad.id).toBe(a);
  });
  it('on a busy day more is used, and the usual amount comes back by itself', async () => {
    const { amara, zoe, o } = await shop();
    const a = await runs(o, amara.userId, { pay_by: 'clicks', bid_cents: 100, daily_cents: 300 });
    await day(a, '2026-12-01', 100, 3, 300);
    const s = await show(a, zoe, 100 * MILLI);
    expect(await pickAd(ctx(), zoe.userId, ask())).toBeNull();
    expect((await call(amara, 'PUT', `/v1/ads/${a}`, { busy: { from: '2026-12-01', to: '2026-12-30', cents: 900 } })).json()).toMatchObject({ field: 'busy' });
    expect((await call(amara, 'PUT', `/v1/ads/${a}`, { busy: { from: '2026-12-01', to: '2026-12-02', cents: 900 } })).json().ad).toMatchObject({ busy: { from: '2026-12-01', to: '2026-12-02', cents: 900 }, state: 'running', dailyCents: 300 });
    expect((await pickAd(ctx(), zoe.userId, ask()))!.ad.id).toBe(a);
    await countShow(ctx(), zoe.userId, s, 'tap');
    expect(Number((await row(a)).milli)).toBe(400 * MILLI);
    later(1);
    expect(await endBusy(ctx())).toBe(0);
    later(1);
    expect(await endBusy(ctx())).toBe(1);
    expect((await view(amara, a)).busy).toBeNull();
  });
  it('a second person’s limit counts a busy day’s amount', async () => {
    const { amara, zoe, o } = await shop();
    await db.query('INSERT INTO ad_second (org_id, from_cents) VALUES ($1, 1000)', [o]);
    const a = await runs(o, amara.userId, { pay_by: 'clicks', bid_cents: 100, daily_cents: 300 });
    await call(amara, 'PUT', `/v1/ads/${a}`, { busy: { from: '2026-12-01', to: '2026-12-02', cents: 4000 } });
    expect((await call(amara, 'GET', `/v1/ads/second?org=${o}`)).json()).toMatchObject({ second: { totalCents: 4000 } });
    await day(a, '2026-12-01', 100, 10, 1000);
    await countShow(ctx(), zoe.userId, await show(a, zoe, 100 * MILLI), 'tap');
    expect(Number((await row(a)).milli)).toBe(1000 * MILLI);
  });
  it('a place worth a quarter loses there to an ad that offers more than that', async () => {
    const { amara, zoe, o } = await shop();
    const kofi = await member('kofi@example.com');
    const o2 = await org(kofi, 'Mensah Prints');
    await addMoney(kofi, o2, 5000);
    const a = await runs(o, amara.userId, { bid_cents: 4000, daily_cents: 5000, format: 'photo' });
    const b = await runs(o2, kofi.userId, { bid_cents: 2000, daily_cents: 5000, format: 'photo' });
    expect((await call(amara, 'PUT', `/v1/ads/${a}`, { worth: { home: 10 } })).statusCode).toBe(422);
    expect((await call(amara, 'PUT', `/v1/ads/${a}`, { worth: { home: 25 } })).json().ad.worth).toEqual({ home: 25 });
    const won = new Set<string>();
    for (let i = 0; i < 12; i++) {
      won.add((await pickAd(ctx(), zoe.userId, ask()))!.ad.id);
    }
    expect([...won]).toEqual([b]);
    // Its own price is never changed by it.
    expect((await view(amara, a)).bidCents).toBe(4000);
  });
});

describe('for every ad', () => {
  it('countries, places and YuhTopics an ad is never in, at once and for ads that already run', async () => {
    const amara = await member('amara@example.com');
    const zoe = await member('zoe@example.com', 'GH');
    const o = await org(amara);
    await addMoney(amara, o, 5000);
    await runs(o, amara.userId);
    const put = (x: object) => call(amara, 'PUT', '/v1/ads/always', { org: o, ...x });
    expect(await pickAd(ctx(), zoe.userId, ask())).not.toBeNull();
    expect((await put({ countriesOut: ['GH'] })).json().always.countriesOut).toEqual(['GH']);
    expect(await pickAd(ctx(), zoe.userId, ask())).toBeNull();
    await put({ countriesOut: [], avoid: ['home'] });
    expect(await pickAd(ctx(), zoe.userId, ask())).toBeNull();
    await put({ avoid: ['watch'] });
    expect(await pickAd(ctx(), zoe.userId, ask())).not.toBeNull();
    expect((await put({ avoid: Object.keys(R.places) })).statusCode).toBe(422);
    expect((await put({ privacyUrl: 'http://okafor.example/privacy' })).json()).toMatchObject({ field: 'privacy' });
    await put({ privacyUrl: 'https://okafor.example/privacy' });
    // A new form starts with it.
    expect((await call(amara, 'POST', '/v1/ads', { org: o, format: 'lead', lang: 'en' })).json().ad.privacyUrl).toBe('https://okafor.example/privacy');
  });
});

describe('making more of an ad', () => {
  it('up to five photos: each is checked, all show alike, and what each brought is counted', async () => {
    const amara = await member('amara@example.com');
    const zoe = await member('zoe@example.com');
    const o = await org(amara);
    await addMoney(amara, o, 5000);
    const a = await make(amara, o, 'post');
    expect((await call(amara, 'POST', `/v1/ads/${a}/picture`, { data: await png(720, 720), n: 5 })).statusCode).toBe(409);
    expect((await call(amara, 'POST', `/v1/ads/${a}/picture`, { data: await png(720, 720), n: 1 })).statusCode).toBe(201);
    expect((await view(amara, a)).photos).toMatchObject({ first: { views: 0 }, more: [{ n: 1, status: 'shown' }] });
    await db.query("UPDATE ads SET state = 'running', countries = '{}' WHERE id = $1", [a]);
    const seen = new Set<number>();
    for (let i = 0; i < 40 && seen.size < 2; i++) {
      const got = (await pickAd(ctx(), zoe.userId, ask({ place: placesOf('post')[0]! })))!;
      if (seen.has(got.photo)) continue;
      seen.add(got.photo);
      await countShow(ctx(), zoe.userId, got.show, 'tap');
    }
    expect([...seen].sort()).toEqual([0, 1]);
    const p = (await view(amara, a)).photos;
    expect([p.first, p.more[0]]).toMatchObject([{ views: 1, clicks: 1 }, { views: 1, clicks: 1 }]);
    expect((await call(zoe, 'GET', `/v1/ads/${a}/picture?n=1&w=720`)).statusCode).toBe(200);
    // Taking one away leaves the ad running.
    expect((await call(amara, 'DELETE', `/v1/ads/${a}/photos/1`)).json().ad).toMatchObject({ state: 'running', photos: { more: [] } });
    expect((await call(amara, 'DELETE', `/v1/ads/${a}/photos/0`)).statusCode).toBe(404);
  });
  it('one photo in every shape: each shape keeps its own, and a new one takes the place of its own shape alone', async () => {
    const amara = await member('amara@example.com');
    const o = await org(amara);
    const { ad } = (await call(amara, 'POST', '/v1/ads', { org: o, format: 'photo', lang: 'en' })).json();
    const shapes = shapesOf('photo');
    expect(shapes.length).toBeGreaterThan(1);
    const send = async (shape: string) => {
      const [x, y] = shape.split(':').map(Number) as [number, number];
      const r = await call(amara, 'POST', `/v1/ads/${ad.id}/picture`, { data: await png(720, Math.round((720 * y) / x)), shape });
      expect(r.statusCode, `${shape} ${r.body}`).toBe(201);
    };
    for (const sh of shapes) await send(sh);
    const had = (await view(amara, ad.id)).shapes;
    expect(Object.keys(had).sort()).toEqual([...shapes].sort());
    await send(shapes[0]!);
    const now = (await view(amara, ad.id)).shapes;
    expect(shapes.map((sh) => now[sh] === had[sh])).toEqual(shapes.map((_, i) => i > 0));
  });
  it('a copy has the words, photos and choices of the ad and none of its results; deleting one leaves the other', async () => {
    const amara = await member('amara@example.com');
    const o = await org(amara);
    const a = await make(amara, o, 'post');
    await call(amara, 'POST', `/v1/ads/${a}/picture`, { data: await png(720, 720), n: 1 });
    await call(amara, 'PUT', `/v1/ads/${a}`, { countries: ['NG'], headlines: ['Cloth from Lagos'], endsOn: '2026-12-02' });
    await day(a, '2026-12-01', 100, 3, 300);
    later(3);
    const b = (await call(amara, 'POST', `/v1/ads/${a}/copy`, {})).json().ad;
    expect(b).toMatchObject({ name: 'Cloth 2', state: 'draft', headline: 'Cloth made by hand', headlines: ['Cloth from Lagos'], countries: ['NG'], startsOn: '2026-12-04', endsOn: null, missing: [], results: { views: 0, spentCents: 0 }, photos: { more: [{ n: 1, status: 'shown' }] } });
    await call(amara, 'DELETE', `/v1/ads/${a}`);
    await sweepAds({ ...ctx(), files: (app as unknown as { files?: never }).files ?? { remove: async () => undefined } } as unknown as AppContext);
    for (const n of [0, 1]) expect((await call(amara, 'GET', `/v1/ads/${b.id}/picture?n=${n}&w=720`)).statusCode).toBe(200);
  });
  it('a copy into another campaign pays in one of its ways', async () => {
    const amara = await member('amara@example.com');
    const o = await org(amara);
    const a = await runs(o, amara.userId, { pay_by: 'views' });
    const c = (await call(amara, 'POST', '/v1/ads/campaigns', { org: o, goal: 'sales', name: 'December', totalCents: 5000 })).json();
    const b = (await call(amara, 'POST', `/v1/ads/${a}/copy`, { campaign: c.id })).json().ad;
    expect(b.campaign).toMatchObject({ id: c.id, goal: 'sales', totalCents: 5000 });
    expect((await call(amara, 'POST', `/v1/ads/${a}/copy`, { campaign: 'acm_nobody' })).statusCode).toBe(404);
  });
  it('several at once: each says for itself, and nobody touches another business’s ad', async () => {
    const amara = await member('amara@example.com');
    const kofi = await member('kofi@example.com');
    const o = await org(amara);
    const o2 = await org(kofi, 'Mensah Prints');
    const [a, b, c] = [await runs(o, amara.userId, { name: 'One', daily_cents: 800 }), await runs(o, amara.userId, { name: 'Two', state: 'draft', daily_cents: 800 }), await runs(o2, kofi.userId)];
    const go = (ids: string[], what: string, more: object = {}) => call(amara, 'POST', '/v1/ads/together', { org: o, ids, do: what, ...more });
    expect((await go([a, b], 'pause')).json()).toMatchObject({ done: 1, not: [{ id: b, name: 'Two' }] });
    expect((await view(amara, a)).paused).toBe(true);
    expect((await go([a, c], 'delete')).statusCode).toBe(404);
    expect((await view(kofi, c)).state).toBe('running');
    // Less at once; more waits for tomorrow like any raise.
    expect((await go([a, b], 'daily', { dailyCents: 600 })).json().done).toBe(2);
    expect((await go([a], 'daily', { dailyCents: 900 })).json().done).toBe(1);
    expect(await view(amara, a)).toMatchObject({ dailyCents: 600, later: { dailyCents: 900 } });
    expect((await go([a], 'ends', { endsOn: '2026-12-09' })).json().done).toBe(1);
    expect((await go([b], 'copy')).json().done).toBe(1);
    expect((await call(amara, 'GET', `/v1/ads?org=${o}`)).json().ads).toHaveLength(3);
  });
});

describe('answers and forms', () => {
  it('ready answers are checked, shown with the ad, and never sent or counted', async () => {
    const amara = await member('amara@example.com');
    const zoe = await member('zoe@example.com');
    const o = await org(amara);
    await addMoney(amara, o, 5000);
    const a = await make(amara, o, 'post');
    const put = (ready: unknown) => call(amara, 'PUT', `/v1/ads/${a}`, { ready });
    expect((await put([{ q: 'Do you send to Ghana?', a: 'Call +233 24 123 4567' }])).json()).toMatchObject({ field: 'ready' });
    expect((await put([{ q: 'Do you send to Ghana?', a: '' }])).json()).toMatchObject({ field: 'ready' });
    expect((await put([{ q: 'Do you send to Ghana?', a: 'Yes, in a week.' }])).json().ad.answersReady).toHaveLength(1);
    await db.query("UPDATE ads SET state = 'running' WHERE id = $1", [a]);
    expect((await call(zoe, 'POST', '/v1/ads/one', { place: placesOf('post')[0], lang: 'en' })).json().ad).toMatchObject({ id: a, ready: [{ q: 'Do you send to Ghana?', a: 'Yes, in a week.' }] });
  });
  it('a claim in a ready answer or a form’s words stops the ad like any other words', async () => {
    const amara = await member('amara@example.com');
    const o = await org(amara);
    const a = await make(amara, o, 'post', { ready: [{ q: 'Is it safe?', a: 'Guaranteed profit, double your money.' }] });
    const r = (await call(amara, 'POST', `/v1/ads/${a}/send`, {})).json().ad;
    expect(r.state).toBe('fix');
  });
  it('a form’s question with answers to choose takes only one of them', async () => {
    const amara = await member('amara@example.com');
    const zoe = await member('zoe@example.com');
    const o = await org(amara);
    const { ad } = (await call(amara, 'POST', '/v1/ads', { org: o, format: 'lead', lang: 'en' })).json();
    const put = (b: object) => call(amara, 'PUT', `/v1/ads/${ad.id}`, b);
    expect((await put({ questions: [{ q: 'Which size?', options: ['Small'] }] })).json()).toMatchObject({ field: 'questions' });
    expect((await put({ questions: [{ q: 'Which size?', options: ['Small', 'Large', 'Large'] }, 'Which colour?'], formIntro: 'Two questions.', formThanks: 'We write to you soon.' })).json().ad).toMatchObject({ questions: [{ id: 'q1', q: 'Which size?', options: ['Small', 'Large'] }, { id: 'q2', q: 'Which colour?' }], formIntro: 'Two questions.', formThanks: 'We write to you soon.' });
    await db.query("UPDATE ads SET state = 'running', key = $2 WHERE id = $1", [ad.id, 'k'.repeat(48)]);
    const s = await show(ad.id, zoe, 0, 'leads');
    expect((await call(zoe, 'POST', `/v1/ads/shows/${s}/lead`, { answers: { q1: 'Huge' } })).json()).toMatchObject({ field: 'q1' });
    expect((await call(zoe, 'POST', `/v1/ads/shows/${s}/lead`, { answers: { q1: 'Large', q2: 'Indigo' } })).statusCode).toBe(201);
    expect((await call(amara, 'GET', `/v1/ads/inbox?org=${o}`)).json().forms).toEqual([{ adId: ad.id, ad: ad.name, count: 1 }]);
  });
  it('one list of everyone who waits: a person’s next question waits again, and never says who', async () => {
    const amara = await member('amara@example.com');
    const zoe = await member('zoe@example.com');
    const o = await org(amara);
    const a = await runs(o, amara.userId);
    const q = (await call(zoe, 'POST', `/v1/ads/shows/${await show(a, zoe, 0)}/ask`, { words: 'Do you have blue?', lang: 'en' })).json().id;
    const inbox = async () => (await call(amara, 'GET', `/v1/ads/inbox?org=${o}`)).json().talks;
    expect(await inbox()).toMatchObject([{ id: q, adId: a, waits: true }]);
    later(0.01);
    await call(amara, 'POST', `/v1/ads/${a}/asks/${q}`, { answer: 'Yes, three blues.' });
    expect((await inbox())[0].waits).toBe(false);
    later(0.01);
    await call(zoe, 'POST', `/v1/ads/asks/${q}/lines`, { words: 'And green?' });
    expect(await inbox()).toMatchObject([{ waits: true, lines: [{ business: false, words: 'And green?' }] }]);
    expect((await view(amara, a)).results.asks).toBe(1);
    expect(JSON.stringify(await inbox())).not.toContain(zoe.userId);
  });
  it('the file: totals of the days chosen, sales only from five', async () => {
    const amara = await member('amara@example.com');
    const o = await org(amara);
    const [c1, c2] = [await campaign(o, 'sales'), await campaign(o, 'traffic')];
    const [a, b] = [await runs(o, amara.userId, { name: 'Cloth', campaign_id: c1 }), await runs(o, amara.userId, { name: 'Scarves', campaign_id: c2 })];
    await day(a, '2026-12-01', 1000, 20, 500, { sales: 4 });
    await day(b, '2026-12-01', 900, 30, 300);
    await day(b, '2026-11-20', 900, 30, 300);
    const file = async (from: string, to: string) => call(amara, 'GET', `/v1/ads/file?org=${o}&from=${from}&to=${to}`);
    expect((await file('2026-12-01', '2026-12-01')).json().rows).toEqual([
      { id: a, name: 'Cloth', campaign: 'sales', format: 'photo', goal: 'sales', views: 1000, clicks: 20, spentCents: 500, results: null },
      { id: b, name: 'Scarves', campaign: 'traffic', format: 'photo', goal: 'traffic', views: 900, clicks: 30, spentCents: 300, results: 30 },
    ]);
    expect((await file('2026-11-01', '2026-12-01')).json().rows[0]).toMatchObject({ name: 'Scarves', spentCents: 600 });
    expect((await file('2026-12-01', '2026-12-02')).statusCode).toBe(422);
    expect((await file('2025-01-01', '2026-12-01')).statusCode).toBe(422);
  });
});
