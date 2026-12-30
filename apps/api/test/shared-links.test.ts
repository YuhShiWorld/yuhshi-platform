/** What a shared address opens in the app (modules/shared-links.ts; registers/addresses.v1.json items.appLinks). */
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


const shared = async (t: string | null, kind: string, code: string) => {
  const r = await app.inject({ url: `/v1/shared/${kind}/${code}`, headers: t ? auth(t) : {} });
  return { status: r.statusCode, ...r.json() };
};
const codeOf = async (id: string, code: string) => {
  await db.query('UPDATE video_posts SET code = $2 WHERE id = $1', [id, code]);
  return code;
};

describe('a shared address', () => {
  it('opens a video only for someone who may see it, and says the same for private and missing ones', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const { id } = await postVideo(ama.sessionToken);
    await db.query("UPDATE video_posts SET status = 'posted', posted_at = $2 WHERE id = $1", [id, clock.toISOString()]);
    const code = await codeOf(id, 'abcd2345');
    expect((await shared(null, 'glint', code)).status).toBe(401);
    expect(await shared(kofi.sessionToken, 'glint', code)).toMatchObject({ status: 200, id, yours: false });
    expect(await shared(kofi.sessionToken, 'drop', code.toUpperCase())).toMatchObject({ id });
    expect(await shared(ama.sessionToken, 'glint', code)).toMatchObject({ id, yours: true });
    const missing = await shared(kofi.sessionToken, 'glint', 'zzzz2345');
    expect(missing.status).toBe(404);
    for (const kind of ['yarn', 'market', 'constructor']) expect((await shared(kofi.sessionToken, kind, code)).status, kind).toBe(404);
    await db.query("UPDATE video_posts SET visibility = 'connected' WHERE id = $1", [id]);
    expect(await shared(kofi.sessionToken, 'glint', code)).toEqual(missing);
    await db.query("UPDATE video_posts SET visibility = 'everyone' WHERE id = $1", [id]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect(await shared(kofi.sessionToken, 'glint', code)).toEqual(missing);
  });

  it('opens a YuhSaga too, in the app and on yuhshi.com, and gives the link its picture', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    await inCountry(ama.sessionToken, 'GH');
    const { id } = await postVideo(ama.sessionToken);
    await db.query("UPDATE video_posts SET status = 'posted', format = 'sagas', posted_at = $2 WHERE id = $1", [id, clock.toISOString()]);
    const code = await codeOf(id, 'abcd2347');
    expect(await shared(kofi.sessionToken, 'glint', code)).toMatchObject({ status: 200, id });
    const page = () => app.inject({ url: `/v1/public/items/glint/${code}` });
    const still = () => app.inject({ url: `/v1/public/items/glint/${code}/still` });
    expect((await page()).json()).toMatchObject({ private: false, format: 'sagas', title: 'Jollof at home', still: { wide: expect.any(Boolean) } });
    const picture = await still();
    expect([picture.statusCode, picture.headers['content-type'], picture.headers['x-robots-tag']]).toEqual([200, 'image/jpeg', 'noimageindex']);
    // From a call, someone else is seen too: words only. The same for a YuhYarn, which is gone after a day.
    for (const change of [`source = '{"kind":"yuhhop","countries":["GH","BR"],"dropCode":null}'`, "source = NULL, visibility = 'connected'", "visibility = 'everyone', format = 'yarns'", "format = 'glints', status = 'removed'"]) {
      await db.query(`UPDATE video_posts SET ${change} WHERE id = $1`, [id]);
      expect((await still()).statusCode, change).toBe(404);
      expect((await page()).json(), change).not.toHaveProperty('still');
    }
    await db.query("UPDATE video_posts SET status = 'posted' WHERE id = $1", [id]);
    expect((await still()).statusCode).toBe(200);
  });

  it('a YuhYarn is gone after 24 hours', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    await text(ama.sessionToken, 'Rain in Kumasi', { visibility: 'everyone' });
    const id = (await db.query<{ id: string }>("SELECT id FROM video_posts WHERE format = 'yarns'"))[0]!.id;
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone', posted_at = $2 WHERE id = $1", [id, clock.toISOString()]);
    const code = await codeOf(id, 'abcd2346');
    expect(await shared(kofi.sessionToken, 'yarn', code)).toMatchObject({ status: 200, id });
    await db.query('UPDATE video_posts SET posted_at = $2 WHERE id = $1', [id, new Date(clock.getTime() - 24 * 3_600_000).toISOString()]);
    expect((await shared(kofi.sessionToken, 'yarn', code)).status).toBe(404);
  });

  it('a list only while it is public, and never across a block', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    await db.query("INSERT INTO saved_lists (id, owner_id, kind, name, visibility, position, code, created_at, updated_at) VALUES ('lst_a', $1, 'own', 'Food', 'public', 0, 'abcd2347', $2, $2)", [ama.userId, clock.toISOString()]);
    expect(await shared(kofi.sessionToken, 'list', 'abcd2347')).toMatchObject({ status: 200, id: 'lst_a', ownerId: ama.userId });
    await db.query("UPDATE saved_lists SET visibility = 'private'");
    expect((await shared(kofi.sessionToken, 'list', 'abcd2347')).status).toBe(404);
    await db.query("UPDATE saved_lists SET visibility = 'public'");
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, ama.userId, clock.toISOString()]);
    expect((await shared(kofi.sessionToken, 'list', 'abcd2347')).status).toBe(404);
  });
});
