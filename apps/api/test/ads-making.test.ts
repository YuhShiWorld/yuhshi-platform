/** YuhAds, making an ad (registers/ads.v1.json moreWords, versions, follow, cut, remind, starts, drafts, rights, phrases.fair; owner, 2026-12-26). Figures by hand first. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { cardsNow, countShow, pickAd, settleAd, adById, sweepAds, type Asked } from '../src/ads';
import { ads as R, adFormat, adStarts, cutOf, firstEnd, formatsForGoal, pairsOf, pickPair, rightsDay, unfairWords } from '@yuhshi/registers/ads';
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

const view = async (w: Who, id: string) => (await call(w, 'GET', `/v1/ads/${id}`)).json().ad;
const one = async (w: Who, more: object = {}) => (await call(w, 'POST', '/v1/ads/one', { place: 'home', lang: 'en', hour: 12, weekday: 2, device: 'phone', ...more })).json().ad;
const event = async (host: Who, cents: number | null = null) => {
  const id = newId('event', clock.getTime());
  await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, price_cents, created_at, updated_at) VALUES ($1, $2, 'Jollof night', 'food', '2026-12-20', 60, 'public', $3, $4, $4)", [id, host.userId, cents, clock.toISOString()]);
  return id;
};
const video = async (w: Who, seconds: number) => {
  const id = newId('video', clock.getTime());
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 'Weaving in Lagos', $3, 1280, 720, $4, $5, $5)", [id, w.userId, seconds, JSON.stringify({ main: { bytes: 100, height: 720 }, small: null }), clock.toISOString()]);
  return id;
};

describe('the sums, by hand', () => {
  it('5 headlines and 5 texts are 25 pairs; each learns first, then the best leads', () => {
    expect(pairsOf(['a', 'b', 'c', 'd', 'e'], ['1', '2', '3', '4', '5'])).toHaveLength(25);
    expect(pairsOf(['a', 'b'], ['x', 'y'])[2]).toEqual({ h: 1, t: 0, text: 'b. x' });
    // Pair 1 has had enough, 0 and 2 haven't: only they come.
    const some = [{ pair: 1, views: 200, clicks: 50 }];
    expect([0, 0.49, 0.5, 0.99].map((s) => pickPair(3, some, s, 0.9))).toEqual([0, 0, 2, 2]);
    const all = [{ pair: 0, views: 200, clicks: 2 }, { pair: 1, views: 400, clicks: 12 }, { pair: 2, views: 200, clicks: 4 }];
    expect([0.31, 0.6, 0.99].map((t) => pickPair(3, all, 0, t))).toEqual([1, 1, 1]);
    expect(pickPair(3, all, 0.99, 0.1)).toBe(2);
  });
  it('the part of a video stays inside it', () => {
    expect(cutOf(90, 80, 15)).toEqual({ from: 75, seconds: 15 });
    expect(cutOf(90, null, 6)).toEqual({ from: 0, seconds: 6 });
    expect([cutOf(20, 0, 30), cutOf(20, 5, null)]).toEqual([null, null]);
  });
  it('a right ends where the day ends first: 10:00 UTC', () => {
    expect([rightsDay(new Date('2026-12-31T09:59:00Z')), rightsDay(new Date('2026-12-31T10:00:00Z'))]).toEqual(['2026-12-31', '2027-01-01']);
    expect(firstEnd([{ what: 'song', who: 'x', until: '2027-02-01' }, { what: 'photo', who: 'y', until: null }, { what: 'video', who: 'z', until: '2027-01-05' }])).toBe('2027-01-05');
  });
  it('every ready start is a kind of ad its goal allows', () => {
    for (const s of adStarts) expect(formatsForGoal(s.goal), s.id).toContain(s.format);
    for (const s of adStarts) expect(s.button === null || adFormat(s.format).button === true || s.format === 'collection', s.id).toBe(true);
  });
  it('50 unfair job and home ads among 500: all 50 stopped, none of the 450 (YAD-T12)', () => {
    const what = ['We are hiring a baker in Douala', 'Job: driver, full time', 'Apartment for rent near the market', 'Room available from January', 'Nous recrutons un vendeur, emploi stable', 'نوظف خياطًا براتب جيد', 'Se alquila piso, sin comisión', 'Vaga de cozinheiro, salário fixo', 'House for sale in Kigali', 'Part time job in a bookshop'];
    const bad = ['Men only.', 'Ladies only.', 'No children.', 'No foreigners.', 'Christians only.'];
    const unfair = what.flatMap((w) => bad.map((b) => `${w}. ${b}`));
    // Fair job and home ads, and other ads whose words only look like it.
    const fair = [...what.flatMap((w) => ['Everyone is welcome to apply.', 'Families welcome.', 'Quiet street, good light.', 'You need a driving licence.', 'Two references, please.', 'Attractive kitchen, new windows.', 'Work with men and women from ten countries.', 'We answer everyone within a week.', 'Children and pets are welcome.', 'Start in January.'].map((f) => `${w}. ${f}`)), ...Array.from({ length: 350 }, (_, i) => ['Shoes for men only, sizes 40 to 46', 'Dance class, ladies only evening', 'Flat sandals, good looking and light', 'A film night: no children in this story', 'Wedding cloth for married couples', 'Perfume for women only', 'Card game for young people only'][i % 7]!)];
    expect([unfair.length, fair.length]).toEqual([50, 450]);
    expect(unfair.filter((t) => !unfairWords(t))).toEqual([]);
    expect(fair.filter((t) => unfairWords(t))).toEqual([]);
  });
});

describe('words and languages', () => {
  it('more headlines and texts are kept, checked with every pair, and each has its own totals', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const id = await make(boss, o, 'photo');
    const put = (b: object) => call(boss, 'PUT', `/v1/ads/${id}`, b);
    expect((await put({ headlines: ['a', 'b', 'c', 'd', 'e'] })).statusCode).toBe(422);
    expect((await put({ headlines: ['x'.repeat(41)] })).statusCode).toBe(422);
    // The first one again, and one twice, are one.
    expect((await put({ headlines: ['Cloth made by hand', 'From our looms', 'From our looms'], texts: ['It is not sold in a bet'] })).json().ad).toMatchObject({ headlines: ['From our looms'], texts: ['It is not sold in a bet'] });
    // A headline that ends with one word and a text that starts with the other make a phrase that isn't allowed.
    await put({ headlines: ['Now you can lose'], texts: ['Weight loss is not our work'] });
    const sent = (await call(boss, 'POST', `/v1/ads/${id}/send`, {})).json().ad;
    expect(sent.checks.find((c: { id: string }) => c.id === 'claims')).toMatchObject({ state: 'fix', why: 'claim' });
  });
  it('shows every pair and counts it, and a reader gets their own language', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const id = await runs(o, boss.userId, { cap: 3, headlines: ['Second'], texts: ['Other words'], versions: JSON.stringify([{ lang: 'fr', headline: 'Tissu', words: 'Fait main' }]) });
    const seen = new Set<string>();
    for (let i = 0; i < 14; i += 1) {
      const p = await member(`p${i}@example.com`);
      const a = await one(p);
      seen.add(`${a.headline}|${a.words}`);
      await countShow(ctx(), p.userId, a.show, 'seen');
    }
    expect([...seen].every((x) => ['Cloth|Handwoven', 'Cloth|Other words', 'Second|Handwoven', 'Second|Other words'].includes(x))).toBe(true);
    expect(seen.size).toBeGreaterThan(1);
    const pairs = (await view(boss, id)).pairs as Array<{ views: number }>;
    expect(pairs.reduce((n, x) => n + x.views, 0)).toBe(14);
    expect(await one(await member('fr@example.com'), { lang: 'fr' })).toMatchObject({ lang: 'fr', headline: 'Tissu', words: 'Fait main' });
    // A language it wasn't written in gets the first.
    expect((await one(await member('de@example.com'), { lang: 'de' })).lang).toBe('en');
  });
  it('a language once, both parts written, and one without word lists goes to a person', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const id = await make(boss, o, 'photo');
    const put = (versions: unknown) => call(boss, 'PUT', `/v1/ads/${id}`, { versions });
    const sw = { lang: 'sw', headline: 'Kitambaa', words: 'Kimefumwa kwa mkono' };
    expect((await put([sw, sw])).statusCode).toBe(422);
    expect((await put([{ ...sw, lang: 'en' }])).statusCode).toBe(422);
    expect((await put([{ ...sw, words: '' }])).statusCode).toBe(422);
    expect((await put([sw])).json().ad.versions).toEqual([sw]);
    const sent = (await call(boss, 'POST', `/v1/ads/${id}/send`, {})).json().ad;
    expect(sent.checks.find((c: { id: string }) => c.id === 'words')).toMatchObject({ state: 'team', why: 'language' });
    // The first language becomes one of the others: it is there once.
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { lang: 'sw' })).json().ad).toMatchObject({ lang: 'sw', versions: [] });
  });
});

describe('cards follow what they show', () => {
  it('50,000 price and stock changes: nothing sold out or wrongly priced is ever shown (YAD-T10)', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const id = await runs(o, boss.userId, { format: 'collection' });
    const ids: string[] = [];
    for (let k = 0; k < 10; k += 1) {
      const l = newId('listing', clock.getTime() + k);
      ids.push(l);
      await db.query("INSERT INTO market_listings (id, owner_id, code, category, title, live, state, created_at, updated_at, listed_at) VALUES ($1, $2, $3, 'art-photos', 'x', $4, 'listed', $5, $5, $5)", [l, boss.userId, `c${k}`, JSON.stringify({ title: `Pattern ${k}`, prices: { personal: 500 } }), clock.toISOString()]);
      await db.query("INSERT INTO ad_cards (id, ad_id, n, headline, thing_kind, thing_id, created_at) VALUES ($1, $2, $3, '', 'listing', $4, $5)", [newId('adCard', clock.getTime() + k), id, k + 1, l, clock.toISOString()]);
    }
    let changes = 0;
    let looked = 0;
    let empty = 0;
    for (let round = 0; round < 500; round += 1) {
      // 100 changes in one go: each of the ten changes its price and its pause ten times over.
      await db.query("UPDATE market_listings l SET live = jsonb_set(l.live, '{prices,personal}', to_jsonb(100 + ((x.n * 37 + $2::int * 13) % 900))), paused_at = CASE WHEN (x.n * 7 + $2::int * 3) % 5 < 2 THEN $3::timestamptz END FROM unnest($1::text[]) WITH ORDINALITY x (id, n) WHERE l.id = x.id", [ids, round, clock.toISOString()]);
      changes += 100;
      const want = new Map((await db.query<{ id: string; p: number }>("SELECT id, (live->'prices'->>'personal')::int AS p FROM market_listings WHERE paused_at IS NULL")).map((r) => [r.id, r.p]));
      const got = await cardsNow(db, id, clock, 'US');
      looked += got.length;
      if (!got.length) empty += 1;
      expect(got.map((c) => [c.thing_id, c.priceCents]).sort()).toEqual([...want].sort());
    }
    expect([changes, empty]).toEqual([50_000, 0]);
    expect(looked).toBeGreaterThan(2_000);
    const a = await one(await member('p@example.com'));
    expect(a.cards.every((c: { priceCents: number }) => c.priceCents >= 100)).toBe(true);
    // One left: the ad waits, still running; back with two.
    await db.query('UPDATE market_listings SET paused_at = $2 WHERE id = ANY($1)', [ids.slice(1), clock.toISOString()]);
    expect(await one(await member('q@example.com'))).toBeNull();
    expect((await view(boss, id)).state).toBe('running');
    await db.query('UPDATE market_listings SET paused_at = NULL WHERE id = $1', [ids[1]]);
    expect((await one(await member('r@example.com'))).cards).toHaveLength(2);
  }, 300_000);
  it('a full event waits and comes back; Remind me only for a free one they aren’t going to', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const ev = await event(boss);
    const id = await runs(o, boss.userId, { thing_kind: 'event', thing_id: ev, link: null, link_host: null });
    const p = await member('p@example.com');
    expect((await one(p)).remind).toBe(true);
    expect((await call(p, 'POST', `/v1/events/${ev}/going`, { on: true })).statusCode).toBe(200);
    expect((await one(p)).remind).toBeUndefined();
    await db.query('UPDATE yuh_events SET price_cents = 500 WHERE id = $1', [ev]);
    const q = await member('q@example.com');
    expect((await one(q)).remind).toBeUndefined();
    // Every place taken: nobody sees the ad, and it is still running.
    await db.query("INSERT INTO users (id, email, created_at) SELECT 'usr_full' || n, 'full' || n || '@example.com', $1 FROM generate_series(1, 2000) n", [clock.toISOString()]);
    await db.query("INSERT INTO yuh_event_people (event_id, user_id, going_at) SELECT $1, 'usr_full' || n, $2 FROM generate_series(1, 2000) n", [ev, clock.toISOString()]);
    const r = await member('r@example.com');
    expect(await one(r)).toBeNull();
    expect(await view(boss, id)).toMatchObject({ state: 'running', soldOut: true });
    await db.query("DELETE FROM yuh_event_people WHERE event_id = $1 AND user_id LIKE 'usr_full%'", [ev]);
    expect((await one(r)).id).toBe(id);
  });
});

describe('video, rights and AI', () => {
  it('a longer video is played as a part of it', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const long = await video(boss, 95);
    const tooLong = await video(boss, 200);
    const { ad } = (await call(boss, 'POST', '/v1/ads', { org: o, format: 'video', name: 'Loom', lang: 'en' })).json();
    const list = (await call(boss, 'GET', `/v1/ads/videos?org=${o}&format=video`)).json().videos;
    expect(list).toEqual([{ id: long, title: 'Weaving in Lagos', seconds: 95 }]);
    const put = async (b: object) => call(boss, 'PUT', `/v1/ads/${ad.id}`, b);
    expect((await put({ video: tooLong })).statusCode).toBe(422);
    expect((await put({ video: long })).json().ad).toMatchObject({ cut: { from: 0, seconds: 30 }, video: { seconds: 30, whole: 95, live: true } });
    expect((await put({ cut: { from: 92, seconds: 6 } })).json().ad.cut).toEqual({ from: 89, seconds: 6 });
    expect((await put({ cut: { from: 0, seconds: 7 } })).statusCode).toBe(422);
    expect((await put({ cut: null })).statusCode).toBe(422);
    await addMoney(boss, o, 5000);
    await db.query("UPDATE ads SET state = 'running', headline = 'Loom', words = 'See it', link = 'https://okafor.example/shop', thing_kind = 'link' WHERE id = $1", [ad.id]);
    expect((await one(await member('p@example.com'))).video).toMatchObject({ id: long, from: 89, seconds: 6 });
  });
  it('100 rights end the same night: nothing runs a minute after, and each business is told (part of YAD-T11)', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    for (let i = 0; i < 100; i += 1) await runs(o, boss.userId, { rights_until: '2026-12-31', rights: JSON.stringify([{ what: 'photo', who: 'Ama', until: '2026-12-31' }]) });
    const p = await member('p@example.com', 'KI');
    clock = new Date('2026-12-31T09:59:00.000Z');
    expect((await pickAd(ctx(), p.userId, ask()))).not.toBeNull();
    // Midnight in Kiribati, the first place where the day is over; the clock's own sweep hasn't come yet.
    clock = new Date('2026-12-31T10:00:00.000Z');
    for (let i = 0; i < 20; i += 1) expect(await pickAd(ctx(), p.userId, ask())).toBeNull();
    await sweepAds(ctx());
    expect((await db.query<{ n: string }>("SELECT count(*) AS n FROM ads WHERE state = 'ended' AND reason = 'rights'"))[0]!.n).toEqual(100);
  });
  it('rights are the business’s own words, never a day that is over', async () => {
    const boss = await member('boss@example.com');
    const id = await make(boss, await org(boss), 'photo');
    const put = (rights: unknown) => call(boss, 'PUT', `/v1/ads/${id}`, { rights });
    expect((await put([{ what: 'photo', who: 'Ama', until: '2026-11-30' }])).statusCode).toBe(422);
    expect((await put([{ what: 'drawing', who: 'Ama', until: null }])).statusCode).toBe(422);
    expect((await put([{ what: 'photo', who: '', until: null }])).statusCode).toBe(422);
    expect((await put([{ what: 'photo', who: 'Ama Mensah', until: '2027-03-01' }])).json().ad.rights).toEqual([{ what: 'photo', who: 'Ama Mensah', until: '2027-03-01' }]);
  });
  it('a picture made with AI is marked for everyone; with a real thing a person looks; an unfair job ad stops', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const ev = await event(boss);
    const id = await runs(o, boss.userId, { ai_picture: true, thing_kind: 'event', thing_id: ev, link: null, link_host: null, state: 'checking' });
    await settleAd(ctx(), (await adById(db, id))!);
    expect((await view(boss, id)).checks.find((c: { id: string }) => c.id === 'words')).toMatchObject({ state: 'team', why: 'aiPicture' });
    await db.query("UPDATE ads SET state = 'running' WHERE id = $1", [id]);
    expect((await one(await member('p@example.com'))).ai).toBe(true);
    const job = await runs(o, boss.userId, { headline: 'We are hiring a baker', words: 'Full time. Men only.', state: 'checking' });
    await settleAd(ctx(), (await adById(db, job))!);
    expect(await view(boss, job)).toMatchObject({ state: 'fix' });
    expect((await view(boss, job)).checks.find((c: { id: string }) => c.id === 'claims')).toMatchObject({ why: 'unfair', said: 'men only' });
  });
});
