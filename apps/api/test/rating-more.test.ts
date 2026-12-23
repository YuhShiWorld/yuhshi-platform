/** RATING, the rest (owner, 2026-12-17, LOCKED): creator choices, tap a word, culture notes, retranslate and retest. */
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

let calls = 0;
/** A translator that gets better the second time, and keeps what it is asked to keep. */
const engine = {
  async detect(words: string) {
    return /\b(bonjour|merci|quartier)\b/i.test(words) ? 'fr' : 'en';
  },
  async translate(words: string, _from: string | null, to: string, keep?: readonly string[]) {
    calls++;
    const kept = (keep ?? []).filter((k) => words.includes(k));
    return calls === 1 ? `[${to}] ${words}` : `[${to} better] ${words}${kept.length ? '' : ''}`;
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
  calls = 0;
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images, translate: engine, gifs: testGifs() },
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
describe('RATING: the writer\'s choices, tap a word and retranslation', () => {
  it('a writer who keeps their words as written gets no See in …, and their kept words go to the engine', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const v = await text(ama.sessionToken, 'Jollof night');
    const fr = await comment(kofi.sessionToken, v, 'Bonjour, merci Mama Ngono');
    expect((await op(kofi.sessionToken, 'translation.mine_set', kofi.userId, { translate: false })).state).toBe('delivered');
    const j = await read(ama.sessionToken, v, '?lang=en');
    const c = j.comments.find((x: { id: string }) => x.id === fr);
    expect(c.lang).toBeUndefined();
    expect(c.keepsWords).toBe(true);
    const t = await app.inject({ method: 'POST', url: `/v1/videos/${v}/comments/${fr}/translate`, headers: auth(ama.sessionToken), payload: { to: 'en' } });
    expect(t.json()).toMatchObject({ ok: true, keepsWords: true });
    // Back on, with a kept name: the name is handed to the engine to keep.
    expect((await op(kofi.sessionToken, 'translation.mine_set', kofi.userId, { translate: true, keep: ['Mama Ngono', ' ', 'Mama Ngono'] })).state).toBe('delivered');
    const mine = (await app.inject({ url: '/v1/me/translation-mine', headers: auth(kofi.sessionToken) })).json();
    expect(mine).toMatchObject({ translate: true, keep: ['Mama Ngono'], shownIn: [] });
    expect((await app.inject({ method: 'POST', url: `/v1/videos/${v}/comments/${fr}/translate`, headers: auth(ama.sessionToken), payload: { to: 'en' } })).json().words).toContain('Bonjour');
    // The writer sees privately which languages their words were shown in, never a count.
    expect((await app.inject({ url: '/v1/me/translation-mine', headers: auth(kofi.sessionToken) })).json().shownIn).toEqual(['en']);
  });

  it('tap a word gives its meaning and a culture note; saved phrases are the person\'s own', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const w = (await app.inject({ method: 'POST', url: '/v1/translate/word', headers: auth(ama.sessionToken), payload: { words: 'le quartier', from: 'fr', to: 'en' } })).json();
    expect(w).toEqual({ ok: true, meaning: '[en] le quartier', notes: [{ id: 'cm-quarter', place: 'CM' }] });
    const id = newId('phrase');
    expect((await op(ama.sessionToken, 'phrasebook.saved', ama.userId, { id, original: 'le quartier', meaning: 'the neighbourhood', from: 'fr', to: 'en', note: 'cm-quarter' })).state).toBe('delivered');
    expect((await op(ama.sessionToken, 'phrasebook.saved', ama.userId, { id: newId('phrase'), original: '', meaning: 'x', from: 'fr', to: 'en' })).state).toBe('failed');
    const mine = (await app.inject({ url: '/v1/me/phrases', headers: auth(ama.sessionToken) })).json();
    expect(mine.phrases).toEqual([expect.objectContaining({ id, original: 'le quartier', meaning: 'the neighbourhood', note: 'cm-quarter' })]);
    expect((await app.inject({ url: '/v1/me/phrases', headers: auth(kofi.sessionToken) })).json().phrases).toEqual([]);
    await op(ama.sessionToken, 'phrasebook.removed', ama.userId, { id });
    expect((await app.inject({ url: '/v1/me/phrases', headers: auth(ama.sessionToken) })).json().phrases).toEqual([]);
  });

  it('5 low ratings get the translation made again; only a passing one replaces it, and the raters see Improved with a dot', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const v = await text(ama.sessionToken, 'Jollof night');
    const fr = await comment(kofi.sessionToken, v, 'Bonjour, merci pour le jollof');
    const readers = [];
    for (const n of [1, 2, 3, 4, 5]) readers.push(await member(`r${n}@example.com`, `reader.${n}`));
    expect((await app.inject({ method: 'POST', url: `/v1/videos/${v}/comments/${fr}/translate`, headers: auth(readers[0]!.sessionToken), payload: { to: 'en' } })).json().words).toBe('[en] Bonjour, merci pour le jollof');
    clock = new Date(clock.getTime() + 60_000);
    for (const r of readers.slice(0, 4)) await op(r.sessionToken, 'translation.rated', r.userId, { textKind: 'comments', textId: fr, from: 'fr', to: 'en', stars: 1, reason: 'wrong-meaning' });
    expect(await app.jobs.retranslateSweep()).toEqual({ checked: 0, improved: 0 });
    await op(readers[4]!.sessionToken, 'translation.rated', readers[4]!.userId, { textKind: 'comments', textId: fr, from: 'fr', to: 'en', stars: 2, reason: 'unnatural' });
    clock = new Date(clock.getTime() + 60_000);
    expect(await app.jobs.retranslateSweep()).toEqual({ checked: 1, improved: 1 });
    const after = (await app.inject({ method: 'POST', url: `/v1/videos/${v}/comments/${fr}/translate`, headers: auth(readers[0]!.sessionToken), payload: { to: 'en' } })).json();
    expect(after).toMatchObject({ words: '[en better] Bonjour, merci pour le jollof', improved: true });
    // Someone who never rated it sees the better words without "Improved".
    expect((await app.inject({ method: 'POST', url: `/v1/videos/${v}/comments/${fr}/translate`, headers: auth(ama.sessionToken), payload: { to: 'en' } })).json().improved).toBeUndefined();
    const dots = await db.query("SELECT user_id FROM notifications WHERE kind = 'translation-improved'");
    expect(dots).toHaveLength(5);
    // Nothing more until 5 new low ratings arrive for the new words.
    expect(await app.jobs.retranslateSweep()).toEqual({ checked: 0, improved: 0 });
  });

  it('a message rated low in YuhChat is translated again once, and its reader sees Improved', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    for (const [a, b] of [[ama, kofi], [kofi, ama]] as const) await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [a.userId, b.userId, clock.toISOString()]);
    const id = newId('message');
    await app.inject({ method: 'POST', url: `/v1/chat/with/${ama.userId}/messages`, headers: auth(kofi.sessionToken), payload: { id, words: 'Bonjour, merci pour le jollof' } });
    const translate = async () => (await app.inject({ method: 'POST', url: `/v1/chat/messages/${id}/translate`, headers: auth(ama.sessionToken), payload: { to: 'en' } })).json();
    expect((await translate()).words).toBe('[en] Bonjour, merci pour le jollof');
    clock = new Date(clock.getTime() + 60_000);
    expect((await op(ama.sessionToken, 'translation.rated', ama.userId, { textKind: 'messages', textId: id, from: 'fr', to: 'en', stars: 1, reason: 'wrong-meaning' })).state).toBe('delivered');
    clock = new Date(clock.getTime() + 60_000);
    expect(await app.jobs.retranslateSweep()).toEqual({ checked: 1, improved: 1 });
    expect(await translate()).toMatchObject({ words: '[en better] Bonjour, merci pour le jollof', improved: true });
    expect((await db.query<{ link: unknown }>("SELECT link FROM notifications WHERE kind = 'translation-improved' AND user_id = $1", [ama.userId]))[0]!.link).toMatchObject({ chatWith: kofi.userId });
    expect(await app.jobs.retranslateSweep()).toEqual({ checked: 0, improved: 0 });
  });
});
