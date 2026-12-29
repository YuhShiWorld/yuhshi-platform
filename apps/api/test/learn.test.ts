/** YuhLearn on the server (registers/learn.v1.json): YuhLessons, YuhSteps, YuhShi Courses. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { newId } from '@yuhshi/contracts';
import { giveCourse, coursePrice } from '../src/modules/learn';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { video } from '@yuhshi/registers/video';
import { checkVideoPosts } from '../src/modules/posts';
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

let files: MemoryFileStore;
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let age: TestAgeCheckProvider;
let images: TestImageScanner;
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  files = new MemoryFileStore();
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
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
/** A staff member with the content role, signed in with a passkey (L21). */
async function staffer(email: string, roles = '{content,safety}') {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())", [first.userId, roles]);
  return { userId: first.userId, sessionToken: done.sessionToken as string };
}
const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });

const put = (t: string, url: string, payload: Record<string, unknown>) => app.inject({ method: 'PUT', url, headers: auth(t), payload });
const del = (t: string, url: string) => app.inject({ method: 'DELETE', url, headers: auth(t) });
/** A posted YuhLesson of any length, as posting and its checks leave it. */
async function lesson(owner: string, seconds: number, extra: { title?: string; visibility?: string; status?: string; language?: string } = {}) {
  const id = newId('video');
  await files.put(`videos/${id}`, new Uint8Array([0, 0, 0, 24, 1, 2, 3, 4]), 'video/mp4');
  await db.query(
    `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, language, seconds, width, height, copies, created_at, posted_at)
     VALUES ($1, $2, 'lessons', $3, $4, 'everyone', $5, $6, $7, 1280, 720, $8, $9, $9)`,
    [id, owner, extra.status ?? 'posted', extra.visibility ?? 'everyone', extra.title ?? 'Greetings in Twi', extra.language ?? 'en', seconds, JSON.stringify({ main: { key: `videos/${id}`, bytes: 8, width: 1280, height: 720, type: 'video/mp4' } }), clock.toISOString()],
  );
  return id;
}
const watch = (t: string, id: string, at: number, watched: number[][]) => post(t, `/v1/learn/lessons/${id}/progress`, { at, watched });
const block = (a: string, b: string) => db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [a, b]);

describe('YuhLearn', () => {
  it('a real video posted as a YuhLesson goes through the same checks as every video, then is a lesson at once', async () => {
    // As it is once the video register opens the format (asked for in the M4 notes).
    const open = video.posting.formatsOpen as string[];
    const had = [...open];
    if (!open.includes('lessons')) open.push('lessons');
    try {
      const ama = await member('ama@example.com', 'ama.mensah');
      const ana = await member('ana@example.com', 'ana.souza');
      const up = await app.inject({ method: 'POST', url: '/v1/videos/uploads?format=lessons&copy=main', headers: { ...auth(ama.sessionToken), 'content-type': 'video/mp4' }, payload: readFileSync(join(__dirname, 'fixtures', 'glint.mp4')) });
      expect(up.statusCode).toBe(201);
      const id = newId('video');
      const sent = await post(ama.sessionToken, '/v1/ops', { ops: [{ opId: newId('operation'), type: 'video.submitted', subject: id, occurredAt: clock.toISOString(), payload: { format: 'lessons', upload: up.json().id, visibility: 'everyone', title: 'One greeting' } }] });
      expect(sent.json().results[0].state).toBe('delivered');
      // Seen by its teacher while it is checked, by nobody else.
      expect((await get(ama.sessionToken, '/v1/learn/lessons?view=teaching')).json().lessons[0]).toMatchObject({ id, status: 'checking' });
      expect((await get(ana.sessionToken, `/v1/learn/lessons/${id}`)).statusCode).toBe(404);
      await checkVideoPosts({ db, files, now: () => clock, providers: { imageScan: images } } as never);
      // A new teacher's first public videos are looked at by a person.
      expect((await db.query<{ status: string }>('SELECT status FROM video_posts WHERE id = $1', [id]))[0]!.status).toBe('review');
      await db.query("UPDATE video_posts SET status = 'posted', posted_at = $2 WHERE id = $1", [id, clock.toISOString()]);
      expect((await get(ana.sessionToken, `/v1/learn/lessons/${id}`)).json().lesson).toMatchObject({ title: 'One greeting', access: 'free', steps: 1 });
      expect((await get(ana.sessionToken, `/v1/learn/lessons/${id}/file`)).headers['content-type']).toBe('video/mp4');
    } finally {
      open.splice(0, open.length, ...had);
    }
  });


  it('shows a YuhLesson with its YuhSteps to people who may watch it, and never across a block', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const short = await lesson(ama.userId, 480);
    const long = await lesson(ama.userId, 1000, { title: 'Jollof from the start' });
    await lesson(ama.userId, 400, { visibility: 'only-me' });
    await lesson(ama.userId, 400, { status: 'review' });
    const list = (await get(ana.sessionToken, '/v1/learn/lessons')).json().lessons;
    expect(list.map((l: { id: string }) => l.id).sort()).toEqual([short, long].sort());
    expect(list.find((l: { id: string }) => l.id === long)).toMatchObject({ steps: 3, rating: null, progress: null, teacher: { username: 'ama.mensah' } });
    // Never a count of learners or watchers in public.
    expect(JSON.stringify(list)).not.toMatch(/viewers|learners|finishedBy/);
    expect((await get(ana.sessionToken, `/v1/learn/lessons/${short}/card`)).json().lesson.id).toBe(short);
    const one = (await get(ana.sessionToken, `/v1/learn/lessons/${long}`)).json().lesson;
    expect(one).toMatchObject({ access: 'free', finishedBy: null, stepList: [{ from: 0, to: 333 }, { from: 333, to: 667 }, { from: 667, to: 1000 }] });
    expect(one.link).toMatch(/^https:\/\/yuhshi\.com\/lessons\/jollof-from-the-start-[2-9a-z]{8}$/);
    expect((await get(ana.sessionToken, `/v1/learn/lessons/${long}/file`)).statusCode).toBe(200);
    expect((await get(ama.sessionToken, '/v1/learn/lessons?view=teaching')).json().lessons).toHaveLength(4);
    await block(ama.userId, ana.userId);
    expect((await get(ana.sessionToken, '/v1/learn/lessons')).json().lessons).toEqual([]);
    expect((await get(ana.sessionToken, `/v1/learn/lessons/${long}`)).statusCode).toBe(404);
    expect((await get(ana.sessionToken, `/v1/learn/lessons/${long}/file`)).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/learn/lessons/${long}` })).statusCode).toBe(401);
  });

  it('lets only the teacher add what learning needs, with the YuhSteps at least 5 minutes', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const id = await lesson(ama.userId, 800);
    const url = `/v1/learn/lessons/${id}`;
    expect((await put(ana.sessionToken, url, { subject: 'cooking' })).statusCode).toBe(404);
    expect((await put(ama.sessionToken, url, { steps: [{ title: 'A', from: 0, to: 100 }, { title: 'B', from: 100, to: 800 }] })).json()).toMatchObject({ field: 'steps', message: expect.stringContaining('5 minutes') });
    expect((await put(ama.sessionToken, url, { outcomes: ['WhatsApp me on +234 803 000 0000'] })).json().field).toBe('outcomes');
    const r = await put(ama.sessionToken, url, { subject: 'cooking', level: 'beginner', outcomes: ['Wash the rice', ' '], chapters: [{ title: 'Rice', at: 60 }, { title: 'Start', at: 0 }], steps: [{ title: 'The base', from: 0, to: 420 }, { title: 'The rice', from: 420, to: 800 }] });
    expect(r.json().lesson).toMatchObject({ subject: 'cooking', level: 'beginner', outcomes: ['Wash the rice'], chapters: [{ title: 'Start', at: 0 }, { title: 'Rice', at: 60 }], stepList: [{ title: 'The base', to: 420 }, { title: 'The rice', to: 800 }] });
    expect((await get(ana.sessionToken, '/v1/learn/lessons?subject=cooking')).json().lessons).toHaveLength(1);
    expect((await get(ana.sessionToken, '/v1/learn/lessons?subject=music')).json().lessons).toEqual([]);
    expect((await get(ana.sessionToken, '/v1/learn/lessons?level=advanced')).json().lessons).toEqual([]);
  });

  it('finishes only what was really watched; only people who finished rate, and the average waits for 5', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const id = await lesson(ama.userId, 800);
    const rate = (t: string, stars: number, words?: string) => put(t, '/v1/learn/ratings', { kind: 'lesson', id, stars, ...(words ? { words } : {}) });
    expect((await rate(ana.sessionToken, 5)).statusCode).toBe(403);
    expect((await watch(ana.sessionToken, id, 800, [[790, 800]])).json()).toMatchObject({ finished: false, finishedSteps: [] });
    expect((await watch(ana.sessionToken, id, 400, [[0, 400]])).json()).toMatchObject({ finished: false, finishedSteps: [0] });
    expect((await get(ana.sessionToken, '/v1/learn/lessons?view=started')).json().lessons[0].progress).toEqual({ at: 400, finishedSteps: [0], finished: false });
    expect((await watch(ana.sessionToken, id, 800, [[400, 800]])).json()).toMatchObject({ finished: true, finishedNow: true, finishedSteps: [0, 1] });
    expect((await watch(ana.sessionToken, id, 10, [[0, 10]])).json()).toMatchObject({ finished: true, finishedNow: false });
    expect((await rate(ana.sessionToken, 6)).json().field).toBe('stars');
    expect((await rate(ana.sessionToken, 4, 'Clear and kind.')).json()).toMatchObject({ average: null, yours: { stars: 4 } });
    // Their own lesson can't be rated by the teacher.
    await watch(ama.sessionToken, id, 800, [[0, 800]]);
    expect((await rate(ama.sessionToken, 5)).statusCode).toBe(403);
    for (let n = 0; n < 4; n++) {
      const who = await member(`p${n}@example.com`, `person.${n}`);
      await watch(who.sessionToken, id, 800, [[0, 800]]);
      await rate(who.sessionToken, 5);
    }
    const seen = (await get(ana.sessionToken, `/v1/learn/ratings?kind=lesson&id=${id}`)).json();
    expect(seen).toMatchObject({ average: 4.8, canRate: true, reviews: [{ words: 'Clear and kind.', isYou: true }] });
    // The teacher alone sees how many finished, from 5.
    expect((await get(ama.sessionToken, `/v1/learn/lessons/${id}`)).json().lesson.finishedBy).toBe(6);
    expect((await get(ana.sessionToken, `/v1/learn/lessons/${id}`)).json().lesson.finishedBy).toBeNull();
    await del(ana.sessionToken, `/v1/learn/ratings?kind=lesson&id=${id}`);
    expect((await get(ana.sessionToken, `/v1/learn/ratings?kind=lesson&id=${id}`)).json()).toMatchObject({ average: null, yours: null });
  });

  it('takes questions, answered by the teacher; editable until answered; removed by who asked or the teacher', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const id = await lesson(ama.userId, 800);
    const url = `/v1/learn/lessons/${id}/questions`;
    expect((await post(ama.sessionToken, url, { words: 'Any questions?' })).statusCode).toBe(403);
    expect((await post(ana.sessionToken, url, { words: 'WhatsApp me on +234 803 000 0000' })).json().field).toBe('words');
    const q = (await post(ana.sessionToken, url, { words: 'Which rice?', step: 1 })).json().questions[0];
    expect(q).toMatchObject({ words: 'Which rice?', step: 1, isYou: true, canEdit: true, edited: false, answer: null });
    expect((await put(kofi.sessionToken, `/v1/learn/questions/${q.id}`, { words: 'x' })).statusCode).toBe(404);
    expect((await put(ana.sessionToken, `/v1/learn/questions/${q.id}`, { words: 'Which rice is best?' })).json().questions[0]).toMatchObject({ words: 'Which rice is best?', edited: true });
    expect((await post(kofi.sessionToken, `/v1/learn/questions/${q.id}/answer`, { words: 'Any' })).statusCode).toBe(404);
    expect((await post(ama.sessionToken, `/v1/learn/questions/${q.id}/answer`, { words: 'Long grain.' })).json().questions[0].answer).toMatchObject({ words: 'Long grain.', by: { username: 'ama.mensah' } });
    expect((await put(ana.sessionToken, `/v1/learn/questions/${q.id}`, { words: 'Changed' })).statusCode).toBe(409);
    // A blocked person's questions don't show.
    await block(kofi.userId, ana.userId);
    expect((await get(kofi.sessionToken, url)).json().questions).toEqual([]);
    expect((await del(kofi.sessionToken, `/v1/learn/questions/${q.id}`)).statusCode).toBe(404);
    expect((await del(ama.sessionToken, `/v1/learn/questions/${q.id}`)).json().questions).toEqual([]);
    // The time for changing passes.
    const late = (await post(ana.sessionToken, url, { words: 'And the oil?' })).json().questions[0];
    clock = new Date(clock.getTime() + 16 * 60_000);
    expect((await put(ana.sessionToken, `/v1/learn/questions/${late.id}`, { words: 'x' })).statusCode).toBe(409);
  });

  it('a free YuhShi Course needs 3 lessons of 5 minutes, opens at once, and is finished with its last lesson', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const [a, b, c, tiny] = [await lesson(ama.userId, 400), await lesson(ama.userId, 400), await lesson(ama.userId, 700), await lesson(ama.userId, 100)];
    const hidden = await lesson(ama.userId, 400, { visibility: 'only-me', title: 'Not for everyone' });
    const theirs = await lesson(ana.userId, 400);
    const base = { title: 'Twi in a week', subject: 'languages', language: 'en' };
    expect((await post(ama.sessionToken, '/v1/learn/courses', { ...base, lessons: [a, theirs] })).json().field).toBe('lessons');
    const id = (await post(ama.sessionToken, '/v1/learn/courses', { ...base, lessons: [a, b] })).json().course.id;
    const url = `/v1/learn/courses/${id}`;
    expect((await get(ana.sessionToken, url)).statusCode).toBe(404);
    expect((await post(ama.sessionToken, `${url}/open`)).json().message).toContain('at least 3');
    await put(ama.sessionToken, url, { lessons: [a, b, tiny] });
    expect((await post(ama.sessionToken, `${url}/open`)).json().message).toContain('5 minutes');
    await put(ama.sessionToken, url, { lessons: [a, b, hidden] });
    expect((await post(ama.sessionToken, `${url}/open`)).json().message).toContain('Not for everyone');
    await put(ama.sessionToken, url, { lessons: [c, a, b] });
    expect((await post(ama.sessionToken, `${url}/open`)).json().course.status).toBe('open');
    expect((await get(ana.sessionToken, '/v1/learn/courses')).json().courses.map((x: { id: string }) => x.id)).toEqual([id]);
    const seen = (await get(ana.sessionToken, url)).json().course;
    expect(seen.lessons.map((l: { id: string }) => l.id)).toEqual([c, a, b]);
    expect(seen).toMatchObject({ joined: false, learners: null, priceCents: null, next: c });
    expect((await post(ama.sessionToken, `${url}/join`)).statusCode).toBe(403);
    expect((await post(ana.sessionToken, `${url}/join`)).json().course.joined).toBe(true);
    // A lesson says which course it is part of, and what comes next.
    expect((await get(ana.sessionToken, `/v1/learn/lessons/${c}`)).json().lesson.courses).toEqual([{ id, title: 'Twi in a week', next: a }]);
    await watch(ana.sessionToken, c, 700, [[0, 700]]);
    await watch(ana.sessionToken, a, 400, [[0, 400]]);
    expect((await put(ana.sessionToken, '/v1/learn/ratings', { kind: 'course', id, stars: 5 })).statusCode).toBe(403);
    expect((await watch(ana.sessionToken, b, 400, [[0, 400]])).json().coursesFinished).toEqual([id]);
    expect((await put(ana.sessionToken, '/v1/learn/ratings', { kind: 'course', id, stars: 5 })).statusCode).toBe(200);
    // Closed to new people; the ones in it keep it.
    await post(ama.sessionToken, `${url}/close`);
    expect((await get(ana.sessionToken, url)).statusCode).toBe(200);
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    expect((await get(kofi.sessionToken, url)).statusCode).toBe(404);
  });

  it('a paid YuhShi Course: two different people approve it, its lessons open only to people who have it, one free preview', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const [a, b, c] = [await lesson(ama.userId, 400), await lesson(ama.userId, 400), await lesson(ama.userId, 400)];
    expect((await post(ama.sessionToken, '/v1/learn/courses', { title: 'Twi, the whole way', subject: 'languages', lessons: [a, b, c], priceCents: 50 })).json().field).toBe('priceCents');
    const id = (await post(ama.sessionToken, '/v1/learn/courses', { title: 'Twi, the whole way', subject: 'languages', lessons: [a, b, c], priceCents: 1200, previewId: a })).json().course.id;
    const url = `/v1/learn/courses/${id}`;
    expect((await post(ama.sessionToken, `${url}/open`)).json().course.status).toBe('review');
    expect((await get(ana.sessionToken, url)).statusCode).toBe(404);
    expect(await coursePrice(db, id, ana.userId)).toBeNull();
    const one = await staffer('one@example.com');
    const two = await staffer('two@example.com');
    expect((await get(ana.sessionToken, '/internal/v1/learn/courses')).statusCode).toBe(404);
    expect((await get(one.sessionToken, '/internal/v1/learn/courses')).json()).toMatchObject({ needed: 2, courses: [{ id, approvals: 0, lessons: [{ preview: true }, {}, {}] }] });
    expect((await get(one.sessionToken, `/internal/v1/learn/lessons/${b}/file`)).statusCode).toBe(200);
    expect((await post(one.sessionToken, `/internal/v1/learn/courses/${id}/decide`, { approve: false })).json().field).toBe('reason');
    expect((await post(one.sessionToken, `/internal/v1/learn/courses/${id}/decide`, { approve: true })).json()).toMatchObject({ status: 'review', approvals: 1 });
    // The same person can't approve twice.
    expect((await post(one.sessionToken, `/internal/v1/learn/courses/${id}/decide`, { approve: true })).statusCode).toBe(409);
    expect((await post(two.sessionToken, `/internal/v1/learn/courses/${id}/decide`, { approve: true })).json().status).toBe('open');
    expect((await get(one.sessionToken, `/internal/v1/learn/lessons/${b}/file`)).statusCode).toBe(404);
    expect(await coursePrice(db, id, ana.userId)).toEqual({ cents: 1200, teacherId: ama.userId, title: 'Twi, the whole way' });
    // The preview plays for everyone; the rest are named but locked, on every route.
    const seen = (await get(ana.sessionToken, url)).json().course;
    expect(seen.lessons.map((l: { open: boolean }) => l.open)).toEqual([true, false, false]);
    expect((await get(ana.sessionToken, `/v1/learn/lessons/${a}/file`)).statusCode).toBe(200);
    for (const u of [`/v1/learn/lessons/${b}`, `/v1/learn/lessons/${b}/file`, `/v1/videos/${b}/file`, `/v1/learn/lessons/${b}/questions`]) expect((await get(ana.sessionToken, u)).statusCode, u).toBe(404);
    expect((await post(ana.sessionToken, `${url}/join`)).json()).toMatchObject({ ok: false, message: expect.stringContaining('Buy it') });
    // What the payment door does after a confirmed payment.
    await giveCourse(db, ana.userId, id, true, clock);
    expect((await get(ana.sessionToken, `/v1/learn/lessons/${b}/file`)).statusCode).toBe(200);
    expect((await get(ana.sessionToken, url)).json().course.lessons.every((l: { open: boolean }) => l.open)).toBe(true);
    // Bought stays bought: no deleting it, no leaving by accident, and closing keeps it.
    expect((await del(ama.sessionToken, url)).statusCode).toBe(409);
    await post(ana.sessionToken, `${url}/leave`);
    await post(ama.sessionToken, `${url}/close`);
    expect((await get(ana.sessionToken, `/v1/learn/lessons/${c}/file`)).statusCode).toBe(200);
  });

  it('a new lesson in a paid YuhShi Course goes back to be looked at, and free never turns paid while open', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ids = [await lesson(ama.userId, 400), await lesson(ama.userId, 400), await lesson(ama.userId, 400)];
    const more = await lesson(ama.userId, 400);
    const one = await staffer('one@example.com');
    const two = await staffer('two@example.com');
    const id = (await post(ama.sessionToken, '/v1/learn/courses', { title: 'Weaving', subject: 'crafts', lessons: ids, priceCents: 900 })).json().course.id;
    await post(ama.sessionToken, `/v1/learn/courses/${id}/open`);
    for (const s of [one, two]) await post(s.sessionToken, `/internal/v1/learn/courses/${id}/decide`, { approve: true });
    expect((await put(ama.sessionToken, `/v1/learn/courses/${id}`, { priceCents: null })).statusCode).toBe(409);
    expect((await put(ama.sessionToken, `/v1/learn/courses/${id}`, { title: 'Weaving kente' })).json().course.status).toBe('open');
    expect((await put(ama.sessionToken, `/v1/learn/courses/${id}`, { lessons: [...ids, more] })).json().course.status).toBe('review');
    expect((await get(one.sessionToken, '/internal/v1/learn/courses')).json().courses[0].approvals).toBe(0);
    await post(one.sessionToken, `/internal/v1/learn/courses/${id}/decide`, { approve: false, reason: 'The sound is missing in the last lesson.' });
    expect((await get(ama.sessionToken, `/v1/learn/courses/${id}`)).json().course).toMatchObject({ status: 'refused', reason: 'The sound is missing in the last lesson.' });
  });
});
