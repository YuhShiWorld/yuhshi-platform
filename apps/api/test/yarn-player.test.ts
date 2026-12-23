/** The YuhYarn player's server side (owner, 2026-12-23; registers/video.v1.json yarns): a person's YuhYarns in time order, pausing a person, the place, replies with a YuhYarn, profile collections and the creator's private total. */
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


const keepUp = (a: string, b: string) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [a, b, clock.toISOString()]);
const yarns = async (token: string, q = '') => (await app.inject({ url: `/v1/yarns${q}`, headers: auth(token) })).json() as { ok: boolean; yarns: Array<Record<string, any>>; paused: string[]; code?: string };

describe('the YuhYarn player', () => {
  it('gives the YuhYarns of your Keep ups oldest first, with what you have watched, and only for 24 hours', async () => {
    const ama = await member('ama-y@example.com', 'ama.y');
    const kofi = await member('kofi-y@example.com', 'kofi.y');
    await connect(ama.userId, kofi.userId);
    await keepUp(kofi.userId, ama.userId);
    const a = await text(ama.sessionToken, 'First words of the day from Kumasi market', { place: '  Kumasi   market ', replyYarn: true });
    clock = new Date(clock.getTime() + 3_600_000);
    const b = await text(ama.sessionToken, 'Second words, an hour later');
    const got = await yarns(kofi.sessionToken);
    expect(got.yarns.map((y) => y.id)).toEqual([a.id, b.id]);
    expect(got.yarns[0]).toMatchObject({ format: 'yarns', seen: false, place: 'Kumasi market', replyable: true });
    expect(got.yarns[1]).toMatchObject({ place: null, replyable: false });
    // Others never get a total or who watched.
    expect(got.yarns[0]).not.toHaveProperty('watched');
    expect(got.yarns[0]).not.toHaveProperty('totals');
    await app.inject({ method: 'POST', url: `/v1/videos/${a.id}/seen`, headers: auth(kofi.sessionToken) });
    expect((await yarns(kofi.sessionToken)).yarns.map((y) => y.seen)).toEqual([true, false]);
    // One person's, and one YuhYarn from a link or notice (the whole of that person's).
    expect((await yarns(kofi.sessionToken, `?user=${ama.userId}`)).yarns).toHaveLength(2);
    expect((await yarns(kofi.sessionToken, `?one=${b.id}`)).yarns.map((y) => y.id)).toEqual([a.id, b.id]);
    // After 24 hours they are gone from the player.
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    expect((await yarns(kofi.sessionToken)).yarns).toHaveLength(0);
  });

  it('shows the creator only their own private total, from 5, never who', async () => {
    const ama = await member('ama-w@example.com', 'ama.w');
    const a = await text(ama.sessionToken, 'Who is up this early in Kumasi today?');
    const mine = async () => (await yarns(ama.sessionToken, `?user=${ama.userId}`)).yarns[0]!;
    expect(await mine()).toMatchObject({ id: a.id, own: true, watched: null });
    for (let k = 0; k < 5; k++) {
      const p = await member(`w${k}@example.com`, `watcher.${k}`);
      await connect(ama.userId, p.userId);
      await app.inject({ method: 'POST', url: `/v1/videos/${a.id}/seen`, headers: auth(p.sessionToken) });
    }
    const after = await mine();
    expect(after.watched).toBe(5);
    expect(JSON.stringify(after)).not.toContain('watcher.');
  });

  it('pauses a person: their YuhYarns leave your rows until you bring them back, and opening them directly still works', async () => {
    const ama = await member('ama-p@example.com', 'ama.p');
    const kofi = await member('kofi-p@example.com', 'kofi.p');
    await connect(ama.userId, kofi.userId);
    await keepUp(kofi.userId, ama.userId);
    await text(ama.sessionToken, 'Words that will be paused for Kofi');
    expect((await app.inject({ method: 'POST', url: '/v1/yarns/pause', headers: auth(kofi.sessionToken), payload: { creator: ama.userId } })).json()).toMatchObject({ ok: true, paused: true });
    const got = await yarns(kofi.sessionToken);
    expect(got.yarns).toHaveLength(0);
    expect(got.paused).toEqual([ama.userId]);
    expect((await app.inject({ url: '/v1/yarns/paused', headers: auth(kofi.sessionToken) })).json().paused).toEqual([ama.userId]);
    expect((await yarns(kofi.sessionToken, `?user=${ama.userId}`)).yarns).toHaveLength(1);
    await app.inject({ method: 'POST', url: '/v1/yarns/pause', headers: auth(kofi.sessionToken), payload: { creator: ama.userId, on: false } });
    expect((await yarns(kofi.sessionToken)).yarns).toHaveLength(1);
    expect((await app.inject({ method: 'POST', url: '/v1/yarns/pause', headers: auth(kofi.sessionToken), payload: { creator: kofi.userId } })).statusCode).toBe(422);
  });

  it('never shows YuhYarns across a block, and keeps a place free of contact details', async () => {
    const ama = await member('ama-b@example.com', 'ama.b');
    const kofi = await member('kofi-b@example.com', 'kofi.b');
    await connect(ama.userId, kofi.userId);
    await keepUp(kofi.userId, ama.userId);
    const a = await text(ama.sessionToken, 'Harmattan morning, the dust turns the sun silver', { place: 'call 0244 123 456' });
    expect((await yarns(kofi.sessionToken)).yarns[0]).toMatchObject({ id: a.id, place: null });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect((await yarns(kofi.sessionToken)).yarns).toHaveLength(0);
    expect((await yarns(kofi.sessionToken, `?user=${ama.userId}`)).yarns).toHaveLength(0);
  });

  it('lets someone reply with a YuhYarn only where the creator allows it', async () => {
    const ama = await member('ama-r@example.com', 'ama.r');
    const kofi = await member('kofi-r@example.com', 'kofi.r');
    await connect(ama.userId, kofi.userId);
    const open = await text(ama.sessionToken, 'Reply to this one with yours', { replyYarn: true });
    const closed = await text(ama.sessionToken, 'This one takes no YuhYarn replies');
    const yes = await text(kofi.sessionToken, 'Here is mine, in answer', { replyTo: open.id });
    const no = await text(kofi.sessionToken, 'And an answer that is not allowed', { replyTo: closed.id });
    const rows = await db.query<{ id: string; reply_to: string | null }>('SELECT id, reply_to FROM video_posts WHERE id = ANY($1)', [[yes.id, no.id]]);
    expect(rows.find((r) => r.id === yes.id)!.reply_to).toBe(open.id);
    expect(rows.find((r) => r.id === no.id)!.reply_to).toBeNull();
    expect((await yarns(ama.sessionToken, `?user=${kofi.userId}`)).yarns.find((y) => y.id === yes.id)).toMatchObject({ replyTo: open.id });
  });

  it('keeps chosen YuhYarns on the profile as collections, past 24 hours, for people who may see them', async () => {
    const ama = await member('ama-c@example.com', 'ama.c');
    const kofi = await member('kofi-c@example.com', 'kofi.c');
    await connect(ama.userId, kofi.userId);
    const a = await text(ama.sessionToken, 'Kente weaving, day one in Bonwire');
    const made = (await app.inject({ method: 'POST', url: '/v1/me/yarn-collections', headers: auth(ama.sessionToken), payload: { name: 'Bonwire' } })).json();
    expect(made).toMatchObject({ ok: true, collection: { name: 'Bonwire', items: [] } });
    const col = made.collection.id as string;
    expect((await app.inject({ method: 'POST', url: `/v1/me/yarn-collections/${col}/items`, headers: auth(ama.sessionToken), payload: { video: a.id } })).json()).toEqual({ ok: true });
    // Nobody else can add to it, and only your own YuhYarns go in.
    const theirs = await text(kofi.sessionToken, 'Not yours to pin, this one');
    expect((await app.inject({ method: 'POST', url: `/v1/me/yarn-collections/${col}/items`, headers: auth(ama.sessionToken), payload: { video: theirs.id } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/v1/me/yarn-collections/${col}/items`, headers: auth(kofi.sessionToken), payload: { video: theirs.id } })).statusCode).toBe(404);
    clock = new Date(clock.getTime() + 72 * 3_600_000);
    const seen = (await app.inject({ url: `/v1/users/${ama.userId}/yarn-collections`, headers: auth(kofi.sessionToken) })).json();
    expect(seen.collections).toHaveLength(1);
    expect(seen.collections[0]).toMatchObject({ id: col, name: 'Bonwire', cover: { id: a.id } });
    expect(seen.collections[0]).not.toHaveProperty('items');
    expect((await yarns(kofi.sessionToken, `?collection=${col}`)).yarns.map((y) => y.id)).toEqual([a.id]);
    // A name can't carry contact details; a removed collection is gone.
    expect((await app.inject({ method: 'POST', url: '/v1/me/yarn-collections', headers: auth(ama.sessionToken), payload: { name: 'call 0244 123 456' } })).statusCode).toBe(422);
    await app.inject({ method: 'POST', url: `/v1/me/yarn-collections/${col}/remove`, headers: auth(ama.sessionToken) });
    expect((await app.inject({ url: `/v1/users/${ama.userId}/yarn-collections`, headers: auth(kofi.sessionToken) })).json().collections).toHaveLength(0);
    expect((await yarns(kofi.sessionToken, `?collection=${col}`)).ok).toBe(false);
  });
});
