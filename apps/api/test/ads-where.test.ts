/** YuhAds, where and when (registers/ads.v1.json where, chances, choices; owner, 2026-12-26). Figures by hand first. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { pickAd, sweepAds, type Asked } from '../src/ads';
import { ads as R, chanceWord, chancesOf, privateSearch, readPasted, townFits, viewsWanted, widen, type ChanceTable } from '@yuhshi/registers/ads';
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
const sendIt = async (w: Who, id: string) => (await call(w, 'POST', `/v1/ads/${id}/send`, {})).json().ad;

/** A running ad put straight in the database, for many at once. */
async function runs(o: string, maker: string, more: Record<string, unknown> = {}): Promise<string> {
  const id = newId('ad', clock.getTime());
  const all: Record<string, unknown> = { id, org_id: o, maker_id: maker, name: 'x', format: 'photo', thing_kind: 'link', link: 'https://okafor.example/shop', link_host: 'okafor.example', headline: 'Cloth', words: 'Handwoven', lang: 'en', subject: 'clothes', pay_by: 'views', bid_cents: 600, daily_cents: 500, starts_on: '2026-12-01', state: 'running', key: 'k'.repeat(48), created_at: clock.toISOString(), updated_at: clock.toISOString(), ...more };
  const k = Object.keys(all);
  await db.query(`INSERT INTO ads (${k.join(', ')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(all));
  return id;
}
const ask = (more: Partial<Asked> = {}): Asked => ({ place: 'home', country: null, topic: null, query: null, lang: 'en', hour: 12, weekday: 2, device: 'phone', near: null, ...more });
/** Which ads this person can be given now, by asking until no new one comes. */
const gets = async (who: Who, a: Partial<Asked> = {}) => (await pickAd(ctx(), who.userId, ask(a)))?.ad.id ?? null;

describe('where an ad shows', () => {
  it('60 countries chosen and 12 of them left out, 1,000 ads: nothing shows in the 12 (YAD-T7)', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const all = ['NG', 'GH', 'KE', 'UG', 'TZ', 'RW', 'ZA', 'CM', 'GA', 'SN', 'CI', 'BJ', 'TG', 'ML', 'BF', 'NE', 'TD', 'CF', 'CG', 'CD', 'AO', 'ZM', 'ZW', 'BW', 'NA', 'MZ', 'MW', 'MG', 'MU', 'ET', 'EG', 'MA', 'TN', 'DZ', 'FR', 'DE', 'ES', 'PT', 'IT', 'GB', 'IE', 'NL', 'BE', 'LU', 'CH', 'AT', 'SE', 'NO', 'DK', 'FI', 'PL', 'CZ', 'US', 'CA', 'MX', 'BR', 'AR', 'IN', 'PH', 'JP'];
    const out = all.slice(0, 12);
    expect([all.length, new Set(all).size, out.length]).toEqual([60, 60, 12]);
    await db.query(
      `INSERT INTO ads (id, org_id, maker_id, name, format, thing_kind, link, link_host, headline, words, lang, subject, countries, countries_out, pay_by, bid_cents, daily_cents, starts_on, state, key, created_at, updated_at)
       SELECT 'adv_' || lpad(n::text, 26, '0'), $1, $2, 'x', 'photo', 'link', 'https://okafor.example/shop', 'okafor.example', 'Cloth', 'Handwoven', 'en', 'clothes', $3::text[], $4::text[], 'views', 600, 500, '2026-12-01', 'running', repeat('k', 48), $5, $5 FROM generate_series(1, 1000) n`,
      [o, boss.userId, all, out, clock.toISOString()]);
    const p = await member('p@example.com', 'NG');
    const shown: string[] = [];
    for (const c of all) {
      await db.query('UPDATE users SET country = $2 WHERE id = $1', [p.userId, c]);
      if (await gets(p)) shown.push(c);
    }
    expect(shown).toEqual(all.slice(12));
    // Someone whose country isn't known: it can't be said they aren't in one of the 12.
    await db.query('UPDATE users SET country = NULL WHERE id = $1', [p.userId]);
    expect(await gets(p)).toBeNull();
  });
  it('a kind of device, a town by its name in the title, and topics kept away from however they are written', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const p = await member('p@example.com', 'CM');
    const phone = await runs(o, boss.userId, { devices: ['phone', 'tablet'] });
    expect(await gets(p, { device: 'phone' })).toBe(phone);
    expect(await gets(p, { device: 'computer' })).toBeNull();
    expect(await gets(p, { device: null })).toBeNull();
    await db.query("UPDATE ads SET state = 'ended'");
    const town = await runs(o, boss.userId, { towns: ['Douala', 'Côte d’Azur'] });
    expect(await gets(p, { near: 'Jazz night in Douala' })).toBe(town);
    expect(await gets(p, { near: 'Jazz night in Yaoundé' })).toBeNull();
    expect(await gets(p)).toBeNull();
    await db.query("UPDATE ads SET state = 'ended'");
    const away = await runs(o, boss.userId, { avoid: ['Music'] });
    expect(await gets(p, { place: 'kin', topic: 'music' })).toBeNull();
    expect(await gets(p, { place: 'kin', topic: 'food' })).toBe(away);
  });
  it('compares towns as whole words, in any script', () => {
    expect(townFits('A weekend in SÃO PAULO, for families', ['São Paulo'])).toBe(true);
    expect(townFits('Parisian cooking', ['Paris'])).toBe(false);
    expect(townFits('ليلة موسيقى في دوالا', ['دوالا'])).toBe(true);
    expect(townFits(null, ['Paris'])).toBe(false);
  });
  it('refuses what can’t be: every chosen country left out, too many towns, a private search word', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const { ad } = (await call(boss, 'POST', '/v1/ads', { org: o, format: 'search', name: 'S', lang: 'en' })).json();
    const put = async (b: object) => (await call(boss, 'PUT', `/v1/ads/${ad.id}`, b)).json();
    expect(await put({ countries: ['CM', 'GA'], countriesOut: ['GA', 'CM'] })).toMatchObject({ ok: false });
    expect((await put({ countries: ['CM', 'GA'], countriesOut: ['GA'] })).ad).toMatchObject({ countries: ['CM', 'GA'], countriesOut: ['GA'] });
    expect(await put({ towns: Array.from({ length: 21 }, (_, i) => `Town ${i}`) })).toMatchObject({ ok: false });
    expect((await put({ towns: ['Douala', ' douala ', 'Kribi'] })).ad.towns).toEqual(['douala', 'Kribi']);
    expect(await put({ searchWords: ['cloth', 'cancer cloth'] })).toMatchObject({ ok: false });
    expect((await put({ devices: ['computer', 'tablet', 'phone'] })).ad.devices).toEqual([]);
    expect(await put({ devices: ['tv'] })).toMatchObject({ ok: false });
  });
});

describe('words typed in Search', () => {
  it('show no ad when they are private, and 10,000 of them leave nothing behind (YAD-T9)', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const p = await member('p@example.com', 'CM');
    const ad = await runs(o, boss.userId, { format: 'search', search_words: ['zanzibarcloth', 'health'], daily_cents: 5000 });
    expect(await gets(p, { place: 'search', query: 'zanzibarcloth' })).toBe(ad);
    for (const q of ['health advice', 'nearest MOSQUE', 'élections 2027', 'سرطان']) {
      expect(privateSearch(q), q).toBeTruthy();
      expect(await gets(p, { place: 'search', query: q }), q).toBeNull();
    }
    for (const q of ['unionville cloth', 'essex shoes', 'party music']) expect(privateSearch(q), q).toBeNull();
    for (let i = 0; i < 10_000; i += 100) await Promise.all(Array.from({ length: 100 }, (_, k) => pickAd(ctx(), p.userId, ask({ place: 'search', query: `zanzibarcloth qq${i + k}` }))));
    // Not one table holds a word that was typed.
    const tables = await db.query<{ t: string }>("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'");
    for (const { t } of tables) {
      if (t === 'ads') continue;
      expect(Number((await db.query<{ n: string | number }>(`SELECT count(*) AS n FROM "${t}" x WHERE x::text ILIKE '%zanzibarcloth%' OR x::text ~ '\\mqq[0-9]+'`))[0]!.n), t).toBe(0);
    }
    // 10,000 and the first one counted as chances; the four private ones not at all.
    expect(Number((await db.query<{ n: string | number }>("SELECT sum(could) AS n FROM ad_area_days WHERE place = 'search'"))[0]!.n)).toBe(10_001);
  }, 300_000);
});

describe('chances to be seen', () => {
  // By hand: 40,000 chances a day at home. Cameroon 10,000, Gabon 4,000; phones 30,000; evenings (18 to 24) 20,000; English 20,000.
  const T: ChanceTable = { ready: true, places: { home: { all: 40_000, country: { CM: 10_000, GA: 4_000 }, device: { phone: 30_000 }, language: { en: 20_000 }, hour: { 9: 20_000, 18: 12_000, 20: 8_000 } }, end: { all: 0 } } };
  it('are worked out as by hand', () => {
    const n = (c: object) => chancesOf(T, 'photo', c).n;
    expect(n({})).toBe(40_000);
    expect(n({ countries: ['CM', 'GA'] })).toBe(14_000);
    expect(n({ countries: ['CM', 'GA'], countriesOut: ['GA'] })).toBe(10_000);
    expect(n({ countriesOut: ['CM'] })).toBe(30_000);
    // A quarter, of which three quarters are phones, of which half are evenings: 3,750, said as 3,000.
    expect(n({ countries: ['CM'], devices: ['phone'], hours: [18, 24] })).toBe(3_000);
    expect(n({ days: [0, 6] })).toBe(11_000);
    expect(n({ countries: ['JP'] })).toBe(0);
    expect(n({ places: ['kin'] })).toBe(0);
    expect(chancesOf(T, 'photo', { towns: ['Douala'] })).toEqual({ n: 40_000, before: ['towns'] });
    expect(chancesOf({ ready: false, places: {} }, 'photo', {}).n).toBeNull();
  });
  it('say too narrow, good or too wide for the amount, and what helps', () => {
    // US$10 a day at US$6 for 1,000 views buys 1,667 views; at US$0.40 a tap 25 taps, 2,500 views.
    expect(viewsWanted('views', 600, 1000)).toBe(1667);
    expect(viewsWanted('clicks', 40, 1000)).toBe(2500);
    expect([1_000, 3_000, 250_000, 251_000].map((x) => chanceWord(x, 2500))).toEqual(['narrow', 'good', 'good', 'wide']);
    expect(widen(T, 'photo', { countries: ['GA'], devices: ['phone'] })).toEqual({ key: 'countries', n: 30_000 });
    expect(widen(T, 'photo', {})).toBeNull();
  });
  it('wait for whole days, count one thing at a time and never who, and are the business’s alone', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const { ad } = (await call(boss, 'POST', '/v1/ads', { org: o, format: 'photo', name: 'P', lang: 'en' })).json();
    await call(boss, 'PUT', `/v1/ads/${ad.id}`, { payBy: 'views', bidCents: 600, dailyCents: 1000 });
    const est = async () => (await call(boss, 'GET', `/v1/ads/${ad.id}/estimate`)).json();
    expect(await est()).toMatchObject({ table: { ready: false, places: {} }, most: 1666 });
    const p = await member('p@example.com', 'CM');
    expect((await call(p, 'POST', '/v1/ads/one', { place: 'home', lang: 'fr', hour: 20, weekday: 2, device: 'phone', topic: null })).statusCode).toBe(200);
    expect(await db.query('SELECT place, kind, key, could::int AS could FROM ad_chance_days ORDER BY kind')).toEqual([['country', 'CM'], ['device', 'phone'], ['hour', '20'], ['language', 'fr']].map(([kind, key]) => ({ place: 'home', kind, key, could: 1 })));
    expect((await db.query<{ c: string }>("SELECT column_name AS c FROM information_schema.columns WHERE table_name = 'ad_chance_days' ORDER BY ordinal_position")).map((r) => r.c)).toEqual(['day', 'place', 'kind', 'key', 'slot', 'could']);
    await db.query('DELETE FROM ad_area_days');
    await db.query('DELETE FROM ad_chance_days');
    for (const d of [1, 2, 3]) {
      const day = new Date(clock.getTime() - d * 86_400_000).toISOString().slice(0, 10);
      await db.query("INSERT INTO ad_area_days (day, place, slot, could) VALUES ($1::date, 'home', 0, 41500)", [day]);
      await db.query("INSERT INTO ad_chance_days (day, place, kind, key, slot, could) VALUES ($1::date, 'home', 'country', 'CM', 0, 10400), ($1::date, 'home', 'country', 'NU', 0, 900)", [day]);
    }
    // 41,500 and 10,400 are said in whole thousands; Niue's 900 isn't said at all.
    expect((await est()).table).toEqual({ ready: true, places: { home: { all: 41_000, country: { CM: 10_000 } } } });
    expect((await call(p, 'GET', `/v1/ads/${ad.id}/estimate`)).statusCode).toBe(404);
    clock = new Date(clock.getTime() + 40 * 86_400_000);
    await sweepAds(ctx());
    expect(await db.query('SELECT 1 FROM ad_chance_days')).toEqual([]);
  });
});

describe('a pasted list', () => {
  it('finds names and codes, once each, and says what it doesn’t know', () => {
    const o = [{ value: 'CM', label: 'Kamerun', keywords: 'Cameroon' }, { value: 'GA', label: 'Gabun', keywords: 'Gabon' }, { value: 'CI', label: 'Elfenbeinküste', keywords: 'Côte d’Ivoire' }];
    expect(readPasted('Cameroon, ga;\nCote d’Ivoire\tKAMERUN، Atlantis\n\n', o)).toEqual({ found: ['CM', 'GA', 'CI'], not: ['Atlantis'] });
    expect(readPasted(' , ', o)).toEqual({ found: [], not: [] });
  });
});

describe('saved choices', () => {
  it('are used again, name the running ads a change touches, and leave an ad changed by hand alone', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const ad = async (name: string) => (await call(boss, 'POST', '/v1/ads', { org: o, format: 'photo', name, lang: 'en' })).json().ad.id as string;
    const [a, b, c] = [await ad('One'), await ad('Two'), await ad('Three')];
    const put = async (id: string, body: object) => (await call(boss, 'PUT', `/v1/ads/${id}`, body)).json().ad;
    await put(a, { countries: ['CM', 'GA'], hours: [18, 24] });
    const saved = (await call(boss, 'POST', '/v1/ads/choices', { from: a, name: 'Central Africa, evenings' })).json().ad;
    expect(saved.choice).toMatchObject({ name: 'Central Africa, evenings', changed: false });
    const id = saved.choice.id as string;
    for (const x of [b, c]) expect((await call(boss, 'POST', `/v1/ads/${x}/choice`, { choice: id })).json().ad).toMatchObject({ countries: ['CM', 'GA'], hours: [18, 24], choice: { changed: false } });
    await db.query("UPDATE ads SET state = 'running' WHERE id = ANY($1)", [[b, c]]);
    // Three is changed by hand: it keeps its own from then on.
    expect((await put(c, { hours: [6, 12] })).choice).toMatchObject({ changed: true });
    expect((await put(a, { countries: ['CM', 'GA', 'TD'] })).choice.changed).toBe(true);
    expect((await call(boss, 'PUT', `/v1/ads/choices/${id}`, { from: a })).json()).toEqual({ ok: true, touches: [{ id: b, name: 'Two' }] });
    const get = async (x: string) => (await call(boss, 'GET', `/v1/ads/${x}`)).json().ad;
    expect((await get(b)).countries).toEqual(['CM', 'GA']);
    expect((await call(boss, 'PUT', `/v1/ads/choices/${id}`, { from: a, sure: true })).json().ad.choice.changed).toBe(false);
    // Two follows and went through its checks again; Three is as it was.
    expect(await get(b)).toMatchObject({ countries: ['CM', 'GA', 'TD'], choice: { changed: false } });
    expect((await get(b)).checks).toHaveLength(8);
    expect(await get(c)).toMatchObject({ countries: ['CM', 'GA'], hours: [6, 12], state: 'running' });
    expect((await call(boss, 'GET', `/v1/ads/choices?org=${o}`)).json().choices).toMatchObject([{ id, ads: 2 }]);
    // Nobody from outside the business reads or uses them.
    const other = await member('other@example.com');
    for (const [m, u] of [['GET', `/v1/ads/choices?org=${o}`], ['PUT', `/v1/ads/choices/${id}`], ['DELETE', `/v1/ads/choices/${id}`]] as const) expect((await call(other, m, u, m === 'PUT' ? { name: 'x' } : undefined)).statusCode).toBe(404);
    expect((await call(boss, 'DELETE', `/v1/ads/choices/${id}`)).statusCode).toBe(200);
    expect(await get(b)).toMatchObject({ countries: ['CM', 'GA', 'TD'], choice: null });
  });
});
void [sendIt, make, R];
