/** YuhChat (build session M1): private messages between people who keep up with each other. */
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

const keepUp = (a: string, b: string) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a, b, clock.toISOString()]);
const mutual = async (a: string, b: string) => {
  await keepUp(a, b);
  await keepUp(b, a);
};
const people = async (token: string) => ((await app.inject({ url: '/v1/chat/people', headers: auth(token) })).json().people as Array<{ userId: string }>).map((p) => p.userId);

describe('who you can chat with', () => {
  it('is people who keep up with each other, never one way only and never across a block', async () => {
    const ama = await member('ama-c@example.com', 'ama.c');
    const kofi = await member('kofi-c@example.com', 'kofi.c');
    const zola = await member('zola-c@example.com', 'zola.c');
    await mutual(ama.userId, kofi.userId);
    await keepUp(ama.userId, zola.userId);
    expect(await people(ama.sessionToken)).toEqual([kofi.userId]);
    expect(await people(zola.sessionToken)).toEqual([]);
    await op(kofi.sessionToken, 'block.added', newId('block'), { userId: ama.userId });
    expect(await people(ama.sessionToken)).toEqual([]);
    expect(await people(kofi.sessionToken)).toEqual([]);
  });
  it('needs a signed-in person', async () => {
    expect((await app.inject({ url: '/v1/chat/people' })).statusCode).toBe(401);
  });
});

type Sent = { ok: boolean; code?: string; message?: string; id: string };
const say = async (token: string, to: string, body: Record<string, unknown>, id: string = newId('message')) =>
  ({ ...(await app.inject({ method: 'POST', url: `/v1/chat/with/${to}/messages`, headers: auth(token), payload: { id, ...body } })).json(), id }) as Sent;
const read = async (token: string, to: string, q = '') => (await app.inject({ url: `/v1/chat/with/${to}${q}`, headers: auth(token) })).json() as { ok: boolean; canWrite: boolean; more: boolean; messages: Array<Record<string, any>> };
const list = async (token: string) => (await app.inject({ url: '/v1/chat/list', headers: auth(token) })).json() as { unread: boolean; chats: Array<Record<string, any>> };
const seen = (token: string, to: string) => app.inject({ method: 'POST', url: `/v1/chat/with/${to}/read`, headers: auth(token) });
const post = async (token: string, url: string, payload: Record<string, unknown> = {}, method: 'POST' | 'PUT' = 'POST') => (await app.inject({ method, url, headers: auth(token), payload })).json() as Record<string, any>;
const notes = async (token: string) => (await app.inject({ url: '/v1/notifications', headers: auth(token) })).json().items as Array<Record<string, any>>;
async function friends() {
  const ama = await member('ama-c@example.com', 'ama.c');
  const kofi = await member('kofi-c@example.com', 'kofi.c');
  await mutual(ama.userId, kofi.userId);
  return { ama, kofi };
}
const later = (ms: number) => {
  clock = new Date(clock.getTime() + ms);
};

describe('YuhChat', () => {
  it('keeps Kind Words private: "fine between us" is only the reader\'s, and a Warning lasts 7 days', async () => {
    const { ama, kofi } = await friends();
    const kind = async (t: string, to: string) => (await app.inject({ url: `/v1/chat/with/${to}/kind`, headers: auth(t) })).json();
    expect(await kind(ama.sessionToken, kofi.userId)).toEqual({ ok: true, fine: false, theirs: false, warned: null });
    // Hurtful words are not refused by the server, and nothing about them is written down.
    const sent = await say(ama.sessionToken, kofi.userId, { words: 'You idiot' });
    expect(sent.ok).toBe(true);
    // Ama can't say that her own words are fine: only Kofi can.
    await post(kofi.sessionToken, `/v1/chat/with/${ama.userId}/kind`, { fine: true });
    expect(await kind(ama.sessionToken, kofi.userId)).toMatchObject({ fine: false, theirs: true });
    expect((await list(kofi.sessionToken)).chats[0]).toMatchObject({ fine: true });
    expect((await list(ama.sessionToken)).chats[0]!.fine).toBeUndefined();
    await post(kofi.sessionToken, `/v1/chat/with/${ama.userId}/kind`, { fine: false });
    expect(await kind(ama.sessionToken, kofi.userId)).toMatchObject({ theirs: false });

    // Kofi reports it. The reviewer sees the first step, gives a Warning, and the next report shows the step after it.
    await op(kofi.sessionToken, 'report.filed', newId('report'), { subjectKind: 'message', subjectId: sent.id, userId: ama.userId, reason: 'harassment' });
    const staff = await reviewer('mercy-s@example.com');
    const queue = async () => (await app.inject({ url: '/internal/v1/safety/queue', headers: auth(staff) })).json().items as Array<Record<string, any>>;
    const first = (await queue())[0]!;
    expect(first.person).toMatchObject({ earlierDecisions: 0, nextStep: 'reminder' });
    const done = await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${first.id}/decide`, headers: auth(staff), payload: { outcome: 'warning', rule: 'no-harassment' } });
    expect(done.statusCode).toBe(200);
    const until = new Date(clock.getTime() + 7 * 86_400_000).toISOString();
    expect(await kind(ama.sessionToken, kofi.userId)).toMatchObject({ warned: until });
    // A Warning is not a Limit: she can still write.
    expect((await say(ama.sessionToken, kofi.userId, { words: 'Sorry, Kofi' })).ok).toBe(true);
    const again = await say(ama.sessionToken, kofi.userId, { words: 'loser' });
    await op(kofi.sessionToken, 'report.filed', newId('report'), { subjectKind: 'message', subjectId: again.id, userId: ama.userId, reason: 'harassment' });
    expect((await queue())[0]!.person).toMatchObject({ earlierDecisions: 1, nextStep: 'limit' });
    later(8 * 86_400_000);
    expect(await kind((await signIn('ama-c@example.com')).sessionToken, kofi.userId)).toMatchObject({ warned: null });
  });
  it('carries words both ways, says what is new with a dot, and never doubles a message sent again', async () => {
    const { ama, kofi } = await friends();
    const one = await say(ama.sessionToken, kofi.userId, { words: 'Good morning Kofi' });
    expect(one.ok).toBe(true);
    expect(await say(ama.sessionToken, kofi.userId, { words: 'Good morning Kofi' }, one.id)).toMatchObject({ ok: true, again: true });
    later(1000);
    await say(kofi.sessionToken, ama.userId, { words: 'Good morning Ama', replyTo: one.id });
    const seenByKofi = await read(kofi.sessionToken, ama.userId);
    expect(seenByKofi.messages.map((m) => [m.words, m.mine])).toEqual([['Good morning Kofi', false], ['Good morning Ama', true]]);
    expect(seenByKofi.messages[1]!.replyTo).toMatchObject({ id: one.id, words: 'Good morning Kofi' });
    expect((await list(kofi.sessionToken)).chats[0]).toMatchObject({ unread: true, person: { userId: ama.userId }, last: { words: 'Good morning Ama', mine: true } });
    await seen(kofi.sessionToken, ama.userId);
    expect((await list(kofi.sessionToken)).unread).toBe(false);
    // When it was read is never told, only that it was (signs).
    expect(JSON.stringify(await read(ama.sessionToken, kofi.userId))).not.toMatch(/seen|readAt/);
  });

  it('is only for people who keep up with each other; words stay readable when that ends, and a block takes the chat away', async () => {
    const { ama, kofi } = await friends();
    const zola = await member('zola-c@example.com', 'zola.c');
    await keepUp(zola.userId, ama.userId);
    expect(await say(zola.sessionToken, ama.userId, { words: 'Hello' })).toMatchObject({ ok: false, code: 'forbidden' });
    await say(ama.sessionToken, kofi.userId, { words: 'Hello Kofi' });
    await db.query('DELETE FROM keep_up WHERE user_id = $1', [kofi.userId]);
    expect(await say(ama.sessionToken, kofi.userId, { words: 'Still there?' })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await read(ama.sessionToken, kofi.userId)).toMatchObject({ canWrite: false, messages: [{ words: 'Hello Kofi' }] });
    await op(kofi.sessionToken, 'block.added', newId('block'), { userId: ama.userId });
    expect((await read(ama.sessionToken, kofi.userId)).ok).toBe(false);
    expect((await list(ama.sessionToken)).chats).toEqual([]);
    expect((await list(kofi.sessionToken)).chats).toEqual([]);
  });

  it('refuses contact details, empty messages and very fast sending', async () => {
    const { ama, kofi } = await friends();
    expect(await say(ama.sessionToken, kofi.userId, { words: 'call me on +233 24 123 4567' })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await say(ama.sessionToken, kofi.userId, { words: '   ' })).toMatchObject({ ok: false, code: 'invalid' });
    for (let i = 0; i < 30; i++) await say(ama.sessionToken, kofi.userId, { words: `Line ${i}` });
    expect(await say(ama.sessionToken, kofi.userId, { words: 'One more' })).toMatchObject({ ok: false, code: 'rateLimited' });
  });

  it('can be edited for 15 minutes, 5 times; Edited shows only once the other person had read it', async () => {
    const { ama, kofi } = await friends();
    const m = await say(ama.sessionToken, kofi.userId, { words: 'See you at 5' });
    expect(await post(ama.sessionToken, `/v1/chat/messages/${m.id}/edit`, { words: 'See you at 6' })).toMatchObject({ edited: true });
    expect((await read(kofi.sessionToken, ama.userId)).messages[0]).toMatchObject({ words: 'See you at 6', edited: false });
    await seen(kofi.sessionToken, ama.userId);
    later(1000);
    await post(ama.sessionToken, `/v1/chat/messages/${m.id}/edit`, { words: 'See you at 7' });
    expect((await read(kofi.sessionToken, ama.userId)).messages[0]).toMatchObject({ words: 'See you at 7', edited: true });
    expect(await post(kofi.sessionToken, `/v1/chat/messages/${m.id}/edit`, { words: 'No' })).toMatchObject({ ok: false });
    for (const w of ['a1', 'a2', 'a3']) await post(ama.sessionToken, `/v1/chat/messages/${m.id}/edit`, { words: w });
    expect(await post(ama.sessionToken, `/v1/chat/messages/${m.id}/edit`, { words: 'a4' })).toMatchObject({ ok: false, code: 'forbidden' });
    const late = await say(ama.sessionToken, kofi.userId, { words: 'Later' });
    later(16 * 60_000);
    expect(await post(ama.sessionToken, `/v1/chat/messages/${late.id}/edit`, { words: 'Too late' })).toMatchObject({ ok: false, code: 'forbidden' });
  });

  it('is removed for everyone within 24 hours, or for you any time; a reported one stays for safety', async () => {
    const { ama, kofi } = await friends();
    const a = await say(ama.sessionToken, kofi.userId, { words: 'Wrong person' });
    const b = await say(ama.sessionToken, kofi.userId, { words: 'Something unkind' });
    expect(await post(kofi.sessionToken, `/v1/chat/messages/${a.id}/remove`, { for: 'everyone' })).toMatchObject({ ok: false });
    expect(await post(ama.sessionToken, `/v1/chat/messages/${a.id}/remove`, { for: 'everyone' })).toMatchObject({ ok: true });
    expect((await read(kofi.sessionToken, ama.userId)).messages[0]).toMatchObject({ removed: true, words: '' });
    const staff = await reviewer('safe-c@example.com');
    const look = () => app.inject({ url: `/internal/v1/chat/reported/${b.id}`, headers: auth(staff) });
    expect((await look()).statusCode).toBe(404);
    expect(await op(kofi.sessionToken, 'report.filed', newId('report'), { subjectKind: 'message', subjectId: b.id, userId: ama.userId, reason: (await import('@yuhshi/registers')).safety.reasons[0]!.id })).toMatchObject({ state: 'delivered' });
    expect(await post(ama.sessionToken, `/v1/chat/messages/${b.id}/remove`, { for: 'everyone' })).toMatchObject({ ok: false, code: 'forbidden' });
    // Hidden from the person who reported it at once; staff see it, and the look is logged.
    expect((await read(kofi.sessionToken, ama.userId)).messages.map((m) => m.id)).toEqual([a.id]);
    expect((await look()).json().messages.find((m: { reported: boolean }) => m.reported)).toMatchObject({ words: 'Something unkind' });
    expect(await db.query('SELECT 1 FROM chat_staff_looks')).toHaveLength(1);
    await post(ama.sessionToken, `/v1/chat/messages/${b.id}/remove`, { for: 'me' });
    expect((await read(ama.sessionToken, kofi.userId)).messages.map((m) => m.id)).toEqual([a.id]);
  });

  it('pages back through a long chat', async () => {
    const { ama, kofi } = await friends();
    const ids: string[] = [];
    for (let i = 0; i < 60; i++) {
      later(3000);
      ids.push((await say(ama.sessionToken, kofi.userId, { words: `Line ${i}` })).id);
    }
    const newest = await read(kofi.sessionToken, ama.userId);
    expect([newest.more, newest.messages.length, newest.messages.at(-1)!.words]).toEqual([true, 50, 'Line 59']);
    const older = await read(kofi.sessionToken, ama.userId, `?before=${newest.messages[0]!.id}`);
    expect([older.more, older.messages.length, older.messages[0]!.words]).toEqual([false, 10, 'Line 0']);
  });

  it('tells you once for each person, and not at all from someone you set to Nothing', async () => {
    const { ama, kofi } = await friends();
    await say(ama.sessionToken, kofi.userId, { words: 'One' });
    await say(ama.sessionToken, kofi.userId, { words: 'Two' });
    expect((await notes(kofi.sessionToken)).filter((n) => n.kind === 'chat')).toMatchObject([{ unread: true, link: { chatWith: ama.userId } }]);
    await seen(kofi.sessionToken, ama.userId);
    expect((await notes(kofi.sessionToken)).filter((n) => n.unread)).toEqual([]);
    await db.query("INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, 'person', $2, $3, now())", [kofi.userId, ama.userId, JSON.stringify({ level: 'nothing', kinds: {}, roundUp: 'daily', where: ['app'], pausedUntil: null, liveThroughQuiet: false })]);
    await say(ama.sessionToken, kofi.userId, { words: 'Three' });
    expect((await notes(kofi.sessionToken)).filter((n) => n.unread)).toEqual([]);
    expect((await list(kofi.sessionToken)).unread).toBe(true);
  });

  it('carries a photo only the two of them can open, gone when the message is removed', async () => {
    const { ama, kofi } = await friends();
    const zola = await member('zola-c@example.com', 'zola.c');
    await mutual(ama.userId, zola.userId);
    const up = await app.inject({ method: 'POST', url: `/v1/chat/with/${kofi.userId}/media/video`, headers: { ...auth(ama.sessionToken), 'content-type': 'video/mp4' }, payload: readFileSync(join(__dirname, 'fixtures', 'glint.mp4')) });
    expect(up.statusCode).toBe(202);
    const m = await say(ama.sessionToken, kofi.userId, { attachment: { kind: 'video', id: up.json().id } });
    expect(m.ok).toBe(true);
    const url = (who: string) => `/v1/chat/with/${who}/media/video/${up.json().id}`;
    // Not shown to the other person until it is checked; its sender sees it at once.
    expect((await app.inject({ url: url(kofi.userId), headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    expect((await app.inject({ url: url(ama.userId), headers: auth(kofi.sessionToken) })).statusCode).toBe(404);
    await db.query("UPDATE media_items SET status = 'shown' WHERE id = $1", [up.json().id]);
    expect((await app.inject({ url: url(ama.userId), headers: auth(kofi.sessionToken) })).statusCode).toBe(200);
    expect((await app.inject({ url: url(ama.userId), headers: auth(zola.sessionToken) })).statusCode).toBe(404);
    // The same upload can't be sent twice, or to someone else.
    expect(await say(ama.sessionToken, zola.userId, { attachment: { kind: 'video', id: up.json().id } })).toMatchObject({ ok: false });
    await post(ama.sessionToken, `/v1/chat/messages/${m.id}/remove`, { for: 'everyone' });
    expect(await db.query('SELECT 1 FROM media_items WHERE id = $1', [up.json().id])).toHaveLength(0);
  });
});

const yarn = async (token: string) => {
  const id = newId('video');
  await op(token, 'video.submitted', id, { format: 'yarns', card: { words: 'My garden this morning', card: 'pulse' }, visibility: 'everyone' });
  await db.query("UPDATE video_posts SET status = 'posted', posted_at = $2 WHERE id = $1", [id, clock.toISOString()]);
  return id;
};
const replies = async (token: string, id: string) => (await app.inject({ url: `/v1/yarns/replies?ids=${id}`, headers: auth(token) })).json().replies[id] as Record<string, any>;
const got = async (token: string, id: string) => (await app.inject({ url: `/v1/yarns/${id}/got`, headers: auth(token) })).json() as Record<string, any>;

describe('YuhYarn replies and reactions', () => {
  it('go to YuhChat under the YuhYarn; only the creator sees who, never who watched', async () => {
    const { ama, kofi } = await friends();
    const zola = await member('zola-c@example.com', 'zola.c');
    await inCountry(kofi.sessionToken, 'GH');
    const id = await yarn(kofi.sessionToken);
    expect(await replies(ama.sessionToken, id)).toMatchObject({ can: true });
    expect((await replies(ama.sessionToken, id)).quick.map((q: { id: string }) => q.id)).toEqual(['tears-of-joy', 'star-eyes', 'wow', 'crying', 'celebrate', 'hug', 'thank-you', 'GH']);
    expect(await replies(zola.sessionToken, id)).toMatchObject({ can: false, why: 'not-both' });
    expect(await say(ama.sessionToken, kofi.userId, { reaction: { kind: 'flag', id: 'GH' }, about: { kind: 'yarn', id } })).toMatchObject({ ok: true });
    expect(await say(ama.sessionToken, kofi.userId, { reaction: { kind: 'flag', id: 'NG' }, about: { kind: 'yarn', id } })).toMatchObject({ ok: false });
    expect(await say(ama.sessionToken, kofi.userId, { words: 'So green!', about: { kind: 'yarn', id, at: 7.6 } })).toMatchObject({ ok: true });
    await op(zola.sessionToken, 'video.reacted', zola.userId, { video: id, kind: 'inspired' });
    const m = (await read(kofi.sessionToken, ama.userId)).messages;
    expect(m[0]).toMatchObject({ reaction: { kind: 'flag', id: 'GH' }, about: { kind: 'yarn', id, open: true } });
    const seenByKofi = await got(kofi.sessionToken, id);
    expect(seenByKofi.people[0]).toMatchObject({ person: { userId: ama.userId }, replied: true, reaction: { id: 'GH' }, chat: true });
    expect(JSON.stringify(seenByKofi)).not.toMatch(/watched|"count"|total/);
    expect((await got(ama.sessionToken, id)).ok).toBe(false);
    // The picture goes when the YuhYarn ends, unless it is pinned.
    later(25 * 3_600_000);
    expect((await read(ama.sessionToken, kofi.userId)).messages[0]!.about).toMatchObject({ open: false });
    expect(await say(ama.sessionToken, kofi.userId, { words: 'Late', about: { kind: 'yarn', id } })).toMatchObject({ ok: false, code: 'notFound' });
  });

  it('follow the creator’s choice: Keep ups, Chosen people or Nobody', async () => {
    const { ama, kofi } = await friends();
    const zola = await member('zola-c@example.com', 'zola.c');
    await mutual(kofi.userId, zola.userId);
    const id = await yarn(kofi.sessionToken);
    expect(await post(kofi.sessionToken, `/v1/yarns/${id}/replies`, { who: 'chosen', chosen: [zola.userId, 'usr_x'] }, 'PUT')).toMatchObject({ ok: true, setting: { chosen: [zola.userId] } });
    expect(await replies(zola.sessionToken, id)).toMatchObject({ can: true });
    // Left out looks exactly like off: nobody is told.
    expect(await replies(ama.sessionToken, id)).toMatchObject({ can: false, why: 'off' });
    expect(await say(ama.sessionToken, kofi.userId, { words: 'Hi', about: { kind: 'yarn', id } })).toMatchObject({ ok: false, code: 'forbidden' });
    await post(kofi.sessionToken, `/v1/yarns/${id}/replies`, { who: 'nobody' }, 'PUT');
    expect(await replies(zola.sessionToken, id)).toMatchObject({ can: false, why: 'off' });
    expect(await post(ama.sessionToken, `/v1/yarns/${id}/replies`, { who: 'keepups' }, 'PUT')).toMatchObject({ ok: false });
  });

  it('take both choices with the post itself, and refuse a public YuhComment from an old app', async () => {
    const { ama, kofi } = await friends();
    const id = newId('video');
    const ask = { kind: 'poll', question: 'What next?', options: ['Tomatoes', 'Peppers'] };
    await op(kofi.sessionToken, 'video.submitted', id, { format: 'yarns', card: { words: 'My garden', card: 'pulse' }, visibility: 'everyone', replies: { who: 'chosen', chosen: [ama.userId, 'usr_x'] }, ask });
    await db.query("UPDATE video_posts SET status = 'posted', posted_at = $2 WHERE id = $1", [id, clock.toISOString()]);
    expect(await replies(kofi.sessionToken, id)).toMatchObject({ setting: { who: 'chosen', chosen: [ama.userId] }, ask: { question: 'What next?' } });
    expect(await replies(ama.sessionToken, id)).toMatchObject({ can: true });
    expect(await op(ama.sessionToken, 'video.commented', newId('comment'), { video: id, words: 'Lovely' })).toMatchObject({ state: 'failed', message: 'Replies to YuhYarns are private now. Reply from the YuhYarn itself.' });
  });

  it('answer Ask stickers to the creator alone', async () => {
    const { ama, kofi } = await friends();
    const id = await yarn(kofi.sessionToken);
    expect(await post(kofi.sessionToken, `/v1/yarns/${id}/ask`, { ask: { kind: 'poll', question: 'What next?', options: ['Tomatoes'] } }, 'PUT')).toMatchObject({ ok: false });
    await post(kofi.sessionToken, `/v1/yarns/${id}/ask`, { ask: { kind: 'poll', question: 'What next?', options: ['Tomatoes', 'Peppers'] } }, 'PUT');
    expect(await post(ama.sessionToken, `/v1/yarns/${id}/poll`, { choice: 'Peppers' })).toMatchObject({ ok: true });
    expect((await replies(ama.sessionToken, id)).ask).toMatchObject({ answer: 'Peppers' });
    expect((await got(kofi.sessionToken, id)).people).toMatchObject([{ answer: 'Peppers', chat: false }]);
    await post(kofi.sessionToken, `/v1/yarns/${id}/ask`, { ask: { kind: 'word', question: 'Teach me a word in your language' } }, 'PUT');
    expect((await got(kofi.sessionToken, id)).people).toEqual([]);
    expect(await say(ama.sessionToken, kofi.userId, { words: 'Akwaaba', about: { kind: 'yarn', id, answer: true } })).toMatchObject({ ok: true });
    expect((await read(kofi.sessionToken, ama.userId)).messages[0]).toMatchObject({ words: 'Akwaaba', asked: 'Teach me a word in your language' });
  });
});

describe('Message signs', () => {
  const sign = async (token: string, to: string) => (await read(token, to)).messages.at(-1)!.sign as string;
  const get = async (token: string, url: string) => (await app.inject({ url, headers: auth(token) })).json() as Record<string, any>;
  it('go from Sent to Received to Read, in the chat, the list and the quick look', async () => {
    const { ama, kofi } = await friends();
    const m = await say(ama.sessionToken, kofi.userId, { words: 'Hello' });
    expect(await sign(ama.sessionToken, kofi.userId)).toBe('sent');
    expect((await read(kofi.sessionToken, ama.userId)).messages[0]).toMatchObject({ fresh: true });
    await post(kofi.sessionToken, '/v1/chat/received');
    expect(await sign(ama.sessionToken, kofi.userId)).toBe('received');
    expect((await list(ama.sessionToken)).chats[0]!.last.sign).toBe('received');
    await seen(kofi.sessionToken, ama.userId);
    expect(await sign(ama.sessionToken, kofi.userId)).toBe('read');
    expect(await get(ama.sessionToken, `/v1/chat/with/${kofi.userId}/now`)).toMatchObject({ newest: m.id, sign: { id: m.id, state: 'read' } });
    const theirs = (await read(kofi.sessionToken, ama.userId)).messages[0]!;
    expect([theirs.sign, theirs.fresh]).toEqual([undefined, undefined]);
  });
  it('stop at Received when either switches Read off, also for what was read meanwhile, and Edited never tells it', async () => {
    const { ama, kofi } = await friends();
    await post(kofi.sessionToken, '/v1/me/chat-signs', { read: false }, 'PUT');
    const m = await say(ama.sessionToken, kofi.userId, { words: 'Hello' });
    await post(ama.sessionToken, `/v1/chat/messages/${m.id}/edit`, { words: 'Hello Kofi' });
    expect((await read(ama.sessionToken, kofi.userId)).messages[0]).toMatchObject({ sign: 'sent', edited: true });
    await seen(kofi.sessionToken, ama.userId);
    expect((await read(ama.sessionToken, kofi.userId)).messages[0]).toMatchObject({ sign: 'received', edited: true });
    // It works both ways: Kofi doesn't see it either.
    await say(kofi.sessionToken, ama.userId, { words: 'Hi' });
    await seen(ama.sessionToken, kofi.userId);
    expect(await sign(kofi.sessionToken, ama.userId)).toBe('received');
    // Switched on again: nothing read before is told now.
    await post(kofi.sessionToken, '/v1/me/chat-signs', { read: true }, 'PUT');
    expect((await read(ama.sessionToken, kofi.userId)).messages[0]!.sign).toBe('received');
    expect(await sign(kofi.sessionToken, ama.userId)).toBe('read');
  });
  it('say what the other person is doing for a few seconds, never stored, never across a block or a one-way Keep up', async () => {
    const { ama, kofi } = await friends();
    const doing = async () => (await get(kofi.sessionToken, `/v1/chat/with/${ama.userId}/now`)).doing;
    const tell = (what: unknown) => post(ama.sessionToken, `/v1/chat/with/${kofi.userId}/doing`, { doing: what });
    expect(await tell('dancing')).toMatchObject({ ok: false });
    await tell('writing');
    expect(await doing()).toBe('writing');
    expect((await get(kofi.sessionToken, '/v1/chat/doing')).doing).toEqual({ [ama.userId]: 'writing' });
    later(9000);
    expect(await doing()).toBeNull();
    await tell('sticker');
    await say(ama.sessionToken, kofi.userId, { words: 'Hello' });
    expect(await doing()).toBeNull();
    // Off works both ways.
    await tell('photo');
    await post(kofi.sessionToken, '/v1/me/chat-signs', { doing: false }, 'PUT');
    expect(await doing()).toBeNull();
    expect((await get(kofi.sessionToken, '/v1/chat/doing')).doing).toEqual({});
    await post(kofi.sessionToken, '/v1/me/chat-signs', { doing: true }, 'PUT');
    await post(ama.sessionToken, '/v1/me/chat-signs', { doing: false }, 'PUT');
    await tell('writing');
    expect(await doing()).toBeNull();
    await post(ama.sessionToken, '/v1/me/chat-signs', { doing: true }, 'PUT');
    await tell('writing');
    await db.query('DELETE FROM keep_up WHERE user_id = $1', [kofi.userId]);
    expect(await doing()).toBeNull();
    await op(kofi.sessionToken, 'block.added', newId('block'), { userId: ama.userId });
    expect(await get(ama.sessionToken, `/v1/chat/with/${kofi.userId}/now`)).toMatchObject({ doing: null, newest: null, sign: null });
  });
});
