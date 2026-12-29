import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from '@yuhshi/db';
import { learn as L, shownAverage, stepsFor, type Chapter, type Step } from '@yuhshi/registers/learn';
import { isCode, itemPath } from '@yuhshi/registers/links';
import { fail, type AppContext } from '../server';
import type { Course } from './learn';
import { ownedBy, shopAsked } from '../shops';
import { people, type Post } from './posts';

/**
 * YuhLessons and YuhShi Courses on yuhshi.com (registers/learn.v1.json publicPages): what anyone may read without an
 * account. A lesson has a page only while it is posted to Everyone, so a paid course's lessons never have one: their
 * link leads to the course, which says how many there are and names none but the free preview. Nothing here counts
 * people. The public lists and search engines get only what its teacher chose to put there.
 *
 * The item addresses are the web address system's (`/v1/public/items/:kind/:code`, links.ts): the site's own proxy
 * asks them for the current address (301), removed items (410) and private ones.
 */
const GONE = { ok: false, code: 'gone', message: 'This was removed.' } as const;
const NOTHING = 'There is nothing here.';
/** In a paid course and not its free preview: never here, even if the video itself was opened to Everyone. */
const PAID = "EXISTS (SELECT 1 FROM learn_courses pc JOIN learn_course_lessons pl ON pl.course_id = pc.id WHERE pl.lesson_id = v.id AND pc.price_cents IS NOT NULL AND pc.status IN ('open', 'review', 'closed') AND pc.deleted_at IS NULL AND pc.preview_id IS DISTINCT FROM v.id)";
const SHOWN = `v.format = 'lessons' AND v.status = 'posted' AND v.visibility = 'everyone' AND NOT ${PAID}`;
type Extra = { subject: string; level: string; outcomes: string[]; chapters: Chapter[]; steps: Step[] };

export function learnPublicModule(ctx: AppContext) {
  const db = ctx.db;
  const P = L.publicPages;

  const teacherOf = async (id: string) => {
    const t = (await people(db, [id], ctx.now())).get(id);
    return t?.username || t?.displayName ? { username: t.username, displayName: t.displayName, country: t.country } : null;
  };
  const average = async (kind: 'lesson' | 'course', id: string) => shownAverage((await db.query<{ stars: number }>('SELECT stars FROM learn_ratings WHERE kind = $1 AND target_id = $2', [kind, id])).map((r) => r.stars));
  /** What the teacher added; a reader's visit never writes anything. */
  const extraOf = async (v: Post): Promise<Extra> => (await db.query<Extra>('SELECT subject, level, outcomes, chapters, steps FROM learn_lessons WHERE video_id = $1', [v.id]))[0] ?? { subject: L.defaultSubject, level: 'any', outcomes: [], chapters: [], steps: stepsFor(Number(v.seconds)) };
  const lessonCard = async (v: Post) => {
    const x = await extraOf(v);
    return { code: v.code!, title: v.title, language: v.language, seconds: Number(v.seconds), steps: x.steps.length, subject: x.subject, level: x.level, still: Boolean(v.copies.thumb ?? v.copies.still), teacher: await teacherOf(v.owner_id), rating: await average('lesson', v.id), path: itemPath('lesson', { code: v.code!, title: v.title }) };
  };
  const lessonsIn = (courseId: string) => db.query<Post & { paid: boolean }>(`SELECT v.*, ${PAID} AS paid FROM learn_course_lessons l JOIN video_posts v ON v.id = l.lesson_id WHERE l.course_id = $1 AND v.status = 'posted' ORDER BY l.position`, [courseId]);
  const courseCard = async (c: Course, vs: Array<Post & { paid: boolean }>) => ({
    code: c.code, title: c.title, language: c.language, subject: c.subject, level: c.level, lessonCount: vs.length, seconds: vs.reduce((n, v) => n + Number(v.seconds), 0), paid: Boolean(c.price_cents),
    teacher: await teacherOf(c.teacher_id), rating: await average('course', c.id), path: itemPath('course', { code: c.code, title: c.title }),
    // Its picture is a lesson anyone may see; a paid course without a free preview has none here.
    still: vs.find((v) => open(v) && (v.copies.thumb ?? v.copies.still))?.code ?? null,
  });
  const open = (v: Post & { paid: boolean }) => v.visibility === 'everyone' && !v.paid && Boolean(v.code);
  const cached = (reply: FastifyReply) => reply.header('cache-control', `public, max-age=${P.cacheSeconds}`);

  /** A lesson's link, on its own or inside a course: one address, wherever it is. */
  async function lessonItem(kind: 'lesson' | 'course-lesson', raw: string, reply: FastifyReply) {
    const code = raw.toLowerCase();
    const v = isCode(code) ? (await db.query<Post & { paid: boolean }>(`SELECT v.*, ${PAID} AS paid FROM video_posts v WHERE v.code = $1 AND v.format = 'lessons'`, [code]))[0] : undefined;
    if (!v) return fail(reply, 'notFound', NOTHING);
    if (['deleted', 'removed'].includes(v.status)) return reply.status(410).send(GONE);
    const inCourses = await db.query<Course>("SELECT c.* FROM learn_courses c JOIN learn_course_lessons l ON l.course_id = c.id WHERE l.lesson_id = $1 AND c.status = 'open' AND c.audience = 'everyone' AND c.deleted_at IS NULL ORDER BY c.created_at", [v.id]);
    if (v.status !== 'posted' || v.visibility !== 'everyone' || v.paid) {
      // A paid course's lesson: its link leads to the course for people who don't have it (owner, 2026-12-09).
      const c = v.status === 'posted' ? inCourses.find((x) => x.price_cents) : undefined;
      return reply.send({ ok: true, kind, code, private: true, canonical: c ? itemPath('course', { code: c.code, title: c.title }) : itemPath('lesson', { code }) });
    }
    const x = await extraOf(v);
    return cached(reply).send({
      ok: true, kind, code, private: false, title: v.title, index: isSearchable(v), canonical: itemPath('lesson', { code, title: v.title }),
      lesson: {
        ...(await lessonCard(v)), id: v.id, about: v.description, outcomes: x.outcomes, chapters: x.chapters, stepList: x.steps.map((s) => ({ title: s.title, seconds: Math.round(s.to - s.from) })), postedAt: v.posted_at ? new Date(v.posted_at).toISOString() : null,
        courses: inCourses.map((c) => ({ title: c.title, path: itemPath('course', { code: c.code, title: c.title }) })),
      },
    });
  }

  /** The subject in the address, only if it is one of the register's. */
  const subjectOf = (q: unknown) => (typeof q === 'string' && L.subjects.includes(q) ? q : null);

  return async (app: FastifyInstance) => {
    app.get<{ Params: { code: string } }>('/v1/public/items/lesson/:code', (req, reply) => lessonItem('lesson', req.params.code, reply));
    app.get<{ Params: { code: string } }>('/v1/public/items/course-lesson/:code', (req, reply) => lessonItem('course-lesson', req.params.code, reply));
    app.get<{ Params: { code: string } }>('/v1/public/items/course/:code', async (req, reply) => {
      const code = req.params.code.toLowerCase();
      const c = isCode(code) ? (await db.query<Course & { searchable: boolean }>('SELECT * FROM learn_courses WHERE code = $1', [code]))[0] : undefined;
      if (!c) return fail(reply, 'notFound', NOTHING);
      if (c.deleted_at) return reply.status(410).send(GONE);
      // Not open, or only for people who keep up: the link still opens it in the app for whoever may see it there.
      if (c.status !== 'open' || c.audience !== 'everyone') return reply.send({ ok: true, kind: 'course', code, private: true, canonical: itemPath('course', { code }) });
      const vs = await lessonsIn(c.id);
      const shown = [];
      // Free: every lesson anyone may watch. Paid: the free preview alone, whoever may see the others.
      for (const v of vs) if (open(v)) shown.push({ ...(await lessonCard(v)), preview: Boolean(c.price_cents) });
      return cached(reply).send({ ok: true, kind: 'course', code, private: false, title: c.title, index: c.searchable, canonical: itemPath('course', { code, title: c.title }), course: { ...(await courseCard(c, vs)), id: c.id, about: c.about, outcomes: c.outcomes, lessons: shown } });
    });

    // The public lists: newest first, by subject, only what its teacher put there.
    app.get<{ Querystring: { subject?: string } }>('/v1/public/learn/lessons', async (req, reply) => {
      const rows = await db.query<Post>(`SELECT v.* FROM video_posts v LEFT JOIN learn_lessons l ON l.video_id = v.id WHERE ${SHOWN} AND v.searchable AND v.code IS NOT NULL AND ($1::text IS NULL OR coalesce(l.subject, $2) = $1) ORDER BY v.posted_at DESC, v.id LIMIT ${P.listMax}`, [subjectOf(req.query.subject), L.defaultSubject]);
      return cached(reply).send({ ok: true, lessons: await Promise.all(rows.map(lessonCard)) });
    });
    app.get<{ Querystring: { subject?: string; shop?: string } }>('/v1/public/learn/courses', async (req, reply) => {
      const rows = await db.query<Course>(`SELECT * FROM learn_courses WHERE status = 'open' AND audience = 'everyone' AND searchable AND deleted_at IS NULL AND ($1::text IS NULL OR subject = $1) AND ${ownedBy('teacher_id', 2)} ORDER BY opened_at DESC, id LIMIT ${P.listMax}`, [subjectOf(req.query.subject), shopAsked(req.query.shop)]);
      return cached(reply).send({ ok: true, courses: await Promise.all(rows.map(async (c) => courseCard(c, await lessonsIn(c.id)))) });
    });

    // A lesson's picture, only while anyone may see the lesson.
    app.get<{ Params: { code: string } }>('/v1/public/learn/stills/:code', async (req, reply) => {
      const v = isCode(req.params.code) ? (await db.query<Post>(`SELECT v.* FROM video_posts v WHERE v.code = $1 AND ${SHOWN}`, [req.params.code]))[0] : undefined;
      const key = v?.copies.thumb?.key ?? v?.copies.still?.key;
      const file = key ? await ctx.files.get(key) : null;
      if (!file) return fail(reply, 'notFound', NOTHING);
      return reply.header('content-type', 'image/jpeg').header('cache-control', `public, max-age=${P.cacheSeconds}`).header('x-content-type-options', 'nosniff').header('x-robots-tag', 'noimageindex').send(Buffer.from(file.bytes));
    });
  };
}
/** The video's own choice (video_posts.searchable), which the post's type doesn't name. */
export const isSearchable = (v: Post) => (v as Post & { searchable?: boolean }).searchable === true;
/** Whether people outside YuhShi find it: set by its teacher, off until they choose it. */
export const setSearchable = (db: Db, table: 'video_posts' | 'learn_courses', id: string, on: boolean) => db.query(`UPDATE ${table} SET searchable = $2 WHERE id = $1`, [id, on]);
