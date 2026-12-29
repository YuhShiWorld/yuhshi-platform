/** YuhAds, goals and money (registers/ads.v1.json goals, ways, learning, gather, left; owner, 2026-12-26). Figures by hand first. */
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { countShow, pickAd, sweepAds, type Asked } from '../src/ads';
import { ads as R, adGoals, bigChange, leftCents, learning, lowestCents, mostCents, offerCents, paysFor, resultOf, targetRoom, type AdGoal } from '@yuhshi/registers/ads';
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

describe('the sums, by hand', () => {
  it('every goal has a result, kinds that exist and a way to pay for each; never one for followers', () => {
    expect(adGoals).toHaveLength(10);
    for (const g of adGoals) {
      expect(resultOf(g)).toBeTruthy();
      for (const f of R.goals[g].formats) expect(paysFor(f as never, g).length, `${g} ${f}`).toBeGreaterThan(0);
    }
    expect(JSON.stringify(Object.keys(R.goals))).not.toMatch(/follow|like|keep/i);
    expect([resultOf('watched'), resultOf('questions'), resultOf('tickets'), resultOf('courses')]).toEqual(['watched', 'messages', 'places', 'places']);
  });
  it('most results: a tenth of the day, never under the lowest price', () => {
    const low = lowestCents('clicks');
    expect(mostCents('clicks', low * 30)).toBe(low * 3);
    expect(mostCents('clicks', low * 2)).toBe(low);
  });
  it('a target for what is paid for: the next one never brings the average over it', () => {
    // US$0.50 a tap; 4 taps have used US$1.70: the 5th may cost 5 × 0.50 − 1.70 = 0.80.
    const since = { milli: 170_000, units: 4, results: 4 };
    expect(targetRoom('clicks', 50, since)).toBe(80_000);
    expect(offerCents({ way: 'target', pay: 'clicks', goal: 'traffic', bidCents: 1, targetCents: 50 }, since)).toBe(80);
    // Never more than twice the target at once: 10 taps for US$1.00 leave room for 4.50, and it offers 1.00.
    expect(offerCents({ way: 'target', pay: 'clicks', goal: 'traffic', bidCents: 1, targetCents: 50 }, { milli: 100_000, units: 10, results: 10 })).toBe(100);
    // The first is never over the target.
    expect(offerCents({ way: 'target', pay: 'clicks', goal: 'traffic', bidCents: 1, targetCents: 50 }, { milli: 0, units: 0, results: 0 })).toBe(50);
  });
  it('a target for a sale: aimed at, from how many taps bring one', () => {
    // US$20 a sale; 150 taps brought 7: (7 + 1) × 20 / (150 + 50) = US$0.80 a tap.
    expect(offerCents({ way: 'target', pay: 'clicks', goal: 'sales', bidCents: 1, targetCents: 2000 }, { milli: 0, units: 150, results: 7 })).toBe(80);
  });
  it('still learning, a big change, and what is left', () => {
    const at = new Date('2026-12-01T10:00:00Z');
    expect(learning(at, 340, new Date('2026-12-03T10:00:00Z'))).toEqual({ views: 340, of: 1000 });
    expect(learning(at, 1000, at)).toBeNull();
    expect(learning(at, 3, new Date('2026-12-08T10:00:00Z'))).toBeNull();
    expect([bigChange(500, 600), bigChange(500, 601), bigChange(500, 399)]).toEqual([false, true, true]);
    // 8 sales brought US$160.00, each cost US$6.50, the ad used US$41.20: 160 − 52 − 41.20 = 66.80.
    expect(leftCents({ cameInCents: 16_000, results: 8, costCents: 650, spentCents: 4120 })).toBe(6680);
  });
});

describe('a target is kept', () => {
  it('300 taps at mixed prices, some at the same moment: the average never goes over it', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const low = lowestCents('clicks');
    const target = low * 2;
    const id = await runs(o, boss.userId, { pay_by: 'clicks', bid_way: 'target', bid_cents: low, target_cents: target, daily_cents: 500_000 });
    const p = await member('p@example.com', 'US');
    for (let i = 0; i < 30; i += 1) {
      // Ten given out at once at up to twice the target, as a busy minute would.
      const shows = await Promise.all(Array.from({ length: 10 }, (_, k) => show(id, p, (low + ((i * 7 + k * 3) % (target * 2 - low + 1))) * 1000)));
      await Promise.all(shows.map((s) => countShow(ctx(), p.userId, s, 'tap')));
      const n = await row(id);
      expect(Number(n.milli)).toBeLessThanOrEqual(Number(n.clicks) * target * 1000);
      // And no tap was given away: at least the lowest price each.
      expect(Number(n.milli)).toBeGreaterThanOrEqual(Number(n.clicks) * low * 1000);
    }
    expect(Number((await row(id)).clicks)).toBe(300);
  }, 120_000);
  it('it is given out at the price it offers now, and the lowest price stands', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const low = lowestCents('clicks');
    const id = await runs(o, boss.userId, { pay_by: 'clicks', bid_way: 'target', bid_cents: low, target_cents: low * 4, daily_cents: 50_000 });
    const got = await pickAd(ctx(), (await member('p@example.com', 'US')).userId, ask());
    expect(got?.ad.id).toBe(id);
    // Alone, an ad pays the lowest price (nobody to win over).
    expect((await db.query<{ milli: number }>('SELECT milli FROM ad_shows WHERE ad_id = $1', [id]))[0]!.milli).toBe(low * 1000);
  });
});

describe('ways to pay, changes that wait, and learning', () => {
  it('most results sets its own price; a target has its limits; a mission has its one price', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const id = await make(boss, o, 'photo');
    const low = lowestCents('clicks');
    let r = await call(boss, 'PUT', `/v1/ads/${id}`, { payBy: 'clicks', bidWay: 'most', dailyCents: low * 40 });
    expect(r.json().ad).toMatchObject({ bidWay: 'most', bidCents: low * 4, dailyCents: low * 40, targetCents: null, later: null, learning: null });
    r = await call(boss, 'PUT', `/v1/ads/${id}`, { bidWay: 'target' });
    expect([r.statusCode, r.body]).toEqual([422, expect.stringContaining('targetCents')]);
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { bidWay: 'target', targetCents: low - 1 })).statusCode).toBe(422);
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { bidWay: 'cheapest' })).statusCode).toBe(422);
    r = await call(boss, 'PUT', `/v1/ads/${id}`, { bidWay: 'target', targetCents: low * 3 });
    expect(r.json().ad).toMatchObject({ bidWay: 'target', targetCents: low * 3 });
    r = await call(boss, 'PUT', `/v1/ads/${id}`, { bidWay: 'cap', bidCents: low * 2 });
    expect(r.json().ad).toMatchObject({ bidWay: 'cap', bidCents: low * 2, targetCents: null });
  });
  it('a higher amount waits until the day changes, a lower one never does, and now is now', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const low = lowestCents('views');
    const id = await runs(o, boss.userId, { bid_cents: low * 2, daily_cents: 1000, decided_at: '2026-11-01T00:00:00Z' });
    const put = async (b: object) => (await call(boss, 'PUT', `/v1/ads/${id}`, b)).json().ad;
    // Three changes in one day are one.
    expect(await put({ dailyCents: 1100 })).toMatchObject({ dailyCents: 1000, later: { dailyCents: 1100 }, learning: null });
    expect(await put({ bidCents: low * 2 + 1 })).toMatchObject({ bidCents: low * 2, later: { dailyCents: 1100, bidCents: low * 2 + 1 } });
    expect(await put({ dailyCents: 1500 })).toMatchObject({ later: { dailyCents: 1500 } });
    // Changing something else leaves what waits.
    expect(await put({ endsOn: '2026-12-20' })).toMatchObject({ dailyCents: 1000, later: { dailyCents: 1500 } });
    await sweepAds(ctx());
    expect(await view(boss, id)).toMatchObject({ dailyCents: 1000 });
    clock = new Date('2026-12-02T00:01:00.000Z');
    await sweepAds(ctx());
    // 1,000 to 1,500 is more than a fifth: it learns again from here.
    expect(await view(boss, id)).toMatchObject({ dailyCents: 1500, bidCents: low * 2 + 1, later: null, learning: { views: 0, of: 1000 } });
    expect(await put({ dailyCents: 1400 })).toMatchObject({ dailyCents: 1400, later: null });
    expect(await put({ dailyCents: 2000 })).toMatchObject({ dailyCents: 1400, later: { dailyCents: 2000 } });
    expect(await put({ later: null })).toMatchObject({ dailyCents: 1400, later: null });
    expect(await put({ dailyCents: 2000 })).toMatchObject({ dailyCents: 1400 });
    expect(await put({ now: true })).toMatchObject({ dailyCents: 2000, later: null });
    // Lowering takes back a higher amount that waited.
    await put({ dailyCents: 3000 });
    expect(await put({ dailyCents: 900 })).toMatchObject({ dailyCents: 900, later: null });
  });
  it('learning counts views from the moment of the change, and other hours start it again', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const id = await runs(o, boss.userId, { daily_cents: 1000, decided_at: clock.toISOString() });
    await db.query("INSERT INTO ad_days (ad_id, day, views) VALUES ($1, '2026-12-01', 400)", [id]);
    expect((await view(boss, id)).learning).toEqual({ views: 400, of: 1000 });
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { dailyCents: 950 })).json().ad.learning).toEqual({ views: 400, of: 1000 });
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { hours: [18, 21] })).json().ad.learning).toEqual({ views: 0, of: 1000 });
  });
});

describe('new goals and what is left', () => {
  it('event places: only someone who tapped and then took one, once', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const ev = newId('event', clock.getTime());
    await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at) VALUES ($1, $2, 'Jollof night', 'food', '2026-12-20', 60, 'public', $3, $3)", [ev, boss.userId, clock.toISOString()]);
    const id = await runs(o, boss.userId, { format: 'event', thing_kind: 'event', thing_id: ev, link: null, link_host: null, campaign_id: await campaign(o, 'tickets') });
    const people = await Promise.all([1, 2, 3].map((i) => member(`p${i}@example.com`)));
    // The first tapped twice and goes; the second went before tapping; the third only tapped.
    await db.query('INSERT INTO yuh_event_people (event_id, user_id, going_at) VALUES ($1, $2, $3)', [ev, people[1]!.userId, '2026-11-30T00:00:00Z']);
    for (const p of [people[0]!, people[0]!, people[1]!, people[2]!]) await countShow(ctx(), p.userId, await show(id, p, 0), 'tap');
    clock = new Date(clock.getTime() + 60_000);
    await db.query('INSERT INTO yuh_event_people (event_id, user_id, going_at) VALUES ($1, $2, $3)', [ev, people[0]!.userId, clock.toISOString()]);
    clock = new Date(clock.getTime() + 60_000);
    await sweepAds(ctx());
    await sweepAds(ctx());
    expect(Number((await row(id)).places)).toBe(1);
    // Fewer than 5 people: said as few, never the number.
    expect((await view(boss, id)).results.places).toBeNull();
  });
  it('course and experience places are looked for too', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const c = newId('course', clock.getTime());
    await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, status, opened_at, created_at, updated_at) VALUES ($1, $1, $2, 'Basket weaving', 'language', 'open', $3, $3, $3)", [c, boss.userId, clock.toISOString()]);
    const id = await runs(o, boss.userId, { format: 'lesson', thing_kind: 'course', thing_id: c, link: null, link_host: null });
    const exp = await runs(o, boss.userId, { format: 'experience', thing_kind: 'experience', thing_id: 'exp_none', link: null, link_host: null });
    const p = await member('p@example.com');
    await countShow(ctx(), p.userId, await show(id, p, 0), 'tap');
    await countShow(ctx(), p.userId, await show(exp, p, 0), 'tap');
    clock = new Date(clock.getTime() + 60_000);
    await db.query('INSERT INTO learn_enrolments (course_id, user_id, at) VALUES ($1, $2, $3)', [c, p.userId, clock.toISOString()]);
    clock = new Date(clock.getTime() + 60_000);
    await sweepAds(ctx());
    expect([Number((await row(id)).places), Number((await row(exp)).places)]).toEqual([1, 0]);
  });
  it('watched is counted once for each time shown, only for the person it was shown to, and costs nothing', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const id = await runs(o, boss.userId, { format: 'video' });
    const [p, q] = [await member('p@example.com'), await member('q@example.com')];
    const s = await show(id, p, 5, 'views');
    const did = (w: Who) => call(w, 'POST', `/v1/ads/shows/${s}`, { did: 'watched' });
    // An ad without a video can't be watched.
    expect((await did(p)).statusCode).toBe(404);
    const v = newId('video', clock.getTime());
    await db.query('ALTER TABLE ads DROP CONSTRAINT IF EXISTS ads_video_id_fkey');
    await db.query('UPDATE ads SET video_id = $2 WHERE id = $1', [id, v]);
    expect((await did(q)).statusCode).toBe(404);
    expect((await did(p)).statusCode).toBe(200);
    expect((await did(p)).statusCode).toBe(200);
    expect(await row(id)).toMatchObject({ watched: 1, milli: expect.anything() });
    expect(Number((await row(id)).milli)).toBe(0);
  });
  it('what is left: the owner alone, from 5 results on', async () => {
    const boss = await member('boss@example.com');
    const helper = await member('helper@example.com');
    const o = await org(boss);
    const id = await runs(o, boss.userId, {});
    await db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ($1, $2, 'admin', 'in', $3)", [o, helper.userId, clock.toISOString()]);
    await db.query("INSERT INTO ad_days (ad_id, day, views, clicks, milli, sales, sales_cents) VALUES ($1, '2026-12-01', 900, 40, 4120000, 8, 16000)", [id]);
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { costCents: 650 })).json().ad.left).toEqual({ costCents: 650, worthCents: null, results: 8, cents: 6680 });
    const theirs = await view(helper, id);
    expect(theirs.id).toBe(id);
    expect(theirs.left).toBeUndefined();
    expect((await call(helper, 'PUT', `/v1/ads/${id}`, { costCents: 1 })).statusCode).toBe(422);
    // Sold elsewhere: 40 visits, worth US$2 each and costing US$0.50: 80 − 20 − 41.20.
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { worthCents: 200, costCents: 50 })).json().ad.left).toMatchObject({ results: 40, cents: 1880 });
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { costCents: -1 })).statusCode).toBe(422);
    await db.query('UPDATE ad_days SET clicks = 4, sales = 4 WHERE ad_id = $1', [id]);
    expect((await view(boss, id)).left).toMatchObject({ results: null, cents: null });
  });
});
