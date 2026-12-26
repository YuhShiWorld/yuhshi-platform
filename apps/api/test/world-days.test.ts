/** Days the world shares (registers/world-days.v1.json): two people from YuhShi for a twin day, the two sides paired, one word to a country that opens. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { tellOpenings } from '../src/modules/world-days';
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
async function person(username: string, country: string): Promise<P> {
  const m = await member(`${username}@example.com`, username);
  await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(m.sessionToken), payload: { country } });
  return { token: m.sessionToken, id: m.userId };
}
const get = async (p: P, url = '/v1/world-days') => (await app.inject({ url, headers: auth(p.token) })).json();
const send = (p: P, method: 'POST' | 'PUT', url: string, payload: object = {}) => app.inject({ method, url, headers: auth(p.token), payload });
/** Someone from YuhShi with the content role, signed in with a passkey. */
async function staffer(name: string): Promise<P> {
  const s = await person(name, 'GH');
  const id = `cred-${name}`;
  const reg = (await send(s, 'POST', '/v1/passkeys/register/options')).json();
  await send(s, 'POST', '/v1/passkeys/register/verify', { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', now())", [s.id]);
  return { token: done.sessionToken, id: s.id };
}
const kinds = async (p: P) => ((await app.inject({ url: '/v1/notifications', headers: auth(p.token) })).json().items as Array<{ kind: string }>).map((i) => i.kind);
const TWIN = { aCity: 'Douala', aCountry: 'CM', bCity: 'Osaka', bCountry: 'JP', day: '2026-12-10' };
const start = (p: P, more: object = {}) => op(p.token, 'exchange.requested', newId('exchange'), { length: 'mini', matching: 'surprise-me', ...more });
const mine = async (p: P) => (await get(p, '/v1/exchanges')).exchanges[0] as { status: string; country: string | null; partner: { username: string } | null };

describe('a city twin day', () => {
  it('is made by one person at YuhShi and approved by another, one on a day', async () => {
    const [esi, yaw] = [await staffer('esi.staff'), await staffer('yaw.staff')];
    const ama = await person('ama.mensah', 'GH');
    expect((await send(ama, 'POST', '/internal/v1/twin-days', TWIN)).statusCode).toBe(404);
    expect((await send(esi, 'POST', '/internal/v1/twin-days', { ...TWIN, bCountry: 'CM' })).json()).toMatchObject({ field: 'bCountry' });
    expect((await send(esi, 'POST', '/internal/v1/twin-days', { ...TWIN, aCity: 'visit www.x.com' })).json()).toMatchObject({ field: 'aCity' });
    const { twins } = (await send(esi, 'POST', '/internal/v1/twin-days', TWIN)).json();
    expect(twins).toMatchObject([{ a_city: 'Douala', state: 'waiting', mine: true }]);
    expect((await send(yaw, 'POST', '/internal/v1/twin-days', { ...TWIN, aCity: 'Accra' })).statusCode).toBe(409);
    expect((await get(ama)).twins).toEqual([]);
    expect((await send(esi, 'POST', `/internal/v1/twin-days/${twins[0].id}`, { step: 'approve' })).statusCode).toBe(403);
    await send(yaw, 'POST', `/internal/v1/twin-days/${twins[0].id}`, { step: 'approve' });
    expect((await get(ama)).twins).toMatchObject([{ day: '2026-12-10', a: { city: 'Douala', country: 'CM' }, topic: 'Douala and Osaka', mine: null }]);
    await send(yaw, 'POST', `/internal/v1/twin-days/${twins[0].id}`, { step: 'off' });
    expect((await get(ama)).twins).toEqual([]);
  });
  it('pairs people who know the two cities, only on the day, and afterwards finds someone the usual way', async () => {
    const id = newId('event');
    const ama = await person('ama.mensah', 'GH');
    await db.query("INSERT INTO twin_days (id, a_city, a_country, b_city, b_country, day, state, made_by, made_at) VALUES ($1, 'Douala', 'CM', 'Osaka', 'JP', '2026-12-10', 'approved', $2, now())", [id, ama.id]);
    expect(await start(ama, { twin: { day: id, side: 'a' } })).toMatchObject({ state: 'failed' });
    clock = new Date('2026-12-10T12:00:00.000Z');
    // A new sign-in for the later day.
    const at = clock.toISOString();
    const people: Record<string, P> = {};
    for (const [n, c] of [['paul.ngando', 'CM'], ['brice.fotso', 'FR'], ['haruka.sato', 'JP'], ['other.one', 'BR']] as const) people[n] = await person(n, c);
    await start(people['paul.ngando']!, { twin: { day: id, side: 'a' } });
    await start(people['brice.fotso']!, { twin: { day: id, side: 'a' } });
    await start(people['other.one']!);
    await app.jobs.pairExchanges();
    expect((await mine(people['paul.ngando']!)).status).toBe('matching');
    await start(people['haruka.sato']!, { twin: { day: id, side: 'b' } });
    await app.jobs.pairExchanges();
    expect(await mine(people['paul.ngando']!)).toMatchObject({ status: 'active', partner: { username: 'haruka.sato' } });
    expect((await get(people['brice.fotso']!)).twins).toMatchObject([{ mine: 'a' }]);
    expect((await mine(people['brice.fotso']!)).status).toBe('matching');
    clock = new Date(new Date(at).getTime() + 26 * HOUR);
    await app.jobs.pairExchanges();
    expect(await mine(people['brice.fotso']!)).toMatchObject({ status: 'matching', country: 'JP' });
  });
});

describe('a country that opens', () => {
  it('tells everyone who lives there once, and nobody else', async () => {
    const [ama, ana] = [await person('ama.mensah', 'GH'), await person('ana.souza', 'BR')];
    clock = new Date(clock.getTime() + DAY);
    await db.query('UPDATE users SET created_at = $1', [new Date(clock.getTime() - 5 * DAY).toISOString()]);
    const ctx = { db, now: () => clock } as unknown as Parameters<typeof tellOpenings>[0];
    const opened = { GH: clock.toISOString().slice(0, 10) };
    expect(await tellOpenings(ctx, opened)).toBe(1);
    expect(await tellOpenings(ctx, opened)).toBe(0);
    expect((await kinds(ama)).filter((k) => k === 'country-open')).toHaveLength(1);
    expect(await kinds(ana)).not.toContain('country-open');
    expect((await get(ama)).openings).toEqual([]);
  });
});
