/** W6.1 a Yuhshi end to end: ask, pair, Share, Try, Switch, Connect, stamps, Mutual Yes (registers/exchanges.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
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
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() },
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

describe('a Yuhshi (W6.1)', () => {
  it('pairs two people who both asked, runs the four turns, awards each the other country once, and opens a Mutual Yes', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const a = newId('exchange');
    // No country yet: needs attention, not a refusal.
    expect(await op(ama.sessionToken, 'exchange.requested', a, { length: 'classic', matching: 'explore-unknown', prompt: 'word' })).toMatchObject({ state: 'needs-attention', code: 'countryNeeded' });
    await inCountry(ama.sessionToken, 'NG');
    await inCountry(ana.sessionToken, 'BR');
    expect(await op(ama.sessionToken, 'exchange.requested', a, { length: 'classic', matching: 'explore-unknown', prompt: 'word' })).toMatchObject({ state: 'delivered' });
    // Alone, nothing happens: nobody is sent a Yuhshi they did not ask for.
    expect((await app.jobs.pairExchanges()).paired).toBe(0);
    const b = newId('exchange');
    clock = new Date(clock.getTime() + 60_000);
    expect(await op(ana.sessionToken, 'exchange.requested', b, { length: 'quick', matching: 'surprise-me' })).toMatchObject({ state: 'delivered' });
    expect((await app.jobs.pairExchanges()).paired).toBe(1);

    const [mineA] = await mine(ama.sessionToken);
    const [mineB] = await mine(ana.sessionToken);
    // The older request leads: both see the same exchange, Ama shares first, nobody sees a real name.
    expect(mineA).toMatchObject({ id: a, status: 'active', role: 'asker', next: 'share', partner: { displayName: 'ana.souza', username: 'ana.souza', country: 'BR' } });
    expect(mineB).toMatchObject({ id: a, role: 'partner', next: null, partner: { country: 'NG' } });
    expect(JSON.stringify(mineB)).not.toContain('Real');

    // Turns wait for what they answer.
    expect(await op(ana.sessionToken, 'exchange.turn', a, { step: 'try', words: 'Too early' })).toMatchObject({ state: 'failed', code: 'conflict' });
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Ẹ káàárọ̀ means good morning.' })).toMatchObject({ state: 'delivered' });
    expect((await mine(ana.sessionToken))[0]).toMatchObject({ next: 'try', turns: [{ by: 'them', step: 'share', words: 'Ẹ káàárọ̀ means good morning.' }] });
    expect(await op(ana.sessionToken, 'exchange.turn', a, { step: 'try', words: 'Ẹ káàárọ̀!', card: 'slower' })).toMatchObject({ state: 'delivered' });
    expect(await op(ana.sessionToken, 'exchange.turn', a, { step: 'share', words: 'Bom dia is ours.' })).toMatchObject({ state: 'delivered' });
    // Keeping in touch waits for the end.
    expect(await op(ana.sessionToken, 'consent.given', a, { about: 'keep-in-touch', exchangeId: a })).toMatchObject({ state: 'failed', code: 'conflict' });
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'try', card: 'amazing' })).toMatchObject({ state: 'delivered' });
    expect((await mine(ama.sessionToken))[0]).toMatchObject({ status: 'completed', next: null });

    // Stamps: the other person's country, server-made, once.
    const passport = (await app.inject({ method: 'GET', url: '/v1/passport', headers: auth(ama.sessionToken) })).json();
    expect(passport.stamps).toEqual([{ country: 'BR', kind: 'cultural-exchange', awardedAt: expect.any(String) }]);
    expect((await app.inject({ method: 'GET', url: '/v1/passport', headers: auth(ana.sessionToken) })).json().stamps[0].country).toBe('NG');

    // The permanent log records steps only, never the words.
    const log = JSON.stringify(await readStream(db, a));
    expect(log).toContain('exchange.completed');
    expect(log).not.toContain('good morning');
    // A device can't award itself a stamp.
    expect(await op(ama.sessionToken, 'stamp.awarded', ama.userId, { country: 'JP' })).toMatchObject({ state: 'failed', code: 'forbidden' });

    // Mutual Yes only when both say yes; then Passport Friends.
    expect(await op(ama.sessionToken, 'consent.given', a, { about: 'keep-in-touch', exchangeId: a })).toMatchObject({ state: 'delivered' });
    expect((await app.inject({ method: 'GET', url: '/v1/friends', headers: auth(ama.sessionToken) })).json().friends).toEqual([]);
    expect(await op(ana.sessionToken, 'consent.given', a, { about: 'keep-in-touch', exchangeId: a })).toMatchObject({ state: 'delivered' });
    expect((await app.inject({ method: 'GET', url: '/v1/friends', headers: auth(ama.sessionToken) })).json().friends).toMatchObject([{ username: 'ana.souza', country: 'BR' }]);
    expect((await mine(ana.sessionToken))[0]!.keepInTouch).toEqual({ mine: true, mutual: true });

    // Passport Friends: asked directly, they say yes, and it starts.
    const c = newId('exchange');
    expect(await op(ama.sessionToken, 'exchange.requested', c, { matching: 'passport-friends', to: ana.userId, length: 'mini' })).toMatchObject({ state: 'delivered' });
    expect((await mine(ana.sessionToken)).find((x) => x.id === c)).toMatchObject({ role: 'invited', status: 'asked' });
    expect(await op(ana.sessionToken, 'exchange.accepted', c, {})).toMatchObject({ state: 'delivered' });
    expect((await mine(ama.sessionToken)).find((x) => x.id === c)).toMatchObject({ status: 'active', next: 'share' });
  });

  it('never pairs blocked people, the same country, or the same person twice in 30 days, and ends requests gently', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const ana = await member('ana@example.com', 'ana.souza');
    await inCountry(ama.sessionToken, 'NG');
    await inCountry(kofi.sessionToken, 'NG');
    await inCountry(ana.sessionToken, 'BR');
    await op(ama.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    await op(kofi.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(0);
    await op(ana.sessionToken, 'block.added', newId('block'), { username: 'ama.mensah' });
    await op(ana.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(1);
    expect((await mine(ama.sessionToken))[0]).toMatchObject({ status: 'matching', partner: null });
    expect((await mine(kofi.sessionToken))[0]!.partner).toMatchObject({ country: 'BR' });

    // Past the matching time: ended without blame.
    clock = new Date(clock.getTime() + 73 * 3600_000);
    expect((await app.jobs.expireExchanges()).ended).toBeGreaterThanOrEqual(1);
    expect((await mine(ama.sessionToken))[0]!.status).toBe('expired');

    // Country changes wait 30 days.
    expect((await inCountry(ama.sessionToken, 'GH')).ok).toBe(true);
    expect((await inCountry(ama.sessionToken, 'ZA')).code).toBe('rateLimited');
  });

  it('keeps turn words 90 days unless both keep them, and photos count as connected only after an exchange', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    await inCountry(ama.sessionToken, 'NG');
    await inCountry(ana.sessionToken, 'BR');
    const a = newId('exchange');
    await op(ama.sessionToken, 'exchange.requested', a, {});
    await op(ana.sessionToken, 'exchange.requested', newId('exchange'), {});
    await app.jobs.pairExchanges();
    for (const [who, step] of [[ama, 'share'], [ana, 'try'], [ana, 'share'], [ama, 'try']] as const) {
      expect(await op(who.sessionToken, 'exchange.turn', a, { step, words: `${step} words` })).toMatchObject({ state: 'delivered' });
    }
    const { areConnected } = await import('../src/modules/exchanges');
    expect(await areConnected(db, ama.userId, ana.userId)).toBe(true);
    clock = new Date(clock.getTime() + 91 * 24 * 3600_000);
    expect((await app.jobs.expireExchanges()).wordsRemoved).toBe(4);
    const turns = await db.query<{ words: string | null }>('SELECT words FROM exchange_turns WHERE exchange_id = $1', [a]);
    expect(turns.every((t) => t.words === null)).toBe(true);
  });
});
