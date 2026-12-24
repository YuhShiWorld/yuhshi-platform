/** YuhInsights and YuhSurvey (registers/insights.v1.json): visitors, the owner's numbers, reports, trends; a survey's check, payment, answers, pay and what goes back. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { numbersOf, sweepInsights } from '../src/insights';
import { leaveSurveys, sweepSurveys } from '../src/surveys';
import { readyMoney } from '../src/payouts';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test' }) as unknown as AppContext;
const later = (days: number) => void (clock = new Date(clock.getTime() + days * 86_400_000));
const wait = (seconds: number) => void (clock = new Date(clock.getTime() + seconds * 1000));
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', files: new MemoryFileStore() });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; h: { authorization: string } };
async function member(name: string, country = 'GH'): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $2, country = $3, languages = '{en}', email_confirmed_at = $4, phone_confirmed_at = $4, age_checked_at = $4, created_at = '2026-10-01' WHERE id = $1", [r.userId, name, country, clock.toISOString()]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(payload ? { payload } : method === 'POST' || method === 'PUT' ? { payload: {} } : {}) });
async function staffer(name: string): Promise<Who> {
  const s = await member(name, 'US');
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', $2)", [s.userId, clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  return s;
}
async function world(kind = 'company') {
  const boss = await member('boss');
  const org = (await call(boss, 'POST', '/v1/orgs', { name: 'Adom Foods', kind, country: 'GH' })).json().id as string;
  return { boss, org, staff: await staffer('staff') };
}
const join = (org: string, w: Who, role: string) => db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ($1, $2, $3, 'in', $4)", [org, w.userId, role, clock.toISOString()]);
const told = async (w: Who, kind: string) => Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND kind = $2', [w.userId, kind]))[0]!.n);
let n = 0;
async function sold(seller: Who, buyer: Who, at = clock, country = 'GH', status = 'paid', kind = 'course', item = 'x') {
  const id = `ord_T${++n}`;
  await db.query("INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, country, seller_id, seller_minor, status, environment, client_key, created_at, paid_at) VALUES ($1, $2, $8, $9, 'Thing', 500, 'USD', $3, $4, 400, $5, 'test', $6, $7, $7)", [id, buyer.userId, country, seller.userId, status, id, at.toISOString(), kind, item]);
}

describe('the numbers', () => {
  it('counts who opened what the owner offers, once each, never the team, and never shows fewer than five', async () => {
    const { boss, org } = await world();
    const ev = newId('event');
    await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at) VALUES ($1, $2, 'Jollof night', 'food', '2026-12-20', 60, 'public', $3, $3)", [ev, boss.userId, clock.toISOString()]);
    const kofi = await member('kofi');
    await join(org, kofi, 'member');
    for (const w of [boss, kofi]) expect((await call(w, 'GET', `/v1/events/${ev}`)).statusCode).toBe(200);
    const people: Who[] = [];
    for (let i = 0; i < 5; i++) people.push(await member(`v${i}`, i ? 'GH' : 'NG'));
    for (const w of people.slice(0, 4)) for (let i = 0; i < 2; i++) await call(w, 'GET', `/v1/events/${ev}`);
    const read = async () => (await call(boss, 'GET', `/v1/insights?org=${org}`)).json().numbers;
    expect(await read()).toMatchObject({ visitors: null, countries: null, orders: 0, repeat: 0 });
    await call(people[4]!, 'GET', `/v1/events/${ev}`);
    expect(await read()).toMatchObject({ visitors: 5, countries: 2 });
    const rows = await db.query<{ who: string }>('SELECT who FROM insight_visits');
    expect(rows).toHaveLength(5);
    expect(rows.some((r) => people.some((p) => r.who.includes(p.userId)))).toBe(false);
    later(200);
    expect(await sweepInsights(ctx())).toMatchObject({ removed: 5 });
  });
  it('counts paid orders, who came back and where to, in days and then in weeks', async () => {
    const { boss, org } = await world();
    const all = [];
    for (let i = 0; i < 7; i++) all.push(await member(`b${i}`));
    const old = new Date('2026-10-05T10:00:00Z');
    for (const b of all.slice(0, 5)) await sold(boss, b, old);
    for (const b of all.slice(0, 5)) await sold(boss, b);
    await sold(boss, all[5]!, clock, 'NG');
    await sold(boss, all[6]!, clock, 'GH', 'refunded');
    const r = (await call(boss, 'GET', `/v1/insights?org=${org}`)).json();
    expect(r).toMatchObject({ days: 30, from: '2026-11-02', to: '2026-12-01', numbers: { orders: 6, repeat: 5, countries: 2, byCountry: [{ country: 'GH', orders: 5 }], others: 1 } });
    expect(r.numbers.series).toHaveLength(30);
    expect(r.numbers.series.at(-1)).toEqual({ from: '2026-12-01', to: '2026-12-01', orders: 6 });
    const q = (await call(boss, 'GET', `/v1/insights?org=${org}&days=90`)).json().numbers;
    expect([q.orders, q.series.length, q.series.reduce((x: number, s: { orders: number }) => x + s.orders, 0)]).toEqual([11, 13, 11]);
    const own = (await call(boss, 'GET', `/v1/insights?org=${org}&from=2026-10-01&to=2026-10-10`)).json();
    expect([own.days, own.numbers.orders, own.numbers.repeat]).toEqual([null, 5, 0]);
    for (const bad of ['days=12', 'from=2026-12-01&to=2026-11-01', 'from=2025-01-01&to=2025-02-01', 'from=2026-11-31&to=2026-12-01']) expect((await call(boss, 'GET', `/v1/insights?org=${org}&${bad}`)).statusCode, bad).toBe(422);
    expect((await numbersOf(db, all[0]!.userId, '2026-11-02', '2026-12-01', 'test')).orders).toBe(0);
  });
});

describe('reports', () => {
  it('keep their numbers, are updated when asked, and open only for people they were shared with', async () => {
    const { boss, org } = await world();
    const [efe, abena, out] = [await member('efe'), await member('abena'), await member('out')];
    await join(org, efe, 'member');
    await join(org, abena, 'admin');
    await sold(boss, out);
    expect((await call(abena, 'POST', '/v1/insights/reports', { org, name: 'x' })).statusCode).toBe(404);
    expect((await call(boss, 'POST', '/v1/insights/reports', { org, name: 'Call +233 24 123 4567' })).json().field).toBe('name');
    const made = await call(boss, 'POST', '/v1/insights/reports', { org, name: '=December', days: 30 });
    expect(made.statusCode, made.body).toBe(201);
    const id = made.json().report.id;
    await sold(boss, efe);
    expect((await call(boss, 'GET', `/v1/insights/reports/${id}`)).json().report.numbers.orders).toBe(1);
    // Nobody else in the team sees sales, not even an admin, until the owner shares the report.
    expect((await call(abena, 'GET', `/v1/insights?org=${org}`)).json()).toMatchObject({ numbers: null, list: [] });
    expect((await call(efe, 'GET', `/v1/insights/reports/${id}`)).statusCode).toBe(404);
    expect((await call(boss, 'PUT', `/v1/insights/shares/${id}`, { people: [out.userId] })).json().field).toBe('people');
    expect((await call(boss, 'PUT', `/v1/insights/shares/${id}`, { people: [efe.userId] })).json().sharedWith).toEqual([efe.userId]);
    await call(boss, 'PUT', `/v1/insights/shares/${id}`, { people: [efe.userId] });
    expect(await told(efe, 'report-shared')).toBe(1);
    expect((await call(efe, 'GET', `/v1/insights?org=${org}`)).json().list).toMatchObject([{ id, kind: 'report', sharedWith: null }]);
    expect((await call(efe, 'PUT', `/v1/insights/reports/${id}`, { name: 'Mine' })).statusCode).toBe(404);
    later(2);
    expect((await call(boss, 'PUT', `/v1/insights/reports/${id}`, { renew: true })).json().report).toMatchObject({ to: '2026-12-03', numbers: { orders: 2 } });
    const file = await call(efe, 'GET', `/v1/insights/reports/${id}/file`);
    expect(file.headers['content-type']).toContain('text/csv');
    expect(file.body).toContain('"\'=December"');
    expect(file.body).not.toContain(efe.userId);
    // Someone who leaves the team loses it; a new owner never sees what the one before sold.
    await call(efe, 'DELETE', `/v1/orgs/${org}/people/me`);
    expect((await call(efe, 'GET', `/v1/insights/reports/${id}`)).statusCode).toBe(404);
    await call(boss, 'DELETE', `/v1/insights/reports/${id}`);
    expect(await db.query('SELECT 1 FROM insight_shares')).toHaveLength(0);
  });
});

describe('YuhInsights Trends', () => {
  it('shows an order and a direction where five people are behind it, and only to a business that has it', async () => {
    const { boss, org } = await world();
    const post = async (w: Who, topic: string, at: string) => db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at, topic) VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 30, 720, 1280, '{}', $3, $3, $4)", [newId('video'), w.userId, at, topic]);
    const all = [];
    for (let i = 0; i < 6; i++) all.push(await member(`t${i}`, i < 5 ? 'GH' : 'NG'));
    for (const w of all) await post(w, 'Jollof', '2026-11-20');
    for (const w of all.slice(0, 5)) await post(w, 'jollof', '2026-10-20');
    for (const w of all.slice(0, 4)) await post(w, 'Kente', '2026-11-20');
    await sweepInsights(ctx());
    const read = async (country = '') => (await call(boss, 'GET', `/v1/insights/trends?org=${org}&country=${country}`)).json();
    expect(await read()).toMatchObject({ open: false, kinds: { topics: [] } });
    const price = (await call(boss, 'GET', `/v1/pay/price?kind=trends&id=${org}`)).json();
    expect(price.amountMinor).toBeGreaterThan(0);
    const o = (await call(boss, 'POST', '/v1/pay/orders', { kind: 'trends', id: org, key: 'trends-key-1', seenMinor: price.amountMinor })).json();
    pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
    expect((await call(boss, 'GET', `/v1/pay/orders/${o.orderId}`)).json().status).toBe('paid');
    expect((await read()).kinds.topics).toEqual([{ name: 'Jollof', level: 'growing' }]);
    expect((await read('GH')).kinds.topics).toEqual([{ name: 'Jollof', level: 'steady' }]);
    expect(await read('NG')).toMatchObject({ open: true, kinds: { topics: [] } });
    expect(JSON.stringify(await read())).not.toMatch(/"n"|"before"|"counts?"/);
    await db.query("UPDATE sessions SET expires_at = '2027-06-01'");
    later(40);
    expect((await read()).open).toBe(false);
  });
});

const ASK = [
  { ask: 'What do you cook with most?', kind: 'one', options: ['Gas', 'Wood', 'Electric'] },
  { ask: 'How easy is it?', kind: 'scale' },
  { ask: 'What would help?', kind: 'words', skip: true },
];
const SURVEY = { title: 'How you cook at home', purpose: 'We make pots, and want to know what people cook with before we design the next one.', lang: 'en', countries: ['GH', 'NG'], questions: ASK, minutes: 5, hourCents: 1200, people: 6, openDays: 7 };
type World = Awaited<ReturnType<typeof world>>;
async function ready(w: World, over: object = {}, act: object = {}): Promise<string> {
  const r = await call(w.boss, 'POST', '/v1/surveys', { org: w.org, ...SURVEY, ...over });
  expect(r.statusCode, r.body).toBe(201);
  const id = r.json().survey.id as string;
  await call(w.boss, 'POST', `/v1/surveys/${id}/send`);
  const at = (await call(w.staff, 'GET', '/internal/v1/surveys')).json().items.find((i: { id: string }) => i.id === id).at;
  expect((await call(w.staff, 'POST', `/internal/v1/surveys/${id}`, { did: 'approve', at, ...act })).statusCode).toBe(200);
  return id;
}
let keys = 0;
async function payFor(w: World, id: string, cents: number) {
  const p = (await call(w.boss, 'GET', `/v1/pay/price?kind=survey&id=${id}`)).json();
  expect(p.amountMinor).toBe(cents);
  const o = (await call(w.boss, 'POST', '/v1/pay/orders', { kind: 'survey', id, key: `survey-key-${++keys}`, seenMinor: p.amountMinor })).json();
  pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
  expect((await call(w.boss, 'GET', `/v1/pay/orders/${o.orderId}`)).json().status).toBe('paid');
  return o.orderId as string;
}
async function answer(w: Who, id: string, answers: unknown[] = [0, 4, 'A lid that fits'], seconds = 200) {
  const s = await call(w, 'POST', `/v1/surveys/${id}/start`, { agree: true });
  expect(s.statusCode, s.body).toBe(200);
  wait(seconds);
  const r = await call(w, 'POST', `/v1/surveys/takes/${s.json().take.id}/send`, { answers });
  expect(r.statusCode, r.body).toBe(200);
  return r.json().take as { id: string; state: string };
}
const crowd = async (k: number, country = 'GH', name = 'p') => {
  const out = [];
  for (let i = 0; i < k; i++) out.push(await member(`${name}${i}`, country));
  return out;
};
const unused = async () => Number((await db.query<{ n: string }>("SELECT coalesce(sum(amount_minor), 0) AS n FROM pay_ledger WHERE account = 'yuhshi:surveys-unused'"))[0]!.n);
const seen = async (w: World, id: string, q = '') => (await call(w.boss, 'GET', `/v1/insights/surveys/${id}${q}`)).json().results;

describe('making a survey', () => {
  it('is refused where it asks for too much, too little pay or contact details, and counts the time itself', async () => {
    const w = await world();
    const out = await member('out');
    expect((await call(out, 'POST', '/v1/surveys', { org: w.org, ...SURVEY })).statusCode).toBe(404);
    for (const [field, value] of [['hourCents', 700], ['people', 4], ['openDays', 5], ['countries', ['XX']], ['minutes', 0], ['purpose', 'Write to me on WhatsApp +233 24 123 4567 about pots please.'], ['questions', [{ ask: 'Which?', kind: 'one', options: ['A', 'a'] }]], ['questions', [{ ask: 'Mail me at a@b.com', kind: 'words' }]], ['questions', [{ ask: 'x', kind: 'essay' }]]] as const)
      expect((await call(w.boss, 'POST', '/v1/surveys', { org: w.org, ...SURVEY, [field]: value })).json().field, field).toBe(field);
    expect((await call(w.boss, 'POST', '/v1/surveys', { org: w.org, ...SURVEY, people: 1000, hourCents: 10000, minutes: 30 })).json().field).toBe('people');
    const s = (await call(w.boss, 'POST', '/v1/surveys', { org: w.org, ...SURVEY, minutes: 1 })).json().survey;
    expect(s).toMatchObject({ minutes: 2, payCents: 40, feeCents: 14, totalCents: 324, state: 'draft' });
    const empty = (await call(w.boss, 'POST', '/v1/surveys', { org: w.org, title: 'Pots' })).json().survey.id;
    expect((await call(w.boss, 'POST', `/v1/surveys/${empty}/send`)).json().field).toBe('title');
  });
  it('is read by a person first, exactly as it stands, and a checked non-profit pays the lower fee', async () => {
    const w = await world('nonprofit');
    const id = (await call(w.boss, 'POST', '/v1/surveys', { org: w.org, ...SURVEY, registered: 'Ghana register, CG 12345' })).json().survey.id;
    await call(w.boss, 'POST', `/v1/surveys/${id}/send`);
    const desk = async () => (await call(w.staff, 'GET', '/internal/v1/surveys')).json().items[0];
    const first = await desk();
    expect(first).toMatchObject({ registered: 'Ghana register, CG 12345', lowFee: false, flags: [], canAct: true });
    wait(5);
    await call(w.boss, 'PUT', `/v1/surveys/${id}`, { questions: [...ASK, { ask: 'What is your phone number?', kind: 'words' }] });
    expect((await call(w.staff, 'POST', `/internal/v1/surveys/${id}`, { did: 'approve', at: first.at })).statusCode).toBe(409);
    expect((await desk()).flags).toEqual(['identity']);
    await call(w.staff, 'POST', `/internal/v1/surveys/${id}`, { did: 'decline', reason: 'identity', at: (await desk()).at });
    expect(await told(w.boss, 'survey-answered')).toBe(1);
    await call(w.boss, 'PUT', `/v1/surveys/${id}`, { questions: ASK });
    await call(w.boss, 'POST', `/v1/surveys/${id}/send`);
    await call(w.staff, 'POST', `/internal/v1/surveys/${id}`, { did: 'approve', lowFee: true, at: (await desk()).at });
    expect((await call(w.boss, 'GET', `/v1/surveys/${id}/edit`)).json().survey).toMatchObject({ state: 'ready', payCents: 100, feeCents: 25, lowFee: true });
    // A change after the check has to be checked again before it can be paid.
    await call(w.boss, 'PUT', `/v1/surveys/${id}`, { people: 10 });
    expect((await call(w.boss, 'GET', `/v1/pay/price?kind=survey&id=${id}`)).statusCode).toBe(409);
  });
});

describe('answering', () => {
  it('shows it only to people it is for, once, with everything said before the start', async () => {
    const w = await world();
    const id = await ready(w);
    const ama = await member('ama');
    const list = async (x: Who) => (await call(x, 'GET', '/v1/surveys')).json().items;
    expect(await list(ama)).toEqual([]);
    await payFor(w, id, 810);
    expect(await list(ama)).toMatchObject([{ id, business: 'Adom Foods', minutes: 5, payCents: 100, questions: 3 }]);
    const far = await member('far', 'FR');
    expect(await list(far)).toEqual([]);
    expect(await list(w.boss)).toEqual([]);
    expect((await call(far, 'GET', `/v1/surveys/${id}`)).json().survey.cannot).toBe('country');
    const young = await member('young');
    await db.query('UPDATE users SET age_checked_at = NULL WHERE id = $1', [young.userId]);
    expect((await call(young, 'POST', `/v1/surveys/${id}/start`, { agree: true })).json().code).toBe('ageCheckNeeded');
    const one = (await call(ama, 'GET', `/v1/surveys/${id}`)).json().survey;
    expect(one).toMatchObject({ cannot: null, words: true, take: null });
    expect(one.ask).toBeUndefined();
    expect((await call(ama, 'POST', `/v1/surveys/${id}/start`)).json().field).toBe('agree');
    const s = (await call(ama, 'POST', `/v1/surveys/${id}/start`, { agree: true })).json();
    expect(s.ask).toHaveLength(3);
    wait(100);
    expect((await call(ama, 'POST', `/v1/surveys/takes/${s.take.id}/send`, { answers: [0, 9] })).json().field).toBe('q1');
    expect((await call(ama, 'POST', `/v1/surveys/takes/${s.take.id}/send`, { answers: [0, 3, 'Call me +233 24 123 4567'] })).json().field).toBe('q2');
    expect((await call(ama, 'POST', `/v1/surveys/takes/${s.take.id}/send`, { answers: [0, 3] })).json().take.state).toBe('sent');
    expect((await call(ama, 'POST', `/v1/surveys/${id}/start`, { agree: true })).statusCode).toBe(409);
    expect((await call(far, 'POST', `/v1/surveys/takes/${s.take.id}/send`, { answers: [] })).statusCode).toBe(404);
    expect(await list(ama)).toEqual([]);
  });
  it('gives the last place to one person, and keeps nothing of someone who stops', async () => {
    const w = await world();
    const id = await ready(w, { people: 5 });
    await payFor(w, id, 675);
    const all = await crowd(6);
    for (const p of all.slice(0, 4)) await answer(p, id);
    const t = (await call(all[4]!, 'POST', `/v1/surveys/${id}/start`, { agree: true })).json().take;
    expect((await call(all[5]!, 'POST', `/v1/surveys/${id}/start`, { agree: true })).statusCode).toBe(409);
    await call(all[4]!, 'DELETE', `/v1/surveys/takes/${t.id}`);
    expect((await call(all[4]!, 'POST', `/v1/surveys/takes/${t.id}/send`, { answers: [0, 1] })).statusCode).toBe(409);
    await answer(all[5]!, id);
    expect(await sweepSurveys(ctx())).toMatchObject({ closed: 1 });
    expect(await told(w.boss, 'survey-answered')).toBe(2);
  });
});

describe('the results', () => {
  it('come in fives, without anyone in them, and a country only when nobody can be worked out', async () => {
    const w = await world();
    const id = await ready(w, { people: 20 });
    await payFor(w, id, 2700);
    const [gh, ng] = [await crowd(6), await crowd(3, 'NG', 'q')];
    for (const p of gh.slice(0, 4)) await answer(p, id);
    expect(await seen(w, id)).toMatchObject({ answered: 4, shown: 0, totals: null });
    await answer(gh[4]!, id, [1, 5, null]);
    await answer(gh[5]!, id, [2, 1, 'Zinc']);
    const five = await seen(w, id);
    expect(five).toMatchObject({ answered: 6, shown: 5, countries: [] });
    expect(five.totals[0]).toMatchObject({ answered: 5, counts: [4, 1, 0] });
    expect(JSON.stringify(five)).not.toMatch(/usr_|svt_|Zinc/);
    for (const p of ng) await answer(p, id);
    expect((await call(w.boss, 'POST', `/v1/surveys/${id}/close`)).json().survey.state).toBe('closed');
    // Six from Ghana and three from Nigeria: showing Ghana would give the three away.
    expect(await seen(w, id)).toMatchObject({ shown: 9, countries: [] });
    const efe = await member('efe');
    await join(w.org, efe, 'member');
    expect((await call(efe, 'GET', `/v1/insights/surveys/${id}`)).statusCode).toBe(404);
    await call(w.boss, 'PUT', `/v1/insights/shares/${id}`, { people: [efe.userId] });
    expect((await call(efe, 'GET', `/v1/insights/surveys/${id}`)).json()).toMatchObject({ survey: { manage: false, sharedWith: null }, results: { shown: 9 } });
  });
  it('splits by country when every group is large enough, and keeps only totals after a year', async () => {
    const w = await world();
    const id = await ready(w, { people: 10 });
    await payFor(w, id, 1350);
    for (const p of await crowd(5)) await answer(p, id, [0, 5, null]);
    for (const p of await crowd(5, 'NG', 'q')) await answer(p, id, [1, 2, null]);
    await sweepSurveys(ctx());
    expect((await seen(w, id)).countries).toEqual([{ country: 'GH', answered: 5 }, { country: 'NG', answered: 5 }]);
    expect((await seen(w, id, '?country=NG')).totals[0].counts).toEqual([0, 5, 0]);
    later(4);
    await sweepSurveys(ctx());
    later(366);
    expect(await sweepSurveys(ctx())).toMatchObject({ forgotten: 1 });
    expect(await db.query('SELECT 1 FROM survey_takes WHERE answers IS NOT NULL OR country IS NOT NULL')).toHaveLength(0);
    expect((await db.query<{ t: Array<{ counts: number[] }> }>('SELECT totals AS t FROM surveys WHERE id = $1', [id]))[0]!.t[0]!.counts).toEqual([5, 5, 0]);
  });
});

describe('the money', () => {
  it('pays everyone in full after three days, and gives back the places nobody filled', async () => {
    const w = await world();
    const id = await ready(w, { people: 10 });
    const order = await payFor(w, id, 1350);
    const all = await crowd(6);
    for (const p of all) await answer(p, id);
    expect(await sweepSurveys(ctx())).toMatchObject({ paid: 0 });
    later(4);
    expect(await sweepSurveys(ctx())).toMatchObject({ paid: 6 });
    expect((await readyMoney(db, all[0]!.userId)).sales).toBe(100);
    expect(await told(all[0]!, 'survey-moved')).toBe(1);
    expect(await sweepSurveys(ctx())).toMatchObject({ paid: 0 });
    later(4);
    expect(await sweepSurveys(ctx())).toMatchObject({ closed: 1, back: 1 });
    // Four places at $1.35 went back; the six stay paid.
    expect((await db.query<{ status: string; b: number }>('SELECT status, back_minor AS b FROM pay_orders WHERE id = $1', [order]))[0]).toMatchObject({ b: 540 });
    expect(await unused()).toBe(0);
    expect((await readyMoney(db, all[5]!.userId)).sales).toBe(100);
    expect(Number((await db.query<{ n: string }>('SELECT sum(amount_minor) AS n FROM pay_ledger'))[0]!.n)).toBe(0);
  });
  it('stays open once more when too few came, then pays them and gives back the rest, the fee too', async () => {
    const w = await world();
    const id = await ready(w);
    const order = await payFor(w, id, 810);
    for (const p of await crowd(2)) await answer(p, id);
    expect((await call(w.boss, 'POST', `/v1/surveys/${id}/close`)).statusCode).toBe(409);
    later(8);
    expect(await sweepSurveys(ctx())).toMatchObject({ closed: 0, paid: 2 });
    later(7);
    expect(await sweepSurveys(ctx())).toMatchObject({ closed: 1, back: 1 });
    expect((await db.query<{ b: number }>('SELECT back_minor AS b FROM pay_orders WHERE id = $1', [order]))[0]!.b).toBe(610);
    expect(await unused()).toBe(0);
    expect((await seen(w, id)).totals).toBeNull();
  });
  it('lets a person look at answers nobody could have read for, and another at an appeal', async () => {
    const w = await world();
    const id = await ready(w, { people: 5 });
    await payFor(w, id, 675);
    const [ama, kojo] = await crowd(2);
    const fast = await answer(ama!, id, [0, 1, 'asdf'], 5);
    expect(fast.state).toBe('look');
    const slow = await answer(kojo!, id, [0, 1, 'rude words']);
    expect((await call(w.boss, 'POST', `/v1/surveys/${id}/look`, { question: 2, words: 'rude words' })).statusCode).toBe(200);
    const desk = (await call(w.staff, 'GET', '/internal/v1/surveys')).json();
    expect(desk.answers.map((a: { signs: string[] }) => a.signs)).toEqual([['fast'], ['reported']]);
    expect(JSON.stringify(desk.answers)).not.toContain(ama!.userId);
    expect((await call(w.staff, 'POST', `/internal/v1/surveys/answers/${fast.id}`, { did: 'refuse' })).json().field).toBe('reason');
    await call(w.staff, 'POST', `/internal/v1/surveys/answers/${fast.id}`, { did: 'refuse', reason: 'notRead' });
    await call(w.staff, 'POST', `/internal/v1/surveys/answers/${slow.id}`, { did: 'pay' });
    expect((await readyMoney(db, kojo!.userId)).sales).toBe(100);
    expect((await call(ama!, 'GET', '/v1/surveys/mine')).json().items[0]).toMatchObject({ state: 'refused', reason: 'notRead' });
    expect((await call(ama!, 'POST', `/v1/surveys/takes/${fast.id}/appeal`, { words: 'I read fast; every answer is mine.' })).json().take.state).toBe('appealed');
    expect((await call(w.staff, 'POST', `/internal/v1/surveys/answers/${fast.id}`, { did: 'pay' })).statusCode).toBe(403);
    const other = await staffer('other');
    await call(other, 'POST', `/internal/v1/surveys/answers/${fast.id}`, { did: 'pay' });
    expect((await readyMoney(db, ama!.userId)).sales).toBe(100);
  });
  it('is never read or decided by someone in the business, and a stopped survey still pays', async () => {
    const w = await world();
    const id = await ready(w);
    await payFor(w, id, 810);
    const all = await crowd(5);
    for (const p of all) await answer(p, id);
    await call(all[0]!, 'POST', `/v1/surveys/${id}/report`, { reason: 'scam' });
    const at = async () => (await call(w.staff, 'GET', '/internal/v1/surveys')).json().items[0]?.at;
    await join(w.org, w.staff, 'member');
    expect((await call(w.staff, 'POST', `/internal/v1/surveys/${id}`, { did: 'decline', reason: 'misleading', at: await at() })).statusCode).toBe(403);
    const other = await staffer('other');
    expect((await call(other, 'POST', `/internal/v1/surveys/${id}`, { did: 'decline', reason: 'misleading', at: await at() })).statusCode).toBe(200);
    later(4);
    expect(await sweepSurveys(ctx())).toMatchObject({ paid: 5, back: 1 });
    expect(await unused()).toBe(0);
  });
  it('forgets someone’s answers when they ask or leave, and a business that closes pays everyone', async () => {
    const w = await world();
    const id = await ready(w);
    await payFor(w, id, 810);
    const all = await crowd(6);
    const takes = [];
    for (const p of all.slice(0, 5)) takes.push(await answer(p, id));
    await call(all[0]!, 'DELETE', `/v1/surveys/takes/${takes[0]!.id}`);
    await db.transaction((tx) => leaveSurveys(tx, all[1]!.userId));
    expect(await db.query('SELECT 1 FROM survey_takes WHERE answers IS NOT NULL')).toHaveLength(3);
    await db.query("UPDATE sessions SET confirmed_until = $1 WHERE user_id = $2", [new Date(clock.getTime() + 600_000).toISOString(), w.boss.userId]);
    const r = await call(w.boss, 'DELETE', `/v1/orgs/${w.org}`);
    expect(r.statusCode, r.body).toBe(200);
    later(4);
    await sweepSurveys(ctx());
    expect((await readyMoney(db, all[2]!.userId)).sales).toBe(100);
  });
});
