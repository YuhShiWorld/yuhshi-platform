/** YuhFeedback (B26, LOCKED, owner 2026-12-17): staff only, ratings apart, groups under 5 hidden, offline ops. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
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
/** A staff member signed in with a passkey (L21). */
async function staffer(email: string, roles = '{feedback}') {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())", [first.userId, roles]);
  return { userId: first.userId, sessionToken: done.sessionToken as string };
}
const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });


async function op(token: string, type: string, subject: string, payload: Record<string, unknown>) {
  const res = await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(token), payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] } });
  return res.json().results[0] as { state: string; code?: string; message?: string };
}
const send = (t: { userId: string; sessionToken: string }, p: Record<string, unknown>) => op(t.sessionToken, 'feedback.sent', t.userId, { id: newId('feedback'), lang: 'en', ...p });

describe('YuhFeedback (B26, LOCKED)', () => {
  it('a member sends feedback offline-first, sees only their own with its status; staff change it; Not planned needs a reason', async () => {
    const ama = await signIn('ama@example.com');
    const kofi = await signIn('kofi@example.com');
    const desk = await staffer('desk@example.com');
    expect((await send(ama, { service: 'discover', kind: 'idea', words: 'Let me pin a favourite YuhGlint to my profile.', context: { device: 'phone', language: 'en', secret: 'x' } })).state).toBe('delivered');
    expect((await send(ama, { service: 'discover', kind: 'nonsense', words: 'x' })).state).toBe('failed');
    expect((await send(kofi, { service: 'yuhkin', kind: 'wording', words: '"Kin" reads oddly in Twi.' })).state).toBe('delivered');
    const mine = (await get(ama.sessionToken, '/v1/me/feedback')).json();
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({ service: 'discover', kind: 'idea', status: 'received' });
    const items = (await get(desk.sessionToken, '/internal/v1/feedback')).json().items;
    expect(items).toHaveLength(2);
    expect(items.find((i: { kind: string }) => i.kind === 'wording').route).toBe('translation-board');
    expect(items.find((i: { kind: string }) => i.kind === 'idea').context).toEqual({ device: 'phone', language: 'en' });
    const id = items.find((i: { kind: string }) => i.kind === 'idea').id;
    expect((await app.inject({ method: 'PUT', url: `/internal/v1/feedback/${id}`, headers: auth(desk.sessionToken), payload: { status: 'not-planned' } })).statusCode).toBe(422);
    await app.inject({ method: 'PUT', url: `/internal/v1/feedback/${id}`, headers: auth(desk.sessionToken), payload: { status: 'not-planned', reason: 'Profiles stay simple for now.' } });
    expect((await get(ama.sessionToken, '/v1/me/feedback')).json().items[0]).toMatchObject({ status: 'not-planned', reason: 'Profiles stay simple for now.' });
    // Members never reach the desk; every staff look is logged.
    expect((await get(ama.sessionToken, '/internal/v1/feedback')).statusCode).toBe(404);
    expect((await db.query('SELECT what FROM feedback_views')).length).toBeGreaterThanOrEqual(2);
  });

  it('ratings are one per person per service, changeable, staff only, and any group under 5 is hidden', async () => {
    const desk = await staffer('desk@example.com');
    const people = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => signIn(`p${n}@example.com`)));
    for (const [k, p] of people.entries()) await op(p.sessionToken, 'feedback.rated', p.userId, { service: 'discover', stars: k < 5 ? 4 : 2, context: { country: k < 5 ? 'GH' : 'NG' } });
    await op(people[0]!.sessionToken, 'feedback.rated', people[0]!.userId, { service: 'discover', stars: 5, context: { country: 'GH' } });
    await op(people[0]!.sessionToken, 'feedback.rated', people[0]!.userId, { service: 'yuhkin', stars: 3 });
    const r = (await get(desk.sessionToken, '/internal/v1/feedback/ratings')).json().ratings;
    const discover = r.find((x: { service: string }) => x.service === 'discover');
    expect(discover).toMatchObject({ n: 6, average: 3.8 });
    expect(discover.splits.country).toEqual({ GH: { n: 5, average: 4.2 } });
    expect(r.find((x: { service: string }) => x.service === 'yuhkin')).toEqual({ service: 'yuhkin', n: null, average: null, splits: {} });
    expect(JSON.stringify((await get(people[0]!.sessionToken, '/v1/me/feedback')).json())).not.toContain('average');
  });

  it('shows why people left as totals for the month, never a group under 5', async () => {
    const desk = await staffer('desk@example.com');
    for (const [month, reason, people] of [['2026-12', 'time', 31], ['2026-12', 'people', 4], ['2026-11', 'other', 2]]) await db.query('INSERT INTO account_reasons (month, reason, people) VALUES ($1, $2, $3)', [month, reason, people]);
    expect((await get(desk.sessionToken, '/internal/v1/feedback/ratings')).json().leaving).toEqual([
      { month: '2026-12', reasons: [{ reason: 'time', people: 31 }], hidden: true },
      { month: '2026-11', reasons: [], hidden: true },
    ]);
  });

  it('works from the site without signing in; members delete their own; a flood stops at the daily limit', async () => {
    const desk = await staffer('desk@example.com');
    expect((await app.inject({ method: 'POST', url: '/v1/public/feedback', payload: { kind: 'country', words: 'Please bring YuhShi to Malawi.' } })).statusCode).toBe(200);
    const ama = await signIn('ama@example.com');
    const id = newId('feedback');
    await op(ama.sessionToken, 'feedback.sent', ama.userId, { id, kind: 'praise', words: 'Love the videos.', lang: 'en' });
    await op(ama.sessionToken, 'feedback.deleted', ama.userId, { id });
    expect((await get(ama.sessionToken, '/v1/me/feedback')).json().items).toHaveLength(0);
    for (let i = 0; i < 20; i++) await send(ama, { kind: 'idea', words: `Idea ${i}` });
    expect((await send(ama, { kind: 'idea', words: 'One more' })).code).toBe('rateLimited');
    expect((await get(desk.sessionToken, '/internal/v1/feedback?service=site')).json().items[0]).toMatchObject({ kind: 'country', from: null });
  });
});
