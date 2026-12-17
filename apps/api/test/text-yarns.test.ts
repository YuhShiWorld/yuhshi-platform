/** Text YuhYarns (MVP2 decision 5, owner 2026-12-16): words on a colour card, posted like a video YuhYarn with no file. */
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


const text = (token: string, words: string, extra: Record<string, unknown> = {}) => {
  const id = newId('video');
  return op(token, 'video.submitted', id, { format: 'yarns', card: { words, card: 'pulse' }, visibility: 'connected', ...extra }).then((r) => ({ id, r }));
};

describe('text YuhYarns', () => {
  it('posts words on a colour card at once, with no file, and shows them in YuhYarns sets like any YuhYarn', async () => {
    const ama = await member('ama-t@example.com', 'ama.t');
    const kofi = await member('kofi-t@example.com', 'kofi.t');
    await connect(ama.userId, kofi.userId);
    const words = 'Harmattan morning in Kano: the whole street smells of fresh kosai and the dust turns the sun silver.';
    const { id, r } = await text(ama.sessionToken, words, { saveable: true });
    expect(r.state).toBe('delivered');
    const row = (await db.query<{ status: string; card: { words: string; card: string }; seconds: number; copies: object }>('SELECT status, card, seconds, copies FROM video_posts WHERE id = $1', [id]))[0]!;
    expect(row).toMatchObject({ status: 'posted', card: { words, card: 'pulse' }, copies: {} });
    // About 3 words a second: 18 words count as 6 seconds.
    expect(row.seconds).toBe(6);
    const set = (await app.inject({ url: '/v1/videos/sets?format=yarns', headers: auth(kofi.sessionToken) })).json().set;
    expect(set.items).toHaveLength(1);
    expect(set.items[0]).toMatchObject({ id, format: 'yarns', card: { words, card: 'pulse' }, copies: { main: { bytes: 0 } }, saveable: true });
    // Nothing to download: the app draws it. Saving gives the card for the picture, and counts for the creator.
    expect((await app.inject({ url: `/v1/videos/${id}/file`, headers: auth(kofi.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/videos/${id}/save`, headers: auth(kofi.sessionToken) })).json()).toEqual({ ok: true, card: { words, card: 'pulse' } });
    expect((await db.query('SELECT 1 FROM video_saves WHERE video_id = $1', [id])).length).toBe(1);
    // Posting a YuhYarn earns its points like a video one.
    expect((await db.query("SELECT 1 FROM points_ledger WHERE user_id = $1 AND rule = 'post-yarn' AND ref = $2", [ama.userId, id])).length).toBe(1);
    // Gone from everyone else after 24 hours, like every YuhYarn.
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    expect((await app.inject({ url: '/v1/videos/sets?format=yarns', headers: auth(kofi.sessionToken) })).json().set.items).toHaveLength(0);
  });

  it('refuses empty or long words, a colour not on the list, contact details, and anything but a YuhYarn', async () => {
    const ama = await member('ama-t2@example.com', 'ama.t2');
    expect((await text(ama.sessionToken, '   ')).r.message).toMatch(/Write something/);
    expect((await text(ama.sessionToken, 'a'.repeat(501))).r.message).toMatch(/under 500/);
    expect((await text(ama.sessionToken, Array(14).fill('line').join('\n'))).r.message).toMatch(/12 lines/);
    expect((await op(ama.sessionToken, 'video.submitted', newId('video'), { format: 'yarns', card: { words: 'Hi', card: 'neon' }, visibility: 'connected' })).message).toMatch(/colour/);
    expect((await text(ama.sessionToken, 'Call me on +233 24 123 4567')).r.message).toMatch(/phone numbers/);
    expect((await op(ama.sessionToken, 'video.submitted', newId('video'), { format: 'glints', card: { words: 'Hi', card: 'pulse' }, visibility: 'connected' })).message).toMatch(/YuhYarns/);
  });

  it('a new account’s first public ones are looked at by a person, who sees the words and card', async () => {
    const ama = await member('ama-t3@example.com', 'ama.t3');
    const { id } = await text(ama.sessionToken, 'Hello from Accra', { visibility: 'everyone' });
    expect((await db.query<{ status: string }>('SELECT status FROM video_posts WHERE id = $1', [id]))[0]!.status).toBe('review');
    const staff = await reviewer('staff-t@example.com');
    const queue = (await app.inject({ url: '/internal/v1/videos/review', headers: auth(staff) })).json().items;
    expect(queue[0]).toMatchObject({ id, format: 'yarns', card: { words: 'Hello from Accra', card: 'pulse' }, why: 'first-public' });
  });
});
