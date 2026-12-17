/** @mentions in a video's own words (2026-12-17; registers/video.v1.json comments.mentions): the YuhComments rule. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
let files: MemoryFileStore;
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
    files,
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


async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function reviewer(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [first.userId]);
  return done.sessionToken as string;
}

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name));
const upload = (token: string, name: string, format = 'glints', copy = 'main') =>
  app.inject({ method: 'POST', url: `/v1/videos/uploads?format=${format}&copy=${copy}`, headers: { ...auth(token), 'content-type': 'video/mp4' }, payload: fixture(name) });
/** Sends the copies and posts them; returns the video id. */
async function postVideo(token: string, extra: Record<string, unknown> = {}, small = false) {
  const main = (await upload(token, 'glint.mp4')).json();
  const s = small ? (await upload(token, 'glint-small.mp4', 'glints', 'small')).json() : null;
  const id = newId('video');
  const r = await op(token, 'video.submitted', id, { format: 'glints', upload: main.id, ...(s ? { small: s.id } : {}), visibility: 'everyone', title: 'Jollof at home', ...extra });
  return { id, r };
}
const setFor = async (token: string, q = '') => (await app.inject({ url: `/v1/videos/sets?format=glints${q}`, headers: auth(token) })).json().set;
const myVideos = async (token: string) => (await app.inject({ url: '/v1/me/videos', headers: auth(token) })).json().items as Array<Record<string, any>>;
const connect = (a: string, b: string) => db.query('INSERT INTO keep_in_touch (user_id, other_id, at) VALUES ($1, $2, now()), ($2, $1, now())', [a, b]);




const keepUp = (a: string, b: string) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [a, b, clock.toISOString()]);
const text = (token: string, words: string, extra: Record<string, unknown> = {}) => op(token, 'video.submitted', newId('video'), { format: 'yarns', visibility: 'connected', card: { words, card: 'spirit' }, ...extra });
const notes = (t: string) => app.inject({ method: 'GET', url: '/v1/notifications', headers: auth(t) }).then((r) => r.json().items as Array<{ kind: string; link: { videoId?: string; commentId?: string }; person: { userId: string } | null }>);

describe('@mentions in a video', () => {
  it('may name only people one of you keeps up with; never across a block, and a block is never revealed', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const lin = await member('lin@example.com', 'lin.wei');
    await keepUp(kofi.userId, ama.userId);
    expect(await text(ama.sessionToken, 'Jollof with @kofi.b and @nobody.here')).toMatchObject({ state: 'delivered' });
    const refused = await text(ama.sessionToken, 'Hello @lin.wei');
    expect(refused).toMatchObject({ state: 'failed' });
    expect(JSON.stringify(refused)).toContain('You can mention @lin.wei only if one of you keeps up with the other.');
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, ama.userId, clock.toISOString()]);
    expect(JSON.stringify(await text(ama.sessionToken, 'Hi @kofi.b'))).toContain('You can mention @kofi.b only if one of you keeps up with the other.');
    // The hints while writing say the same, and never which one is a block.
    const hints = (await app.inject({ method: 'POST', url: '/v1/me/mentions', headers: auth(ama.sessionToken), payload: { names: ['@kofi.b', 'lin.wei', 'nobody.here', 'ama.mensah'] } })).json();
    expect(hints).toEqual({ ok: true, names: ['ama.mensah'], cannot: expect.arrayContaining(['kofi.b', 'lin.wei']) });
    expect(hints.cannot).toHaveLength(2);
  });

  it('tells the people named once, when it is posted, only if they can watch it, and it opens as its own set', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const ana = await member('ana@example.com', 'ana.souza');
    const lin = await member('lin@example.com', 'lin.wei');
    // Kofi keeps up both ways (can watch Keep ups only); Ana only keeps up one way (can't); Lin is left out.
    for (const [a, b] of [[kofi, ama], [ama, kofi], [ana, ama], [lin, ama], [ama, lin]] as const) await keepUp(a.userId, b.userId);
    expect(await text(ama.sessionToken, 'Thanks @kofi.b @ana.souza @lin.wei and @kofi.b again', { except: [lin.userId] })).toMatchObject({ state: 'delivered' });
    const got = await notes(kofi.sessionToken);
    expect(got).toMatchObject([{ kind: 'mention', person: { userId: ama.userId } }]);
    expect(got[0]!.link.commentId).toBeUndefined();
    expect(await notes(ana.sessionToken)).toEqual([]);
    expect(await notes(lin.sessionToken)).toEqual([]);
    expect(await notes(ama.sessionToken)).toEqual([]);
    const id = got[0]!.link.videoId!;
    const set = (await app.inject({ url: `/v1/videos/sets?kind=one&video=${id}`, headers: auth(kofi.sessionToken) })).json().set;
    expect(set.items.map((v: { id: string }) => v.id)).toEqual([id]);
    expect(set).toMatchObject({ format: 'yarns', size: 1, complete: true });
    expect((await app.inject({ url: `/v1/videos/sets?kind=one&video=${id}`, headers: auth(lin.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/videos/sets?kind=one&video=${id}`, headers: auth(ana.sessionToken) })).statusCode).toBe(404);
  });

  it('a video a person looks at first tells nobody until it is posted', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    await keepUp(kofi.userId, ama.userId);
    expect(await text(ama.sessionToken, 'Hi @kofi.b', { visibility: 'everyone' })).toMatchObject({ state: 'delivered' });
    expect(await notes(kofi.sessionToken)).toEqual([]);
  });

  it('changing the words follows the same rule, and only people newly named are told', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const ana = await member('ana@example.com', 'ana.souza');
    const lin = await member('lin@example.com', 'lin.wei');
    for (const [a, b] of [[kofi, ama], [ama, kofi], [ana, ama], [ama, ana]] as const) await keepUp(a.userId, b.userId);
    expect(await text(ama.sessionToken, 'Morning in Accra')).toMatchObject({ state: 'delivered' });
    const id = ((await app.inject({ url: '/v1/me/videos', headers: auth(ama.sessionToken) })).json().items as Array<{ id: string }>)[0]!.id;
    const words = (description: string) => app.inject({ method: 'POST', url: `/v1/me/videos/${id}/words`, headers: auth(ama.sessionToken), payload: { description } });
    expect((await words('With @kofi.b')).statusCode).toBe(200);
    expect((await notes(kofi.sessionToken)).filter((n) => n.kind === 'mention')).toHaveLength(1);
    expect((await words('With @kofi.b and @ana.souza')).statusCode).toBe(200);
    expect((await notes(kofi.sessionToken)).filter((n) => n.kind === 'mention')).toHaveLength(1);
    expect((await notes(ana.sessionToken)).filter((n) => n.kind === 'mention')).toHaveLength(1);
    const no = await words('Hi @lin.wei');
    expect(no.statusCode).toBe(403);
    expect(no.json()).toMatchObject({ field: 'description', message: 'You can mention @lin.wei only if one of you keeps up with the other.' });
    const tr = await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/translations`, headers: auth(ama.sessionToken), payload: { lang: 'fr', description: 'Avec @lin.wei' } });
    expect(tr.statusCode).toBe(403);
  });
});
