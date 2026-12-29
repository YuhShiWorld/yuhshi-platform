/** G-YuhGo on the server (owner 2026-12-16; registers/calls.v1.json gyuhgo). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore, MemoryVault } from '@yuhshi/providers';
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
let told: { url: string; body: unknown; auth: string }[];

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  told = [];
  const vault = new MemoryVault();
  await vault.put('rooms/test/api', 'https://rooms.test');
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
    files,
    vault,
    // The group server's admin calls are recorded, never sent.
    httpFetch: async (url, init) => {
      told.push({ url: String(url), body: JSON.parse(String(init?.body ?? 'null')), auth: String((init?.headers as Record<string, string>)?.authorization ?? '') });
      return new Response('{}', { status: 200 });
    },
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

async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function person(email: string, username: string, country: string, extra: { gender?: string; plan?: string; languages?: string[] } = {}) {
  const who = await member(email, username);
  await inCountry(who.sessionToken, country);
  if (extra.gender) await app.inject({ method: 'PUT', url: '/v1/me/gender', headers: auth(who.sessionToken), payload: { gender: extra.gender } });
  if (extra.plan) await db.query('UPDATE users SET pass_plan = $2 WHERE id = $1', [who.userId, extra.plan]);
  if (extra.languages) await db.query('UPDATE users SET languages = $2 WHERE id = $1', [who.userId, extra.languages]);
  // Old enough accounts, unless a test says otherwise.
  await db.query("UPDATE users SET created_at = '2026-10-01' WHERE id = $1", [who.userId]);
  return who;
}
const keepUp = (a: string, b: string) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a, b, clock.toISOString()]);
const friends = async (...xs: { userId: string }[]) => {
  for (const x of xs) for (const y of xs) if (x !== y) await keepUp(x.userId, y.userId);
};
const start = (t: string, ids: string[]) => app.inject({ method: 'POST', url: '/v1/go/rooms', headers: auth(t), payload: { people: ids } });
const act = (t: string, id: string, what: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url: `/v1/go/rooms/${id}/${what}`, headers: auth(t), payload });
const view = (t: string, id: string) => app.inject({ method: 'GET', url: `/v1/go/rooms/${id}`, headers: auth(t) }).then((r) => r.json().room);
const nowCall = (t: string) => app.inject({ method: 'GET', url: '/v1/now/call', headers: auth(t) }).then((r) => r.json());
const states = (room: { people: { username: string; state: string }[] }) => Object.fromEntries(room.people.map((p) => [p.username, p.state]));

async function three() {
  const ama = await person('ama@example.com', 'ama.mensah', 'GH');
  const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
  const ana = await person('ana@example.com', 'ana.souza', 'BR');
  return { ama, kofi, ana };
}

describe('G-YuhGo rooms', () => {
  it('rings only people who keep up with the host both ways, and rings each of them', async () => {
    const { ama, kofi, ana } = await three();
    await keepUp(ama.userId, kofi.userId);
    expect((await start(ama.sessionToken, [kofi.userId])).statusCode).toBe(403);
    await friends(ama, kofi);
    await friends(ama, ana);
    const r = await start(ama.sessionToken, [kofi.userId, ana.userId]);
    expect(r.statusCode).toBe(200);
    const room = r.json().room;
    expect(room).toMatchObject({ kind: 'group', youAreHost: true, yourState: 'in', answeredAt: null });
    expect(states(room)).toEqual({ 'ama.mensah': 'in', 'kofi.boateng': 'ringing', 'ana.souza': 'ringing' });
    // Kofi's phone hears it through the same check as YuhGo; he does not see who else declined.
    const inv = (await nowCall(kofi.sessionToken)).invite;
    expect(inv).toMatchObject({ roomId: room.id, host: { username: 'ama.mensah' }, others: 1 });
  });

  it('has room for 10 people, the host included', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const ids = Array.from({ length: 10 }, (_, i) => `usr_${i}`);
    const r = await start(ama.sessionToken, ids);
    expect(r.statusCode).toBe(422);
    expect(r.json().message).toContain('10 people');
  });

  it('never puts two people with a block between them in one room, without saying who', async () => {
    const { ama, kofi, ana } = await three();
    await friends(ama, kofi);
    await friends(ama, ana);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ana.userId, kofi.userId, clock.toISOString()]);
    const r = await start(ama.sessionToken, [kofi.userId, ana.userId]);
    expect(r.statusCode).toBe(403);
    expect(r.json().message).not.toMatch(/kofi|ana/i);
  });

  it('starts when the first person joins; a decline is never told, not to the host either', async () => {
    const { ama, kofi, ana } = await three();
    await friends(ama, kofi);
    await friends(ama, ana);
    const id = (await start(ama.sessionToken, [kofi.userId, ana.userId])).json().room.id;
    expect((await act(ana.sessionToken, id, 'decline')).statusCode).toBe(200);
    const j = (await act(kofi.sessionToken, id, 'join')).json().room;
    expect(j).toMatchObject({ yourState: 'in', answeredAt: clock.toISOString(), youAreHost: false });
    // It rings on for everyone to its usual end, then reads as no answer.
    expect(states(j)).toEqual({ 'ama.mensah': 'in', 'kofi.boateng': 'in', 'ana.souza': 'ringing' });
    expect(states(await view(ama.sessionToken, id))).toEqual(states(j));
    clock = new Date(clock.getTime() + 31_000);
    expect(states(await view(ama.sessionToken, id))).toEqual({ 'ama.mensah': 'in', 'kofi.boateng': 'in', 'ana.souza': 'no-answer' });
    expect(states(await view(kofi.sessionToken, id))).toEqual({ 'ama.mensah': 'in', 'kofi.boateng': 'in' });
    // Only the person rung can join.
    expect((await act(kofi.sessionToken, id, 'join')).statusCode).toBe(409);
  });

  it('ends after 30 seconds when nobody answers', async () => {
    const { ama, kofi } = await three();
    await friends(ama, kofi);
    const id = (await start(ama.sessionToken, [kofi.userId])).json().room.id;
    clock = new Date(clock.getTime() + 31_000);
    expect((await view(ama.sessionToken, id)).ended).toMatchObject({ reason: 'no-answer' });
    expect((await nowCall(kofi.sessionToken)).invite).toBeNull();
    expect(told.some((t) => t.url.endsWith('/DeleteRoom'))).toBe(true);
  });

  it('gives a short pass to the group server only to people in the room', async () => {
    const { ama, kofi } = await three();
    await friends(ama, kofi);
    const id = (await start(ama.sessionToken, [kofi.userId])).json().room.id;
    const pass = (t: string) => app.inject({ method: 'GET', url: `/v1/go/rooms/${id}/pass`, headers: auth(t) });
    expect((await pass(kofi.sessionToken)).statusCode).toBe(403);
    await act(kofi.sessionToken, id, 'join');
    const p = (await pass(kofi.sessionToken)).json();
    expect(p.url).toBe('wss://rooms.yuhshi.com');
    const claims = JSON.parse(Buffer.from(p.token.split('.')[1], 'base64url').toString());
    expect(claims).toMatchObject({ iss: 'test-rooms-key', sub: kofi.userId, video: { room: id, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true } });
    expect(claims.exp - claims.nbf).toBe(10 * 60 + 10);
  });

  it('when the host leaves, whoever joined first becomes host; the room ends when fewer than 2 are left', async () => {
    const { ama, kofi, ana } = await three();
    await friends(ama, kofi);
    await friends(ama, ana);
    const id = (await start(ama.sessionToken, [kofi.userId, ana.userId])).json().room.id;
    await act(kofi.sessionToken, id, 'join');
    clock = new Date(clock.getTime() + 5_000);
    await act(ana.sessionToken, id, 'join');
    await act(ama.sessionToken, id, 'leave');
    expect(told.find((t) => t.url.endsWith('/RemoveParticipant'))?.body).toEqual({ room: id, identity: ama.userId });
    const k = await view(kofi.sessionToken, id);
    expect(k).toMatchObject({ youAreHost: true, ended: null });
    expect(states(k)).toEqual({ 'kofi.boateng': 'in', 'ana.souza': 'in' });
    await act(ana.sessionToken, id, 'leave');
    expect((await view(kofi.sessionToken, id)).ended).toMatchObject({ reason: 'empty' });
  });

  it('only the host ends it for everyone, passes the role or starts wrapping up', async () => {
    const { ama, kofi, ana } = await three();
    await friends(ama, kofi);
    await friends(ama, ana);
    const id = (await start(ama.sessionToken, [kofi.userId, ana.userId])).json().room.id;
    await act(kofi.sessionToken, id, 'join');
    await act(ana.sessionToken, id, 'join');
    expect((await act(kofi.sessionToken, id, 'end')).statusCode).toBe(403);
    expect((await act(kofi.sessionToken, id, 'wrap')).statusCode).toBe(403);
    const until = new Date(clock.getTime() + 5 * 60_000).toISOString();
    expect((await act(ama.sessionToken, id, 'wrap')).json().room.wrapUntil).toBe(until);
    expect((await view(ana.sessionToken, id)).wrapUntil).toBe(until);
    expect((await act(ama.sessionToken, id, 'host', { to: ana.userId, leave: true })).statusCode).toBe(200);
    expect((await view(ana.sessionToken, id)).youAreHost).toBe(true);
    expect((await act(ana.sessionToken, id, 'end')).statusCode).toBe(200);
    expect((await view(kofi.sessionToken, id)).ended).toMatchObject({ reason: 'end' });
  });

  it('End for everyone is seen coming, can be taken back, and then ends by itself; goodbye names only who was there with you', async () => {
    const { ama, kofi, ana } = await three();
    await friends(ama, kofi);
    await friends(ama, ana);
    const id = (await start(ama.sessionToken, [kofi.userId, ana.userId])).json().room.id;
    const bye = (t: string) => app.inject({ method: 'GET', url: `/v1/calls/${id}/goodbye`, headers: auth(t) }).then((r) => r.json().people as Array<{ userId: string; keeping: boolean }>);
    await act(kofi.sessionToken, id, 'join');
    clock = new Date(clock.getTime() + 1000);
    expect((await act(kofi.sessionToken, id, 'end', { soon: true })).statusCode).toBe(403);
    const at = new Date(clock.getTime() + 5000).toISOString();
    expect((await act(ama.sessionToken, id, 'end', { soon: true })).json().room.endingAt).toBe(at);
    expect((await view(kofi.sessionToken, id)).endingAt).toBe(at);
    expect((await act(ama.sessionToken, id, 'end', { undo: true })).json().room.endingAt).toBeNull();
    clock = new Date(clock.getTime() + 6000);
    expect((await view(kofi.sessionToken, id)).ended).toBeNull();
    await act(ama.sessionToken, id, 'end', { soon: true });
    await act(ama.sessionToken, id, 'end', { undo: true });
    await act(ana.sessionToken, id, 'join');
    clock = new Date(clock.getTime() + 1000);
    await act(ama.sessionToken, id, 'end', { soon: true });
    clock = new Date(clock.getTime() + 5000);
    expect((await view(kofi.sessionToken, id)).ended).toMatchObject({ reason: 'end' });
    expect((await bye(ama.sessionToken)).map((p) => p.userId).sort()).toEqual([ana.userId, kofi.userId].sort());
    expect((await bye(kofi.sessionToken)).find((p) => p.userId === ana.userId)).toMatchObject({ keeping: false });
  });

  it('Block and Report take the person who used them out of the room at once', async () => {
    const { ama, kofi, ana } = await three();
    await friends(ama, kofi);
    await friends(ama, ana);
    const id = (await start(ama.sessionToken, [kofi.userId, ana.userId])).json().room.id;
    await act(kofi.sessionToken, id, 'join');
    await act(ana.sessionToken, id, 'join');
    expect((await act(ana.sessionToken, id, 'report', { target: ana.userId, reason: 'harassment' })).statusCode).toBe(422);
    const r = await act(ana.sessionToken, id, 'report', { target: kofi.userId, reason: 'harassment', alsoBlock: true });
    expect(r.statusCode).toBe(200);
    expect(told.find((t) => t.url.endsWith('/RemoveParticipant'))?.body).toEqual({ room: id, identity: ana.userId });
    expect((await db.query('SELECT 1 FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [ana.userId, kofi.userId])).length).toBe(1);
    expect((await db.query("SELECT target_id FROM reports WHERE subject_id = $1", [id]))[0]).toMatchObject({ target_id: kofi.userId });
    expect(states(await view(ama.sessionToken, id))).toEqual({ 'ama.mensah': 'in', 'kofi.boateng': 'in' });
    // She can't come back with a pass, and they are never rung into a room together again.
    expect((await app.inject({ method: 'GET', url: `/v1/go/rooms/${id}/pass`, headers: auth(ana.sessionToken) })).statusCode).toBe(403);
    await act(ama.sessionToken, id, 'end');
    expect((await start(ama.sessionToken, [kofi.userId, ana.userId])).statusCode).toBe(403);
  });

  it('a person in a room is rung by a YuhGo and chooses, is busy for YuhHop, and room video counts toward Free video', async () => {
    const { ama, kofi, ana } = await three();
    await friends(ama, kofi);
    await friends(kofi, ana);
    const id = (await start(ama.sessionToken, [kofi.userId])).json().room.id;
    await act(kofi.sessionToken, id, 'join');
    const ring = await app.inject({ method: 'POST', url: '/v1/go/calls', headers: auth(ana.sessionToken), payload: { to: kofi.userId } });
    expect(ring.statusCode).toBe(200);
    expect((await act(kofi.sessionToken, id, 'break', { on: false })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/v1/now/queue', headers: auth(kofi.sessionToken), payload: {} })).statusCode).toBe(409);
    clock = new Date(clock.getTime() + 20 * 60_000);
    expect((await view(kofi.sessionToken, id)).videoSecondsLeft).toBe(40 * 60);
    await act(kofi.sessionToken, id, 'break', { on: true });
    expect((await view(ama.sessionToken, id)).people.find((p: { username: string }) => p.username === 'kofi.boateng').onBreak).toBe(true);
  });
});
