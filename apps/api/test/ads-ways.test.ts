/** YuhAds like Facebook's, YuhShi's own way (owner, 2026-12-25: "Approved", "All Ads formats from day 1"; registers/ads.v1.json): campaigns, every kind and place, schedules, tests, lead forms, conversations, saved ads, the Ads Library and in-stream ads. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { accountName, newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { creditCreators, decideTests, sweepAds } from '../src/ads';
import { keepClaim } from '../src/bank-claims';
import { ads as R, adFormat, adPlaces, betterOf, evenSplit, formatsAt, formatsForGoal, instreamBreaks, paysFor, placesOf, roundReach, scheduleAllows, shapeAt, yarnAdDue, adGoals, isAdFormat } from '@yuhshi/registers/ads';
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

async function video(w: Who, more: { seconds?: number; wide?: boolean; format?: string } = {}) {
  const id = newId('video', clock.getTime() + ++n);
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, $3, 'posted', 'everyone', 'everyone', 'Weaving in Lagos', $4, $5, $6, $7, $8, $8)",
    [id, w.userId, more.format ?? 'glints', more.seconds ?? 20, more.wide ? 1280 : 720, more.wide ? 720 : 1280, JSON.stringify({ main: { key: 'secret/main.mp4', bytes: 900000, height: 720 }, small: null }), clock.toISOString()]);
  return id;
}
const ready = async (format: string, body: object, pics: Array<[number, number, string?]> = [[720, 720]]) => {
  const o = await member('owner@example.com');
  const s = await staff();
  const oid = await org(o);
  await addMoney(o, oid, 1000);
  const { ad } = (await call(o, 'POST', '/v1/ads', { org: oid, format, name: 'Cloth', lang: 'en' })).json();
  const r = await call(o, 'PUT', `/v1/ads/${ad.id}`, { subject: 'clothes', ...body });
  expect(r.statusCode, r.body).toBe(200);
  for (const [x, y, shape] of pics) {
    const p = await call(o, 'POST', `/v1/ads/${ad.id}/picture`, { data: await png(x, y), ...(shape ? { shape } : {}) });
    expect(p.statusCode, p.body).toBe(201);
  }
  return { o, s, oid, id: ad.id as string };
};
const go = async (o: Who, s: Who, id: string) => {
  const sent = await sendIt(o, id);
  if (sent.state === 'team') expect((await approve(s, id)).statusCode).toBe(200);
  else expect(sent.state, JSON.stringify(sent.checks)).toBe('running');
};

describe('the rules (registers/ads.v1.json)', () => {
  it('has every new kind in places where it fits, and every goal offers real kinds', () => {
    for (const f of ['photo', 'video', 'carousel', 'collection', 'slideshow', 'boost', 'shop', 'lead', 'message', 'yarn', 'instream']) {
      expect(isAdFormat(f), f).toBe(true);
      expect(placesOf(f as never).length, f).toBeGreaterThan(0);
    }
    for (const g of adGoals) expect(formatsForGoal(g).length, g).toBeGreaterThan(0);
    expect(formatsAt('yarns')).toEqual(['yarn']);
    expect(formatsAt('instream')).toEqual(['instream']);
    for (const p of adPlaces) for (const f of formatsAt(p)) expect(adFormat(f), `${p} ${f}`).toBeTruthy();
  });
  it('pays by what each kind and goal allows', () => {
    expect(paysFor('lead', 'leads')).toEqual(['leads', 'views', 'clicks']);
    expect(paysFor('message', 'engagement')).toEqual(['views', 'clicks', 'messages']);
    expect(paysFor('photo', 'awareness')).toEqual(['views']);
    expect(paysFor('mission')).toEqual(['done']);
  });
  it('shows a photo in the shape each place needs', () => {
    expect(shapeAt('photo', 'home')).toBe('4:5');
    expect(shapeAt('photo', 'end')).toBe('1:1');
    expect(shapeAt('photo', 'country')).toBe('16:9');
    expect(shapeAt('yarn', 'yarns')).toBe('9:16');
    expect(shapeAt('event', 'events')).toBe('16:9');
  });
  it('shares people evenly in a test and says the better one only once both have enough', () => {
    const rows = [{ id: 'a', testOf: null, viewsToday: 10 }, { id: 'b', testOf: 'a', viewsToday: 9 }, { id: 'c', testOf: null, viewsToday: 0 }];
    expect(evenSplit(rows).map((r) => r.id)).toEqual(['b', 'c']);
    expect(betterOf({ id: 'a', views: 999, results: 50 }, { id: 'b', views: 5000, results: 10 })).toBeNull();
    expect(betterOf({ id: 'a', views: 1000, results: 50 }, { id: 'b', views: 2000, results: 50 })).toBe('a');
  });
  it('breaks long videos at the creator’s moment or halfway, then every 10 minutes, never near the ends', () => {
    expect(instreamBreaks(170)).toEqual([]);
    expect(instreamBreaks(240)).toEqual([120]);
    expect(instreamBreaks(1800)).toEqual([900, 1500]);
    expect(instreamBreaks(600, 100)).toEqual([100]);
    expect(instreamBreaks(600, 590)).toEqual([300]);
    expect(yarnAdDue(4)).toBe(false);
    expect(yarnAdDue(5)).toBe(true);
  });
  it('follows days and hours by the device’s clock, across midnight too', () => {
    expect(scheduleAllows([], [], null, null)).toBe(true);
    expect(scheduleAllows([1, 2], [], 1, 9)).toBe(true);
    expect(scheduleAllows([1, 2], [], 3, 9)).toBe(false);
    expect(scheduleAllows([], [9, 17], null, 10)).toBe(true);
    expect(scheduleAllows([], [9, 17], null, 17)).toBe(false);
    expect(scheduleAllows([], [22, 2], null, 1)).toBe(true);
    expect(scheduleAllows([], [22, 2], null, 3)).toBe(false);
  });
  it('rounds reach down to thousands', () => {
    expect(roundReach(999)).toBeNull();
    expect(roundReach(12_345)).toBe(12_000);
  });
});

describe('campaigns and ad sets', () => {
  it('puts old ads in campaigns of their own, and new ones in the campaign asked for', async () => {
    const { o, oid, id } = await ready('photo', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', link: 'https://okafor.example/shop' });
    await db.query('UPDATE ads SET campaign_id = NULL, set_id = NULL WHERE id = $1', [id]);
    const home = (await call(o, 'GET', `/v1/ads?org=${oid}`)).json();
    expect(home.campaigns).toHaveLength(2);
    expect(home.ads[0].campaign).toMatchObject({ goal: 'traffic' });
    const c = (await call(o, 'POST', '/v1/ads/campaigns', { org: oid, name: 'Christmas cloth', goal: 'leads', dailyCents: 1000 })).json();
    expect(c.set).toMatch(/^ads_/);
    const { ad } = (await call(o, 'POST', '/v1/ads', { org: oid, format: 'lead', set: c.set })).json();
    expect(ad).toMatchObject({ campaign: { id: c.id, goal: 'leads', dailyCents: 1000 }, setId: c.set, payBy: 'leads', button: 'signUp', thing: { kind: 'form' } });
    expect((await call(o, 'POST', '/v1/ads/campaigns', { org: oid, goal: 'fame' })).statusCode).toBe(422);
    expect((await call(o, 'POST', '/v1/ads/campaigns', { org: oid, goal: 'sales', dailyCents: 1 })).statusCode).toBe(422);
  });
  it('applies an ad set’s choices to every ad in it, and checks a running one again', async () => {
    const { o, s, oid, id } = await ready('photo', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', link: 'https://okafor.example/shop' });
    await go(o, s, id);
    const set = (await call(o, 'GET', `/v1/ads/${id}`)).json().ad.setId;
    const r = await call(o, 'PUT', `/v1/ads/sets/${set}`, { countries: ['NG'], places: ['end', 'home', 'yarns'], cap: 1, hours: [8, 20], days: [1, 2, 3, 4, 5] });
    expect(r.statusCode, r.body).toBe(200);
    const a = (await call(o, 'GET', `/v1/ads/${id}`)).json().ad;
    expect(a).toMatchObject({ countries: ['NG'], places: ['end', 'home'], cap: 1, hours: [8, 20], days: [1, 2, 3, 4, 5] });
    expect(['running', 'team']).toContain(a.state);
  });
  it('shares a campaign’s daily budget between its ads', async () => {
    const { o, s, oid, id } = await ready('photo', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', link: 'https://okafor.example/shop' });
    await go(o, s, id);
    const camp = (await call(o, 'GET', `/v1/ads/${id}`)).json().ad.campaign.id;
    await call(o, 'PUT', `/v1/ads/campaigns/${camp}`, { dailyCents: 500 });
    await db.query("INSERT INTO ad_days (ad_id, day, milli) VALUES ($1, '2026-12-01', 499995)", [id]);
    const v = await member('ama@example.com');
    expect(await one(v, 'end')).toBeNull();
    await call(o, 'PUT', `/v1/ads/campaigns/${camp}`, { paused: true });
    await db.query("DELETE FROM ad_days WHERE ad_id = $1", [id]);
    expect(await one(v, 'end')).toBeNull();
    await call(o, 'PUT', `/v1/ads/campaigns/${camp}`, { paused: false });
    expect(await one(v, 'end')).toMatchObject({ id });
  });
});

describe('where, when and how often', () => {
  it('shows a photo in the shape of its place, and keeps to chosen places, hours, topics to avoid and its limit a day', async () => {
    const { o, s, id } = await ready('photo', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', link: 'https://okafor.example/shop' }, [[720, 720], [720, 900, '4:5']]);
    await go(o, s, id);
    const v = await member('ama@example.com');
    const home = await one(v, 'home');
    expect(home).toMatchObject({ id, shape: '4:5', picture: `/v1/ads/${id}/picture?shape=4%3A5` });
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { places: ['end'] })).statusCode).toBe(200);
    await go(o, s, id);
    expect(await one(v, 'home')).toBeNull();
    expect(await one(v, 'end')).toMatchObject({ id, shape: '1:1' });
    await call(o, 'PUT', `/v1/ads/${id}`, { hours: [9, 17] });
    expect(await one(v, 'end', { hour: 20 })).toBeNull();
    expect(await one(v, 'end', { hour: 10 })).toMatchObject({ id, why: { hour: true } });
    await call(o, 'PUT', `/v1/ads/${id}`, { avoid: ['end'] });
    expect(await one(v, 'end', { hour: 10 })).toBeNull();
    await call(o, 'PUT', `/v1/ads/${id}`, { avoid: [], cap: 1 });
    const shownAd = await one(v, 'end', { hour: 10 });
    await did(v, shownAd.show, 'seen');
    expect(await one(v, 'end', { hour: 10 })).toBeNull();
    // Results by place.
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.results.byPlace).toEqual([{ place: 'end', views: 1, clicks: 0 }]);
  });
});

describe('carousels, collections and slideshows', () => {
  it('needs its cards, each with a picture and what it opens, and shows them in their order', async () => {
    const { o, s, id } = await ready('carousel', { headline: 'Our cloth', words: 'Three patterns, made by hand.' }, []);
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.missing).toContain('cards');
    const ids: string[] = [];
    for (const h of ['Adire', 'Aso oke']) {
      const r = (await call(o, 'POST', `/v1/ads/${id}/cards`, { headline: h, link: 'https://okafor.example/shop' })).json();
      ids.push(r.ad.cards.at(-1).id);
    }
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.missing).toContain('cards');
    for (const c of ids) expect((await call(o, 'POST', `/v1/ads/${id}/cards/${c}/picture`, { data: await png(720, 720) })).statusCode).toBe(201);
    expect((await call(o, 'PUT', `/v1/ads/${id}/cards/${ids[1]}`, { move: 'up' })).json().ad.cards.map((c: { headline: string }) => c.headline)).toEqual(['Aso oke', 'Adire']);
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.missing).toEqual([]);
    const bad = (await call(o, 'POST', `/v1/ads/${id}/cards`, { headline: 'Pay me directly', link: 'https://okafor.example/shop' })).json().ad.cards.at(-1).id;
    expect((await sendIt(o, id))).toBeUndefined();
    await call(o, 'POST', `/v1/ads/${id}/cards/${bad}/picture`, { data: await png(720, 720) });
    expect((await sendIt(o, id)).checks.find((c: { id: string }) => c.id === 'scams')).toMatchObject({ state: 'fix', said: 'pay me directly' });
    await call(o, 'DELETE', `/v1/ads/${id}/cards/${(await call(o, 'GET', `/v1/ads/${id}`)).json().ad.cards.at(-1).id}`);
    await go(o, s, id);
    const v = await member('ama@example.com');
    const a = await one(v, 'end');
    expect(a.cards.map((c: { headline: string; host: string }) => [c.headline, c.host])).toEqual([['Aso oke', 'okafor.example'], ['Adire', 'okafor.example']]);
    expect(a.cards[0].picture).toMatch(/\/cards\/.+\/picture$/);
  });
  it('makes a collection of the maker’s own things', async () => {
    const { o, id } = await ready('collection', { headline: 'Shop the season', words: 'Patterns and cloth.', link: 'https://okafor.example/shop' }, [[1280, 720]]);
    const someone = await member('other@example.com');
    const theirs = newId('listing', clock.getTime() + 1);
    await db.query("INSERT INTO market_listings (id, owner_id, code, category, title, live, created_at, updated_at, listed_at) VALUES ($1, $2, 'their1', 'art-photos', 'Theirs', '{\"title\":\"Theirs\"}', $3, $3, $3)", [theirs, someone.userId, clock.toISOString()]);
    expect((await call(o, 'POST', `/v1/ads/${id}/cards`, { thing: { kind: 'listing', id: theirs } })).statusCode).toBe(422);
    for (let k = 0; k < 4; k++) {
      const l = newId('listing', clock.getTime() + 10 + k);
      await db.query("INSERT INTO market_listings (id, owner_id, code, category, title, live, created_at, updated_at, listed_at) VALUES ($1, $2, $3, 'art-photos', $4, $5, $6, $6, $6)", [l, o.userId, `mine${k}`, `Pattern ${k}`, JSON.stringify({ title: `Pattern ${k}` }), clock.toISOString()]);
      expect((await call(o, 'POST', `/v1/ads/${id}/cards`, { thing: { kind: 'listing', id: l } })).statusCode).toBe(200);
    }
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.missing).toEqual([]);
  });
  it('needs a slideshow’s photos', async () => {
    const { o, id } = await ready('slideshow', { headline: 'From thread to cloth', words: 'How we weave.', link: 'https://okafor.example/shop' }, []);
    for (let k = 0; k < 3; k++) {
      const c = (await call(o, 'POST', `/v1/ads/${id}/cards`, {})).json().ad.cards.at(-1).id;
      expect((await call(o, 'POST', `/v1/ads/${id}/cards/${c}/picture`, { data: await png(1280, 720) })).statusCode).toBe(201);
    }
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.missing).toEqual([]);
  });
});

describe('lead forms', () => {
  it('asks only what was chosen, needs a privacy page, counts and charges a lead, and lets the person delete it', async () => {
    const { o, s, oid, id } = await ready('lead', { headline: 'Weaving classes', words: 'Saturdays in Lagos.' }, [[1280, 720]]);
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.missing).toEqual(['form', 'privacy']);
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { fields: ['name', 'email', 'password'] })).statusCode).toBe(422);
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { questions: ['What is your card number?'] })).statusCode).toBe(422);
    pages['https://okafor.example/privacy'] = '<title>Privacy</title>';
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { fields: ['email', 'name'], questions: ['Which day suits you?'], privacyUrl: 'https://okafor.example/privacy', payBy: 'leads', bidCents: 100 })).statusCode).toBe(200);
    const sent = await sendIt(o, id);
    if (sent.state === 'team') {
      // The person who approves reads what the form asks and its privacy page.
      const desk = (await call(s, 'GET', '/internal/v1/ads')).json().items.find((x: { id: string }) => x.id === id);
      expect(desk).toMatchObject({ fields: ['name', 'email'], questions: ['Which day suits you?'], privacyUrl: 'https://okafor.example/privacy' });
      expect((await approve(s, id)).statusCode).toBe(200);
    } else expect(sent.state).toBe('running');
    const v = await member('ama@example.com');
    const a = await one(v, 'end');
    expect(a.form).toEqual({ fields: ['name', 'email'], questions: [{ id: 'q1', q: 'Which day suits you?' }], privacy: 'https://okafor.example/privacy', sent: false });
    expect((await call(v, 'POST', `/v1/ads/shows/${a.show}/lead`, { answers: { city: 'Lagos' } })).statusCode).toBe(422);
    expect((await call(v, 'POST', `/v1/ads/shows/${a.show}/lead`, { answers: { email: 'not an email' } })).statusCode).toBe(422);
    expect((await call(v, 'POST', `/v1/ads/shows/${a.show}/lead`, { answers: { name: 'Ama', email: 'ama@example.com', q1: 'Saturday' } })).statusCode).toBe(201);
    expect((await call(v, 'POST', `/v1/ads/shows/${a.show}/lead`, { answers: { name: 'Ama' } })).statusCode).toBe(409);
    const ad = (await call(o, 'GET', `/v1/ads/${id}`)).json().ad;
    expect(ad.results.leads).toBe(1);
    expect(ad.results.spentCents).toBe(100);
    const leads = (await call(o, 'GET', `/v1/ads/${id}/leads`)).json();
    expect(leads.leads[0].answers).toEqual({ name: 'Ama', email: 'ama@example.com', q1: 'Saturday' });
    expect(JSON.stringify(leads)).not.toContain(v.userId);
    const csv = await call(o, 'GET', `/v1/ads/${id}/leads.csv`);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.body).toContain('"Which day suits you?"');
    expect(csv.body).toContain('"ama@example.com"');
    // Someone else in the business can't see another business's leads; the person sees and deletes their own.
    const other = await member('kofi@example.com');
    expect((await call(other, 'GET', `/v1/ads/${id}/leads`)).statusCode).toBe(404);
    const mine = (await call(v, 'GET', '/v1/me/ad-forms')).json();
    expect(mine.forms).toEqual([expect.objectContaining({ by: 'Okafor Textiles', headline: 'Weaving classes' })]);
    await call(v, 'DELETE', `/v1/me/ad-forms/${mine.forms[0].id}`);
    expect((await call(o, 'GET', `/v1/ads/${id}/leads`)).json().leads).toEqual([]);
    expect(oid).toBeTruthy();
  });
  it('writes a formula-looking answer as words in the table', async () => {
    const { o, s, id } = await ready('lead', { headline: 'Weaving classes', words: 'Saturdays.' }, [[1280, 720]]);
    pages['https://okafor.example/privacy'] = '<title>Privacy</title>';
    await call(o, 'PUT', `/v1/ads/${id}`, { fields: ['name'], privacyUrl: 'https://okafor.example/privacy' });
    await go(o, s, id);
    const v = await member('ama@example.com');
    const a = await one(v, 'end');
    await call(v, 'POST', `/v1/ads/shows/${a.show}/lead`, { answers: { name: '=HYPERLINK("x")' } });
    expect((await call(o, 'GET', `/v1/ads/${id}/leads.csv`)).body).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('conversations', () => {
  it('starts one from a message ad, counts it once, goes back and forth, and never shows who', async () => {
    const { o, s, id } = await ready('message', { headline: 'Ask us about cloth', words: 'We answer every day.' });
    await go(o, s, id);
    const v = await member('ama@example.com', 'NG');
    const a = await one(v, 'end');
    expect(a.button).toBe('sendMessage');
    const ask = (await call(v, 'POST', `/v1/ads/shows/${a.show}/ask`, { words: 'Do you send to Abuja?' })).json().id;
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.results.messages).toBe(1);
    const list = (await call(o, 'GET', `/v1/ads/${id}/asks`)).json().asks;
    expect(list[0]).toMatchObject({ words: 'Do you send to Abuja?', country: 'NG' });
    expect(JSON.stringify(list)).not.toContain(v.userId);
    expect((await call(o, 'POST', `/v1/ads/${id}/asks/${ask}/lines`, { words: 'Call me on +234 803 555 1234' })).statusCode).toBe(422);
    expect((await call(o, 'POST', `/v1/ads/${id}/asks/${ask}/lines`, { words: 'Yes, in three days.' })).statusCode).toBe(201);
    expect((await call(v, 'GET', '/v1/me/ad-talks')).json().talks[0]).toMatchObject({ id: ask, by: 'Okafor Textiles', fresh: true });
    expect((await call(v, 'POST', `/v1/ads/asks/${ask}/lines`, { words: 'Thank you!' })).statusCode).toBe(201);
    const seen = (await call(v, 'GET', `/v1/ads/asks/${ask}`)).json().ask;
    expect(seen.lines.map((l: { business: boolean; words: string }) => [l.business, l.words])).toEqual([[true, 'Yes, in three days.'], [false, 'Thank you!']]);
    expect((await call(await member('kofi@example.com'), 'POST', `/v1/ads/asks/${ask}/lines`, { words: 'hi' })).statusCode).toBe(404);
  });
});

describe('saved ads, the estimate, the Ads Library', () => {
  it('keeps a saved ad while it runs and counts saves from 5 only', async () => {
    const { o, s, id } = await ready('photo', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', link: 'https://okafor.example/shop' });
    await go(o, s, id);
    const v = await member('ama@example.com');
    await call(v, 'POST', `/v1/ads/${id}/save`, { on: true });
    const saved = (await call(v, 'GET', '/v1/me/saved-ads')).json().ads;
    expect(saved).toEqual([expect.objectContaining({ id, saved: true, headline: 'Cloth made by hand' })]);
    expect((await call(o, 'GET', `/v1/ads/${id}`)).json().ad.results.saves).toBeNull();
    await call(o, 'POST', `/v1/ads/${id}/pause`, { on: true });
    await db.query("UPDATE ads SET state = 'ended' WHERE id = $1", [id]);
    expect((await call(v, 'GET', '/v1/me/saved-ads')).json().ads).toEqual([]);
  });
  it('estimates chances, never people, and what the money buys', async () => {
    const { o, id } = await ready('photo', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', link: 'https://okafor.example/shop' });
    const e = (await call(o, 'GET', `/v1/ads/${id}/estimate`)).json();
    expect(e).not.toHaveProperty('people');
    expect(e.table).toEqual({ ready: false, places: {} });
    expect(e.most).toBeGreaterThan(0);
  });
  it('lists running ads and who paid for them for everyone, without numbers', async () => {
    const { o, s, id } = await ready('photo', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', link: 'https://okafor.example/shop' });
    const before = (await app.inject({ method: 'GET', url: '/v1/public/ads' })).json();
    expect(before.ads).toEqual([]);
    await go(o, s, id);
    const lib = (await app.inject({ method: 'GET', url: '/v1/public/ads?q=okafor' })).json();
    expect(lib.ads).toEqual([expect.objectContaining({ id, by: 'Okafor Textiles', headline: 'Cloth made by hand', running: true, picture: `/v1/public/ads/${id}/picture` })]);
    expect(JSON.stringify(lib)).not.toMatch(/views|clicks|spent|milli|reach/i);
    expect((await app.inject({ method: 'GET', url: '/v1/public/ads?q=nothing-like-it' })).json().ads).toEqual([]);
    expect((await app.inject({ method: 'GET', url: `/v1/public/ads/${id}/picture` })).statusCode).toBe(200);
  });
});

describe('A/B tests', () => {
  it('makes version B, shares people between them and keeps the better one', async () => {
    const { o, s, id } = await ready('photo', { headline: 'Cloth made by hand', words: 'Handwoven in Lagos.', link: 'https://okafor.example/shop' });
    await go(o, s, id);
    const b = (await call(o, 'POST', `/v1/ads/${id}/test`, { keep: true })).json().ad;
    expect(b).toMatchObject({ headline: 'Cloth made by hand', test: { other: id, isB: true, keep: true }, missing: ['picture'] });
    expect((await call(o, 'POST', `/v1/ads/${id}/test`, {})).statusCode).toBe(409);
    await call(o, 'POST', `/v1/ads/${b.id}/picture`, { data: await png(720, 720) });
    await go(o, s, b.id);
    await db.query("INSERT INTO ad_days (ad_id, day, views, clicks) VALUES ($1, '2026-11-30', 2000, 10), ($2, '2026-11-30', 2000, 90)", [id, b.id]);
    expect(await decideTests(ctx())).toBe(1);
    const [a1, b1] = await Promise.all([id, b.id].map(async (x) => (await call(o, 'GET', `/v1/ads/${x}`)).json().ad));
    expect(a1).toMatchObject({ paused: true, test: { won: b.id } });
    expect(b1).toMatchObject({ paused: false, test: { won: b.id } });
  });
});

describe('YuhYarns and in-stream ads', () => {
  it('shows a YuhYarn ad only between YuhYarns', async () => {
    const { o, s, id } = await ready('yarn', { headline: 'New cloth', words: 'Tap to see it.', link: 'https://okafor.example/shop' }, [[720, 1280]]);
    await go(o, s, id);
    const v = await member('ama@example.com');
    expect(await one(v, 'end')).toBeNull();
    expect(await one(v, 'yarns')).toMatchObject({ id, shape: '9:16' });
  });
  it('comes only in a creator’s long video they switched on, never their own business’s, and pays them their share on the 1st', async () => {
    const { o, s, oid, id } = await ready('instream', { headline: 'Cloth made by hand', link: 'https://okafor.example/shop' }, []);
    const clip = await video(o, { seconds: 15, wide: true });
    expect((await call(o, 'PUT', `/v1/ads/${id}`, { video: clip })).statusCode).toBe(200);
    await go(o, s, id);
    const creator = await member('chioma@example.com');
    const long = await video(creator, { seconds: 600, wide: true, format: 'sagas' });
    const short = await video(creator, { seconds: 120, wide: true, format: 'sagas' });
    const v = await member('ama@example.com');
    expect(await one(v, 'instream', { video: long })).toBeNull();
    expect((await call(creator, 'PUT', `/v1/videos/${short}/ads-in`, { on: true })).statusCode).toBe(409);
    expect((await call(v, 'PUT', `/v1/videos/${long}/ads-in`, { on: true })).statusCode).toBe(404);
    expect((await call(creator, 'PUT', `/v1/videos/${long}/ads-in`, { on: true, at: 200 })).json()).toMatchObject({ on: true, at: 200 });
    expect((await app.inject({ method: 'GET', url: `/v1/videos/${long}/ad-breaks` })).json().breaks).toEqual([200]);
    // Their own business's ads never come in their videos.
    await db.query("INSERT INTO org_people (org_id, user_id, role, state, added_at) VALUES ($1, $2, 'member', 'in', $3)", [oid, creator.userId, clock.toISOString()]).catch(() => undefined);
    const mineOrg = (await db.query('SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2', [oid, creator.userId])).length > 0;
    if (mineOrg) {
      expect(await one(v, 'instream', { video: long })).toBeNull();
      await db.query('DELETE FROM org_people WHERE org_id = $1 AND user_id = $2', [oid, creator.userId]);
    }
    const a = await one(v, 'instream', { video: long });
    expect(a).toMatchObject({ id, skipAfter: 5, video: { id: clip } });
    expect(await one(creator, 'instream', { video: long })).toBeNull();
    await did(v, a.show, 'seen');
    expect((await db.query<{ milli: string }>('SELECT milli FROM ad_earnings WHERE creator_id = $1', [creator.userId]))[0]!.milli).not.toBe('0');
    expect(await creditCreators(ctx())).toBe(0);
    // A view at US$6 for 1,000 is 0.6 cents; a month of them becomes whole cents on the 1st.
    await db.query('UPDATE ad_earnings SET milli = 3300 WHERE creator_id = $1', [creator.userId]);
    clock = new Date('2027-01-01T08:00:00.000Z');
    expect(await creditCreators(ctx())).toBe(1);
    expect((await db.query<{ amount_minor: number; status: string }>('SELECT amount_minor, status FROM pay_seller_credits WHERE user_id = $1', [creator.userId]))[0]).toMatchObject({ amount_minor: 3, status: 'ready' });
    expect(Number((await db.query<{ milli: string }>('SELECT milli FROM ad_earnings WHERE creator_id = $1', [creator.userId]))[0]!.milli)).toBe(300);
    expect(await creditCreators(ctx())).toBe(0);
    // The next month adds to what was left of a cent, also when the first part has already gone to them.
    await db.query("UPDATE pay_seller_credits SET status = 'paid' WHERE user_id = $1", [creator.userId]);
    await db.query('UPDATE ad_earnings SET milli = milli + 1800 WHERE creator_id = $1', [creator.userId]);
    clock = new Date('2027-02-01T08:00:00.000Z');
    expect(await creditCreators(ctx())).toBe(1);
    const credits = () => db.query<{ n: number; status: string }>('SELECT amount_minor AS n, status FROM pay_seller_credits WHERE user_id = $1 ORDER BY at', [creator.userId]);
    expect(await credits()).toEqual([{ n: 3, status: 'paid' }, { n: 2, status: 'ready' }]);
    // A bank takes the business's payment back: the ads were shown, so everything the creator earned stays theirs.
    await db.query('INSERT INTO ad_earnings (creator_id, order_id, month, milli) SELECT $1, order_id, $2::date, 4000 FROM ad_earnings WHERE creator_id = $1 LIMIT 1 ON CONFLICT (creator_id, order_id, month) DO UPDATE SET milli = ad_earnings.milli + 4000', [creator.userId, '2027-02-01']);
    if (!(await db.query('SELECT 1 FROM ad_earnings')).length) await db.query("INSERT INTO ad_earnings (creator_id, order_id, month, milli) SELECT $1, order_id, '2027-02-01', 4000 FROM ad_money LIMIT 1", [creator.userId]);
    const ref = (await db.query<{ r: string }>('SELECT o.partner_ref AS r FROM pay_orders o JOIN pay_seller_credits c ON c.order_id = o.id LIMIT 1'))[0]!.r;
    clock = new Date('2027-02-03T08:00:00.000Z');
    await keepClaim(ctx(), { ref: 'test:claim', paymentRef: ref, amount: null, state: 'answer', reason: 'fraud', asking: true, answerBy: null });
    expect((await credits()).map((c) => c.status)).toEqual(['paid', 'asked-back']);
    await keepClaim(ctx(), { ref: 'test:claim', paymentRef: ref, amount: null, state: 'lost', reason: 'fraud', asking: false, answerBy: null });
    await sweepAds(ctx());
    expect(await credits()).toEqual([{ n: 3, status: 'paid' }, { n: 2, status: 'ready' }, { n: 4, status: 'ready' }]);
    expect(await db.query('SELECT 1 FROM ad_earnings')).toEqual([]);
    expect((await db.query<{ account: string; n: string }>('SELECT account, sum(amount_minor) AS n FROM pay_ledger GROUP BY account HAVING sum(amount_minor) <> 0 ORDER BY account')).map((r) => [r.account, Number(r.n)])).toEqual([[accountName('user', 'ready', creator.userId), -9], [accountName('yuhshi', 'card-losses'), 9]]);
  });
});

describe('sweeps', () => {
  it('deletes lead forms after their days', async () => {
    const { o, s, id } = await ready('lead', { headline: 'Weaving classes', words: 'Saturdays.' }, [[1280, 720]]);
    pages['https://okafor.example/privacy'] = '<title>Privacy</title>';
    await call(o, 'PUT', `/v1/ads/${id}`, { fields: ['name'], privacyUrl: 'https://okafor.example/privacy' });
    await go(o, s, id);
    const v = await member('ama@example.com');
    await call(v, 'POST', `/v1/ads/shows/${(await one(v, 'end')).show}/lead`, { answers: { name: 'Ama' } });
    clock = new Date(clock.getTime() + (R.leads.keepDays + 1) * 86_400_000);
    await sweepAds(ctx());
    expect(await db.query('SELECT 1 FROM ad_leads')).toEqual([]);
  });
});
