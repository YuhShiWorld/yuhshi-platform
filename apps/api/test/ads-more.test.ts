/** YuhAds, more places and ways to earn (owner, 2026-12-24; registers/ads.v1.json): new places and kinds, Ask the business, YuhShi's own cards, the phrase of the day, YuhSpace's switch, quality, sales and YuhLetter. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { countSales, letterSent, letterSponsor, sweepAds } from '../src/ads';
import { adSpots, houseFor, qualityOf, visitAllows } from '@yuhshi/registers/ads';
import { letterHtml, letterText } from '../src/modules/letter';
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
  const [x, y] = ['window', 'letter', 'vista'].includes(format) ? [1280, 720] : [720, 720];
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


describe('the rules behind the new places (registers/ads.v1.json)', () => {
  it('puts list ads after the first few items, then every so often, and once where it says so', () => {
    expect(adSpots('watch', 30)).toEqual([3, 15, 27]);
    expect(adSpots('home', 10)).toEqual([3]);
    expect(adSpots('store', 1)).toEqual([1]);
    expect(adSpots('store', 0)).toEqual([]);
    expect(adSpots('hop', 10)).toEqual([]);
  });
  it('makes hidden and reported ads worth less, never under the floor', () => {
    expect(qualityOf(1000, 0, 0)).toBe(1);
    expect(qualityOf(1000, 10, 0)).toBeCloseTo(0.8);
    expect(qualityOf(1000, 0, 5)).toBeCloseTo(0.5);
    expect(qualityOf(10, 50, 50)).toBe(0.25);
  });
  it('shows one ad in any five minutes across places, with search, missions and YuhLetter apart', () => {
    const t = Date.parse('2026-12-01T10:00:00Z');
    expect(visitAllows(null, t, 'home')).toBe(true);
    expect(visitAllows(t, t + 4 * 60_000, 'watch')).toBe(false);
    expect(visitAllows(t, t + 5 * 60_000, 'watch')).toBe(true);
    expect(visitAllows(t, t + 1000, 'search')).toBe(true);
    expect(visitAllows(t, t + 1000, 'missions')).toBe(true);
  });
  it('offers YuhShi’s own cards only in list places, never the place’s own', () => {
    expect(houseFor('hop', 0)).toBeNull();
    expect(houseFor('sets', 0)).toBeNull();
    expect(houseFor('market', 0)).toBe('pass');
    expect(['pass', 'explore']).toContain(houseFor('learn', 1));
    for (let k = 0; k < 4; k++) expect(houseFor('explore', k)).not.toBe('explore');
  });
});

describe('new places and kinds', () => {
  it('promotes a YuhStore app with its own name, in YuhStore only', async () => {
    const o = await member('owner@example.com');
    const s = await staff();
    const oid = await org(o);
    await addMoney(o, oid, 1000);
    const appId = newId('app', clock.getTime());
    await db.query("INSERT INTO store_apps (id, owner_id, code, kind, category, name, state, live, created_at, updated_at) VALUES ($1, $2, 'okafor-app', 'mini', 'learning', 'Adire Patterns', 'listed', '{\"name\":\"Adire Patterns\"}', $3, $3)", [appId, o.userId, clock.toISOString()]);
    const { ad } = (await call(o, 'POST', '/v1/ads', { org: oid, format: 'app', name: 'App', lang: 'en' })).json();
    expect((await call(o, 'GET', `/v1/ads/things?org=${oid}`)).json().things).toContainEqual({ kind: 'app', id: appId, title: 'Adire Patterns' });
    expect((await call(o, 'PUT', `/v1/ads/${ad.id}`, { thing: { kind: 'app', id: appId }, subject: 'software' })).statusCode).toBe(200);
    expect(await sendIt(o, ad.id)).toMatchObject({ state: 'team' });
    expect((await approve(s, ad.id)).statusCode).toBe(200);
    const v = await member('viewer@example.com');
    expect(await one(v, 'market')).toBeNull();
    expect(await one(v, 'store')).toMatchObject({ format: 'app', thing: { kind: 'app', id: appId, title: 'Adire Patterns' } });
  });
  it('lets a list place with no paid ad show YuhShi’s own card, but never to YuhPass Plus or between matches', async () => {
    const v = await member('viewer@example.com');
    const r = (await call(v, 'POST', '/v1/ads/one', { place: 'market', lang: 'en' })).json();
    expect(r.ad).toBeNull();
    expect(['pass', 'learn', 'explore']).toContain(r.house);
    expect((await call(v, 'POST', '/v1/ads/one', { place: 'hop', lang: 'en' })).json().house).toBeNull();
    const plus = await member('plus@example.com', 'US', 'plus');
    expect((await call(plus, 'POST', '/v1/ads/one', { place: 'market', lang: 'en' })).json().house).toBeNull();
  });
  it('gives the phrase of the day to one business per country a day', async () => {
    const a = await running('today', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.' });
    const o2 = await member('second@example.com');
    const oid2 = await org(o2, 'Ama Beads');
    await addMoney(o2, oid2, 1000);
    const id2 = await make(o2, oid2, 'today', { headline: 'Beads from Accra', words: 'Made by hand.' });
    expect(await sendIt(o2, id2)).toMatchObject({ state: 'team' });
    expect((await approve(a.s, id2)).statusCode).toBe(200);
    const first = await one(await member('v1@example.com'), 'today');
    expect(first).toBeTruthy();
    for (const k of [2, 3, 4]) expect((await one(await member(`v${k}@example.com`), 'today'))?.id).toBe(first.id);
    const ng = await one(await member('ng@example.com', 'NG'), 'today');
    expect(ng).toBeTruthy();
  });
  it('shows a YuhSpace feed ad only when its founder switched ads on', async () => {
    const a = await running('post');
    const f = await member('founder@example.com');
    const sid = newId('space', clock.getTime());
    await db.query("INSERT INTO yuh_spaces (id, founder_id, name, about, type, access, places, languages, rules, created_at, updated_at) VALUES ($1, $2, 'Lagos weavers', '', 'shared-interest', 'open', '{}', '{}', '{}', $3, $3)", [sid, f.userId, clock.toISOString()]);
    await db.query("INSERT INTO yuh_space_members (space_id, user_id, role, joined_at) VALUES ($1, $2, 'founder', $3)", [sid, f.userId, clock.toISOString()]);
    const v = await member('viewer@example.com');
    expect(await one(v, 'space', { space: sid })).toBeNull();
    expect((await call(v, 'PUT', `/v1/spaces/${sid}/ads`, { on: true })).statusCode).toBe(403);
    expect((await call(f, 'PUT', `/v1/spaces/${sid}/ads`, { on: true })).json()).toMatchObject({ on: true });
    expect(await one(v, 'space', { space: sid })).toMatchObject({ id: a.id, format: 'post' });
  });
});

describe('Ask the business', () => {
  it('reaches the business without who asked, refuses contact details, and the answer comes back as a notice', async () => {
    const a = await running('window');
    const v = await member('viewer@example.com');
    const shown = await one(v, 'country', { country: 'US' });
    expect(shown.id).toBe(a.id);
    expect((await call(v, 'POST', `/v1/ads/shows/${shown.show}/ask`, { words: 'Call me on +1 202 555 0147' })).json()).toMatchObject({ field: 'words' });
    const r = (await call(v, 'POST', `/v1/ads/shows/${shown.show}/ask`, { words: 'Do you send patterns to Ghana?', lang: 'en' })).json();
    expect(r.ok).toBe(true);
    const asks = (await call(a.o, 'GET', `/v1/ads/${a.id}/asks`)).json().asks;
    expect(asks).toHaveLength(1);
    expect(JSON.stringify(asks)).not.toContain(v.userId);
    expect(asks[0]).toMatchObject({ words: 'Do you send patterns to Ghana?', answer: null });
    expect((await call(v, 'GET', `/v1/ads/${a.id}/asks`)).statusCode).toBe(404);
    expect((await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'ad-asked'", [a.o.userId])).length).toBe(1);
    expect((await call(a.o, 'POST', `/v1/ads/${a.id}/asks/${asks[0].id}`, { answer: 'Yes, everywhere. See the shop.' })).statusCode).toBe(200);
    expect((await call(a.o, 'POST', `/v1/ads/${a.id}/asks/${asks[0].id}`, { answer: 'Again' })).statusCode).toBe(404);
    expect((await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'ad-reply'", [v.userId])).length).toBe(1);
    expect((await call(v, 'GET', `/v1/ads/asks/${asks[0].id}`)).json().ask).toMatchObject({ answer: 'Yes, everywhere. See the shop.', by: 'Okafor Textiles' });
    const x = await member('x@example.com');
    expect((await call(x, 'GET', `/v1/ads/asks/${asks[0].id}`)).statusCode).toBe(404);
    // Questions go after keepDays.
    clock = new Date(clock.getTime() + 31 * 86_400_000);
    await sweepAds(ctx());
    expect((await db.query('SELECT 1 FROM ad_asks')).length).toBe(0);
  });
});

describe('better ads cost less', () => {
  it('lets the ad people hide less win the same place', async () => {
    const a = await running('window');
    const o2 = await member('second@example.com');
    const oid2 = await org(o2, 'Ama Beads');
    await addMoney(o2, oid2, 1000);
    const id2 = await make(o2, oid2, 'window', { headline: 'Beads from Accra', words: 'Made by hand.' });
    await sendIt(o2, id2);
    await approve(a.s, id2);
    // Both bid the same; the first has been hidden by many people.
    await db.query("INSERT INTO ad_days (ad_id, day, views) VALUES ($1, '2026-11-30', 1000), ($2, '2026-11-30', 1000)", [a.id, id2]);
    for (let k = 0; k < 30; k++) {
      const u = await member(`h${k}@example.com`);
      await db.query("INSERT INTO hidden_items (user_id, subject_kind, subject_id, created_at) VALUES ($1, 'ad', $2, $3)", [u.userId, a.id, clock.toISOString()]);
    }
    const seen = new Set<string>();
    for (let k = 0; k < 6; k++) seen.add((await one(await member(`w${k}@example.com`), 'country', { country: 'US' })).id);
    expect([...seen]).toEqual([id2]);
  });
});

describe('results without tracking', () => {
  it('counts a sale inside YuhShi after a tap, by the ad’s own code, as a number only', async () => {
    const o = await member('owner@example.com');
    const s = await staff();
    const oid = await org(o);
    await addMoney(o, oid, 1000);
    const listing = newId('listing', clock.getTime());
    await db.query("INSERT INTO market_listings (id, owner_id, code, category, title, live, created_at, updated_at, listed_at) VALUES ($1, $2, 'adire1', 'art-photos', 'Adire pattern pack', '{\"title\":\"Adire pattern pack\"}', $3, $3, $3)", [listing, o.userId, clock.toISOString()]);
    const { ad } = (await call(o, 'POST', '/v1/ads', { org: oid, format: 'listing', name: 'Pack', lang: 'en' })).json();
    expect((await call(o, 'PUT', `/v1/ads/${ad.id}`, { thing: { kind: 'listing', id: listing }, subject: 'art' })).statusCode).toBe(200);
    await sendIt(o, ad.id);
    await approve(s, ad.id);
    const v = await member('viewer@example.com');
    const shown = await one(v, 'market');
    await did(v, shown.show, 'tap');
    await db.query("INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, status, environment, client_key, created_at, paid_at) VALUES ('ord_1', $1, 'listing', $2, 'Pack', 500, 'USD', 'paid', 'test', 'k1', $3, $3)", [v.userId, listing, new Date(clock.getTime() + 3600_000).toISOString()]);
    expect(await countSales(ctx())).toBe(1);
    expect(await countSales(ctx())).toBe(0);
    expect((await db.query<{ sales: number }>('SELECT sales FROM ad_days WHERE ad_id = $1', [ad.id]))[0]?.sales).toBe(1);
  });
});

describe('YuhLetter’s sponsor block', () => {
  it('is chosen by country and language only, says Ad and who pays, links without tracking, and counts each issue sent', async () => {
    const a = await running('letter', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.' });
    const sp = await letterSponsor(ctx(), { country: 'US', lang: 'en' });
    expect(sp).toMatchObject({ id: a.id, org: 'Okafor Textiles', link: 'https://okafor.example/shop' });
    expect(await letterSponsor(ctx(), { country: 'US', lang: 'fr' })).toMatchObject({ id: a.id });
    const issue = { id: 'LTR_1', notes: {}, note: null, post_ids: [] } as never;
    const posts = [{ cover: null, id: 'p', slug: 'hello', title: 'Hello', summary: 'S', inShort: [], topics: [], translated: true, feature: null }] as never;
    const html = letterHtml(ctx(), issue, { lang: 'en', manage_key: 'k' }, posts, null, sp);
    expect(html).toContain('Ad · from Okafor Textiles');
    expect(html).toContain('href="https://okafor.example/shop"');
    expect(letterText(ctx(), issue, { lang: 'en', manage_key: 'k' }, posts, null, sp).text).toContain('Cloth made by hand');
    await letterSent(ctx(), a.id, 'US');
    expect((await db.query<{ views: number; milli: string }>('SELECT views, milli FROM ad_days WHERE ad_id = $1', [a.id]))[0]).toMatchObject({ views: 1 });
  });
});
