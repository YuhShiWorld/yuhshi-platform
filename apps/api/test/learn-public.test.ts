/** YuhLessons and YuhShi Courses for people without an account (registers/learn.v1.json publicPages). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let files: MemoryFileStore;
const clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  files = new MemoryFileStore();
  app = await buildServer({ db, files, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; h: { authorization: string } };
async function member(name: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET country = 'GH', display_name = $3, age_checked_at = $2 WHERE id = $1", [r.userId, clock.toISOString(), 'Ama Mensah']);
  const h = { authorization: `Bearer ${r.sessionToken}` };
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: h, payload: { username: name } });
  return { userId: r.userId, h };
}
let n = 0;
async function lesson(owner: Who, title: string, extra: { visibility?: string; status?: string } = {}) {
  const id = newId('video');
  const code = `k7fq2m${'23456789'[Math.floor(n / 8) % 8]}${'23456789'[n++ % 8]}`;
  await files.put(`s/${id}`, new Uint8Array([1, 2, 3]), 'image/jpeg');
  await db.query(
    `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, language, seconds, width, height, copies, code, created_at, posted_at)
     VALUES ($1, $2, 'lessons', $3, $4, 'everyone', $5, 'en', 400, 1280, 720, $6, $7, $8, $8)`,
    [id, owner.userId, extra.status ?? 'posted', extra.visibility ?? 'everyone', title, JSON.stringify({ main: { key: `v/${id}`, bytes: 8, width: 1280, height: 720, type: 'video/mp4' }, still: { key: `s/${id}`, bytes: 3 } }), code, clock.toISOString()],
  );
  return { id, code };
}
const get = async (url: string) => {
  const r = await app.inject({ url: `/v1/public/${url}` });
  return { status: r.statusCode, body: r.json() };
};
const change = (u: Who, method: 'POST' | 'PUT' | 'DELETE', url: string, payload: Record<string, unknown> = {}) => app.inject({ method, url: `/v1/learn/${url}`, headers: u.h, payload }).then((r) => r.json());

describe('YuhLearn on yuhshi.com', () => {
  it('a lesson has a page with no counts; the lists and search engines only when its teacher says so', async () => {
    const ama = await member('ama.mensah');
    const a = await lesson(ama, 'Greetings in Twi');
    for (const who of [await member('ana.souza'), await member('ken.otieno')]) await db.query('INSERT INTO learn_progress (user_id, lesson_id, at, watched, finished_steps, finished_at, updated_at) VALUES ($1, $2, 1, $3, $4, $5, $5)', [who.userId, a.id, '[]', [0], clock.toISOString()]);
    const r = await get(`items/lesson/${a.code.toUpperCase()}`);
    expect(r.body).toMatchObject({ private: false, index: false, canonical: `/lessons/greetings-in-twi-${a.code}`, lesson: { title: 'Greetings in Twi', teacher: { username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH' }, rating: null } });
    expect(JSON.stringify(r.body)).not.toMatch(/finishedBy|learners|progress|userId/);
    // A visit writes nothing.
    expect(await db.query('SELECT 1 FROM learn_lessons WHERE video_id = $1', [a.id])).toEqual([]);
    expect((await get('learn/lessons')).body.lessons).toEqual([]);
    expect((await change(ama, 'PUT', `lessons/${a.id}`, { searchable: true, subject: 'languages' })).lesson.searchable).toBe(true);
    expect((await get('learn/lessons')).body.lessons).toMatchObject([{ code: a.code, subject: 'languages' }]);
    expect((await get('learn/lessons?subject=music')).body.lessons).toEqual([]);
    expect((await get(`items/lesson/${a.code}`)).body.index).toBe(true);
    expect((await app.inject({ url: `/v1/public/learn/stills/${a.code}` })).statusCode).toBe(200);
  });

  it('says nothing about a lesson only some people may see, and 410 for a removed one', async () => {
    const ama = await member('ama.mensah');
    const [mine, gone] = [await lesson(ama, 'My rehearsal', { visibility: 'connected' }), await lesson(ama, 'Old one', { status: 'deleted' })];
    const r = await get(`items/lesson/${mine.code}`);
    expect(r.body).toEqual({ ok: true, kind: 'lesson', code: mine.code, private: true, canonical: `/lessons/${mine.code}` });
    expect((await app.inject({ url: `/v1/public/learn/stills/${mine.code}` })).statusCode).toBe(404);
    expect((await get(`items/lesson/${gone.code}`)).status).toBe(410);
    expect((await get('items/lesson/zzzz2222')).status).toBe(404);
    expect((await get('items/lesson/..%2f')).status).toBe(404);
  });

  it('a free course lists its lessons; a lesson says what it is part of; a link inside the course finds it', async () => {
    const ama = await member('ama.mensah');
    const ls = [await lesson(ama, 'One'), await lesson(ama, 'Two'), await lesson(ama, 'Three')];
    const made = (await change(ama, 'POST', 'courses', { title: 'Twi, step by step', subject: 'languages', lessons: ls.map((l) => l.id) })).course;
    const code = made.link.slice(-8);
    // A draft says nothing.
    expect((await get(`items/course/${code}`)).body).toEqual({ ok: true, kind: 'course', code, private: true, canonical: `/courses/${code}` });
    await change(ama, 'POST', `courses/${made.id}/open`);
    const r = (await get(`items/course/${code}`)).body;
    expect(r).toMatchObject({ private: false, index: false, course: { lessonCount: 3, paid: false, lessons: [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }] } });
    expect((await get(`items/lesson/${ls[0]!.code}`)).body.lesson.courses).toEqual([{ title: 'Twi, step by step', path: r.canonical }]);
    expect((await get(`items/course-lesson/${ls[1]!.code}`)).body.canonical).toBe(`/lessons/two-${ls[1]!.code}`);
    expect((await get('learn/courses')).body.courses).toEqual([]);
    expect((await change(ama, 'PUT', `courses/${made.id}`, { searchable: true })).course.searchable).toBe(true);
    expect((await get('learn/courses?subject=languages')).body.courses).toHaveLength(1);
    await change(ama, 'DELETE', `courses/${made.id}`);
    expect((await get(`items/course/${code}`)).status).toBe(410);
  });

  it('a paid course’s lessons never show: not their names, pictures or pages, even opened to Everyone; only the free preview', async () => {
    const ama = await member('ama.mensah');
    const ls = [await lesson(ama, 'Free taste'), await lesson(ama, 'Secret two'), await lesson(ama, 'Secret three')];
    const made = (await change(ama, 'POST', 'courses', { title: 'Kente weaving', subject: 'crafts', lessons: ls.map((l) => l.id), priceCents: 2000, previewId: ls[0]!.id, searchable: true })).course;
    await change(ama, 'POST', `courses/${made.id}/open`);
    // While two people look at it, nothing shows.
    expect((await get('learn/courses')).body.courses).toEqual([]);
    await db.query("UPDATE learn_courses SET status = 'open', opened_at = now() WHERE id = $1", [made.id]);
    // The teacher opened one again in Your videos, and put it in the lists.
    await db.query("UPDATE video_posts SET visibility = 'everyone', searchable = true WHERE id = $1", [ls[1]!.id]);
    const code = new URL(made.link).pathname.slice(-8);
    const r = (await get(`items/course/${code}`)).body;
    expect(r.course).toMatchObject({ paid: true, lessonCount: 3, still: ls[0]!.code, lessons: [{ title: 'Free taste', preview: true }] });
    for (const u of [`items/course/${code}`, 'learn/courses', 'learn/lessons', `items/lesson/${ls[1]!.code}`, `items/lesson/${ls[2]!.code}`]) {
      const said = JSON.stringify((await get(u)).body);
      expect(said, u).not.toMatch(/Secret/);
      expect(said, u).not.toMatch(/price/i);
    }
    // Their links lead to the course.
    for (const l of ls.slice(1)) {
      expect((await get(`items/lesson/${l.code}`)).body).toMatchObject({ private: true, canonical: r.canonical });
      expect((await app.inject({ url: `/v1/public/learn/stills/${l.code}` })).statusCode).toBe(404);
    }
    expect((await get(`items/lesson/${ls[0]!.code}`)).body.private).toBe(false);
  });
});
