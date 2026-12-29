/** YuhAds: what an ad brought (registers/ads.v1.json results; YA-37 to YA-44). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { countSales, countPlaces, countPlayed, pickAd, sweepAds, whoCode, type Asked } from '../src/ads';
import { countReturns, endHelps, ordersBy } from '../src/ads-results';
import { bestOf, byRows, helped, keptOut, mostFrom, moved, offerCode, qualityWords, videoStep, type AdReport } from '@yuhshi/registers/ads';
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


const results = async (w: Who, id: string, days = 0) => (await call(w, 'GET', `/v1/ads/${id}/results?days=${days}`)).json();
const one = async (w: Who, more: object = {}) => (await call(w, 'POST', '/v1/ads/one', { place: 'home', lang: 'en', hour: 12, weekday: 2, device: 'phone', ...more })).json().ad;
const did = (w: Who, show: string, body: object) => call(w, 'POST', `/v1/ads/shows/${show}`, body);
const DAY = 86_400_000;
const today = () => clock.toISOString().slice(0, 10);
async function listing(o: Who, code = 'adire1') {
  const id = newId('listing', clock.getTime());
  await db.query("INSERT INTO market_listings (id, owner_id, code, category, title, live, created_at, updated_at, listed_at) VALUES ($1, $2, $3, 'art-photos', 'Adire pattern pack', '{\"title\":\"Adire pattern pack\"}', $4, $4, $4)", [id, o.userId, code, clock.toISOString()]);
  return id;
}
const video = async (w: Who, seconds: number) => {
  const id = newId('video', clock.getTime());
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 'Weaving in Lagos', $3, 1280, 720, $4, $5, $5)", [id, w.userId, seconds, JSON.stringify({ main: { bytes: 100, height: 720 }, small: null }), clock.toISOString()]);
  return id;
};
let k = 0;
const orders = (buyer: string, item: string, at: Date, country = 'US') => {
  const id = `ord_${++k}`;
  return db.query("INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, seller_minor, currency, country, status, environment, client_key, created_at, paid_at) VALUES ($1, $2, 'listing', $3, 'Pack', 500, 400, 'USD', $4, 'paid', 'test', $1, $5, $5)", [id, buyer, item, country, at.toISOString()]).then(() => id);
};
const tap = (ad: string, who: string, at: Date) => db.query("INSERT INTO ad_shows (id, ad_id, who, pay_by, milli, at, seen_at, tapped_at) VALUES ($1, $2, $3, 'views', 0, $4, $4, $4)", [newId('adShow', at.getTime()), ad, whoCode('k'.repeat(48), who), at.toISOString()]);

describe('the sums, by hand', () => {
  it('names a country only once 5 people saw it there, the rest in one line without a name', () => {
    const r = byRows('country', [{ key: 'CM', views: 40, clicks: 4, people: 30 }, { key: 'GA', views: 9, clicks: 1, people: 4 }, { key: 'NG', views: 90, clicks: 3, people: 60 }, { key: 'TG', views: 4, clicks: 0, people: 5 }]);
    expect(r).toEqual({ rows: [{ key: 'NG', views: 90, clicks: 3 }, { key: 'CM', views: 40, clicks: 4 }], others: { views: 13, clicks: 1 } });
    // Seven named countries: six on their own, the seventh with the others.
    const many = byRows('country', Array.from({ length: 7 }, (_, i) => ({ key: `C${i}`, views: 100 - i, clicks: 0, people: 50 })));
    expect([many.rows.length, many.others]).toEqual([6, { views: 94, clicks: 0 }]);
    // Hours in the order of the day.
    expect(byRows('hour', [{ key: '18', views: 50, clicks: 5, people: 9 }, { key: '3', views: 60, clicks: 5, people: 9 }]).rows.map((x) => x.key)).toEqual(['3', '18']);
    expect(byRows('place', [{ key: 'home', views: 2, clicks: 0, people: null }])).toEqual({ rows: [{ key: 'home', views: 2, clicks: 0 }], others: null });
  });
  it('says the best only between rows with enough views', () => {
    expect(bestOf([{ key: 'a', views: 100, clicks: 2 }, { key: 'b', views: 1000, clicks: 10 }, { key: 'c', views: 99, clicks: 50 }])).toBe('a');
    expect([bestOf([{ key: 'a', views: 100, clicks: 2 }]), bestOf([{ key: 'a', views: 100, clicks: 0 }, { key: 'b', views: 100, clicks: 0 }])]).toEqual([null, null]);
  });
  it('knows how far a video played', () => {
    expect([0, 4.9, 5, 10, 15, 18.9, 19, 20].map((s) => videoStep(s, 20))).toEqual([0, 0, 1, 2, 3, 3, 4, 4]);
    expect(videoStep(5, 0)).toBe(0);
  });
  it('says good, or at most two things to improve', () => {
    const a = { views: 1000, clicks: 10, quality: 1, tired: false, started: 0, quarter: 0, usual: null };
    expect(qualityWords(a)).toEqual({ word: 'good', fix: [] });
    expect(qualityWords({ ...a, views: 999 })).toEqual({ word: 'early', fix: [] });
    // 1 in 100, where others have 2 in 100: under 60% of it.
    expect(qualityWords({ ...a, usual: 0.02 }).fix).toEqual(['taps']);
    expect(qualityWords({ ...a, usual: 0.016 }).fix).toEqual([]);
    expect(qualityWords({ ...a, started: 200, quarter: 99, usual: 0.02 }).fix).toEqual(['leave', 'taps']);
    expect(qualityWords({ ...a, quality: 0.8, tired: true, started: 200, quarter: 0 })).toEqual({ word: 'better', fix: ['hidden', 'tired'] });
  });
  it('says what moved, and where most of it came from', () => {
    expect([moved(100, 105), moved(100, 106), moved(100, 50), moved(0, 9)]).toEqual([0, 0.06, -0.5, null]);
    const row = (key: string, views: number) => ({ key, views, clicks: 0 });
    // 100 more in all, 70 of them from Ghana.
    expect(mostFrom([row('GH', 30), row('CM', 70)], [row('GH', 100), row('CM', 100)])).toBe('GH');
    expect(mostFrom([row('GH', 100), row('CM', 100)], [row('GH', 30), row('CM', 70)])).toBe('GH');
    expect(mostFrom([row('a', 10), row('b', 10), row('c', 10)], [row('a', 20), row('b', 20), row('c', 20)])).toBeNull();
    expect(mostFrom([row('a', 10)], [row('a', 20)])).toBeNull();
  });
  it('keeps every third country without the ad, never the largest, and says yes only when it is sure', () => {
    expect(keptOut([['NG', 50], ['GH', 20], ['CM', 10], ['TG', 8], ['BJ', 6]].map(([country, n]) => ({ country: country as string, n: n as number })))).toEqual(['GH', 'BJ']);
    expect(keptOut([{ country: 'NG', n: 50 }, { country: 'GH', n: 4 }])).toBeNull();
    expect(keptOut([{ country: 'NG', n: 50 }])).toBeNull();
    // Twice as many where the ad was, the same where it wasn't: ratio 200.5/100.5 = 1.995, z = 0.69/0.176 = 3.9.
    const yes = helped({ withBefore: 100, withNow: 200, outBefore: 100, outNow: 100 });
    expect(yes.word).toBe('yes');
    expect(yes.by).toBeCloseTo(0.995, 3);
    expect(helped({ withBefore: 10, withNow: 15, outBefore: 10, outNow: 10 })).toEqual({ word: 'unsure', by: null });
    expect(helped({ withBefore: 100, withNow: 100, outBefore: 100, outNow: 200 })).toEqual({ word: 'no', by: null });
    expect(helped({ withBefore: 0, withNow: 0, outBefore: 0, outNow: 0 }).word).toBe('unsure');
  });
  it('reads a code as people type it', () => {
    expect([offerCode(' ama-10 '), offerCode('AB'), offerCode('A B C'), offerCode('---'), offerCode('x'.repeat(21)), offerCode(5)]).toEqual(['AMA-10', null, null, null, null, null]);
  });
});

describe('by country, language, topic, device and hour', () => {
  it('counts each apart, keeps nothing of it with the person, and names no small group', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    await addMoney(o, oid, 1000);
    const id = await runs(oid, o.userId);
    const people = await Promise.all(Array.from({ length: 6 }, (_, i) => i).map((i) => member(`p${i}@example.com`, i < 5 ? 'GH' : 'TG')));
    for (const [i, p] of people.entries()) {
      const ad = await one(p, { device: 'phone' });
      const of = { language: 'en', hour: 19, device: i < 5 ? 'phone' : 'tablet', topic: null };
      expect((await did(p, ad.show, { did: 'seen', of })).statusCode).toBe(200);
      if (i === 0) await did(p, ad.show, { did: 'tap', of });
    }
    const r = await results(o, id);
    expect(r.facts).toMatchObject({ views: 6, clicks: 1, video: null, sales: 0 });
    expect(r.by.country).toEqual({ rows: [{ key: 'GH', views: 5, clicks: 1 }], others: { views: 1, clicks: 0 } });
    expect(r.by.device).toEqual({ rows: [{ key: 'phone', views: 5, clicks: 1 }], others: { views: 1, clicks: 0 } });
    expect(r.by.hour).toEqual({ rows: [{ key: '18', views: 6, clicks: 1 }], others: null });
    expect(r.by.language.rows).toEqual([{ key: 'en', views: 6, clicks: 1 }]);
    expect(r.by.topic).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('"TG"');
    // The row of a showing says nothing of country, device, hour or language.
    const show = (await db.query<Record<string, unknown>>('SELECT * FROM ad_shows LIMIT 1'))[0]!;
    expect(Object.keys(show).filter((x) => /country|device|hour|lang|topic/.test(x))).toEqual([]);
    // Nonsense from a screen is left out.
    const q = await member('q@example.com', 'GH');
    await did(q, (await one(q)).show, { did: 'seen', of: { language: 'xx', hour: 99, device: 'fridge', topic: 7 } });
    expect((await results(o, id)).by.hour.rows).toEqual([{ key: '18', views: 6, clicks: 1 }]);
    expect((await results(o, id)).by.country.rows[0].views).toBe(6);
  });
  it('is only for the business: a stranger gets nothing, someone who looks can’t change it', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    const id = await runs(oid, o.userId);
    const m = await member('m@example.com');
    expect((await call(m, 'GET', `/v1/ads/${id}/results`)).statusCode).toBe(404);
    await db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ($1, $2, 'member', 'in', $3)", [oid, m.userId, clock.toISOString()]);
    await db.query("INSERT INTO ad_people (org_id, user_id, role) VALUES ($1, $2, 'look')", [oid, m.userId]);
    expect((await call(m, 'GET', `/v1/ads/${id}/results`)).statusCode).toBe(200);
    for (const [method, url, body] of [['POST', 'reports', {}], ['POST', 'notes', { words: 'x' }], ['POST', 'help', {}], ['PUT', 'offer', { count: 1 }]] as const) expect((await call(m, method, `/v1/ads/${id}/${url}`, body)).statusCode, url).toBe(403);
    expect((await call(o, 'GET', `/v1/ads/${id}/results?days=9`)).statusCode).toBe(422);
  });
});

describe('how far a video played', () => {
  it('counts every step once, also those a slow line lost', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    await addMoney(o, oid, 1000);
    const id = await runs(oid, o.userId, { format: 'video', video_id: await video(o, 20) });
    const [a, b] = [await member('a@example.com'), await member('b@example.com')];
    const x = await one(a);
    await did(a, x.show, { did: 'seen' });
    for (const step of [0, 2, 1, 2]) expect((await did(a, x.show, { did: 'played', step })).statusCode).toBe(200);
    const y = await one(b);
    await did(b, y.show, { did: 'seen' });
    await did(b, y.show, { did: 'played', step: 4 });
    // Nobody else's, and no step that isn't there.
    expect((await did(a, y.show, { did: 'played', step: 1 })).statusCode).toBe(404);
    expect(await countPlayed(ctx(), a.userId, x.show, 5)).toBe(false);
    expect((await results(o, id)).facts.video).toEqual([2, 2, 2, 1, 1]);
  });
});

describe('returns and reports', () => {
  it('YAD-T13: over 60 days of returns every new report is right, and none of the old ones changes', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    const item = await listing(o);
    const id = await runs(oid, o.userId, { format: 'photo', thing_kind: 'listing', thing_id: item, link: null, link_host: null, ends_on: null });
    const buyers = await Promise.all(Array.from({ length: 4 }, (_, i) => member(`b${i}@example.com`)));
    await db.query("UPDATE sessions SET expires_at = '2028-01-01'");
    // The same numbers every time this runs.
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const sold: Array<{ id: string; day: number; back: number | null }> = [];
    const kept: Array<{ id: string; said: string }> = [];
    let returnedLate = 0;
    for (let d = 0; d < 75; d++) {
      clock = new Date(Date.parse('2026-12-01T10:00:00.000Z') + d * DAY);
      if (d < 60) {
        await db.query('INSERT INTO ad_days (ad_id, day, views, clicks) VALUES ($1, $2::date, 100, 4)', [id, today()]);
        for (const b of buyers) {
          await tap(id, b.userId, new Date(clock.getTime() - 7_200_000));
          sold.push({ id: await orders(b.userId, item, new Date(clock.getTime() - 3_600_000)), day: d, back: null });
        }
      }
      // Some of what was sold in the last 60 days comes back today, half of it while the partner is still giving it.
      for (const s of sold) if (s.back === null && s.day < d && d - s.day < 60 && rnd() < 0.02) {
        s.back = d;
        if (d - s.day > 28) returnedLate += 1;
        await db.query('UPDATE pay_orders SET status = $2 WHERE id = $1', [s.id, rnd() < 0.5 ? 'refunding' : 'refunded']);
      }
      await countSales(ctx());
      await countReturns(ctx());
      // Every second day a report is made and kept.
      if (d % 2) continue;
      const r = await call(o, 'POST', `/v1/ads/${id}/reports`, { days: d < 40 ? 0 : 28 });
      expect(r.statusCode, r.body).toBe(200);
      const { id: rid, report } = r.json().reports[0] as { id: string; report: AdReport };
      // By hand: what was sold in the report's days, less everything of it that has come back by now.
      const [from, to] = d < 40 ? [0, d] : [d - 28, d - 1];
      const mine = sold.filter((s) => s.day >= from && s.day <= to);
      const back = mine.filter((s) => s.back !== null).length;
      const say = (n: number) => (n === 0 || n >= 5 ? n : null);
      expect([d, report.facts.sales, report.facts.returned]).toEqual([d, say(mine.length - back), say(back)]);
      kept.push({ id: rid, said: JSON.stringify(report) });
    }
    expect(sold.length).toBe(240);
    expect(sold.filter((s) => s.back !== null).length).toBeGreaterThan(60);
    expect(returnedLate).toBeGreaterThan(5);
    // Every report ever made, read again at the end, says what it said.
    const all = new Map(((await results(o, id)).reports as Array<{ id: string; report: AdReport }>).map((r) => [r.id, JSON.stringify(r.report)]));
    expect(all.size).toBe(38);
    for (const r of kept) expect(all.get(r.id)).toBe(r.said);
  }, 240_000);

  it('takes a sale off its own day, once, and What is left with it; someone who tapped twice bought once', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    const item = await listing(o);
    const id = await runs(oid, o.userId, { thing_kind: 'listing', thing_id: item, link: null });
    const b = await member('b@example.com');
    await tap(id, b.userId, clock);
    await tap(id, b.userId, new Date(clock.getTime() + 60_000));
    clock = new Date(clock.getTime() + 3_600_000);
    const first = await orders(b.userId, item, clock);
    clock = new Date(clock.getTime() + 60_000);
    expect(await countSales(ctx())).toBe(1);
    expect(await countSales(ctx())).toBe(0);
    const day = async () => (await db.query('SELECT sales, sales_cents, returned FROM ad_days WHERE ad_id = $1', [id]));
    expect(await day()).toEqual([{ sales: 1, sales_cents: 400, returned: 0 }]);
    // A second order of the same person is a sale of its own.
    await orders(b.userId, item, clock);
    clock = new Date(clock.getTime() + 60_000);
    expect(await countSales(ctx())).toBe(1);
    clock = new Date(clock.getTime() + 5 * DAY);
    await db.query("UPDATE pay_orders SET status = 'refunding' WHERE id = $1", [first]);
    expect([await countReturns(ctx()), await countReturns(ctx())]).toEqual([1, 0]);
    await db.query("UPDATE pay_orders SET status = 'refunded' WHERE id = $1", [first]);
    expect(await countReturns(ctx())).toBe(0);
    expect(await day()).toEqual([{ sales: 1, sales_cents: 400, returned: 1 }]);
    // The code names nobody and no order, and is gone after 60 days.
    const kept = JSON.stringify(await db.query('SELECT * FROM ad_counted'));
    expect([kept.includes(first), kept.includes(b.userId)]).toEqual([false, false]);
    clock = new Date(clock.getTime() + 61 * DAY);
    await sweepAds(ctx());
    expect(await db.query('SELECT * FROM ad_counted')).toEqual([]);
    expect(await day()).toEqual([{ sales: 1, sales_cents: 400, returned: 1 }]);
  });

  it('takes a place off when someone gives it up', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    const course = newId('course', clock.getTime());
    await db.query('ALTER TABLE learn_enrolments DROP CONSTRAINT IF EXISTS learn_enrolments_course_id_fkey');
    const id = await runs(oid, o.userId, { thing_kind: 'course', thing_id: course, link: null });
    const [a, b] = [await member('a@example.com'), await member('b@example.com')];
    for (const p of [a, b]) {
      await tap(id, p.userId, clock);
      await db.query('INSERT INTO learn_enrolments (course_id, user_id, at) VALUES ($1, $2, $3)', [course, p.userId, new Date(clock.getTime() + 1000).toISOString()]);
    }
    clock = new Date(clock.getTime() + 60_000);
    expect(await countPlaces(ctx())).toBe(2);
    await db.query('DELETE FROM learn_enrolments WHERE user_id = $1', [a.userId]);
    const places = async () => (await db.query<{ places: number }>('SELECT places FROM ad_days WHERE ad_id = $1', [id]))[0]!.places;
    await countReturns(ctx());
    // Looked at once a day.
    expect(await places()).toBe(2);
    clock = new Date(clock.getTime() + DAY);
    await countReturns(ctx());
    expect(await places()).toBe(1);
    clock = new Date(clock.getTime() + DAY);
    await countReturns(ctx());
    expect(await places()).toBe(1);
  });

  it('shares a report by a link that ends by itself, with totals and nothing else', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    const id = await runs(oid, o.userId, { cost_cents: 777, worth_cents: 888 });
    expect((await call(o, 'POST', `/v1/ads/${id}/reports`, {})).statusCode).toBe(409);
    await db.query('INSERT INTO ad_days (ad_id, day, views, clicks, milli) VALUES ($1, $2::date, 1200, 30, 720000)', [id, today()]);
    const rid = (await call(o, 'POST', `/v1/ads/${id}/reports`, {})).json().reports[0].id;
    expect((await call(o, 'PUT', `/v1/ads/${id}/reports/${rid}/link`, { days: 365 })).statusCode).toBe(422);
    const { link } = (await call(o, 'PUT', `/v1/ads/${id}/reports/${rid}/link`, { days: 7 })).json().reports[0];
    expect(link.url).toMatch(/^https:\/\/yuhshi\.com\/ad-report\/[a-z0-9]{16}$/);
    const open = (url: string) => app.inject({ method: 'GET', url: `/v1/public/ad-reports/${url.split('/').pop()}` });
    const seen = await open(link.url);
    expect(seen.statusCode).toBe(200);
    expect(seen.headers['x-robots-tag']).toBe('noindex');
    expect(seen.json().report).toMatchObject({ business: 'Okafor Textiles', salesDays: 7, returnDays: 60, facts: { views: 1200, clicks: 30, spentCents: 720 } });
    for (const x of ['777', '888', o.userId, id]) expect(seen.body.includes(x), x).toBe(false);
    // A new link ends the old one; no link ends it at once.
    const other = (await call(o, 'PUT', `/v1/ads/${id}/reports/${rid}/link`, { days: 1 })).json().reports[0].link.url;
    expect([(await open(link.url)).statusCode, (await open(other)).statusCode]).toEqual([404, 200]);
    clock = new Date(clock.getTime() + DAY);
    expect((await open(other)).statusCode).toBe(404);
    expect((await results(o, id)).reports[0].link).toBeNull();
    await sweepAds(ctx());
    expect(await db.query('SELECT code FROM ad_reports')).toEqual([{ code: null }]);
    expect((await call(o, 'DELETE', `/v1/ads/${id}/reports/${rid}`)).json().reports).toEqual([]);
  });
});

describe('what changed', () => {
  it('compares whole days with as many before, names where it came from and what the business changed', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    const id = await runs(oid, o.userId);
    const put = async (day: string, views: number, clicks: number, by: Record<string, number>) => {
      await db.query('INSERT INTO ad_days (ad_id, day, views, clicks, milli) VALUES ($1, $2::date, $3, $4, 1000)', [id, day, views, clicks]);
      for (const [key, n] of Object.entries(by)) await db.query("INSERT INTO ad_by_days (ad_id, day, kind, key, views, people) VALUES ($1, $2::date, 'country', $3, $4, 9)", [id, day, key, n]);
    };
    await put('2026-12-05', 200, 10, { GH: 100, CM: 100 });
    await put('2026-12-12', 300, 10, { GH: 195, CM: 105 });
    // Today is never in a period.
    clock = new Date('2026-12-16T10:00:00.000Z');
    await put('2026-12-16', 5000, 0, {});
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { dailyCents: 400 })).statusCode).toBe(422);
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { dailyCents: 600, now: true, hours: [18, 24] })).statusCode).toBe(200);
    await call(o, 'POST', `/v1/ads/${id}/pause`, { on: true });
    const r = await results(o, id, 7);
    expect(r.range).toEqual({ from: '2026-12-09', to: '2026-12-15' });
    expect(r.facts.views).toBe(300);
    expect(r.changed).toMatchObject({ early: false, views: 0.5, clicks: 0, spent: 0, from: { kind: 'country', key: 'GH' } });
    expect(r.changed.whats).toEqual([{ day: '2026-12-16', what: 'amount' }, { day: '2026-12-16', what: 'pause' }, { day: '2026-12-16', what: 'times' }]);
    expect((await results(o, id, 28)).changed).toMatchObject({ early: true, views: null });
    expect((await results(o, id)).changed).toBeNull();
  });
});

describe('did it really help', () => {
  it('keeps some countries without the ad, tells it is not sure, or that it helped, and lets go after 28 days', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    await addMoney(o, oid, 10_000);
    const item = await listing(o);
    const id = await runs(oid, o.userId, { thing_kind: 'listing', thing_id: item, link: null, daily_cents: 5000 });
    const twin = await runs(oid, o.userId, { thing_kind: 'listing', thing_id: item, link: null, format: 'vista', video_id: await video(o, 20) });
    const b = await member('b@example.com', 'NG');
    const many = async (country: string, n: number, at: Date) => { for (let i = 0; i < n; i++) await orders(b.userId, item, new Date(at.getTime() + i * 1000), country); };
    const before = new Date(clock.getTime() - 5 * DAY);
    await many('NG', 20, before);
    expect((await call(o, 'POST', `/v1/ads/${id}/help`, {})).statusCode).toBe(409);
    await many('GH', 10, before);
    const h = (await call(o, 'POST', `/v1/ads/${id}/help`, {})).json().help;
    expect(h).toMatchObject({ can: true, now: { out: ['GH'], word: null } });
    expect((await call(o, 'POST', `/v1/ads/${twin}/help`, {})).statusCode).toBe(409);
    const [ng, gh] = [await member('ng@example.com', 'NG'), await member('gh@example.com', 'GH')];
    for (const place of ['home', 'watch'] as const) {
      expect(await pickAd(ctx(), ng.userId, ask({ place })), place).not.toBeNull();
      // Neither this ad nor another of the same thing.
      expect(await pickAd(ctx(), gh.userId, ask({ place })), place).toBeNull();
    }
    await many('NG', 60, new Date(clock.getTime() + 3 * DAY));
    await many('GH', 10, new Date(clock.getTime() + 3 * DAY));
    clock = new Date(clock.getTime() + 28 * DAY);
    expect((await ordersBy(db, 'listing', item, new Date(clock.getTime() - 28 * DAY), clock)).get('NG')).toBe(60);
    await endHelps(ctx());
    const r = (await results(o, id)).help.now;
    // (60.5 / 20.5) / (10.5 / 10.5) = 2.95.
    expect(r.word).toBe('yes');
    expect(r.by).toBeCloseTo(1.95, 2);
    expect(await pickAd(ctx(), gh.userId, ask())).not.toBeNull();
  });
  it('is not for an ad that opens a web page, and stops when the business says so', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    const id = await runs(oid, o.userId);
    expect((await results(o, id)).help).toEqual({ can: false, now: null });
    expect((await call(o, 'POST', `/v1/ads/${id}/help`, {})).statusCode).toBe(409);
    await db.query("INSERT INTO ad_helps (ad_id, org_id, thing_kind, thing_id, out, ins, from_at, to_at) VALUES ($1, $2, 'listing', 'x', '{GH}', '{NG}', $3, $4)", [id, oid, clock.toISOString(), new Date(clock.getTime() + DAY).toISOString()]);
    expect((await call(o, 'POST', `/v1/ads/${id}/help`, { on: false })).json().help.now.word).toBe('stopped');
  });
});

describe('a code, and notes of what worked', () => {
  it('shows the code with the ad, checks it like its words, and keeps the business’s own count', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    await addMoney(o, oid, 1000);
    const id = await runs(oid, o.userId);
    const v = await member('v@example.com');
    expect((await call(o, 'PUT', `/v1/ads/${id}/offer`, { count: 1 })).statusCode).toBe(409);
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { offer: 'a b' })).json()).toMatchObject({ field: 'offer' });
    const r = (await call(o, 'PUT', `/v1/ads/${id}`, { offer: 'ama-10' })).json().ad;
    expect([r.offer, r.state]).toEqual(['AMA-10', 'draft']);
    await db.query("UPDATE ads SET state = 'running' WHERE id = $1", [id]);
    expect((await one(v)).offer).toBe('AMA-10');
    for (const count of [-1, 1.5, '3', 1_000_001]) expect((await call(o, 'PUT', `/v1/ads/${id}/offer`, { count })).statusCode).toBe(422);
    expect((await call(o, 'PUT', `/v1/ads/${id}/offer`, { count: 12 })).json().offer).toEqual({ code: 'AMA-10', count: 12, on: '2026-12-01' });
    expect((await results(o, id)).facts.offer).toEqual({ code: 'AMA-10', count: 12, on: '2026-12-01' });
    await call(o, 'PUT', `/v1/ads/${id}`, { offer: 'AMA-20' });
    expect((await results(o, id)).offer).toEqual({ code: 'AMA-20', count: null, on: null });
  });
  it('offers notes in the next ad, the same kind first', async () => {
    const o = await member('owner@example.com');
    const oid = await org(o);
    const [a, b] = [await runs(oid, o.userId, { name: 'Cloth' }), await runs(oid, o.userId, { name: 'Pub', format: 'window' })];
    expect((await call(o, 'POST', `/v1/ads/${a}/notes`, { words: ' ' })).statusCode).toBe(422);
    await call(o, 'POST', `/v1/ads/${a}/notes`, { words: 'Evenings in Ghana' });
    clock = new Date(clock.getTime() + 1000);
    const n = (await call(o, 'POST', `/v1/ads/${b}/notes`, { words: 'A person in the photo' })).json().notes;
    expect(n).toHaveLength(1);
    const next = async (format: string) => (await call(o, 'GET', `/v1/ads/notes?org=${oid}&format=${format}`)).json().notes.map((x: { about: string; words: string }) => [x.about, x.words]);
    expect(await next('photo')).toEqual([['Cloth', 'Evenings in Ghana'], ['Pub', 'A person in the photo']]);
    expect(await next('window')).toEqual([['Pub', 'A person in the photo'], ['Cloth', 'Evenings in Ghana']]);
    expect((await call(await member('x@example.com'), 'DELETE', `/v1/ads/notes/${n[0].id}`)).statusCode).toBe(404);
    await call(o, 'DELETE', `/v1/ads/notes/${n[0].id}`);
    expect(await next('window')).toHaveLength(1);
  });
});
