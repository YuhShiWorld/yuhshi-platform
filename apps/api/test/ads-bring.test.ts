/** Bring it to people (owner, 2026-12-25; registers/ads.v1.json bring, areas, second): one ad over every format that fits, one shared amount, totals of areas, and a second person. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { ads as R, bringAmounts, bringAreas, bringFormats, bringSearchWords, isAdFormat, maySecond, secondLimit } from '@yuhshi/registers/ads';
import { sweepAds } from '../src/ads';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com', files: { remove: async () => undefined }, vault: { get: async () => null } }) as unknown as AppContext;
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
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, pass_plan = $4, created_at = '2026-10-01' WHERE id = $1", [r.userId, country, clock.toISOString(), plan]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(payload ? { payload } : {}) });
async function staff(): Promise<Who> {
  const s = await member('staff');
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
  await call(w, 'GET', `/v1/pay/orders/${o.orderId}`);
}
const png = async (width: number, height: number) => Buffer.from(await encodePng({ width, height, data: new Uint8Array(width * height * 4).fill(180) })).toString('base64');
const SIZE: Record<string, [number, number]> = { '1:1': [720, 720], '4:5': [720, 900], '9:16': [720, 1280], '16:9': [1280, 720] };
const org = async (w: Who) => (await call(w, 'POST', '/v1/orgs', { name: 'Okafor Textiles', kind: 'company', country: 'NG' })).json().id as string;
const joins = (orgId: string, w: Who, role = 'admin') => db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ($1, $2, $3, 'in', $4)", [orgId, w.userId, role, clock.toISOString()]);
async function event(w: Who, title = 'Indigo dyeing with Ama') {
  const id = newId('yuhEvent', clock.getTime() + ++n);
  await db.query("INSERT INTO yuh_events (id, host_id, title, topic, audience, starts_at, minutes, created_at, updated_at) VALUES ($1, $2, $3, 'workshop', 'public', '2026-12-20T18:00:00Z', 60, $4, $4)", [id, w.userId, title, clock.toISOString()]);
  return id;
}
type Made = { id: string; state: string; formats: Array<{ id: string; format: string; state: string; shapes: string[] }>; results: Record<string, unknown>; endsOn: string };
const body = (orgId: string, id: string, more: object = {}) => ({ org: orgId, thing: { kind: 'event', id }, dailyCents: 500, days: 7, where: 'everywhere', lang: 'en', ...more });
async function bring(w: Who, orgId: string, id: string, more: { photo?: boolean } & Record<string, unknown> = {}): Promise<Made> {
  const r = await call(w, 'POST', '/v1/ads/bring', body(orgId, id, { ...(more.photo ? { headline: 'Dye with us', words: 'Two hours live from Lagos.' } : {}), ...more }));
  expect(r.statusCode, r.body).toBe(201);
  const b = r.json().bring as Made;
  for (const f of b.formats) for (const shape of f.shapes) expect((await call(w, 'POST', `/v1/ads/${f.id}/picture`, { data: await png(...SIZE[shape]!), shape })).statusCode).toBe(201);
  return b;
}
const send = (w: Who, id: string) => call(w, 'POST', `/v1/ads/bring/${id}/send`, {});
const one = async (w: Who, place: string, more: object = {}) => (await call(w, 'POST', '/v1/ads/one', { place, lang: 'en', ...more })).json().ad;
const did = (w: Who, show: string, d: 'seen' | 'tap') => call(w, 'POST', `/v1/ads/shows/${show}`, { did: d });
async function out(photo = false, daily = 500) {
  const o = await member('owner');
  const s = await staff();
  const orgId = await org(o);
  await addMoney(o, orgId, 10000);
  const id = await event(o);
  const b = await bring(o, orgId, id, { photo, dailyCents: daily });
  const sent = (await send(o, b.id)).json().bring as Made;
  expect(sent.state).toBe('team');
  const a = await call(s, 'POST', `/internal/v1/ads/${sent.formats[0]!.id}`, { did: 'approve', together: true });
  expect(a.statusCode, a.body).toBe(200);
  return { o, s, orgId, event: id, b };
}

describe('the rules (registers/ads.v1.json bring)', () => {
  it('names only real formats, and every thing has its own', () => {
    for (const [k, own] of Object.entries(R.bring.own)) {
      expect(own.length, k).toBeGreaterThan(0);
      for (const f of [...own, ...R.bring.withPhoto]) expect(isAdFormat(f), f).toBe(true);
      expect(R.subjects).toContain((R.bring.subjects as Record<string, string>)[k]);
    }
    for (const b of Object.values(R.bring.buttons)) expect(R.buttons).toContain(b);
  });
  it('takes more areas with a photo, never for what has no photo of its own', () => {
    expect(bringFormats('event', false, 3)).toEqual(['event']);
    expect(bringFormats('event', true, 3)).toEqual(['event', 'photo', 'break', 'yarn', 'search']);
    expect(bringFormats('event', true, 0)).not.toContain('search');
    expect(bringFormats('video', true, 3)).toEqual(['boost']);
    expect(bringAreas(['event'])).toEqual(['events']);
    expect(new Set(bringAreas(['event', 'photo'])).size).toBe(bringAreas(['event', 'photo']).length);
  });
  it('finds search words in any script and starts at the least a day', () => {
    expect(bringSearchWords('Indigo dyeing with the Ama family')).toEqual(['indigo', 'dyeing', 'with', 'family']);
    expect(bringSearchWords('藍染めの手ぬぐい')).toHaveLength(1);
    expect(bringSearchWords('A to Z')).toEqual([]);
    expect(bringAmounts('A')).toEqual([500, 1000, 2000]);
  });
  it('lets a second person be only someone else', () => {
    expect(secondLimit(null, 9000)).toBeNull();
    expect(secondLimit(5000, null)).toBe(5000);
    expect(secondLimit(5000, 9000)).toBe(9000);
    expect(maySecond('b', 'a', ['a'])).toBe(true);
    expect(maySecond('a', 'a', ['a'])).toBe(false);
    expect(maySecond('b', 'a', ['b'])).toBe(false);
    expect(maySecond('b', 'a', ['a', 'b'])).toBe(true);
    expect(maySecond('b', 'a', [])).toBe(true);
  });
});

describe('one ad over several formats', () => {
  it('says what it takes before anything is made, and refuses what isn’t theirs or isn’t open', async () => {
    const o = await member('owner');
    const other = await member('other');
    const orgId = await org(o);
    const id = await event(o);
    const r = (await call(o, 'GET', `/v1/ads/bring?org=${orgId}&kind=event&id=${id}`)).json();
    expect(r).toMatchObject({ title: 'Indigo dyeing with Ama', own: { formats: ['event'], areas: ['events'] }, amounts: [500, 1000, 2000], tap: { low: 30, high: 60 }, leftCents: 0, going: null });
    expect(r.photo.areas).toContain('home');
    expect(r.photo.areas).not.toContain('events');
    expect(r.areas.events).toBeNull();
    expect((await db.query('SELECT 1 FROM ad_campaigns')).length).toBe(0);
    expect((await call(other, 'GET', `/v1/ads/bring?org=${orgId}&kind=event&id=${id}`)).statusCode).toBe(404);
    const theirs = await event(other);
    expect((await call(o, 'POST', '/v1/ads/bring', body(orgId, theirs))).statusCode).toBe(404);
    await db.query('UPDATE yuh_events SET cancelled_at = $2 WHERE id = $1', [id, clock.toISOString()]);
    expect((await call(o, 'POST', '/v1/ads/bring', body(orgId, id))).statusCode).toBe(409);
    expect((await call(o, 'GET', `/v1/ads/bring?org=${orgId}&kind=form&id=x`)).statusCode).toBe(422);
  });
  it('refuses amounts, days and words that don’t fit', async () => {
    const o = await member('owner');
    const orgId = await org(o);
    const id = await event(o);
    for (const [more, field] of [[{ dailyCents: 499 }, 'dailyCents'], [{ dailyCents: 5.5 }, 'dailyCents'], [{ dailyCents: 500001 }, 'dailyCents'], [{ days: 8 }, 'days'], [{ where: 'mars' }, 'where'], [{ photo: true, words: 'x' }, 'headline'], [{ photo: true, headline: 'x' }, 'words'], [{ photo: true, headline: 'x', words: 'y'.repeat(91) }, 'words']] as const) {
      const r = await call(o, 'POST', '/v1/ads/bring', body(orgId, id, more));
      expect(r.statusCode, `${JSON.stringify(more)} ${r.body}`).toBe(422);
      expect(r.json().field).toBe(field);
    }
  });
  it('makes every format with one amount, sends them together, and isn’t made twice', async () => {
    const o = await member('owner');
    const orgId = await org(o);
    const id = await event(o);
    const b = await bring(o, orgId, id, { photo: true });
    expect(b.formats.map((f) => f.format)).toEqual(['event', 'photo', 'break', 'yarn', 'search']);
    expect(b.endsOn).toBe('2026-12-07');
    expect(await db.query('SELECT DISTINCT daily_cents, pay_by, bid_cents FROM ads')).toEqual([{ daily_cents: 500, pay_by: 'clicks', bid_cents: 60 }]);
    expect((await db.query('SELECT DISTINCT key FROM ads')).length).toBe(1);
    const sent = await send(o, b.id);
    expect(sent.json().bring.formats.every((f: { state: string }) => f.state === 'team'), sent.body).toBe(true);
    expect((await call(o, 'POST', '/v1/ads/bring', body(orgId, id))).json().field).toBe('going');
    const home = (await call(o, 'GET', `/v1/ads?org=${orgId}`)).json();
    expect(home.campaigns).toHaveLength(1);
    expect(home.campaigns[0]).toMatchObject({ dailyCents: 500, bring: { kind: 'event', id } });
  });
  it('won’t send without its photo, and one left unsent gives way to the next', async () => {
    const o = await member('owner');
    const orgId = await org(o);
    const id = await event(o);
    const r = await call(o, 'POST', '/v1/ads/bring', body(orgId, id, { photo: true, headline: 'Dye', words: 'Live.' }));
    expect((await send(o, r.json().bring.id)).json().field).toBe('picture');
    const again = await bring(o, orgId, id);
    expect(again.formats).toHaveLength(1);
    expect((await db.query('SELECT 1 FROM ad_campaigns')).length).toBe(1);
  });
  it('is approved in one step, and staff of the business can’t', async () => {
    const { b, s } = await out(true);
    expect((await db.query("SELECT 1 FROM ads WHERE bring_id = $1 AND state = 'running'", [b.id])).length).toBe(5);
    expect((await db.query("SELECT 1 FROM ad_decisions WHERE did = 'approve'")).length).toBe(5);
    expect((await db.query("SELECT 1 FROM notifications WHERE kind = 'ad-answered'")).length).toBe(1);
    expect((await call(s, 'GET', '/internal/v1/ads')).json().items).toHaveLength(0);
  });
  it('uses one shared amount across its formats, and never more', async () => {
    const { b, o } = await out(true);
    let taps = 0;
    for (let i = 0; i < 12; i++) {
      const p = await member(`p${i}`);
      const a = await one(p, i % 2 ? 'events' : 'hop');
      if (a) { await did(p, a.show, 'tap'); taps += 1; }
    }
    // Alone it pays the lowest price: 30 cents a tap, full price in the US.
    expect(taps).toBe(12);
    const v = (await call(o, 'GET', `/v1/ads/bring/${b.id}`)).json().bring;
    expect(v.results).toMatchObject({ clicks: 12, spentCents: 360, reached: 12 });
    await db.query('UPDATE ad_campaigns SET daily_cents = 370 WHERE id = $1', [b.id]);
    expect(await one(await member('late'), 'events')).toBeNull();
  });
  it('is one ad to a person: one limit a day, one hide, and it stops together when reported', async () => {
    const { b } = await out(true);
    const p = await member('person');
    for (const place of ['events', 'hop', 'events']) await did(p, (await one(p, place)).show, 'seen');
    for (const place of ['events', 'hop', 'home']) expect(await one(p, place), place).toBeNull();
    const q = await member('quiet');
    const a = await one(q, 'events');
    expect((await call(q, 'POST', `/v1/ads/${a.id}/hide`, {})).statusCode).toBe(200);
    expect(await one(q, 'hop')).toBeNull();
    const [e, h] = [b.formats[0]!.id, b.formats[2]!.id];
    for (const [i, id] of [e, h, e].entries()) await db.query("INSERT INTO reports (id, reporter_id, subject_kind, subject_id, reason, queue, created_at) VALUES ($1, $2, 'ad', $3, 'scam', 'general', $4)", [newId('report', clock.getTime() + i), (await member(`r${i}`)).userId, id, new Date(clock.getTime() + 1000).toISOString()]);
    await sweepAds(ctx());
    expect((await db.query("SELECT 1 FROM ads WHERE bring_id = $1 AND state = 'team'", [b.id])).length).toBe(5);
  });
  it('shows once in an area where two of its formats fit, as its own card', async () => {
    const { b } = await out(true);
    for (let i = 0; i < 6; i++) expect((await one(await member(`p${i}`), 'events')).format).toBe('event');
    expect(b.formats).toHaveLength(5);
  });
  it('changes its amount for every format, goes on for more days, and is deleted whole', async () => {
    const { b, o } = await out();
    expect((await call(o, 'PUT', `/v1/ads/campaigns/${b.id}`, { dailyCents: null })).statusCode).toBe(422);
    expect((await call(o, 'PUT', `/v1/ads/campaigns/${b.id}`, { dailyCents: 2000 })).statusCode).toBe(200);
    expect(await db.query('SELECT DISTINCT daily_cents FROM ads')).toEqual([{ daily_cents: 2000 }]);
    expect((await call(o, 'PUT', `/v1/ads/${b.formats[0]!.id}`, { dailyCents: 900 })).json().field).toBe('dailyCents');
    expect((await call(o, 'POST', `/v1/ads/bring/${b.id}/days`, { days: 7 })).json().bring.endsOn).toBe('2026-12-14');
    clock = new Date('2026-12-16T10:00:00.000Z');
    await sweepAds(ctx());
    expect((await call(o, 'GET', `/v1/ads/bring/${b.id}`)).json().bring.state).toBe('ended');
    const more = (await call(o, 'POST', `/v1/ads/bring/${b.id}/days`, { days: 7 })).json().bring;
    expect(more).toMatchObject({ state: 'running', endsOn: '2026-12-22' });
    expect((await call(await member('other'), 'DELETE', `/v1/ads/bring/${b.id}`)).statusCode).toBe(404);
    expect((await call(o, 'DELETE', `/v1/ads/bring/${b.id}`)).statusCode).toBe(200);
    expect((await call(o, 'GET', `/v1/ads?org=${more.orgId}`)).json()).toMatchObject({ ads: [], campaigns: [] });
  });
});

describe('areas: totals only', () => {
  it('count how often an area could show an ad and did, and nothing about anyone', async () => {
    await out();
    const p = await member('person');
    await one(p, 'events');
    await one(p, 'home');
    await one(await member('plus', 'US', 'plus'), 'events');
    const rows = await db.query<Record<string, unknown>>('SELECT place, sum(could)::int AS could, sum(shown)::int AS shown FROM ad_area_days GROUP BY place ORDER BY place');
    expect(rows).toEqual([{ place: 'events', could: 1, shown: 1 }, { place: 'home', could: 1, shown: 0 }]);
    const cols = (await db.query<{ c: string }>("SELECT column_name AS c FROM information_schema.columns WHERE table_name = 'ad_area_days' ORDER BY c")).map((r) => r.c);
    expect(cols).toEqual(['could', 'day', 'place', 'shown', 'slot']);
  });
  it('tell a business only whole thousands a day, staff the numbers, and go after their time', async () => {
    const o = await member('owner');
    const s = await staff();
    const orgId = await org(o);
    const id = await event(o);
    for (const [day, place, could] of [['2026-11-30', 'events', 3700], ['2026-11-29', 'events', 1500], ['2026-11-30', 'home', 999], ['2026-12-01', 'learn', 90000], ['2026-10-01', 'events', 5]] as const) await db.query('INSERT INTO ad_area_days (day, place, slot, could, shown) VALUES ($1, $2, 0, $3, 10)', [day, place, could]);
    const { areas } = (await call(o, 'GET', `/v1/ads/bring?org=${orgId}&kind=event&id=${id}`)).json();
    expect(areas).toMatchObject({ events: 2000, home: null, learn: null });
    expect((await call(o, 'GET', '/internal/v1/ads/areas')).statusCode).not.toBe(200);
    expect((await call(s, 'GET', '/internal/v1/ads/areas')).json().areas.find((a: { place: string }) => a.place === 'events')).toEqual({ place: 'events', could: 2600, shown: 10 });
    await sweepAds(ctx());
    expect((await db.query("SELECT 1 FROM ad_area_days WHERE day = '2026-10-01'")).length).toBe(0);
  });
});

describe('a second person for a big daily amount', () => {
  it('is off at the start, the owner’s to choose, and needs a second person to exist', async () => {
    const { o, orgId } = await out(false, 2000);
    expect((await call(o, 'GET', `/v1/ads/second?org=${orgId}`)).json().second).toMatchObject({ fromCents: null, limitCents: null, totalCents: 2000, over: false, mayChoose: true, others: false });
    expect((await call(o, 'PUT', '/v1/ads/second', { org: orgId, fromCents: 1000 })).json().field).toBe('others');
    const admin = await member('admin');
    await joins(orgId, admin);
    expect((await call(admin, 'PUT', '/v1/ads/second', { org: orgId, fromCents: 1000 })).statusCode).toBe(403);
    expect((await call(o, 'PUT', '/v1/ads/second', { org: orgId, fromCents: 5 })).statusCode).toBe(422);
    expect((await call(o, 'PUT', '/v1/ads/second', { org: orgId, fromCents: 1000 })).json().second).toMatchObject({ limitCents: 1000, over: true });
    const m = await member('plain');
    await joins(orgId, m, 'member');
    expect((await call(m, 'GET', `/v1/ads/second?org=${orgId}`)).statusCode).toBe(404);
  });
  it('holds all the ads to the amount until someone else says yes, however they are split', async () => {
    const { o, orgId } = await out(false, 2000);
    const admin = await member('admin');
    await joins(orgId, admin);
    await call(o, 'PUT', '/v1/ads/second', { org: orgId, fromCents: 1000 });
    // 33 taps at 30 cents reach the first US$10; the next one isn't shown any more.
    await db.query("INSERT INTO ad_days (ad_id, day, clicks, milli) SELECT id, '2026-12-01', 33, 990000 FROM ads");
    expect(await one(await member('p1'), 'events')).toBeNull();
    // A raise by the owner, asked for by the owner, answered by the owner: no.
    expect((await call(o, 'POST', '/v1/ads/second/ask', { org: orgId })).json().second.ask).toMatchObject({ cents: 2000, mine: true, mayAnswer: false });
    expect((await db.query("SELECT user_id FROM notifications WHERE kind = 'ad-second'"))).toEqual([{ user_id: admin.userId }]);
    expect((await call(o, 'POST', '/v1/ads/second/answer', { org: orgId, yes: true, cents: 2000 })).statusCode).toBe(403);
    expect((await call(admin, 'POST', '/v1/ads/second/answer', { org: orgId, yes: true, cents: 1999 })).statusCode).toBe(409);
    expect((await call(admin, 'POST', '/v1/ads/second/answer', { org: orgId, yes: true, cents: 2000 })).json().second).toMatchObject({ limitCents: 2000, over: false, ask: null });
    expect(await one(await member('p2'), 'events')).not.toBeNull();
    expect((await call(admin, 'POST', '/v1/ads/second/answer', { org: orgId, yes: true, cents: 2000 })).statusCode).toBe(409);
  });
  it('doesn’t let the one who raised it say yes when a colleague asks for them', async () => {
    const { o, orgId, b } = await out(false, 500);
    const admin = await member('admin');
    await joins(orgId, admin);
    await call(o, 'PUT', '/v1/ads/second', { org: orgId, fromCents: 1000 });
    await call(admin, 'PUT', `/v1/ads/campaigns/${b.id}`, { dailyCents: 9000 });
    expect((await call(o, 'POST', '/v1/ads/second/ask', { org: orgId })).statusCode).toBe(200);
    expect((await call(admin, 'POST', '/v1/ads/second/answer', { org: orgId, yes: true, cents: 9000 })).statusCode).toBe(403);
    expect((await call(admin, 'POST', '/v1/ads/second/answer', { org: orgId, yes: false, cents: 9000 })).json().second).toMatchObject({ limitCents: 1000, over: true, ask: null });
    await call(admin, 'POST', '/v1/ads/second/ask', { org: orgId });
    expect((await call(o, 'POST', '/v1/ads/second/answer', { org: orgId, yes: true, cents: 9000 })).json().second.limitCents).toBe(9000);
  });
});
