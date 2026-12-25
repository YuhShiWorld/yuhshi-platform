/** Finding talent (registers/talent.v1.json) and user tests (registers/insights.v1.json test): projects, answers, quotes; something to try, tasks, and how they went. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { closeOrg } from '../src/orgs';
import { sweepSurveys } from '../src/surveys';
import { leaveTalent, sweepTalent } from '../src/talent';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
let files: MemoryFileStore;
const ctx = () => ({ db, files, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test' }) as unknown as AppContext;
const later = (days: number) => void (clock = new Date(clock.getTime() + days * 86_400_000));
const wait = (seconds: number) => void (clock = new Date(clock.getTime() + seconds * 1000));
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  files = new MemoryFileStore();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', files });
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

const OFFER = { category: 'design', title: 'Labels people read', about: 'I draw labels for food and drink, in Twi and English, ready for the printer.', languages: ['en'], from: 4000, days: 5 };
/** Someone whose service was checked and shows on YuhWork. */
async function maker(name: string, staff: Who, over: object = {}): Promise<Who & { service: string }> {
  const m = await member(name);
  await call(m, 'POST', '/v1/work/offers/rules');
  await db.query('INSERT INTO market_sellers (user_id, identity_at, payout_at, approved_at) VALUES ($1, $2, $2, $2)', [m.userId, clock.toISOString()]);
  const id = (await call(m, 'POST', '/v1/work/offers', { ...OFFER, ...over })).json().service.id as string;
  await call(m, 'POST', `/v1/work/offers/${id}/send`);
  expect((await call(staff, 'POST', `/internal/v1/work/services/${id}`, { approve: true })).statusCode).toBe(200);
  return { ...m, service: id };
}
const PROJECT = { title: 'Labels for six pepper sauces', brief: 'We bottle six sauces and need a label for each, in Twi and English, ready to print.', lang: 'en', category: 'design', languages: ['en'], people: 2, budget: 12000, wantedDays: 14, openDays: 7 };
type World = Awaited<ReturnType<typeof world>>;
const desk = async (w: World) => (await call(w.staff, 'GET', '/internal/v1/talent')).json();
async function opened(w: World, over: object = {}): Promise<string> {
  const r = await call(w.boss, 'POST', '/v1/talent/projects', { org: w.org, ...PROJECT, ...over });
  expect(r.statusCode, r.body).toBe(201);
  const id = r.json().project.id as string;
  expect((await call(w.boss, 'POST', `/v1/talent/projects/${id}/send`)).json().project.state).toBe('team');
  const at = (await desk(w)).items.find((i: { id: string }) => i.id === id).at;
  expect((await call(w.staff, 'POST', `/internal/v1/talent/${id}`, { did: 'approve', at })).statusCode).toBe(200);
  return id;
}
const WORDS = 'I would start with the hottest one, so the rest follow from it. Two rounds of drawings.';
const reply = (m: Who & { service: string }, id: string, over: object = {}) => call(m, 'POST', `/v1/talent/projects/${id}/answer`, { service: m.service, words: WORDS, ...over });

describe('posting a project', () => {
  it('is for a business’s owner and admins, refuses contact details and wrong amounts, and a person reads it as it stands', async () => {
    const w = await world();
    const [kofi, out] = [await member('kofi'), await member('out')];
    await join(w.org, kofi, 'member');
    for (const x of [kofi, out]) expect((await call(x, 'POST', '/v1/talent/projects', { org: w.org, ...PROJECT })).statusCode).toBe(404);
    for (const [field, value] of [['brief', 'Write to me on WhatsApp +233 24 123 4567 about the labels.'], ['budget', 100], ['budget', 2000000], ['people', 0], ['people', 21], ['category', 'plumbing'], ['languages', ['xx']], ['wantedDays', 5], ['openDays', 90]] as const)
      expect((await call(w.boss, 'POST', '/v1/talent/projects', { org: w.org, ...PROJECT, [field]: value })).json().field, field).toBe(field);
    const empty = (await call(w.boss, 'POST', '/v1/talent/projects', { org: w.org })).json().project;
    expect((await call(w.boss, 'POST', `/v1/talent/projects/${empty.id}/send`)).json().field).toBe('title');
    await call(w.boss, 'PUT', `/v1/talent/projects/${empty.id}`, { ...PROJECT, brief: 'We want a woman under 30 for an unpaid trial day, full-time after that.' });
    await call(w.boss, 'POST', `/v1/talent/projects/${empty.id}/send`);
    const item = (await desk(w)).items[0];
    expect(item).toMatchObject({ business: 'Adom Foods', canAct: true, flags: ['personal', 'employment', 'unpaid'] });
    expect((await call(w.staff, 'POST', `/internal/v1/talent/${item.id}`, { did: 'decline', at: item.at })).json().field).toBe('reason');
    await call(w.staff, 'POST', `/internal/v1/talent/${item.id}`, { did: 'decline', reason: 'personal', note: 'Say what they should be able to do.', at: item.at });
    expect(await told(w.boss, 'project-moved')).toBe(1);
    wait(5);
    expect((await call(w.boss, 'PUT', `/v1/talent/projects/${item.id}`, PROJECT)).json().project).toMatchObject({ state: 'draft', note: 'Say what they should be able to do.' });
    await call(w.boss, 'POST', `/v1/talent/projects/${item.id}/send`);
    const again = (await desk(w)).items[0];
    wait(5);
    await call(w.boss, 'PUT', `/v1/talent/projects/${item.id}`, { people: 3 });
    expect((await call(w.staff, 'POST', `/internal/v1/talent/${item.id}`, { did: 'approve', at: again.at })).statusCode).toBe(409);
    await join(w.org, w.staff, 'member');
    expect((await call(w.staff, 'POST', `/internal/v1/talent/${item.id}`, { did: 'approve', at: (await desk(w)).items[0].at })).statusCode).toBe(403);
  });
  it('shows open ones to people, their own kind of work first, and never across a block', async () => {
    const w = await world();
    const [design, voice] = [await opened(w), await opened(w, { category: 'voice', title: 'A voice for our radio spot' })];
    const ama = await maker('ama', w.staff);
    const list = async (x: Who) => (await call(x, 'GET', '/v1/talent/projects')).json();
    expect((await list(ama)).items.map((p: { id: string }) => p.id)).toEqual([design, voice]);
    const none = await member('new');
    expect(await list(none)).toMatchObject({ offers: false, answers: [] });
    expect((await call(none, 'GET', `/v1/talent/projects/${design}`)).json().project).toMatchObject({ cannot: 'service', services: [], people: 2, budget: 12000 });
    expect((await call(w.boss, 'GET', `/v1/talent/projects/${design}`)).json().project.cannot).toBe('own');
    expect((await call(w.boss, 'PUT', `/v1/talent/projects/${design}`, { people: 5 })).statusCode).toBe(409);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [w.boss.userId, ama.userId, clock.toISOString()]);
    expect((await list(ama)).items).toEqual([]);
    expect((await call(ama, 'GET', `/v1/talent/projects/${design}`)).statusCode).toBe(404);
  });
});

describe('answering a project', () => {
  it('needs a service of their own that shows, honest words, and once each; the business is told once until it looks', async () => {
    const w = await world();
    const id = await opened(w);
    const [ama, efua, yaw] = [await maker('ama', w.staff), await maker('efua', w.staff), await maker('yaw', w.staff)];
    expect((await reply(ama, id, { service: efua.service })).json().field).toBe('service');
    expect((await reply(ama, id, { words: 'Me!' })).json().field).toBe('words');
    expect((await reply(ama, id, { words: 'See my work at www.ama-draws.com and write to me there please.' })).json().field).toBe('words');
    const before = await told(w.boss, 'project-moved');
    expect((await reply(ama, id)).statusCode).toBe(201);
    expect((await reply(ama, id)).statusCode).toBe(409);
    wait(60);
    await reply(efua, id);
    expect(await told(w.boss, 'project-moved')).toBe(before + 1);
    const seen = async () => (await call(w.boss, 'GET', `/v1/talent/projects/${id}/answers`)).json().answers;
    expect(await seen()).toMatchObject([{ state: 'sent', words: WORDS, isNew: true, service: 'Labels people read', from: 4000, person: { username: null, displayName: 'ama' } }, { person: { displayName: 'efua' } }]);
    expect((await seen())[0].isNew).toBe(false);
    wait(60);
    await reply(yaw, id);
    expect(await told(w.boss, 'project-moved')).toBe(before + 2);
    // Taken back: gone for the business, and it can be sent again.
    const mine = (await call(yaw, 'GET', '/v1/talent/projects')).json().answers[0];
    expect((await call(ama, 'DELETE', `/v1/talent/answers/${mine.id}`)).statusCode).toBe(404);
    expect((await call(yaw, 'DELETE', `/v1/talent/answers/${mine.id}`)).statusCode).toBe(200);
    expect(await seen()).toHaveLength(2);
    expect((await reply(yaw, id)).statusCode).toBe(201);
    // Nobody else ever hears who or how many.
    expect(JSON.stringify((await call(ama, 'GET', `/v1/talent/projects/${id}`)).json())).not.toContain('efua');
    expect((await call(ama, 'GET', `/v1/talent/projects/${id}/answers`)).statusCode).toBe(404);
  });
  it('asking for a quote makes ordinary YuhWork; the others hear when it is a no or the project ends', async () => {
    const w = await world();
    const id = await opened(w);
    const [ama, efua, yaw] = [await maker('ama', w.staff), await maker('efua', w.staff), await maker('yaw', w.staff)];
    for (const x of [ama, efua, yaw]) await reply(x, id);
    const [a, e] = (await call(w.boss, 'GET', `/v1/talent/projects/${id}/answers`)).json().answers;
    const asked = (await call(w.boss, 'POST', `/v1/talent/answers/${a.id}/ask`)).json();
    expect((await call(w.boss, 'POST', `/v1/talent/answers/${a.id}/ask`)).json().jobId).toBe(asked.jobId);
    const job = (await call(ama, 'GET', `/v1/work/jobs/${asked.jobId}`)).json().job;
    expect(job).toMatchObject({ state: 'asked', role: 'seller', budget: 12000, wantedDays: 14, title: 'Labels people read' });
    expect(job.brief).toBe(`${PROJECT.title}\n\n${PROJECT.brief}`);
    expect(await told(ama, 'work-moved')).toBe(1);
    expect(await told(ama, 'project-moved')).toBe(0);
    await call(w.boss, 'POST', `/v1/talent/answers/${e.id}/no`);
    expect(await told(efua, 'project-moved')).toBe(1);
    expect((await call(w.boss, 'POST', `/v1/talent/answers/${e.id}/ask`)).statusCode).toBe(409);
    later(8);
    expect(await sweepTalent(ctx())).toEqual({ closed: 1, removed: 0 });
    expect(await told(yaw, 'project-moved')).toBe(1);
    expect((await call(yaw, 'GET', `/v1/talent/projects/${id}`)).json().project.answer.state).toBe('closed');
    later(91);
    expect(await sweepTalent(ctx())).toEqual({ closed: 0, removed: 3 });
    expect(await db.query('SELECT 1 FROM work_jobs WHERE id = $1', [asked.jobId])).toHaveLength(1);
  });
  it('someone who leaves takes their answers along, and a business that closes ends its projects', async () => {
    const w = await world();
    const id = await opened(w);
    const [ama, efua] = [await maker('ama', w.staff), await maker('efua', w.staff)];
    for (const x of [ama, efua]) await reply(x, id);
    await leaveTalent(db, ama.userId);
    expect((await call(w.boss, 'GET', `/v1/talent/projects/${id}/answers`)).json().answers).toHaveLength(1);
    wait(60);
    expect((await call(efua, 'POST', `/v1/talent/projects/${id}/report`, { reason: 'scam' })).statusCode).toBe(200);
    expect((await desk(w)).items).toMatchObject([{ id, state: 'open', reports: [{ reason: 'scam' }] }]);
    await closeOrg(db, w.org, clock);
    expect(await told(efua, 'project-moved')).toBe(1);
    expect((await call(efua, 'GET', '/v1/talent/projects')).json().items).toEqual([]);
  });
});

const TEST = {
  kind: 'test', title: 'Order a sauce on our new page', purpose: 'We are changing our shop page and want to see where people get stuck before it opens.', lang: 'en', countries: [], minutes: 5, hourCents: 1200, people: 5, openDays: 7, address: 'https://try.adom-foods.example/new',
  questions: [{ ask: 'Find the hottest sauce', kind: 'task' }, { ask: 'Put two bottles in the basket', kind: 'task' }, { ask: 'What held you up?', kind: 'words', skip: true }],
};
const picture = async () => {
  const data = new Uint8Array(390 * 844 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([51, 85, 170, 255], i);
  return Buffer.from(await encodePng({ data, width: 390, height: 844 })).toString('base64');
};
describe('a user test', () => {
  it('needs something to try and a task, takes only protected addresses, and a survey takes neither', async () => {
    const w = await world();
    const make = async (over: object) => (await call(w.boss, 'POST', '/v1/surveys', { org: w.org, ...TEST, ...over })).json();
    for (const address of ['http://adom.example', 'nothing', 'https://ama:secret@adom.example']) expect((await make({ address })).field, address).toBe('address');
    expect((await make({ questions: Array.from({ length: 11 }, () => TEST.questions[0]) })).field).toBe('questions');
    expect((await make({ kind: 'survey' })).field).toBe('questions');
    const plain = (await make({ kind: 'survey', questions: [TEST.questions[2]] })).survey;
    expect(plain).toMatchObject({ kind: 'survey', address: null });
    const bare = (await make({ address: '' })).survey;
    expect(bare).toMatchObject({ kind: 'test', missing: ['try'] });
    expect((await call(w.boss, 'POST', `/v1/surveys/${bare.id}/send`)).json().field).toBe('try');
    expect((await call(w.boss, 'POST', `/v1/surveys/${plain.id}/pictures`, { data: await picture() })).statusCode).toBe(409);
    const withOne = (await call(w.boss, 'POST', `/v1/surveys/${bare.id}/pictures`, { data: await picture() })).json().survey;
    expect(withOne).toMatchObject({ missing: [], pictures: [{ status: 'shown', width: 390, height: 844 }] });
    const url = `/v1/surveys/${bare.id}/pictures/${withOne.pictures[0].id}`;
    expect((await call(w.boss, 'GET', url)).headers['content-type']).toBe('image/webp');
    const out = await member('out');
    expect((await call(out, 'GET', url)).statusCode).toBe(404);
    await call(w.boss, 'PUT', `/v1/surveys/${bare.id}`, { questions: [TEST.questions[2]] });
    expect((await call(w.boss, 'POST', `/v1/surveys/${bare.id}/send`)).json().field).toBe('questions');
    expect((await call(w.boss, 'DELETE', url)).json().survey.pictures).toEqual([]);
    // An address YuhCheck blocks never gets as far as a person.
    await db.query("INSERT INTO check_sites (host, verdict, why, by_id, at) VALUES ('adom-foods.example', 'blocked', 'phishing', $2, $1)", [clock.toISOString(), w.staff.userId]);
    const bad = (await make({})).survey;
    expect((await call(w.boss, 'POST', `/v1/surveys/${bad.id}/send`)).json().field).toBe('address');
  });
  it('goes the whole way of a survey: read, paid, tried, answered, and shown as how each task went', async () => {
    const w = await world();
    const made = (await call(w.boss, 'POST', '/v1/surveys', { org: w.org, ...TEST, questions: [...TEST.questions, { ask: 'Sign in with your own account', kind: 'task' }] })).json().survey;
    await call(w.boss, 'POST', `/v1/surveys/${made.id}/pictures`, { data: await picture() });
    await call(w.boss, 'POST', `/v1/surveys/${made.id}/send`);
    const item = async () => (await call(w.staff, 'GET', '/internal/v1/surveys')).json().items[0];
    expect(await item()).toMatchObject({ kind: 'test', address: TEST.address, flags: ['unsafe'], pictures: [{ status: 'shown' }] });
    expect((await call(w.staff, 'GET', `/internal/v1/surveys/${made.id}/pictures/${(await item()).pictures[0].id}`)).statusCode).toBe(200);
    wait(5);
    await call(w.boss, 'PUT', `/v1/surveys/${made.id}`, { questions: TEST.questions });
    expect((await call(w.staff, 'POST', `/internal/v1/surveys/${made.id}`, { did: 'approve', at: (await item()).at })).statusCode).toBe(200);
    const p = (await call(w.boss, 'GET', `/v1/pay/price?kind=survey&id=${made.id}`)).json();
    expect(p.amountMinor).toBe(675);
    const o = (await call(w.boss, 'POST', '/v1/pay/orders', { kind: 'survey', id: made.id, key: 'test-key-000001', seenMinor: p.amountMinor })).json();
    pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
    await call(w.boss, 'GET', `/v1/pay/orders/${o.orderId}`);
    const all = [];
    for (let i = 0; i < 5; i++) all.push(await member(`p${i}`));
    expect((await call(all[0]!, 'GET', '/v1/surveys')).json().items).toMatchObject([{ kind: 'test', site: 'try.adom-foods.example', tasks: 2, questions: 1, pictures: 1 }]);
    const before = (await call(all[0]!, 'GET', `/v1/surveys/${made.id}`)).json().survey;
    expect(before.try).toBeUndefined();
    expect(JSON.stringify(before)).not.toContain('/new');
    for (const [i, m] of all.entries()) {
      const s = (await call(m, 'POST', `/v1/surveys/${made.id}/start`, { agree: true })).json();
      const t = (await call(m, 'GET', `/v1/surveys/${made.id}`)).json().survey.try;
      expect(t).toMatchObject({ address: TEST.address, pictures: [{ width: 390, height: 844 }] });
      expect((await call(m, 'GET', `/v1/surveys/${made.id}/pictures/${t.pictures[0].id}`)).statusCode).toBe(200);
      wait(200);
      expect((await call(m, 'POST', `/v1/surveys/takes/${s.take.id}/send`, { answers: [3, 0] })).json().field).toBe('q0');
      expect((await call(m, 'POST', `/v1/surveys/takes/${s.take.id}/send`, { answers: [i < 4 ? 0 : 2, 1, i ? null : 'The basket was hidden'] })).json().take).toMatchObject({ kind: 'test', state: 'sent' });
    }
    await sweepSurveys(ctx());
    const seen = (await call(w.boss, 'GET', `/v1/insights/surveys/${made.id}`)).json();
    expect(seen.survey.kind).toBe('test');
    expect(seen.results.totals).toMatchObject([{ kind: 'task', counts: [4, 0, 1] }, { kind: 'task', counts: [0, 5, 0] }, { kind: 'words', words: ['The basket was hidden'] }]);
    expect((await call(w.boss, 'GET', `/v1/talent?org=${w.org}`)).json()).toMatchObject({ name: 'Adom Foods', projects: [], tests: [{ id: made.id, state: 'closed' }] });
    // The pictures go with the answers.
    later(4);
    await sweepSurveys(ctx());
    later(366);
    await sweepSurveys(ctx());
    expect(await db.query('SELECT 1 FROM survey_pictures')).toHaveLength(0);
  });
});
