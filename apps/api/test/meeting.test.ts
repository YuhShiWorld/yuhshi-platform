/** First meetings on the server (registers/meeting.v1.json). */
/** W6.1 a YuhShi end to end: ask, pair, Share, Try, Switch, Connect, stamps, Mutual Yes (registers/exchanges.v1.json). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodeJpeg } from '@yuhshi/scan';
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
async function reviewer(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [first.userId]);
  return { userId: first.userId, sessionToken: done.sessionToken as string, emailToken: first.sessionToken };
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


async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function mine(token: string) {
  return (await app.inject({ method: 'GET', url: '/v1/exchanges', headers: auth(token) })).json().exchanges as Array<Record<string, any>>;
}

describe('first meetings (registers/meeting.v1.json)', () => {
  /** Pairs two people from different countries and answers their YuhShi's id. */
  async function pair(a: { sessionToken: string }, b: { sessionToken: string }, more: object = {}) {
    const id = newId('exchange');
    expect(await op(a.sessionToken, 'exchange.requested', id, { length: 'quick', matching: 'surprise-me', ...more })).toMatchObject({ state: 'delivered' });
    clock = new Date(clock.getTime() + 60_000);
    expect(await op(b.sessionToken, 'exchange.requested', newId('exchange'), { length: 'quick', matching: 'surprise-me' })).toMatchObject({ state: 'delivered' });
    return { id, paired: (await app.jobs.pairExchanges()).paired };
  }
  async function two() {
    const [ama, ana] = [await member('ama@example.com', 'ama.mensah'), await member('ana@example.com', 'ana.souza')];
    await inCountry(ama.sessionToken, 'GH');
    await inCountry(ana.sessionToken, 'BR');
    return { ama, ana };
  }
  const longAgo = async (who: { userId: string }, other: { userId: string }, n: number) => {
    for (let i = 0; i < n; i++) await db.query("INSERT INTO exchanges (id, asker_id, partner_id, status, length, matching, created_at, matched_at, due_at, completed_at) VALUES ($1, $2, $3, 'completed', 'quick', 'surprise-me', '2026-01-01', '2026-01-01', '2026-01-02', '2026-01-02')", [newId('exchange'), who.userId, other.userId]);
  };
  const step = async (t: string) => (await mine(t))[0]!.videoStep;
  const about = (id: string) => ({ about: 'video', exchangeId: id });

  it('has no video while either is new, and is read by a person when both are, who both are told', async () => {
    const { ama, ana } = await two();
    const { id } = await pair(ama, ana);
    expect((await mine(ama.sessionToken))[0]).toMatchObject({ videoStep: 'new', firstMeeting: true });
    expect(await op(ama.sessionToken, 'consent.given', id, about(id))).toMatchObject({ state: 'failed', code: 'conflict' });
    await op(ama.sessionToken, 'exchange.turn', id, { step: 'share', words: 'Akwaaba is welcome.' });
    const staff = await reviewer('staff@yuhshi.com');
    const get = async () => (await app.inject({ method: 'GET', url: '/internal/v1/first-meetings', headers: auth(staff.sessionToken) })).json();
    expect((await app.inject({ method: 'GET', url: '/internal/v1/first-meetings', headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    expect((await get()).items).toMatchObject([{ id, turns: [{ by: 0, words: 'Akwaaba is welcome.', read: false }] }]);
    const read = (payload: object) => app.inject({ method: 'POST', url: `/internal/v1/first-meetings/${id}/read`, headers: auth(staff.sessionToken), payload });
    expect((await read({ turns: 1 })).json().items).toEqual([]);
    // A new turn brings it back; a report goes to the usual queue, for someone else to decide.
    await op(ana.sessionToken, 'exchange.turn', id, { step: 'try', words: 'Akwaaba!' });
    expect((await get()).items).toHaveLength(1);
    expect((await read({ turns: 2, reason: 'child-safety', about: 'usr_someone' })).statusCode).toBe(422);
    expect((await read({ turns: 2, reason: 'child-safety', about: ana.userId })).json().items).toEqual([]);
    expect(await db.query('SELECT target_id, subject_kind, subject_id FROM reports')).toEqual([{ target_id: ana.userId, subject_kind: 'exchange', subject_id: id }]);
    expect(await db.query('SELECT result FROM exchange_reads ORDER BY at, id')).toHaveLength(2);
  });

  it('opens video only once both said yes, and never says that someone has not', async () => {
    const { ama, ana } = await two();
    const [x, y] = [await member('x@example.com', 'kofi.b'), await member('y@example.com', 'mei.lin')];
    await longAgo(ama, x, 3);
    await longAgo(ana, y, 3);
    const { id } = await pair(ama, ana);
    expect((await mine(ama.sessionToken))[0]).toMatchObject({ videoStep: 'ask', firstMeeting: false });
    await op(ama.sessionToken, 'consent.given', id, about(id));
    expect([await step(ama.sessionToken), await step(ana.sessionToken)]).toEqual(['waiting', 'asked']);
    await op(ama.sessionToken, 'consent.withdrawn', id, about(id));
    expect([await step(ama.sessionToken), await step(ana.sessionToken)]).toEqual(['ask', 'ask']);
    await op(ama.sessionToken, 'consent.given', id, about(id));
    await op(ana.sessionToken, 'consent.given', id, about(id));
    expect([await step(ama.sessionToken), await step(ana.sessionToken)]).toEqual(['open', 'open']);
  });

  it('is open at once between people who have a YuhShi behind them that both said was good', async () => {
    const { ama, ana } = await two();
    await longAgo(ama, ana, 1);
    const before = (await db.query<{ id: string }>("SELECT id FROM exchanges WHERE status = 'completed'"))[0]!.id;
    await op(ama.sessionToken, 'exchange.feedback', ama.userId, { exchangeId: before, choices: ['enjoyed'] });
    await pair(ama, ana);
    expect(await step(ama.sessionToken)).toBe('new');
    await op(ana.sessionToken, 'exchange.feedback', ana.userId, { exchangeId: before, choices: ['learned'] });
    expect(await step(ama.sessionToken)).toBe('open');
  });

  it('keeps comfort choices private and follows them both ways', async () => {
    const { ama, ana } = await two();
    const put = (t: string, payload: object) => app.inject({ method: 'PUT', url: '/v1/me/comfort', headers: auth(t), payload });
    // The same gender needs one's own said first; it is seen by nobody else.
    expect((await put(ama.sessionToken, { sameGender: true })).json()).toMatchObject({ ok: false, field: 'gender' });
    expect((await put(ana.sessionToken, { skip: ['food', 'nonsense'], cover: true })).json().comfort).toEqual({ cover: true, modest: false, sameGender: false, skip: ['food'] });
    expect((await pair(ama, ana, { prompt: 'food' })).paired).toBe(0);
    await put(ana.sessionToken, { skip: [] });
    expect((await app.jobs.pairExchanges()).paired).toBe(1);
    expect((await mine(ana.sessionToken))[0]!.covered).toBe(true);
    expect((await mine(ama.sessionToken))[0]!.covered).toBe(false);
    expect(JSON.stringify(await mine(ama.sessionToken))).not.toContain('comfort');
  });
});
