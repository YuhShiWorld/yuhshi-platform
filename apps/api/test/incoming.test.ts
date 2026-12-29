/** How a call comes in (owner, 2026-12-25; registers/calls.v1.json incoming; claude/patches/build-brief-2026-12-25-incoming-call.md). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { calls as CALLS } from '@yuhshi/registers/calls';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { comingFor } from '../src/modules/coming';
import { sendCallBacks } from '../src/modules/now';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let files: MemoryFileStore;
let clock = new Date();
let ctx: AppContext;
const calls: { url: string; headers: Record<string, string>; body: Buffer }[] = [];
const answer = 201;

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  files = new MemoryFileStore();
  const options = { db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, httpFetch: async (url: string, init?: RequestInit) => { calls.push({ url, headers: init?.headers as Record<string, string>, body: Buffer.from(init?.body as Uint8Array) }); return new Response(null, { status: answer }); }, files };
  app = await buildServer(options);
  ctx = { ...options, vault: new MemoryVault() } as unknown as AppContext;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

interface Who { id: string; token: string; email: string }
const send = (method: 'GET' | 'POST', url: string, w: Who, payload?: object) => app.inject({ method, url, headers: { authorization: `Bearer ${w.token}` }, ...(payload ? { payload } : {}) });
async function signIn(email: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  return { id: r.userId, token: r.sessionToken, email };
}
async function person(name: string): Promise<Who> {
  const w = await signIn(`${name}@example.com`);
  await db.query("UPDATE users SET display_name = $2, age_checked_at = $3, languages = '{ig,en}' WHERE id = $1", [w.id, name, clock.toISOString()]);
  return w;
}
const both = async (a: Who, b: Who) => { for (const [x, y] of [[a, b], [b, a]] as const) await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [x.id, y.id, clock.toISOString()]); };
const later = (s: number) => (clock = new Date(clock.getTime() + s * 1000));
const ring = async (from: Who, to: Who, more = {}) => (await send('POST', '/v1/go/calls', from, { to: to.id, ...more })).json().call as { id: string; ringing: boolean; about: string | null };
const act = (w: Who, id: string, what: string, body: object = {}) => send('POST', `/v1/now/calls/${id}/${what}`, w, body);
const now = async (w: Who) => (await send('GET', '/v1/now/call', w)).json();
const rings = async (w: Who) => (await send('GET', '/v1/go/ringing', w)).json();
const notes = async (w: Who) => (await send('GET', '/v1/notifications', w)).json().items as { kind: string; person: { userId: string } | null }[];

describe('why someone calls', () => {
  it('is one of the words, with the languages the caller speaks, and gone when the call ends', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await both(ama, kofi);
    const c = await ring(kofi, ama, { about: 'question' });
    expect((await rings(ama)).call).toMatchObject({ id: c.id, about: 'question', other: { languages: ['ig', 'en'] } });
    await act(kofi, c.id, 'end');
    expect(await db.query('SELECT about FROM now_calls')).toEqual([{ about: null }]);
    expect((await ring(kofi, ama, { about: 'answer or else' })).about).toBeNull();
  });
  it('comes with a G-YuhGo too', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await both(ama, kofi);
    await send('POST', '/v1/go/rooms', kofi, { people: [ama.id], about: 'important' });
    expect((await rings(ama)).invite).toMatchObject({ about: 'important', others: 0, host: { languages: ['ig', 'en'] } });
  });
});

describe("I'll call you back", () => {
  it('tells the caller, reminds once at that time, and rings on the device without internet', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await both(ama, kofi);
    const c = await ring(kofi, ama);
    expect((await act(ama, c.id, 'decline', { later: 'soon' })).statusCode).toBe(422);
    expect((await act(ama, c.id, 'decline', { later: '1h' })).json()).toMatchObject({ at: '2026-12-01T11:00:00.000Z' });
    expect((await now(kofi)).lastCall).toMatchObject({ id: c.id, reason: 'later-1h' });
    expect(await comingFor(db, ama.id, 'en', clock)).toMatchObject([{ kind: 'call-back', at: '2026-12-01T11:00:00.000Z', open: { call: true } }]);
    expect(await sendCallBacks(ctx)).toEqual({ told: 0 });
    later(3600);
    expect(await sendCallBacks(ctx)).toEqual({ told: 1 });
    expect(await sendCallBacks(ctx)).toEqual({ told: 0 });
    expect(await notes(ama)).toMatchObject([{ kind: 'call-back', person: { userId: kofi.id } }]);
    later(86_401);
    await sendCallBacks(ctx);
    expect(await db.query('SELECT 1 FROM call_backs')).toEqual([]);
  });
  it('says nothing once one of them has blocked the other', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await both(ama, kofi);
    await act(ama, (await ring(kofi, ama)).id, 'decline', { later: '10m' });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.id, kofi.id, clock.toISOString()]);
    later(601);
    expect(await sendCallBacks(ctx)).toEqual({ told: 0 });
    expect(await notes(ama)).toEqual([]);
  });
  it('a line in YuhChat ends the ringing for the caller too', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await both(ama, kofi);
    const c = await ring(kofi, ama);
    await act(ama, c.id, 'decline', { wrote: true });
    expect((await now(kofi)).lastCall).toMatchObject({ reason: 'wrote' });
    expect(await notes(ama)).toEqual([]);
  });
});

describe('two calls', () => {
  it('ring one after the other, also while in a call, and only one is on at a time', async () => {
    const [ama, kofi, esi] = [await person('ama'), await person('kofi'), await person('esi')];
    await both(ama, kofi);
    await both(ama, esi);
    const first = await ring(kofi, ama);
    await act(ama, first.id, 'answer');
    later(5);
    const second = await ring(esi, ama);
    expect((await rings(ama)).call.id).toBe(second.id);
    // The call that is on stays the one that is on.
    expect((await now(ama)).call.id).toBe(first.id);
    expect((await act(ama, second.id, 'answer')).statusCode).toBe(409);
    await act(ama, first.id, 'end');
    expect((await act(ama, second.id, 'answer')).json().call).toMatchObject({ id: second.id, ringing: false });
    expect((await now(ama)).call.id).toBe(second.id);
  });
  it('become one when both call each other', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await both(ama, kofi);
    const c = await ring(kofi, ama);
    expect(await ring(ama, kofi)).toMatchObject({ id: c.id, ringing: false });
    expect((await now(kofi)).call).toMatchObject({ id: c.id, ringing: false });
    expect(await db.query('SELECT count(*)::int AS n FROM now_calls')).toEqual([{ n: 1 }]);
  });
});

describe('moving a call', () => {
  it('goes on on another device of the same person, and both connect again', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await both(ama, kofi);
    const computer = await signIn(ama.email);
    const shared = await signIn(ama.email);
    await db.query('UPDATE sessions SET shared = true WHERE id = (SELECT id FROM sessions ORDER BY created_at DESC, id DESC LIMIT 1)');
    const c = await ring(kofi, ama);
    await act(ama, c.id, 'answer');
    // A device that only listens takes nothing of the call.
    await act(kofi, c.id, 'signal', { kind: 'offer', body: { sdp: 'x' }, line: 0 });
    expect(await rings(computer)).toMatchObject({ call: null, moving: null });
    expect((await now(computer)).signals).toEqual([]);
    expect((await now(ama)).signals).toHaveLength(1);
    expect((await act(computer, c.id, 'take')).statusCode).toBe(409);
    await act(ama, c.id, 'move');
    expect((await rings(ama)).moving).toBeNull();
    expect((await rings(shared)).moving).toBeNull();
    expect((await act(shared, c.id, 'take')).statusCode).toBe(403);
    expect((await rings(computer)).moving.id).toBe(c.id);
    expect((await act(computer, c.id, 'take')).json().call).toMatchObject({ line: 1, movedAway: false });
    expect((await now(ama)).call.movedAway).toBe(true);
    expect((await now(kofi)).call).toMatchObject({ line: 1, movedAway: false });
    // What belonged to the old connection is not taken for the new one.
    await act(kofi, c.id, 'signal', { kind: 'offer', body: { sdp: 'old' }, line: 0 });
    await act(kofi, c.id, 'signal', { kind: 'offer', body: { sdp: 'new' }, line: 1 });
    expect((await now(computer)).signals).toEqual([{ kind: 'offer', body: { sdp: 'new' } }]);
  });
  it('keeps the camera and microphone as they were, and waits while it is recorded', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await both(ama, kofi);
    const computer = await signIn(ama.email);
    const c = await ring(kofi, ama);
    await act(ama, c.id, 'answer');
    await db.query("INSERT INTO drop_recordings (kind, call_ref, started_at, started_by) VALUES ('yuhgo', $1, $2, $3)", [c.id, clock.toISOString(), kofi.id]);
    expect((await act(ama, c.id, 'move')).statusCode).toBe(409);
    await db.query('UPDATE drop_recordings SET stopped_at = $1', [clock.toISOString()]);
    expect((await act(ama, c.id, 'move', { on: true, camera: false, mic: true })).statusCode).toBe(200);
    expect((await act(computer, c.id, 'take')).json().as).toEqual({ camera: false, mic: true });
  });
  it('a G-YuhGo goes on on another device: the person never leaves the room, and only the new device gets a pass', async () => {
    const [ama, kofi, esi] = [await person('ama'), await person('kofi'), await person('esi')];
    await both(kofi, ama);
    await both(kofi, esi);
    const [computer, shared] = [await signIn(ama.email), await signIn(ama.email)];
    await db.query('UPDATE sessions SET shared = true WHERE id = (SELECT id FROM sessions ORDER BY created_at DESC, id DESC LIMIT 1)');
    const id = (await send('POST', '/v1/go/rooms', kofi, { people: [ama.id, esi.id] })).json().room.id as string;
    const on = (w: Who, what: string, body: object = {}) => send('POST', `/v1/go/rooms/${id}/${what}`, w, body);
    const room = async (w: Who) => (await send('GET', `/v1/go/rooms/${id}`, w)).json().room;
    const pass = async (w: Who) => (await send('GET', `/v1/go/rooms/${id}/pass`, w)).statusCode;
    await on(ama, 'join');
    expect((await on(computer, 'join')).statusCode).toBe(409);
    expect((await on(computer, 'take')).statusCode).toBe(409);
    expect((await on(computer, 'move')).statusCode).toBe(409);
    expect((await on(ama, 'move', { on: true, camera: true, mic: false })).statusCode).toBe(200);
    expect((await rings(ama)).movingRoom).toBeNull();
    expect((await rings(shared)).movingRoom).toBeNull();
    expect((await on(shared, 'take')).statusCode).toBe(403);
    expect((await rings(esi)).movingRoom).toBeNull();
    expect((await rings(computer)).movingRoom).toEqual({ roomId: id });
    const taken = (await on(computer, 'take')).json();
    expect(taken).toMatchObject({ as: { camera: true, mic: false }, room: { movedAway: false, yourState: 'in' } });
    expect((await room(ama)).movedAway).toBe(true);
    expect([await pass(ama), await pass(computer)]).toEqual([409, 200]);
    // Leave pressed on the device it just left ends nothing.
    await on(ama, 'leave');
    expect((await room(kofi)).people.find((p: { userId: string }) => p.userId === ama.id).state).toBe('in');
    // Once taken it is offered no more; and only for a while.
    expect((await on(shared, 'take')).statusCode).toBe(403);
    expect((await on(ama, 'take')).statusCode).toBe(409);
    await on(computer, 'move');
    later(CALLS.incoming.move.offerSeconds + 1);
    expect((await rings(ama)).movingRoom).toBeNull();
    expect((await on(ama, 'take')).statusCode).toBe(409);
    // Block and Report work from either device.
    await on(ama, 'block', { target: kofi.id });
    expect((await room(computer)).yourState).toBe('removed');
  });
  it('is offered for a while only', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await both(ama, kofi);
    const computer = await signIn(ama.email);
    const c = await ring(kofi, ama);
    await act(ama, c.id, 'answer');
    await act(ama, c.id, 'move');
    later(CALLS.incoming.move.offerSeconds + 1);
    expect((await rings(computer)).moving).toBeNull();
    expect((await act(computer, c.id, 'take')).statusCode).toBe(409);
  });
});
