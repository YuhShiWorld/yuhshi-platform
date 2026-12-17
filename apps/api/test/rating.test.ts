/** RATING and Keep up settings (owner, 2026-12-17, LOCKED). */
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
async function staffer(email: string, roles = '{translation}') {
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

describe('RATING (LOCKED)', () => {
  it('rates a translation once per person per text (changeable); staff see pairs from 5 people, lowest first; members never do', async () => {
    const desk = await staffer('desk@example.com');
    const people = await Promise.all([1, 2, 3, 4, 5].map((n) => signIn(`p${n}@example.com`)));
    for (const [k, p] of people.entries()) expect((await op(p.sessionToken, 'translation.rated', p.userId, { textKind: 'comments', textId: 'cmt_1', from: 'fr', to: 'en', stars: k < 2 ? 1 : 4, reason: k < 2 ? 'offensive' : null })).state).toBe('delivered');
    await op(people[0]!.sessionToken, 'translation.rated', people[0]!.userId, { textKind: 'comments', textId: 'cmt_1', from: 'fr', to: 'en', stars: 2, reason: 'unnatural' });
    expect((await op(people[0]!.sessionToken, 'translation.rated', people[0]!.userId, { textKind: 'nope', textId: 'x', from: 'fr', to: 'en', stars: 3 })).state).toBe('failed');
    const pairs = (await get(desk.sessionToken, '/internal/v1/translation/ratings')).json().pairs;
    expect(pairs).toEqual([{ from: 'fr', to: 'en', kind: 'comments', n: 5, average: 3, offensive: 1 }]);
    expect((await db.query('SELECT 1 FROM translation_urgent')).length).toBe(1);
    expect((await get(people[0]!.sessionToken, '/internal/v1/translation/ratings')).statusCode).toBe(404);
  });

  it('keeps each person’s translation choices', async () => {
    const ama = await signIn('ama@example.com');
    await op(ama.sessionToken, 'translation.prefs_set', ama.userId, { lang: 'fr-CM', choice: 'never' });
    await op(ama.sessionToken, 'translation.prefs_set', ama.userId, { understood: ['pcm', 'en-GB'] });
    expect((await get(ama.sessionToken, '/v1/me/translation-prefs')).json()).toMatchObject({ understood: ['pcm', 'en'], choices: { fr: 'never' } });
  });
});

describe('Keep up settings (LOCKED under RATING)', () => {
  it('keeps the person’s own setting, cleaned to the register; Live through quiet hours for at most 5; no creator route', async () => {
    const ama = await signIn('ama@example.com');
    const setting = (live: boolean) => ({ level: 'choice', kinds: { live: 'now', glints: 'weekly', made_up: 'now' }, roundUp: 'weekly', where: ['app', 'nowhere'], pausedUntil: '2026-12-08T10:00:00.000Z', liveThroughQuiet: live });
    expect((await op(ama.sessionToken, 'keep_up.settings_set', ama.userId, { target: 'person', targetId: 'usr_x', setting: setting(true) })).state).toBe('delivered');
    const s = (await get(ama.sessionToken, '/v1/me/keep-up-settings')).json().settings[0];
    expect(s.setting).toMatchObject({ level: 'choice', roundUp: 'weekly', where: ['app'], liveThroughQuiet: true });
    expect(s.setting.kinds).toMatchObject({ live: 'now', glints: 'weekly', yarns: 'off' });
    expect(s.setting.kinds.made_up).toBeUndefined();
    for (const n of [1, 2, 3, 4]) await op(ama.sessionToken, 'keep_up.settings_set', ama.userId, { target: 'kin', targetId: `kin_${n}`, setting: { ...setting(true), kinds: {} } });
    expect((await op(ama.sessionToken, 'keep_up.settings_set', ama.userId, { target: 'space', targetId: 'spc_6', setting: { ...setting(true), kinds: {} } })).state).toBe('failed');
    expect((await op(ama.sessionToken, 'keep_up.settings_set', ama.userId, { target: 'person', targetId: 'usr_x', setting: { ...setting(false), level: 'highlights' } })).state).toBe('failed');
    expect((await app.inject({ url: '/v1/people/usr_x/keep-up-settings', headers: auth(ama.sessionToken) })).statusCode).toBe(404);
  });
});
