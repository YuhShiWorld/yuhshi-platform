/** Live classes in YuhShi Courses on the server (build session M4; registers/learn.v1.json classes). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore, MemoryVault } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { newId } from '@yuhshi/contracts';
import { everyWeek } from '@yuhshi/registers/learn';
import { newKeepUp } from '@yuhshi/registers/keepup';
import { sweepClassReminders } from '../src/modules/live-classes';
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
const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });

const put = (t: string, url: string, payload: Record<string, unknown>) => app.inject({ method: 'PUT', url, headers: auth(t), payload });
const del = (t: string, url: string) => app.inject({ method: 'DELETE', url, headers: auth(t) });
const block = (a: string, b: string) => db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [a, b]);
type Who = Awaited<ReturnType<typeof member>>;
const at = (hours: number) => new Date(Date.parse('2026-12-01T10:00:00.000Z') + hours * 3_600_000).toISOString();
/** A YuhShi Course that is open, with these people in it. */
async function course(teacher: Who, learners: Who[], o: { status?: string; price?: number } = {}) {
  const id = newId('course');
  await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, status, price_cents, opened_at, created_at, updated_at) VALUES ($1, $1, $2, 'Everyday Twi', 'languages', $3, $4, $5, $5, $5)", [id, teacher.userId, o.status ?? 'open', o.price ?? null, clock.toISOString()]);
  for (const l of learners) await db.query('INSERT INTO learn_enrolments (course_id, user_id, paid, at) VALUES ($1, $2, $3, $4)', [id, l.userId, Boolean(o.price), clock.toISOString()]);
  return id;
}
const plan = (t: Who, c: string, extra: Record<string, unknown> = {}) => post(t.sessionToken, `/v1/learn/courses/${c}/classes`, { title: 'Bargaining at the market', about: 'Bring three prices.', minutes: 60, startsAt: at(48), ...extra });
const classes = async (t: Who, c: string) => (await get(t.sessionToken, `/v1/learn/courses/${c}/classes`)).json();
const notices = async (t: Who) => (await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind LIKE 'class-%' ORDER BY at, id", [t.userId])).map((n) => n.kind);
const ctx = () => ({ db, files, now: () => clock }) as never;

describe('live classes in a YuhShi Course', () => {
  it('the teacher plans one or a row of weekly ones; people who see the course see when, and only people in it may come in', async () => {
    const [ama, ana, joao] = [await member('ama@example.com', 'ama.mensah'), await member('ana@example.com', 'ana.souza'), await member('joao@example.com', 'joao.lima')];
    const c = await course(ama, [ana]);
    expect((await plan(ana, c)).statusCode).toBe(403);
    const weekly = everyWeek(at(48), 3, clock);
    expect(weekly).toHaveLength(3);
    const made = await plan(ama, c, { startsAt: weekly });
    expect(made.statusCode).toBe(200);
    expect(made.json().classes.map((k: { startsAt: string }) => k.startsAt)).toEqual(weekly);
    const seen = await classes(joao, c);
    expect(seen).toMatchObject({ inCourse: false, reminds: true });
    expect(seen.classes[0]).toMatchObject({ title: 'Bargaining at the market', live: false, canOpen: false });
    // Never how many are in the course or coming.
    expect(JSON.stringify(seen)).not.toMatch(/learners|people|count/);
    const k = seen.classes[0].id as string;
    clock = new Date(at(47.9));
    expect((await post(ama.sessionToken, `/v1/learn/classes/${k}/start`)).json().room).toMatchObject({ live: true, youAreHost: true, inRoom: 1 });
    expect((await post(joao.sessionToken, `/v1/learn/classes/${k}/enter`)).statusCode).toBe(403);
    expect((await get(joao.sessionToken, `/v1/learn/classes/${k}/room`)).statusCode).toBe(403);
    const came = (await post(ana.sessionToken, `/v1/learn/classes/${k}/enter`)).json().room;
    expect(came).toMatchObject({ youInRoom: true, youOnStage: false, inRoom: null });
    // Joining the course is what opens it.
    expect((await post(joao.sessionToken, `/v1/learn/courses/${c}/join`)).statusCode).toBe(200);
    expect((await post(joao.sessionToken, `/v1/learn/classes/${k}/enter`)).statusCode).toBe(200);
  });
  it('refuses times that are too soon, too far, too many, on top of each other or of a YuhExplore session, and words with contact details', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const c = await course(ama, []);
    for (const startsAt of [at(0.1), at(24 * 91), 'soon', [], Array.from({ length: 13 }, (_, i) => at(48 + i * 24))]) expect((await plan(ama, c, { startsAt })).json().field).toBe('startsAt');
    expect((await plan(ama, c, { title: 'Hi' })).json().field).toBe('title');
    expect((await plan(ama, c, { about: 'Call me on +233 24 123 4567' })).json().field).toBe('about');
    expect((await plan(ama, c, { minutes: 7 })).json().field).toBe('minutes');
    expect((await plan(ama, c, { startsAt: [at(48), at(48.5)] })).statusCode).toBe(409);
    expect((await plan(ama, c)).statusCode).toBe(200);
    expect((await plan(ama, c, { startsAt: at(48.5) })).statusCode).toBe(409);
    // One host, one place at a time: the same calendar as YuhExplore, both ways.
    const x = { title: 'Cooking jollof', kind: 'cook-along', minutes: 60, groupSize: 4, startsAt: at(48.5) };
    expect((await post(ama.sessionToken, '/v1/explore/experiences', x)).statusCode).toBe(409);
    expect((await post(ama.sessionToken, '/v1/explore/experiences', { ...x, startsAt: at(60) })).statusCode).toBe(200);
    expect((await plan(ama, c, { startsAt: at(60.5) })).statusCode).toBe(409);
    expect((await plan(ama, await course(ama, [], { status: 'draft' }), { startsAt: at(80) })).statusCode).toBe(409);
  });
  it('raises a hand, is on stage only after saying yes, can be taken out, and the class ends for everyone', async () => {
    const [ama, ana] = [await member('ama@example.com', 'ama.mensah'), await member('ana@example.com', 'ana.souza')];
    const c = await course(ama, [ana]);
    const k = (await plan(ama, c)).json().classes[0].id as string;
    const go = (t: Who, what: string, body: Record<string, unknown> = {}) => post(t.sessionToken, `/v1/learn/classes/${k}/${what}`, body);
    expect((await go(ama, 'start')).statusCode).toBe(409);
    clock = new Date(at(48));
    expect((await go(ana, 'enter')).statusCode).toBe(409);
    await go(ama, 'start');
    await go(ana, 'enter');
    expect((await go(ana, 'hand')).json().room.yourHand).toBe(true);
    expect((await get(ama.sessionToken, `/v1/learn/classes/${k}/room`)).json().room.hands[0].username).toBe('ana.souza');
    expect((await go(ama, 'stage', { userId: ana.userId })).statusCode).toBe(200);
    expect((await get(ana.sessionToken, `/v1/learn/classes/${k}/room`)).json().room).toMatchObject({ youInvited: true, youOnStage: false });
    expect((await go(ana, 'stage/answer', { yes: true })).json().room.youOnStage).toBe(true);
    // The teacher can ask the class something, like the host of any room.
    expect((await post(ama.sessionToken, `/v1/live/class/${k}/moments/ask`, { kind: 'question', words: 'What did you learn?' })).statusCode).toBe(200);
    await go(ama, 'remove', { userId: ana.userId });
    expect((await go(ana, 'enter')).statusCode).toBe(403);
    await go(ama, 'end');
    expect((await classes(ana, c)).classes).toEqual([]);
    expect(told.at(-1)!.url).toContain('DeleteRoom');
  });
  it('never across a block, and leaving the course closes the door', async () => {
    const [ama, ana, joao] = [await member('ama@example.com', 'ama.mensah'), await member('ana@example.com', 'ana.souza'), await member('joao@example.com', 'joao.lima')];
    const c = await course(ama, [ana, joao]);
    const k = (await plan(ama, c)).json().classes[0].id as string;
    clock = new Date(at(48));
    await post(ama.sessionToken, `/v1/learn/classes/${k}/start`);
    await block(ama.userId, ana.userId);
    expect((await post(ana.sessionToken, `/v1/learn/classes/${k}/enter`)).statusCode).toBe(404);
    expect((await get(ana.sessionToken, '/v1/learn/classes')).json().classes).toEqual([]);
    await post(joao.sessionToken, `/v1/learn/courses/${c}/leave`);
    expect((await post(joao.sessionToken, `/v1/learn/classes/${k}/enter`)).statusCode).toBe(403);
  });
  it('tells people as they set the course in Keep up settings: a reminder, when it opens, and when it moves', async () => {
    const [ama, ana, joao, kofi] = [await member('ama@example.com', 'ama.mensah'), await member('ana@example.com', 'ana.souza'), await member('joao@example.com', 'joao.lima'), await member('kofi@example.com', 'kofi.asante')];
    const c = await course(ama, [ana, joao, kofi]);
    const set = (t: Who, s: object) => db.query("INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, 'course', $2, $3, now())", [t.userId, c, JSON.stringify(s)]);
    await set(joao, { ...newKeepUp('course'), level: 'nothing' });
    await set(kofi, { ...newKeepUp('course'), kinds: { lessons: 'daily', 'live-classes': 'weekly', changes: 'daily' } });
    const k = (await plan(ama, c)).json().classes[0].id as string;
    clock = new Date(at(25));
    await sweepClassReminders(ctx());
    await sweepClassReminders(ctx());
    expect(await notices(ana)).toEqual(['class-reminder']);
    // Moved: told, and reminded of again near the new time.
    expect((await app.inject({ method: 'PUT', url: `/v1/learn/classes/${k}`, headers: auth(ama.sessionToken), payload: { title: 'Bargaining at the market', minutes: 60, startsAt: at(50) } })).statusCode).toBe(200);
    clock = new Date(at(49.9));
    await sweepClassReminders(ctx());
    await post(ama.sessionToken, `/v1/learn/classes/${k}/start`);
    expect(await notices(ana)).toEqual(['class-reminder', 'class-changed', 'class-reminder', 'class-live']);
    expect(await notices(joao)).toEqual([]);
    // Round-ups only: never rung for, but not left waiting for a class that moved.
    expect(await notices(kofi)).toEqual(['class-changed']);
  });
  it('one next class for each course, and a cancelled or deleted course tells everyone', async () => {
    const [ama, ana] = [await member('ama@example.com', 'ama.mensah'), await member('ana@example.com', 'ana.souza')];
    const [c, d] = [await course(ama, [ana]), await course(ama, [ana])];
    const first = (await plan(ama, c, { startsAt: [at(48), at(72)] })).json().classes[0].id as string;
    await plan(ama, d, { startsAt: at(50) });
    const next = (await get(ana.sessionToken, '/v1/learn/classes')).json().classes;
    expect(next.map((k: { course: { id: string } }) => k.course.id)).toEqual([c, d]);
    expect(next[0]).toMatchObject({ id: first, youTeach: false, teacher: { username: 'ama.mensah' } });
    expect((await post(ama.sessionToken, `/v1/learn/classes/${first}/cancel`)).json().classes[0].cancelled).toBe(true);
    expect((await classes(ana, c)).classes[0]).toMatchObject({ id: first, cancelled: true });
    await app.inject({ method: 'DELETE', url: `/v1/learn/courses/${d}`, headers: auth(ama.sessionToken) });
    expect(await notices(ana)).toEqual(['class-changed', 'class-changed']);
    expect((await get(ana.sessionToken, '/v1/learn/classes')).json().classes).toHaveLength(1);
  });
});
