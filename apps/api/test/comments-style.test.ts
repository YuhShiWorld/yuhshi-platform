/** YuhComments in the YouTube style (owner, 2026-12-17): the order button, one pinned comment and "See in English". */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, testGifs, testTranslator } from '@yuhshi/providers';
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
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images, translate: testTranslator(), gifs: testGifs() },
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
const text = async (token: string, words: string) => {
  const id = newId('video');
  await op(token, 'video.submitted', id, { format: 'yarns', visibility: 'connected', card: { words, card: 'spirit' } });
  await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone', format = 'glints', card = NULL WHERE id = $1", [id]);
  return id;
};
async function comment(token: string, video: string, words: string, parent?: string) {
  const id = newId('comment');
  const r = await op(token, 'video.commented', id, { video, words, ...(parent ? { parent } : {}) });
  expect(r.state, JSON.stringify(r)).toBe('delivered');
  clock = new Date(clock.getTime() + 60_000);
  return id;
}
const read = async (token: string, video: string, q = '') => (await app.inject({ url: `/v1/videos/${video}/comments${q}`, headers: auth(token) })).json();
const pin = (token: string, video: string, commentId: string | null) => app.inject({ method: 'POST', url: `/v1/videos/${video}/pin`, headers: auth(token), payload: { commentId } });

describe('YuhComments in the YouTube style', () => {
  it('orders newest first, the creator first, or replies to you first, the pinned one always leading', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const lin = await member('lin@example.com', 'lin.wei');
    const v = await text(ama.sessionToken, 'Jollof night');
    const a = await comment(kofi.sessionToken, v, 'First');
    const b = await comment(ama.sessionToken, v, 'Thanks all');
    const c = await comment(lin.sessionToken, v, 'Lovely');
    await comment(ama.sessionToken, v, 'Glad you liked it', a);
    const tops = (j: { comments: { id: string; parentId: string | null }[] }) => j.comments.filter((x) => !x.parentId).map((x) => x.id);
    // Top by default (NEW UPDATE, owner 2026-12-18): "First" has a reply, so it leads; a place only, never a count.
    const top = await read(kofi.sessionToken, v);
    expect(top).toMatchObject({ order: 'top', pinnedId: null, canPin: false });
    expect(tops(top)).toEqual([a, c, b]);
    expect(JSON.stringify(top)).not.toMatch(/"(score|reactionsCount|replies)":/);
    const newest = await read(kofi.sessionToken, v, '?order=newest');
    expect(newest).toMatchObject({ order: 'newest', pinnedId: null, canPin: false });
    expect(tops(newest)).toEqual([c, b, a]);
    expect(newest.comments.find((x: { id: string }) => x.id === b).creator).toBe(true);
    expect(tops(await read(kofi.sessionToken, v, '?order=creator'))).toEqual([b, c, a]);
    // Ama answered Kofi's comment: for Kofi that thread comes first.
    expect(tops(await read(kofi.sessionToken, v, '?order=toYou'))).toEqual([a, c, b]);
    expect((await read(kofi.sessionToken, v, '?order=nonsense')).order).toBe('top');
    // Only the creator pins; one at a time; never a reply.
    expect((await pin(kofi.sessionToken, v, c)).statusCode).toBe(404);
    expect((await pin(ama.sessionToken, v, c)).json()).toMatchObject({ pinnedId: c });
    expect((await pin(ama.sessionToken, v, a)).json()).toMatchObject({ pinnedId: a });
    const reply = (await read(ama.sessionToken, v)).comments.find((x: { parentId: string | null }) => x.parentId).id;
    expect((await pin(ama.sessionToken, v, reply)).statusCode).toBe(422);
    const pinned = await read(lin.sessionToken, v, '?order=creator');
    expect(pinned.pinnedId).toBe(a);
    expect(tops(pinned)).toEqual([a, b, c]);
    // History is kept; removing the pinned comment ends the pin.
    await app.inject({ method: 'POST', url: `/v1/videos/${v}/comments/${a}`, headers: auth(ama.sessionToken), payload: { action: 'remove' } });
    expect((await read(lin.sessionToken, v)).pinnedId).toBeNull();
    const history = await db.query<{ action: string }>('SELECT action FROM comment_pins WHERE video_id = $1 ORDER BY id', [v]);
    expect(history.map((h) => h.action)).toEqual(['pin', 'pin', 'unpin']);
  });

  it('a block ends what a pin shows', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const lin = await member('lin@example.com', 'lin.wei');
    const v = await text(ama.sessionToken, 'Jollof night');
    const a = await comment(kofi.sessionToken, v, 'First');
    await pin(ama.sessionToken, v, a);
    expect((await read(lin.sessionToken, v)).pinnedId).toBe(a);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect((await read(lin.sessionToken, v)).pinnedId).toBeNull();
  });

  it('offers "See in English" only for comments in another language, and keeps each translation until the words change', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const v = await text(ama.sessionToken, 'Jollof night');
    const fr = await comment(kofi.sessionToken, v, 'Bonjour, j\'adore ce jollof');
    const en = await comment(kofi.sessionToken, v, 'So good');
    const j = await read(ama.sessionToken, v, '?lang=en');
    expect(j.translates).toBe(true);
    expect(j.comments.find((x: { id: string }) => x.id === fr).lang).toBe('fr');
    expect(j.comments.find((x: { id: string }) => x.id === en).lang).toBeUndefined();
    expect((await read(ama.sessionToken, v)).translates).toBe(false);
    const t = await app.inject({ method: 'POST', url: `/v1/videos/${v}/comments/${fr}/translate`, headers: auth(ama.sessionToken), payload: { to: 'en' } });
    expect(t.json()).toEqual({ ok: true, words: "[en] Bonjour, j'adore ce jollof", lang: 'en', from: 'fr' });
    const kept = await db.query('SELECT 1 FROM comment_translations WHERE comment_id = $1', [fr]);
    expect(kept).toHaveLength(1);
    expect((await app.inject({ method: 'POST', url: `/v1/videos/${v}/comments/${fr}/translate`, headers: auth(ama.sessionToken), payload: { to: 'english' } })).statusCode).toBe(422);
  });

  it('GIFs from a free partner: asked by YuhShi, safe words only, and only GIFs YuhShi handed out can be sent', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const v = await text(ama.sessionToken, 'Jollof night');
    const get = async (q = '') => (await app.inject({ url: `/v1/gifs${q}`, headers: auth(kofi.sessionToken) })).json();
    const trending = await get();
    expect(trending).toMatchObject({ ok: true, available: true, credit: 'Powered by TEST' });
    expect(trending.gifs).toHaveLength(6);
    expect((await get('?q=party')).gifs.map((g: { title: string }) => g.title)).toEqual(['Party time']);
    expect((await get('?q=stupid')).gifs).toEqual([]);
    const key = trending.gifs[0].key;
    const id = newId('comment');
    expect(await op(kofi.sessionToken, 'video.commented', id, { video: v, words: '', attachment: { kind: 'gif', id: key } })).toMatchObject({ state: 'delivered' });
    const shown = (await read(ama.sessionToken, v)).comments.find((x: { id: string }) => x.id === id);
    expect(shown.attachment).toMatchObject({ kind: 'gif', id: key, title: 'Happy dance', full: { url: 'https://gifs.test.yuhshi.com/0.webp' } });
    const r = await op(kofi.sessionToken, 'video.commented', newId('comment'), { video: v, words: '', attachment: { kind: 'gif', id: 'test:made-up' } });
    expect(r).toMatchObject({ state: 'failed', message: 'Choose a GIF from the list.' });
  });
});
