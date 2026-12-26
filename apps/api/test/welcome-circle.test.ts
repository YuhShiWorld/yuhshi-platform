/** Welcome Circle (registers/welcome-circle.v1.json): who may volunteer, who sees what, and what a person decides. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { welcomeCircle } from '@yuhshi/registers/welcome-circle';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import type { WebAuthn } from '../src/webauthn';

const fakeWebAuthn: WebAuthn = {
  async registrationOptions() {
    const challenge = `reg-${Math.random().toString(36).slice(2)}`;
    return { challenge, options: { challenge } };
  },
  async verifyRegistration({ response, expectedChallenge }) {
    const r = response as { id?: string; challenge?: string };
    return r?.challenge === expectedChallenge && r.id ? { id: r.id, publicKey: 'pk', counter: 0, transports: ['internal'] } : null;
  },
  async authenticationOptions() {
    const challenge = `auth-${Math.random().toString(36).slice(2)}`;
    return { challenge, options: { challenge } };
  },
  async verifyAuthentication({ response, expectedChallenge, passkey }) {
    const r = response as { id?: string; challenge?: string; counter?: number };
    return r?.challenge === expectedChallenge && r.id === passkey.id ? { newCounter: r.counter ?? passkey.counter + 1 } : null;
  },
};

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let age: TestAgeCheckProvider;
let images: TestImageScanner;
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
async function signIn(email: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  return (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
}
async function member(email: string, username: string) {
  const who = await signIn(email);
  await app.inject({ method: 'POST', url: '/v1/me/names', headers: auth(who.sessionToken), payload: { realName: `${username} Real`, displayName: username } });
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(who.sessionToken), payload: { username } });
  const { checkId } = (await app.inject({ method: 'POST', url: '/v1/age-check', headers: auth(who.sessionToken), payload: { method: 'mobile-network' } })).json();
  age.set(age.lastRef(), 'adult');
  await app.inject({ method: 'POST', url: `/v1/age-check/${checkId}/finish`, headers: auth(who.sessionToken) });
  return who;
}
async function op(token: string, type: string, subject: string, payload: Record<string, unknown>) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/ops',
    headers: auth(token),
    payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] },
  });
  return res.json().results[0] as { state: string; code?: string; message?: string };
}



const HOUR = 3600_000;
const DAY = 24 * HOUR;
type P = { token: string; id: string };
async function person(username: string, country: string, old = false): Promise<P> {
  const m = await member(`${username}@example.com`, username);
  await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(m.sessionToken), payload: { country } });
  if (old) {
    await db.query('UPDATE users SET created_at = $2 WHERE id = $1', [m.userId, new Date(clock.getTime() - 60 * DAY).toISOString()]);
    for (let i = 0; i < welcomeCircle.volunteer.needs.finished; i++) {
      await db.query("INSERT INTO exchanges (id, asker_id, partner_id, status, length, matching, created_at, due_at) VALUES ($1, $2, NULL, 'completed', 'mini', 'surprise-me', $3, $3)", [newId('exchange'), m.userId, new Date(clock.getTime() - 40 * DAY).toISOString()]);
    }
  }
  return { token: m.sessionToken, id: m.userId };
}
const get = async (p: P, url = '/v1/welcome-circle') => (await app.inject({ url, headers: auth(p.token) })).json();
const send = (p: P, method: 'POST' | 'PUT', url: string, payload: object = {}) => app.inject({ method, url, headers: auth(p.token), payload });
const RIGHT = Object.fromEntries(welcomeCircle.questions.map((q) => [q.id, q.ok]));
/** Someone from YuhShi with the safety role, signed in with a passkey. */
async function staffer(): Promise<P> {
  const s = await person('esi.staff', 'GH');
  const id = 'cred-esi';
  const reg = (await send(s, 'POST', '/v1/passkeys/register/options')).json();
  await send(s, 'POST', '/v1/passkeys/register/verify', { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [s.id]);
  return { token: done.sessionToken, id: s.id };
}
async function volunteer(username: string, country: string, staff: P): Promise<P> {
  const v = await person(username, country, true);
  expect((await send(v, 'POST', '/v1/welcome-circle/ask', { answers: RIGHT, note: 'I like a good first day.' })).json()).toMatchObject({ ok: true, state: 'asked', waiting: [] });
  expect((await send(staff, 'POST', `/internal/v1/welcome-circle/${v.id}`, { step: 'accept' })).statusCode).toBe(200);
  return v;
}
async function asks(p: P): Promise<string> {
  const x = newId('exchange');
  expect(await op(p.token, 'exchange.requested', x, { length: 'mini', matching: 'welcome-circle' })).toMatchObject({ state: 'delivered' });
  return x;
}
const kinds = async (p: P) => ((await app.inject({ url: '/v1/notifications', headers: auth(p.token) })).json().items as Array<{ kind: string }>).map((i) => i.kind);

describe('joining the Welcome Circle', () => {
  it('needs time on YuhShi, the rules understood, and a person’s yes', async () => {
    const staff = await staffer();
    const young = await person('new.here', 'KE');
    expect(await get(young)).toMatchObject({ state: 'none', needs: ['finished', 'days'], ageCheck: false });
    expect((await send(young, 'POST', '/v1/welcome-circle/ask', { answers: RIGHT })).statusCode).toBe(403);
    const v = await person('ama.mensah', 'GH', true);
    expect((await send(v, 'POST', '/v1/welcome-circle/ask', { answers: { ...RIGHT, money: true } })).json()).toMatchObject({ ok: false, field: 'money' });
    await send(v, 'POST', '/v1/welcome-circle/ask', { answers: RIGHT, note: 'Hello' });
    expect((await app.inject({ url: '/internal/v1/welcome-circle', headers: auth(v.token) })).statusCode).toBe(404);
    expect(await get(staff, '/internal/v1/welcome-circle')).toMatchObject({ people: [{ userId: v.id, username: 'ama.mensah', state: 'asked', note: 'Hello' }] });
    expect((await send(staff, 'POST', `/internal/v1/welcome-circle/${v.id}`, { step: 'decline' })).json()).toMatchObject({ field: 'reason' });
    await send(staff, 'POST', `/internal/v1/welcome-circle/${v.id}`, { step: 'decline', reason: 'Finish a few more first.' });
    expect(await get(v)).toMatchObject({ state: 'declined', reason: 'Finish a few more first.', askAgainAt: expect.any(String) });
    expect((await send(v, 'POST', '/v1/welcome-circle/ask', { answers: RIGHT })).statusCode).toBe(429);
    await db.query('UPDATE welcomers SET decided_at = $2 WHERE user_id = $1', [v.id, new Date(clock.getTime() - 31 * DAY).toISOString()]);
    expect((await get(v)).askAgainAt).toBeNull();
  });
  it('is never decided by the person themselves', async () => {
    const staff = await staffer();
    expect((await send(staff, 'POST', `/internal/v1/welcome-circle/${staff.id}`, { step: 'accept' })).statusCode).toBe(403);
  });
});

describe('a welcome', () => {
  it('shows a volunteer only a country and languages, starts one YuhShi, and is thanked once in private', async () => {
    const staff = await staffer();
    const ama = await volunteer('ama.mensah', 'GH', staff);
    const ana = await volunteer('ana.souza', 'BR', staff);
    const kim = await person('kim.minjun', 'KR');
    expect((await get(kim, '/v1/exchanges')).newHere).toBe(true);
    expect((await get(ama, '/v1/exchanges')).newHere).toBe(false);
    expect(await op(ama.token, 'exchange.requested', newId('exchange'), { length: 'mini', matching: 'welcome-circle' })).toMatchObject({ state: 'failed' });
    const x = await asks(kim);
    const seen = await get(ama);
    expect(seen.waiting).toEqual([{ id: x, country: 'KR', languages: expect.any(Array) }]);
    expect(JSON.stringify(seen)).not.toMatch(/kim|minjun|usr_/);
    expect((await send(ama, 'POST', `/v1/welcome-circle/${x}/welcome`)).statusCode).toBe(200);
    expect((await send(ana, 'POST', `/v1/welcome-circle/${x}/welcome`)).statusCode).toBe(404);
    expect(await kinds(kim)).toContain('welcomed');
    const theirs = (await get(kim, '/v1/exchanges')).exchanges[0];
    expect(theirs).toMatchObject({ status: 'active', next: 'share', partner: { username: 'ama.mensah' }, welcome: { mine: false, thanked: false } });
    expect((await get(ama, '/v1/exchanges')).exchanges.find((e: { id: string }) => e.id === x)).toMatchObject({ welcome: { mine: true } });
    await send(kim, 'POST', `/v1/welcome-circle/${x}/thanks`);
    await send(kim, 'POST', `/v1/welcome-circle/${x}/thanks`);
    await send(ana, 'POST', `/v1/welcome-circle/${x}/thanks`);
    expect((await kinds(ama)).filter((k) => k === 'welcome-thanks')).toHaveLength(1);
    expect((await kinds(ana)).filter((k) => k === 'welcome-thanks')).toHaveLength(0);
  });
  it('asks volunteers in turn, at most once a day, and a pause stops it', async () => {
    const staff = await staffer();
    const ama = await volunteer('ama.mensah', 'GH', staff);
    const ana = await volunteer('ana.souza', 'BR', staff);
    await send(ana, 'PUT', '/v1/welcome-circle', { to: 'paused' });
    const kim = await person('kim.minjun', 'KR');
    await asks(kim);
    const run = () => app.laneJobs.find((j) => j.name === 'welcome-circle')!.run();
    await run();
    await run();
    expect((await kinds(ama)).filter((k) => k === 'welcome-ask')).toHaveLength(1);
    expect(await kinds(ana)).not.toContain('welcome-ask');
    expect((await get(ana)).waiting).toEqual([]);
  });
  it('never leaves someone waiting longer than a day', async () => {
    const kim = await person('kim.minjun', 'KR');
    const x = await asks(kim);
    clock = new Date(clock.getTime() + 25 * HOUR);
    await app.jobs.pairExchanges();
    expect((await db.query<{ status: string; matching: string }>('SELECT status, matching FROM exchanges WHERE id = $1', [x]))[0]).toEqual({ status: 'matching', matching: 'surprise-me' });
  });
  it('is on hold from the moment a volunteer is reported until a person has looked', async () => {
    const staff = await staffer();
    const ama = await volunteer('ama.mensah', 'GH', staff);
    const kim = await person('kim.minjun', 'KR');
    const x = await asks(kim);
    clock = new Date(clock.getTime() + HOUR);
    await db.query("INSERT INTO reports (id, reporter_id, target_id, subject_kind, reason, queue, created_at) VALUES ('rep_1', $1, $2, 'person', 'harassment', 'normal', $3)", [kim.id, ama.id, clock.toISOString()]);
    expect(await get(ama)).toMatchObject({ state: 'active', held: true, waiting: [] });
    expect((await send(ama, 'POST', `/v1/welcome-circle/${x}/welcome`)).statusCode).toBe(403);
    clock = new Date(clock.getTime() + HOUR);
    await send(staff, 'POST', `/internal/v1/welcome-circle/${ama.id}`, { step: 'again', reason: 'Read it. A misunderstanding.' });
    expect(await get(ama)).toMatchObject({ held: false, reason: null, waiting: [{ id: x }] });
    await send(staff, 'POST', `/internal/v1/welcome-circle/${ama.id}`, { step: 'stop', reason: 'Asked for a phone number.' });
    expect(await get(ama)).toMatchObject({ state: 'stopped', reason: 'Asked for a phone number.', waiting: [] });
  });
  it('never crosses a block', async () => {
    const staff = await staffer();
    const ama = await volunteer('ama.mensah', 'GH', staff);
    const kim = await person('kim.minjun', 'KR');
    await asks(kim);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kim.id, ama.id, clock.toISOString()]);
    expect((await get(ama)).waiting).toEqual([]);
  });
});
