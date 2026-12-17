/** Save to a list (owner, 2026-12-17): Watch later, Favourites, your own lists, public or private. */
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
async function postVideo(token: string, extra: Record<string, unknown> = {}) {
  const main = (await upload(token, 'glint.mp4')).json();
  const id = newId('video');
  const r = await op(token, 'video.submitted', id, { format: 'glints', upload: main.id, visibility: 'everyone', title: 'Jollof at home', ...extra });
  // Checks and a person's review are other tests' business: here the video is simply posted.
  await db.query("UPDATE video_posts SET status = 'posted', posted_at = $2 WHERE id = $1", [id, clock.toISOString()]);
  return { id, r };
}

const myLists = async (token: string, video?: string) => (await app.inject({ url: `/v1/me/lists${video ? `?video=${video}` : ''}`, headers: auth(token) })).json();
const listsOf = async (token: string, userId: string) => (await app.inject({ url: `/v1/people/${userId}/lists`, headers: auth(token) })).json();
const openList = async (token: string, userId: string, list: string) => (await app.inject({ url: `/v1/people/${userId}/lists/${list}`, headers: auth(token) })).json();

describe('Save to a list (owner, 2026-12-17)', () => {
  it('saves to Watch later and Favourites, makes your own lists and never tells the creator', async () => {
    const ama = await member('ama-lists@example.com', 'ama.lists');
    const kofi = await member('kofi-lists@example.com', 'kofi.lists');
    const { id } = await postVideo(ama.sessionToken);
    // Watch later and Favourites are there before the first save.
    const first = await myLists(kofi.sessionToken, id);
    expect(first.lists.map((l: any) => l.id)).toEqual(['later', 'favourites']);
    expect(first.holding).toEqual([]);
    expect(await op(kofi.sessionToken, 'list.saved', kofi.userId, { list: 'later', video: id })).toMatchObject({ state: 'delivered' });
    const own = newId('savedList');
    expect(await op(kofi.sessionToken, 'list.created', kofi.userId, { list: own, name: '  Sunday   cooking ', visibility: 'public' })).toMatchObject({ state: 'delivered' });
    expect(await op(kofi.sessionToken, 'list.saved', kofi.userId, { list: own, video: id })).toMatchObject({ state: 'delivered' });
    const after = await myLists(kofi.sessionToken, id);
    expect(after.holding.sort()).toEqual([own, 'later'].sort());
    expect(after.lists.find((l: any) => l.id === own)).toMatchObject({ name: 'Sunday cooking', visibility: 'public', count: 1 });
    // The creator hears nothing: no notification, nothing in their stream.
    const notes = (await app.inject({ url: '/v1/notifications', headers: auth(ama.sessionToken) })).json();
    expect(JSON.stringify(notes)).not.toContain(kofi.userId);
    const stream = (await app.inject({ url: `/v1/streams/${ama.userId}`, headers: auth(ama.sessionToken) })).json();
    expect(stream.events.map((e: any) => e.type)).not.toContain('list.saved');
    // The log keeps no name.
    const mine = (await app.inject({ url: `/v1/streams/${kofi.userId}`, headers: auth(kofi.sessionToken) })).json();
    expect(JSON.stringify(mine.events)).not.toContain('Sunday');
    // Taking it out.
    await op(kofi.sessionToken, 'list.unsaved', kofi.userId, { list: 'later', video: id });
    expect((await myLists(kofi.sessionToken, id)).holding).toEqual([own]);
  });

  it('shows others only public lists and only videos they may see, never across a block', async () => {
    const ama = await member('ama-lists2@example.com', 'ama.lists2');
    const kofi = await member('kofi-lists2@example.com', 'kofi.lists2');
    const efua = await member('efua-lists2@example.com', 'efua.lists2');
    const open = (await postVideo(ama.sessionToken)).id;
    const shut = (await postVideo(ama.sessionToken, { visibility: 'only-me' })).id;
    const pub = newId('savedList');
    const priv = newId('savedList');
    await op(ama.sessionToken, 'list.created', ama.userId, { list: pub, name: 'Best of home', visibility: 'public' });
    await op(ama.sessionToken, 'list.created', ama.userId, { list: priv, name: 'Just mine', visibility: 'private' });
    await op(ama.sessionToken, 'list.saved', ama.userId, { list: pub, video: open });
    await op(ama.sessionToken, 'list.saved', ama.userId, { list: pub, video: shut });
    await op(ama.sessionToken, 'list.saved', ama.userId, { list: 'favourites', video: open });
    // Ama sees all her lists; Kofi only the public one, with only the video he may see.
    expect((await listsOf(ama.sessionToken, ama.userId)).lists.map((l: any) => l.id)).toEqual(expect.arrayContaining(['later', 'favourites', pub, priv]));
    const seen = await listsOf(kofi.sessionToken, ama.userId);
    expect(seen.lists.map((l: any) => l.id)).toEqual([pub]);
    expect(seen.lists[0]).toMatchObject({ name: 'Best of home', count: 1 });
    expect((await openList(kofi.sessionToken, ama.userId, pub)).items.map((i: any) => i.id)).toEqual([open]);
    expect(await openList(kofi.sessionToken, ama.userId, priv)).toMatchObject({ ok: false });
    expect(await openList(kofi.sessionToken, ama.userId, 'favourites')).toMatchObject({ ok: false });
    // Favourites made public shows; Watch later never can.
    expect(await op(ama.sessionToken, 'list.changed', ama.userId, { list: 'favourites', visibility: 'public' })).toMatchObject({ state: 'delivered' });
    expect(await op(ama.sessionToken, 'list.changed', ama.userId, { list: 'later', visibility: 'public' })).toMatchObject({ state: 'failed' });
    expect((await listsOf(kofi.sessionToken, ama.userId)).lists.map((l: any) => l.id)).toEqual(['favourites', pub]);
    // A block hides every list both ways.
    expect((await listsOf(efua.sessionToken, ama.userId)).lists.length).toBe(2);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [efua.userId, ama.userId]);
    expect(await listsOf(efua.sessionToken, ama.userId)).toMatchObject({ ok: false });
    expect(await openList(efua.sessionToken, ama.userId, pub)).toMatchObject({ ok: false });
  });

  it('checks names, renames, deletes and keeps Watch later and Favourites', async () => {
    const kofi = await member('kofi-lists3@example.com', 'kofi.lists3');
    const own = newId('savedList');
    expect(await op(kofi.sessionToken, 'list.created', kofi.userId, { list: own, name: '' })).toMatchObject({ state: 'failed' });
    expect(await op(kofi.sessionToken, 'list.created', kofi.userId, { list: own, name: 'x'.repeat(41) })).toMatchObject({ state: 'failed' });
    expect(await op(kofi.sessionToken, 'list.created', kofi.userId, { list: own, name: 'Call me on +233 24 123 4567' })).toMatchObject({ state: 'failed' });
    expect(await op(kofi.sessionToken, 'list.created', kofi.userId, { list: own, name: 'Road trips' })).toMatchObject({ state: 'delivered' });
    expect(await op(kofi.sessionToken, 'list.changed', kofi.userId, { list: own, name: 'Road trips 2027' })).toMatchObject({ state: 'delivered' });
    expect((await myLists(kofi.sessionToken)).lists.find((l: any) => l.id === own).name).toBe('Road trips 2027');
    expect(await op(kofi.sessionToken, 'list.changed', kofi.userId, { list: 'favourites', name: 'Mine' })).toMatchObject({ state: 'failed' });
    expect(await op(kofi.sessionToken, 'list.deleted', kofi.userId, { list: 'later' })).toMatchObject({ state: 'failed' });
    expect(await op(kofi.sessionToken, 'list.deleted', kofi.userId, { list: own })).toMatchObject({ state: 'delivered' });
    expect((await myLists(kofi.sessionToken)).lists.map((l: any) => l.id)).toEqual(['later', 'favourites']);
    // Only your own lists: someone else's list id is never found.
    const ama = await member('ama-lists3@example.com', 'ama.lists3');
    const hers = newId('savedList');
    await op(ama.sessionToken, 'list.created', ama.userId, { list: hers, name: 'Hers' });
    expect(await op(kofi.sessionToken, 'list.changed', kofi.userId, { list: hers, name: 'Taken' })).toMatchObject({ state: 'failed' });
    expect(await op(kofi.sessionToken, 'list.saved', ama.userId, { list: hers, video: newId('video') })).toMatchObject({ state: 'failed' });
  });

  it('keeps your order and sort, reports videos you can no longer watch, and gives a public list its address', async () => {
    const ama = await member('ama-lists4@example.com', 'ama.lists4');
    const kofi = await member('kofi-lists4@example.com', 'kofi.lists4');
    const one = (await postVideo(ama.sessionToken)).id;
    clock = new Date(clock.getTime() + 60_000);
    const two = (await postVideo(ama.sessionToken)).id;
    const [a, b, c] = [newId('savedList'), newId('savedList'), newId('savedList')];
    for (const [id, name] of [[a, 'First'], [b, 'Second'], [c, 'Third']] as const) await op(kofi.sessionToken, 'list.created', kofi.userId, { list: id, name, visibility: 'public' });
    // Move Third to the top of your own lists.
    expect(await op(kofi.sessionToken, 'list.changed', kofi.userId, { list: c, position: 0 })).toMatchObject({ state: 'delivered' });
    expect((await myLists(kofi.sessionToken)).lists.filter((l: any) => l.kind === 'own').map((l: any) => l.name)).toEqual(['Third', 'First', 'Second']);
    expect(await op(kofi.sessionToken, 'list.changed', kofi.userId, { list: 'later', position: 0 })).toMatchObject({ state: 'failed' });
    // Newest saved first, or oldest.
    await op(kofi.sessionToken, 'list.saved', kofi.userId, { list: a, video: one });
    clock = new Date(clock.getTime() + 60_000);
    await op(kofi.sessionToken, 'list.saved', kofi.userId, { list: a, video: two });
    expect((await openList(kofi.sessionToken, kofi.userId, a)).items.map((i: any) => i.id)).toEqual([two, one]);
    await op(kofi.sessionToken, 'list.changed', kofi.userId, { list: a, sort: 'oldest' });
    expect((await openList(kofi.sessionToken, kofi.userId, a)).items.map((i: any) => i.id)).toEqual([one, two]);
    // A saved video made private: gone from the list, and named to its owner to clear.
    await op(ama.sessionToken, 'video.visibility_changed', two, { visibility: 'only-me' });
    const after = await openList(kofi.sessionToken, kofi.userId, a);
    expect(after.items.map((i: any) => i.id)).toEqual([one]);
    expect(after.unavailable).toEqual([two]);
    // Its public address; anyone (signed out) sees only Everyone videos, never indexed.
    expect(after.list.link).toMatch(/^https:\/\/yuhshi\.com\/@kofi\.lists4\/lists\/[a-z0-9]{8}$/);
    const code = after.list.link.split('/').pop();
    const pub = (await app.inject({ url: `/v1/public/people/kofi.lists4/lists/${code}` })).json();
    expect(pub).toMatchObject({ ok: true, index: false, list: { name: 'First', owner: { username: 'kofi.lists4' } } });
    expect(pub.items).toHaveLength(1);
    // Made private again: the address answers Not found.
    await op(kofi.sessionToken, 'list.changed', kofi.userId, { list: a, visibility: 'private' });
    expect((await app.inject({ url: `/v1/public/people/kofi.lists4/lists/${code}` })).json()).toMatchObject({ ok: false });
    // Sets say which videos are already in one of your lists.
    const set = (await app.inject({ url: '/v1/videos/sets?format=glints', headers: auth(kofi.sessionToken) })).json().set;
    const listed = set.items.find((x: any) => x.id === one);
    if (listed) expect(listed.mine.listed).toBe(true);
  });
});
