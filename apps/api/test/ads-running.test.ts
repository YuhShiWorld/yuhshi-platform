/** YuhAds: looking after running ads (registers/ads.v1.json running; YA-29 to YA-36). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { countShow, pickAd, settleAd, adById, sweepAds, type Asked } from '../src/ads';
import { hasWords, oddTaps, onDay, practiceResults, readWhere, roleAtLeast, sameArea, suddenCents, tiredBy, type WhereName, type WhereWords } from '@yuhshi/registers/ads';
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
const video = async (w: Who, seconds: number) => {
  const id = newId('video', clock.getTime());
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 'Weaving in Lagos', $3, 1280, 720, $4, $5, $5)", [id, w.userId, seconds, JSON.stringify({ main: { bytes: 100, height: 720 }, small: null }), clock.toISOString()]);
  return id;
};

const joins = async (o: string, w: Who, role: 'admin' | 'member' = 'member') => void (await db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ($1, $2, $3, 'in', $4)", [o, w.userId, role, clock.toISOString()]));
const told = async (w: Who, kind: string) => Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND kind = $2', [w.userId, kind]))[0]!.n);
const state = async (id: string) => (await db.query<{ state: string; checks: Array<{ id: string; state: string; why?: string; said?: string }> }>('SELECT state, checks FROM ads WHERE id = $1', [id]))[0]!;

describe('the sums and sentences, by hand', () => {
  const span = (startsOn: string, endsOn: string | null, where: object = {}, format = 'photo') => ({ startsOn, endsOn, format, where }) as never;
  it('names two ads that want the same area, and not two that never meet', () => {
    const a = span('2026-12-01', '2026-12-10', { countries: ['CM', 'GA'], hours: [18, 24] });
    expect(sameArea(a, span('2026-12-10', null))).toBe(true);
    expect(sameArea(a, span('2026-12-11', null))).toBe(false);
    expect(sameArea(a, span('2026-12-01', null, { countries: ['NG'] }))).toBe(false);
    expect(sameArea(a, span('2026-12-01', null, { countriesOut: ['CM'] }))).toBe(true);
    expect(sameArea(a, span('2026-12-01', null, { countriesOut: ['CM', 'GA'] }))).toBe(false);
    expect(sameArea(a, span('2026-12-01', null, { hours: [6, 18] }))).toBe(false);
    expect(sameArea(a, span('2026-12-01', null, { hours: [22, 2] }))).toBe(true);
    expect(sameArea(a, span('2026-12-01', null, {}, 'yarn'))).toBe(false);
    expect([onDay({ startsOn: '2026-12-01', endsOn: '2026-12-10' }, '2026-12-10'), onDay({ startsOn: '2026-12-01', endsOn: '2026-12-10' }, '2026-12-11')]).toEqual([true, false]);
  });
  it('says tired from a fall of 40%, odd from 5 times the taps, sudden from 3 times the most', () => {
    // 2 in 100, then 1.2 in 100: a fall of 40%.
    expect(tiredBy({ views: 1000, clicks: 20 }, { views: 1000, clicks: 12 })).toBeCloseTo(0.4);
    expect(tiredBy({ views: 1000, clicks: 20 }, { views: 1000, clicks: 13 })).toBeNull();
    expect(tiredBy({ views: 999, clicks: 20 }, { views: 5000, clicks: 0 })).toBeNull();
    // Usually (19 + 1) / (1900 + 100) = 1 in 100; 5 times that is 5 in 100.
    expect([oddTaps({ views: 1900, clicks: 19 }, { views: 1000, clicks: 50 }), oddTaps({ views: 1900, clicks: 19 }, { views: 1001, clicks: 50 }), oddTaps({ views: 1900, clicks: 19 }, { views: 100, clicks: 49 })]).toEqual([true, false, false]);
    expect([suddenCents(0), suddenCents(1000), suddenCents(4000)]).toEqual([5000, 5000, 12_000]);
    expect([roleAtLeast('make', 'look'), roleAtLeast('look', 'make'), roleAtLeast(null, 'look'), roleAtLeast('owner', 'admin')]).toEqual([true, false, false, true]);
    expect([hasWords('Fresh Crème  Brûlée!', 'creme brulee'), hasWords('Creamy', 'cream')]).toEqual([true, false]);
  });
  const N: WhereName[] = [['CM', 'Cameroon', 'الكاميرون'], ['GA', 'Gabon', 'الغابون'], ['GN', 'Guinea', 'غينيا'], ['GQ', 'Equatorial Guinea', 'غينيا الاستوائية'], ['NG', 'Nigeria', 'نيجيريا'], ['NE', 'Niger', 'النيجر']].map(([value, ...names]) => ({ kind: 'country' as const, value: value!, names }));
  N.push({ kind: 'language', value: 'fr', names: ['French', 'الفرنسية'] }, { kind: 'topic', value: 'music', names: ['Music'] });
  const EN: WhereWords = { not: 'not, except, without, but not', and: 'and, or, in', to: 'to, until', morning: 'morning, mornings', afternoon: 'afternoon, afternoons', evening: 'evening, evenings', night: 'night, nights', work: 'working hours', weekdays: 'weekdays', weekends: 'weekend, weekends', phone: 'phone, phones', tablet: 'tablet, tablets', computer: 'computer, computers' };
  const AR: WhereWords = { not: 'ما عدا, باستثناء, بدون', and: 'أو', to: 'إلى, حتى', morning: 'صباحًا, الصباح', afternoon: 'بعد الظهر', evening: 'مساءً, المساء', night: 'ليلًا, الليل', work: 'ساعات العمل', weekdays: 'أيام العمل', weekends: 'عطلة نهاية الأسبوع', phone: 'الهواتف', tablet: 'الأجهزة اللوحية', computer: 'أجهزة الكمبيوتر' };
  const read = (t: string) => readWhere(t, N, [EN, AR]);
  it('fills the choices a sentence names, and only those', () => {
    expect(read('Show my shoes in Cameroon and Gabon, evenings only')).toEqual({ countries: ['CM', 'GA'], hours: [18, 24] });
    expect(read('Equatorial Guinea, Nigeria')).toEqual({ countries: ['GQ', 'NG'] });
    expect(read('everywhere except Nigeria and Niger, on weekends')).toEqual({ countriesOut: ['NG', 'NE'], days: [0, 6] });
    expect(read('Cameroon, but not in Gabon')).toEqual({ countries: ['CM'], countriesOut: ['GA'] });
    expect(read('French speakers on phones from 6 pm to 10 pm')).toEqual({ languages: ['fr'], hours: [18, 22], devices: ['phone'] });
    expect(read('from 6 to 10 pm')).toEqual({ hours: [18, 22] });
    expect(read('afternoons and evenings, music')).toEqual({ topics: ['music'], hours: [12, 24] });
    expect(read('mornings and nights')).toEqual({ hours: [0, 12] });
    // Two parts of a day that don't touch are no one span: left for the person.
    expect(read('mornings and evenings')).toBeNull();
    expect(read('make me rich')).toBeNull();
    expect(read('')).toBeNull();
  });
  it('reads Arabic, with its joined words', () => {
    expect(read('اعرض أحذيتي في الكاميرون والغابون مساءً')).toEqual({ countries: ['CM', 'GA'], hours: [18, 24] });
    expect(read('في كل مكان ما عدا نيجيريا')).toEqual({ countriesOut: ['NG'] });
  });
  it('gives a practice ad the same figures for the same choices', () => {
    const a = { payBy: 'views' as const, bidCents: 300, dailyCents: 900, format: 'photo' as const, places: ['home', 'end'] };
    // US$9 a day at US$3 for 1,000 views is 3,000 views a day; 7 days, 80% used.
    expect(practiceResults(a)).toMatchObject({ views: 16_800, clicks: 202, reached: 9240, spentCents: 5040 });
    expect(practiceResults(a)).toEqual(practiceResults({ ...a }));
  });
});

describe('who does what', () => {
  it('a maker prepares with the owner’s things and a manager sends; someone who looks changes nothing', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const [ama, kofi, eve, admin] = [await member('ama@example.com'), await member('kofi@example.com'), await member('eve@example.com'), await member('admin@example.com')];
    await joins(o, ama);
    await joins(o, kofi);
    await joins(o, eve);
    await joins(o, admin, 'admin');
    const give = (w: Who, to: Who, role: string | null) => call(w, 'PUT', '/v1/ads/team', { org: o, userId: to.userId, role });
    expect((await give(ama, ama, 'make')).statusCode).toBe(404);
    expect((await give(boss, ama, 'make')).json().team.find((p: { userId: string }) => p.userId === ama.userId).role).toBe('make');
    expect((await give(admin, kofi, 'look')).statusCode).toBe(200);
    expect((await give(boss, admin, 'look')).statusCode).toBe(409);
    // Someone in the team without a role sees nothing.
    expect((await call(eve, 'GET', `/v1/ads?org=${o}`)).statusCode).toBe(404);
    expect((await call(kofi, 'GET', `/v1/ads?org=${o}`)).json().may).toBe('look');
    expect((await call(kofi, 'POST', '/v1/ads', { org: o, format: 'photo' })).statusCode).toBe(403);
    // The maker's ad is the owner's.
    const id = await make(ama, o, 'photo');
    expect((await db.query<{ m: string }>('SELECT maker_id AS m FROM ads WHERE id = $1', [id]))[0]!.m).toBe(boss.userId);
    const sent = (await call(ama, 'POST', `/v1/ads/${id}/send`, {})).json().ad;
    expect(sent).toMatchObject({ state: 'draft', ready: true, may: 'make' });
    await call(ama, 'POST', `/v1/ads/${id}/send`, {});
    expect([await told(boss, 'ad-ready'), await told(admin, 'ad-ready'), await told(ama, 'ad-ready')]).toEqual([1, 1, 0]);
    // Money, pausing, forms and questions stay with the owner and managers.
    for (const [w, method, url, body] of [[ama, 'POST', '/v1/ads/money/back', { org: o }], [ama, 'POST', `/v1/ads/${id}/pause`, { on: true }], [ama, 'GET', `/v1/ads/${id}/leads`], [kofi, 'GET', `/v1/ads/${id}/asks`], [kofi, 'PUT', `/v1/ads/${id}`, { name: 'x' }], [ama, 'POST', '/v1/ads/campaigns', { org: o, goal: 'sales' }]] as const)
      expect((await call(w, method, url, body as object)).statusCode, url).toBe(403);
    expect((await call(admin, 'POST', `/v1/ads/${id}/send`, {})).json().ad.state).toBe('team');
    expect((await call(ama, 'PUT', `/v1/ads/${id}`, { name: 'x' })).statusCode).toBe(403);
    // Out of the team: nothing left.
    await call(boss, 'DELETE', `/v1/orgs/${o}/people/${ama.userId}`);
    expect((await call(ama, 'GET', `/v1/ads/${id}`)).statusCode).toBe(404);
    expect((await db.query('SELECT 1 FROM ad_people WHERE user_id = $1', [ama.userId])).length).toBe(0);
  });
});

describe('taken out of every ad', () => {
  it('one word out of 2,000 running ads: all stop, each business is told why, once (YAD-T14)', async () => {
    const staff = [await member('s1@example.com'), await member('s2@example.com')];
    for (const s of staff) {
      await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', $2)", [s.userId, clock.toISOString()]);
      await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
    }
    const bosses: Who[] = [];
    const first: string[] = [];
    for (let b = 0; b < 4; b += 1) {
      const w = await member(`boss${b}@example.com`);
      const o = await org(w, `Business ${b}`);
      bosses.push(w);
      first.push(await runs(o, w.userId, [{ headline: 'Zorblat cloth' }, { words: 'With ZORBLAT inside' }, { headlines: ['A zorblat for you'] }, { versions: JSON.stringify([{ lang: 'fr', headline: 'Zorblat', words: 'x' }]) }][b]!));
      await db.query(`INSERT INTO ads (id, org_id, maker_id, name, format, lang, headline, words, state, bid_cents, daily_cents, starts_on, key, created_at, updated_at, pay_by, checks)
                      SELECT 'adv_t14_' || $1 || '_' || n, $1, $2, 'n', 'photo', 'en', 'Zorblat', 'x', 'running', 300, 500, $3::date, 'k', $3::timestamptz, $3::timestamptz, 'views', '[]' FROM generate_series(1, 499) n`, [o, w.userId, clock.toISOString()]);
      await runs(o, w.userId, { headline: 'Zorblatter' });
    }
    const url = '/internal/v1/ads/stops';
    expect((await call(staff[0]!, 'POST', url, { word: 'zorblat' })).json()).toMatchObject({ count: 2000, touches: [] });
    expect(Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM ads WHERE state = 'running'"))[0]!.n)).toBe(2004);
    const done = (await call(staff[0]!, 'POST', url, { word: 'zorblat', sure: true })).json();
    expect(done.stopped).toBe(2000);
    expect(Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM ads WHERE state = 'running'"))[0]!.n)).toBe(4);
    for (const w of bosses) expect(await told(w, 'ad-answered')).toBe(1);
    for (const id of first) expect(await state(id)).toMatchObject({ state: 'fix', checks: expect.arrayContaining([{ id: 'claims', state: 'fix', why: 'takenOutByUs', said: 'zorblat' }]) });
    // Nobody allows again what they took out themselves.
    const id = done.stops[0].id;
    expect((await call(staff[0]!, 'DELETE', `${url}/${id}`)).statusCode).toBe(403);
    expect((await call(staff[1]!, 'DELETE', `${url}/${id}`)).json().stops).toEqual([]);
    expect((await call(bosses[0]!, 'GET', url)).statusCode).toBe(404);
  });
  it('a business takes out a product; a new ad with it is stopped too; allowed again, they run on', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const other = await org(boss, 'Second');
    await addMoney(boss, o, 50_000);
    const ev = newId('event', clock.getTime());
    await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at) VALUES ($1, $2, 'Jollof night', 'food', '2026-12-20T18:00:00Z', 60, 'public', $3, $3)", [ev, boss.userId, clock.toISOString()]);
    const E = { thing_kind: 'event', thing_id: ev, link: null, link_host: null, sent_at: clock.toISOString() };
    const [a, b, elsewhere] = [await runs(o, boss.userId, E), await runs(o, boss.userId), await runs(other, boss.userId, E)];
    // Someone has read this business's ads before, so no person is asked again.
    await db.query("INSERT INTO ad_decisions (ad_id, did, at) VALUES ($1, 'approve', $2)", [b, clock.toISOString()]);
    expect((await call(boss, 'POST', '/v1/ads/stops', { org: o, word: 'x' })).statusCode).toBe(422);
    // By a word in the name of what it opens, too.
    expect((await call(boss, 'POST', '/v1/ads/stops', { org: o, word: 'jollof' })).json().touches.map((x: { id: string }) => x.id)).toEqual([a]);
    const made = (await call(boss, 'POST', '/v1/ads/stops', { org: o, thing: { kind: 'event', id: ev }, sure: true })).json();
    expect(made).toMatchObject({ stopped: 1, stops: [{ thing: { kind: 'event', title: 'Jollof night' } }] });
    expect([(await state(a)).state, (await state(b)).state, (await state(elsewhere)).state]).toEqual(['fix', 'running', 'running']);
    await db.query("UPDATE ads SET state = 'checking' WHERE id = $1", [a]);
    await settleAd(ctx(), (await adById(db, a))!);
    expect((await state(a)).checks.find((c) => c.id === 'claims')).toMatchObject({ why: 'takenOut' });
    expect((await call(boss, 'DELETE', `/v1/ads/stops/${made.stops[0].id}`)).json()).toMatchObject({ back: 1, stops: [] });
    expect((await state(a)).state).toBe('running');
  });
});

describe('a watch on money and pages', () => {
  const anew = async (w: Who, name: string): Promise<Who> => {
    await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: name } });
    const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
    const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { sessionToken: string };
    return { userId: w.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
  };
  it('a strange sign-in with a sudden big amount stops spending until someone confirms it is them', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 90_000);
    const id = await runs(o, boss.userId, { daily_cents: 1000, later: null });
    const p = await member('p@example.com');
    // The first sign-in of an account isn't strange, whatever it does.
    await call(boss, 'PUT', `/v1/ads/${id}`, { dailyCents: 20_000, now: true });
    expect((await call(boss, 'GET', `/v1/ads?org=${o}`)).json().hold).toBeNull();
    await db.query("UPDATE ads SET daily_cents = 1000, state = 'running', later = NULL WHERE id = $1", [id]);
    clock = new Date('2026-12-05T10:00:00.000Z');
    const thief = await anew(boss, 'boss@example.com');
    await db.query("UPDATE sessions SET created_at = $2 WHERE id = (SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1)", [boss.userId, clock.toISOString()]);
    await db.query("UPDATE sessions SET created_at = '2026-12-01' WHERE user_id = $1 AND created_at < $2", [boss.userId, clock.toISOString()]);
    // An ordinary amount is nobody's business.
    await call(thief, 'PUT', `/v1/ads/${id}`, { dailyCents: 4000 });
    expect((await call(boss, 'GET', `/v1/ads?org=${o}`)).json().hold).toBeNull();
    const seen = await pickAd(ctx(), p.userId, ask());
    await call(thief, 'PUT', `/v1/ads/${id}`, { dailyCents: 80_000 });
    expect((await call(boss, 'GET', `/v1/ads?org=${o}`)).json().hold).toMatchObject({ cents: 80_000 });
    expect(await told(boss, 'ad-held')).toBe(1);
    expect(await pickAd(ctx(), p.userId, ask())).toBeNull();
    // What was already on a screen uses nothing either.
    await countShow(ctx(), p.userId, seen!.show, 'seen');
    expect(Number((await db.query<{ n: string }>('SELECT coalesce(sum(milli), 0) AS n FROM ad_days WHERE ad_id = $1', [id]))[0]!.n)).toBe(0);
    // The thief can't say it was them without the owner's own proof.
    expect((await call(thief, 'POST', '/v1/ads/hold/release', { org: o })).json().code).toBe('confirmNeeded');
    await db.query("UPDATE sessions SET confirmed_until = '2026-12-05T11:00:00Z' WHERE user_id = $1", [boss.userId]);
    expect((await call(boss, 'POST', '/v1/ads/hold/release', { org: o })).statusCode).toBe(200);
    expect(await pickAd(ctx(), p.userId, ask())).not.toBeNull();
  });
  it('a page that doesn’t open is asked again every hour and stops its ad the third time; once open, it counts afresh', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const id = await runs(o, boss.userId, { checks: JSON.stringify([{ id: 'landing', state: 'ok' }]), link_at: '2026-11-29T00:00:00Z' });
    const fails = async () => (await db.query<{ n: number }>('SELECT link_fails AS n FROM ads WHERE id = $1', [id]))[0]!.n;
    const page = pages['https://okafor.example/shop']!;
    const hour = async () => {
      clock = new Date(clock.getTime() + 3_700_000);
      await sweepAds(ctx());
    };
    delete pages['https://okafor.example/shop'];
    await sweepAds(ctx());
    await sweepAds(ctx());
    expect([await fails(), (await state(id)).state]).toEqual([1, 'running']);
    pages['https://okafor.example/shop'] = page;
    await hour();
    expect(await fails()).toBe(0);
    delete pages['https://okafor.example/shop'];
    clock = new Date(clock.getTime() + 86_500_000);
    await sweepAds(ctx());
    await hour();
    expect((await state(id)).state).toBe('running');
    await hour();
    expect(await state(id)).toMatchObject({ state: 'fix', checks: [{ id: 'landing', state: 'fix', why: 'noAnswer' }] });
    expect(await told(boss, 'ad-answered')).toBe(1);
  });
  it('says tired and odd from the days themselves', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const id = await runs(o, boss.userId);
    const day = (d: string, views: number, clicks: number) => db.query('INSERT INTO ad_days (ad_id, day, views, clicks, milli) VALUES ($1, $2::date, $3, $4, 0)', [id, d, views, clicks]);
    await day('2026-11-01', 1000, 20);
    await day('2026-11-28', 1000, 10);
    expect(await view(boss, id)).toMatchObject({ tired: 0.5, odd: false });
    // Usually 31 in 2,100, about 1.5 in 100.
    await day('2026-12-01', 600, 60);
    expect((await view(boss, id)).odd).toBe(true);
  });
});

describe('practice', () => {
  it('goes through the checks, never runs, never asks a person and never costs; it can become real', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const { ad } = (await call(boss, 'POST', '/v1/ads', { org: o, format: 'photo', name: 'Try', lang: 'en', practice: true })).json();
    const put = (b: object) => call(boss, 'PUT', `/v1/ads/${ad.id}`, b);
    await put({ headline: 'Win free money now', words: 'Handwoven in Lagos.', subject: 'clothes', link: 'https://okafor.example/shop' });
    await call(boss, 'POST', `/v1/ads/${ad.id}/picture`, { data: await png(720, 720) });
    const send = async () => (await call(boss, 'POST', `/v1/ads/${ad.id}/send`, {})).json().ad;
    await put({ headline: 'Diabetes cured', words: 'Guaranteed cure.' });
    expect((await send()).state).toBe('fix');
    await put({ headline: 'Cloth made by hand', words: 'Handwoven in Lagos.' });
    const on = await send();
    expect(on).toMatchObject({ state: 'running', practice: true });
    expect(on.results.views).toBeGreaterThan(0);
    // In truth it is a draft: nothing can show it.
    expect((await state(ad.id)).state).toBe('draft');
    expect(await pickAd(ctx(), (await member('p@example.com')).userId, ask())).toBeNull();
    expect((await call(boss, 'GET', `/v1/ads?org=${o}`)).json()).toMatchObject({ totals: { spentCents: 0, clicks: 0 }, money: { leftCents: 50_000 } });
    const real = (await call(boss, 'POST', `/v1/ads/${ad.id}/real`, {})).json().ad;
    expect(real).toMatchObject({ state: 'draft', practice: false, results: { views: 0 } });
    expect((await send()).state).toBe('team');
  });
});
