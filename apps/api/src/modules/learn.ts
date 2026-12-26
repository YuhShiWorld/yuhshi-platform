import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { languageCodes } from '@yuhshi/registers';
import { canEditWords } from '@yuhshi/registers/edits';
import { addWatched, cleanChapters, courseReady, learn as L, shownAverage, stepProblem, stepsFinished, stepsFor, type Chapter, type Step, type Watched } from '@yuhshi/registers/learn';
import { newCode, shareLink } from '@yuhshi/registers/links';
import { playbackGainDb } from '@yuhshi/loudness';
import { requireUser } from '../auth';
import { priceHere, sellLearning } from '../learn-sales';
import { serveStored } from '../large-files';
import { cancelClasses } from './live-classes';
import { awayFor, notAway } from '../kindly';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { award } from './points';
import { dayIsOn } from './yuhshi-day';
import { isSearchable, setSearchable } from './learn-public';
import { maySee, offPlatform, offPlatformWords, people, postFor, withCodes, type Post } from './posts';
import { blockedEitherWay } from './safety';

/**
 * YuhLearn (registers/learn.v1.json; Video Framework, YuhLessons inside YuhLearn): YuhLessons, YuhSteps, YuhCourses.
 *
 * A YuhLesson is its video: posted, checked, reviewed, captioned, saved and removed exactly like every video
 * (modules/posts.ts), so nothing here can show what those rules hide. This module adds what learning needs: the
 * subject, what you will learn, chapters, the YuhSteps (stretches of the one video), where each person is, questions
 * and answers, star ratings from people who finished, and courses.
 *
 * A paid YuhCourse's lessons are "Only me" videos, so the ordinary video routes refuse them to everyone; only this
 * module opens them, to people who have the course. Learners' progress is theirs alone; the teacher sees totals from 5.
 */
type Lesson = { video_id: string; subject: string; teaches: string | null; level: string; outcomes: string[]; chapters: Chapter[]; steps: Step[]; updated_at: string | Date };
type Progress = { user_id: string; lesson_id: string; at: number; watched: Watched; finished_steps: number[]; finished_at: string | Date | null; updated_at: string | Date };
export type Course = {
  id: string; code: string; teacher_id: string; title: string; about: string | null; subject: string; level: string; language: string | null; outcomes: string[];
  audience: 'everyone' | 'connected'; price_cents: number | null; preview_id: string | null; taster_id: string | null; searchable: boolean; status: 'draft' | 'review' | 'open' | 'refused' | 'closed'; approvals: string[]; reason: string | null;
  opened_at: string | Date | null; created_at: string | Date; updated_at: string | Date; deleted_at: string | Date | null;
};
type Access = 'teacher' | 'free' | 'course' | 'preview' | null;

const C = L.course;
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const tidy = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const long = (s: string, max: number) => [...s].length > max;
const NO_CONTACT = 'This can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.';

/** A YuhLesson's learning record; one is made with the starting YuhSteps the first time its video is opened. */
async function lessonOf(db: Db, v: Post, now: Date): Promise<Lesson> {
  const have = (await db.query<Lesson>('SELECT * FROM learn_lessons WHERE video_id = $1', [v.id]))[0];
  if (have) return have;
  await db.query('INSERT INTO learn_lessons (video_id, subject, steps, updated_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [v.id, L.defaultSubject, JSON.stringify(stepsFor(Number(v.seconds))), now.toISOString()]);
  return (await db.query<Lesson>('SELECT * FROM learn_lessons WHERE video_id = $1', [v.id]))[0]!;
}

export async function courseOf(db: Db, id: string): Promise<Course | null> {
  if (!isId(id, 'course')) return null;
  return (await db.query<Course>('SELECT * FROM learn_courses WHERE id = $1 AND deleted_at IS NULL', [id]))[0] ?? null;
}
export const enrolled = async (db: Db, courseId: string, userId: string) => (await db.query<{ finished_at: string | Date | null; paid: boolean; order_id: string | null }>('SELECT finished_at, paid, order_id FROM learn_enrolments WHERE course_id = $1 AND user_id = $2', [courseId, userId]))[0] ?? null;

/** Who may open a course's page: its teacher; people who have it, always; others while it is open and meant for them. */
export async function maySeeCourse(db: Db, userId: string, c: Course): Promise<boolean> {
  if (c.teacher_id === userId) return true;
  if (await enrolled(db, c.id, userId)) return true;
  // The audience and block rules are the videos' own.
  return c.status === 'open' && maySee(db, userId, { owner_id: c.teacher_id, status: 'posted', visibility: c.audience });
}

/** Why someone may watch a YuhLesson, or null: its teacher, the video's own audience, a course they have, or a free preview. */
export async function lessonAccess(db: Db, userId: string, v: Post, now: Date = new Date()): Promise<Access> {
  if (v.status === 'deleted' || v.status === 'escalated') return null;
  if (v.owner_id === userId) return 'teacher';
  if (v.status !== 'posted' || v.format !== 'lessons') return null;
  if (await maySee(db, userId, v)) return 'free';
  if ((await db.query("SELECT 1 FROM learn_course_lessons l JOIN learn_enrolments e ON e.course_id = l.course_id AND e.user_id = $1 JOIN learn_courses c ON c.id = l.course_id WHERE l.lesson_id = $2 AND c.deleted_at IS NULL LIMIT 1", [userId, v.id])).length) return 'course';
  for (const c of await db.query<Course>("SELECT * FROM learn_courses WHERE preview_id = $1 AND status = 'open' AND deleted_at IS NULL", [v.id])) if (await maySeeCourse(db, userId, c)) return 'preview';
  // The one its teacher chose to open on YuhShi Day (registers/yuhshi-day.v1.json taster).
  for (const c of await db.query<Course>("SELECT * FROM learn_courses WHERE taster_id = $1 AND status = 'open' AND deleted_at IS NULL", [v.id])) if ((await dayIsOn(db, userId, now, 'learn')) && (await maySeeCourse(db, userId, c))) return 'preview';
  return null;
}

/** Gives someone a course: free ones when they join; paid ones only from the payment door, after a confirmed payment. */
export async function giveCourse(db: Db, userId: string, courseId: string, paid: boolean, now: Date, orderId: string | null = null): Promise<void> {
  await db.query('INSERT INTO learn_enrolments (course_id, user_id, paid, at, order_id) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (course_id, user_id) DO UPDATE SET paid = learn_enrolments.paid OR EXCLUDED.paid, order_id = coalesce(EXCLUDED.order_id, learn_enrolments.order_id)', [courseId, userId, paid, now.toISOString(), orderId]);
}
/** The course's price for the checkout (../learn-sales.ts): US dollar cents before price bands. Null when free, not open or not for this person; 'has' when they have it already. */
export async function coursePrice(db: Db, courseId: string, buyerId: string): Promise<{ cents: number; teacherId: string; title: string } | 'has' | null> {
  const c = await courseOf(db, courseId);
  if (!c || c.status !== 'open' || !c.price_cents || !(await maySeeCourse(db, buyerId, c))) return null;
  return (await enrolled(db, c.id, buyerId)) ? 'has' : { cents: c.price_cents, teacherId: c.teacher_id, title: c.title };
}
/** Whether this person came by the teacher's own link lately (registers/learn.v1.json course.paid.ownLink). */
export const byOwnLink = async (db: Db, courseId: string, buyerId: string, now: Date): Promise<boolean> =>
  (await db.query('SELECT 1 FROM learn_link_opens WHERE course_id = $1 AND user_id = $2 AND at > $3', [courseId, buyerId, new Date(now.getTime() - C.paid.ownLink.days * 86_400_000).toISOString()])).length > 0;
/** The teacher's own link: the course's address with their code, made the first time it is asked for. */
async function ownLink(db: Db, c: { id: string }, link: string): Promise<string> {
  await db.query('INSERT INTO learn_course_links (course_id, code) VALUES ($1, $2) ON CONFLICT DO NOTHING', [c.id, newCode((k) => new Uint8Array(randomBytes(k)))]);
  return `${link}?by=${(await db.query<{ code: string }>('SELECT code FROM learn_course_links WHERE course_id = $1', [c.id]))[0]!.code}`;
}

async function ratingOf(db: Db, kind: 'lesson' | 'course', id: string, userId: string) {
  const rows = await db.query<{ user_id: string; stars: number; words: string | null }>('SELECT user_id, stars, words FROM learn_ratings WHERE kind = $1 AND target_id = $2', [kind, id]);
  const mine = rows.find((r) => r.user_id === userId);
  return { average: shownAverage(rows.map((r) => r.stars)), yours: mine ? { stars: mine.stars, words: mine.words } : null };
}

const posted = (v: Post) => v.status === 'posted';
type Card = Awaited<ReturnType<typeof cardsOf>>[number];

/** Cards for a list of lessons: the video's words, who teaches, how far the reader is. Never a count. */
async function cardsOf(ctx: AppContext, userId: string, rows: Post[]) {
  const now = ctx.now();
  const ids = rows.map((v) => v.id);
  const who = await people(ctx.db, [...new Set(rows.map((v) => v.owner_id))], now);
  const mine = new Map((await ctx.db.query<Progress>('SELECT * FROM learn_progress WHERE user_id = $1 AND lesson_id = ANY($2)', [userId, ids])).map((p) => [p.lesson_id, p]));
  const out = [];
  for (const v of await withCodes(ctx.db, rows)) {
    const l = await lessonOf(ctx.db, v, now);
    const t = who.get(v.owner_id);
    const p = mine.get(v.id);
    out.push({
      id: v.id,
      title: v.title,
      language: v.language,
      seconds: Number(v.seconds),
      steps: l.steps.length,
      subject: l.subject,
      teaches: l.teaches,
      level: l.level,
      aspect: v.width / v.height,
      still: Boolean(v.copies.thumb ?? v.copies.still),
      tint: v.copies.still?.tint ?? null,
      captions: (v.captions?.tracks ?? []).map((c) => c.lang),
      signed: v.signed === true,
      teacher: t ? { userId: t.userId, username: t.username, displayName: t.displayName, country: t.country } : null,
      rating: (await ratingOf(ctx.db, 'lesson', v.id, userId)).average,
      youTeach: v.owner_id === userId,
      status: v.owner_id === userId && !posted(v) ? (v.status === 'removed' ? 'removed' : 'checking') : null,
      progress: p ? { at: p.at, finishedSteps: p.finished_steps, finished: Boolean(p.finished_at) } : null,
    });
  }
  return out;
}

/** The outcomes a teacher wrote, or the problem. */
function outcomesFrom(raw: unknown): string[] | { problem: string } {
  if (!Array.isArray(raw)) return { problem: 'Write what people will learn as a short list.' };
  const list = raw.map(tidy).filter(Boolean);
  if (list.length > L.outcomes.max) return { problem: `Write at most ${L.outcomes.max} things people will learn.` };
  if (list.some((o) => long(o, L.outcomes.maxChars))) return { problem: `Keep each one under ${L.outcomes.maxChars} characters.` };
  if (offPlatform(list.join('\n'))) return { problem: NO_CONTACT };
  return list;
}
const STEP_WORDS = {
  one: 'A video under 10 minutes is one YuhLesson; a longer one has at least 2 YuhSteps.',
  order: 'Each YuhStep starts where the one before it ends.',
  short: 'Each YuhStep is at least 5 minutes long.',
  ends: 'The YuhSteps cover the whole video, from its start to its end.',
} as const;

export function learnModule(ctx: AppContext) {
  sellLearning();
  return async (app: FastifyInstance) => {
    const db = ctx.db;
    const user = (req: FastifyRequest, reply: FastifyReply) => requireUser(db, ctx.now(), req, reply);
    const checked = async (userId: string, reply: FastifyReply, doing: string): Promise<boolean> => {
      if ((await db.query<{ age_checked_at: unknown }>('SELECT age_checked_at FROM users WHERE id = $1', [userId]))[0]?.age_checked_at) return true;
      fail(reply, 'ageCheckNeeded', `Check your age before ${doing}. It takes a minute.`);
      return false;
    };
    const gone = (reply: FastifyReply, what = 'YuhLesson') => (fail(reply, 'notFound', `This ${what} isn’t available.`), null);
    /** A lesson this person may watch, or an answered refusal. */
    async function open(id: string, userId: string, reply: FastifyReply): Promise<{ v: Post; access: Exclude<Access, null>; l: Lesson } | null> {
      const v = await postFor(db, id);
      const access = v && v.format === 'lessons' ? await lessonAccess(db, userId, v, ctx.now()) : null;
      if (!v || !access) return gone(reply);
      return { v, access, l: await lessonOf(db, v, ctx.now()) };
    }
    async function teaching(id: string, userId: string, reply: FastifyReply): Promise<Course | null> {
      const c = await courseOf(db, id);
      return c && c.teacher_id === userId ? c : gone(reply, 'YuhCourse');
    }

    // ── YuhLessons ─────────────────────────────────────────────────────────────────────────────────────────────
    // Everyone's (newest first, by subject, level, language or teacher), the ones you have started, or your own.
    app.get<{ Querystring: { view?: string; subject?: string; level?: string; language?: string; by?: string } }>('/v1/learn/lessons', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const q = req.query;
      const subject = L.subjects.includes(q.subject ?? '') ? q.subject! : null;
      const level = L.levels.includes(q.level ?? '') && q.level !== 'any' ? q.level! : null;
      const language = q.language && (languageCodes as readonly string[]).includes(q.language) ? q.language : null;
      const by = q.by && isId(q.by, 'user') ? q.by : null;
      let rows: Post[];
      if (q.view === 'teaching') rows = await db.query<Post>("SELECT * FROM video_posts WHERE owner_id = $1 AND format = 'lessons' AND status NOT IN ('deleted', 'escalated') ORDER BY created_at DESC LIMIT 200", [userId]);
      else if (q.view === 'started') rows = await db.query<Post>("SELECT v.* FROM video_posts v JOIN learn_progress p ON p.lesson_id = v.id AND p.user_id = $1 WHERE v.status = 'posted' ORDER BY (p.finished_at IS NOT NULL), p.updated_at DESC LIMIT 200", [userId]);
      else
        rows = await db.query<Post>(
          `SELECT v.* FROM video_posts v LEFT JOIN learn_lessons l ON l.video_id = v.id
            WHERE v.format = 'lessons' AND v.status = 'posted' AND v.visibility <> 'only-me' AND v.owner_id <> $1
              AND ($2::text IS NULL OR coalesce(l.subject, $6) = $2) AND ($3::text IS NULL OR coalesce(l.level, 'any') IN ($3, 'any'))
              AND ($4::text IS NULL OR v.language = $4) AND ($5::text IS NULL OR v.owner_id = $5)
              AND NOT EXISTS (SELECT 1 FROM video_hidden h WHERE h.user_id = $1 AND h.target IN (v.id, v.owner_id))
              AND ($5::text IS NOT NULL OR ${notAway('$1', 'v.owner_id')})
            ORDER BY v.posted_at DESC LIMIT ${L.listMax * 3}`,
          [userId, subject, level, language, by, L.defaultSubject],
        );
      const seen: Post[] = [];
      for (const v of rows) {
        if (q.view === 'teaching' || (await lessonAccess(db, userId, v, ctx.now()))) seen.push(v);
        if (seen.length >= L.listMax) break;
      }
      return reply.send({ ok: true, lessons: await cardsOf(ctx, userId, seen) });
    });

    // One card, for LessonCard anywhere in YuhShi: only the lesson's ID is needed.
    app.get<{ Params: { id: string } }>('/v1/learn/lessons/:id/card', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const o = await open(req.params.id, userId, reply);
      if (!o) return reply;
      return reply.send({ ok: true, lesson: (await cardsOf(ctx, userId, [o.v]))[0] });
    });

    app.get<{ Params: { id: string } }>('/v1/learn/lessons/:id', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const o = await open(req.params.id, userId, reply);
      if (!o) return reply;
      return reply.send({ ok: true, lesson: await lessonView(o.v, o.l, o.access, userId) });
    });

    async function lessonView(v: Post, l: Lesson, access: Access, userId: string) {
      const card = (await cardsOf(ctx, userId, [v]))[0]!;
      const own = v.owner_id === userId;
      const finishedBy = own ? Number((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM learn_progress WHERE lesson_id = $1 AND finished_at IS NOT NULL', [v.id]))[0]?.n ?? 0) : 0;
      // The courses it is in that this person may open: shown as "Part of …", with the lessons before and after it.
      const parts = [];
      for (const c of await db.query<Course>("SELECT c.* FROM learn_courses c JOIN learn_course_lessons cl ON cl.course_id = c.id WHERE cl.lesson_id = $1 AND c.deleted_at IS NULL ORDER BY c.created_at", [v.id])) {
        if (!(await maySeeCourse(db, userId, c))) continue;
        const order = (await db.query<{ lesson_id: string }>('SELECT lesson_id FROM learn_course_lessons WHERE course_id = $1 ORDER BY position', [c.id])).map((x) => x.lesson_id);
        let next: string | null = null;
        for (const id of order.slice(order.indexOf(v.id) + 1)) {
          const n = await postFor(db, id);
          if (n && (await lessonAccess(db, userId, n, ctx.now()))) { next = id; break; }
        }
        parts.push({ id: c.id, title: c.title, next });
      }
      return {
        ...card,
        about: v.description,
        outcomes: l.outcomes,
        chapters: l.chapters,
        stepList: l.steps,
        access,
        copies: { main: { bytes: Number(v.copies.main.bytes), height: Math.min(v.copies.main.width, v.copies.main.height) }, small: v.copies.small ? { bytes: Number(v.copies.small.bytes), height: Math.min(v.copies.small.width, v.copies.small.height) } : null },
        captionTracks: v.captions,
        loudness: { integrated: v.loudness?.integrated ?? null, gainDb: playbackGainDb(v.loudness?.integrated ?? null), shortTerm: v.music ? null : (v.loudness?.shortTerm ?? null), stepSeconds: v.loudness?.stepSeconds ?? 0.5, music: v.music },
        visibility: own ? v.visibility : null,
        searchable: own ? isSearchable(v) : null,
        // A paid lesson's link opens its course page for people who don't have it (addresses register).
        link: shareLink('lesson', { code: v.code!, title: v.title }),
        keepingUp: own ? false : (await db.query('SELECT 1 FROM keep_up WHERE user_id = $1 AND creator_id = $2', [userId, v.owner_id])).length > 0,
        listed: (await db.query('SELECT 1 FROM saved_list_items i JOIN saved_lists s ON s.id = i.list_id WHERE s.owner_id = $1 AND s.deleted_at IS NULL AND i.video_id = $2 LIMIT 1', [userId, v.id])).length > 0,
        ratings: await ratingOf(db, 'lesson', v.id, userId),
        courses: parts,
        finishedBy: own && finishedBy >= L.teacherTotalsFrom ? finishedBy : null,
      };
    }

    // The video itself: the same copies as every video, opened here so a paid course's lessons play for its learners.
    app.get<{ Params: { id: string }; Querystring: { copy?: string } }>('/v1/learn/lessons/:id/file', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const o = await open(req.params.id, userId, reply);
      if (!o) return reply;
      const c = req.query.copy === 'small' && o.v.copies.small ? o.v.copies.small : o.v.copies.main;
      if (o.v.status === 'removed') return fail(reply, 'notFound', 'There is nothing here.');
      return (await serveStored(req, reply, ctx.files, c.key, c.type)) ?? fail(reply, 'notFound', 'There is nothing here.');
    });
    // Its picture. A locked lesson in a course people can see shows its still too (it is on the course page), nothing more.
    app.get<{ Params: { id: string } }>('/v1/learn/lessons/:id/still', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const v = await postFor(db, req.params.id);
      if (!v || v.format !== 'lessons' || v.status === 'removed' || !((await lessonAccess(db, userId, v, ctx.now())) || (posted(v) && (await inSeenCourse(v.id, userId))))) return fail(reply, 'notFound', 'There is nothing here.');
      const file = v.copies.thumb ? await ctx.files.get(v.copies.thumb.key) : v.copies.still ? await ctx.files.get(v.copies.still.key) : null;
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, max-age=3600').header('x-content-type-options', 'nosniff').header('x-robots-tag', 'noindex, noimageindex').send(Buffer.from(file.bytes));
    });
    async function inSeenCourse(lessonId: string, userId: string): Promise<boolean> {
      for (const c of await db.query<Course>("SELECT c.* FROM learn_courses c JOIN learn_course_lessons l ON l.course_id = c.id WHERE l.lesson_id = $1 AND c.deleted_at IS NULL", [lessonId])) if (await maySeeCourse(db, userId, c)) return true;
      return false;
    }

    // What the teacher adds: subject, level, what you will learn, chapters and the YuhSteps' titles and cuts.
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/learn/lessons/:id', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const v = await postFor(db, req.params.id);
      if (!v || v.owner_id !== userId || v.format !== 'lessons' || v.status === 'deleted') return fail(reply, 'notFound', 'This YuhLesson isn’t available.');
      const b = req.body ?? {};
      const l = await lessonOf(db, v, ctx.now());
      const next = { subject: l.subject, teaches: l.teaches, level: l.level, outcomes: l.outcomes, chapters: l.chapters, steps: l.steps };
      if (b.subject !== undefined) {
        if (!L.subjects.includes(String(b.subject))) return fail(reply, 'invalid', 'Choose a subject from the list.', { field: 'subject' });
        next.subject = String(b.subject);
      }
      // The language a lesson teaches, so hours of one language can be counted (registers/certificates.v1.json).
      if (b.teaches !== undefined) {
        if (b.teaches !== null && !languageCodes.includes(String(b.teaches))) return fail(reply, 'invalid', 'Choose a language from the list.', { field: 'teaches' });
        next.teaches = b.teaches === null ? null : String(b.teaches);
      }
      if (next.subject !== 'languages') next.teaches = null;
      if (b.level !== undefined) {
        if (!L.levels.includes(String(b.level))) return fail(reply, 'invalid', 'Choose who this is for.', { field: 'level' });
        next.level = String(b.level);
      }
      if (b.outcomes !== undefined) {
        const o = outcomesFrom(b.outcomes);
        if (!Array.isArray(o)) return fail(reply, 'invalid', o.problem, { field: 'outcomes' });
        next.outcomes = o;
      }
      if (b.chapters !== undefined) {
        const c = cleanChapters(b.chapters, Number(v.seconds));
        if (!c) return fail(reply, 'invalid', `Give each chapter a title and a time inside the video, at least ${L.chapters.minSeconds} seconds apart, up to ${L.chapters.max}.`, { field: 'chapters' });
        if (offPlatform(c.map((x) => x.title).join('\n'))) return fail(reply, 'invalid', NO_CONTACT, { field: 'chapters' });
        next.chapters = c;
      }
      if (b.steps !== undefined) {
        const raw = Array.isArray(b.steps) ? (b.steps as Array<{ title?: unknown; from?: unknown; to?: unknown }>) : [];
        const steps: Step[] = raw.map((s) => ({ title: tidy(s?.title) || null, from: Number(s?.from), to: Number(s?.to) }));
        if (steps.some((s) => !Number.isFinite(s.from) || !Number.isFinite(s.to))) return fail(reply, 'invalid', STEP_WORDS.ends, { field: 'steps' });
        const bad = stepProblem(steps, Number(v.seconds));
        if (bad) return fail(reply, 'invalid', STEP_WORDS[bad], { field: 'steps' });
        if (steps.some((s) => s.title && long(s.title, L.stepTitleMaxChars))) return fail(reply, 'invalid', `Keep each title under ${L.stepTitleMaxChars} characters.`, { field: 'steps' });
        if (offPlatform(steps.map((s) => s.title ?? '').join('\n'))) return fail(reply, 'invalid', NO_CONTACT, { field: 'steps' });
        next.steps = steps;
      }
      await db.query('UPDATE learn_lessons SET subject = $2, level = $3, outcomes = $4, chapters = $5, steps = $6, updated_at = $7, teaches = $8 WHERE video_id = $1', [v.id, next.subject, next.level, JSON.stringify(next.outcomes), JSON.stringify(next.chapters), JSON.stringify(next.steps), ctx.now().toISOString(), next.teaches]);
      if (typeof b.searchable === 'boolean') {
        await setSearchable(db, 'video_posts', v.id, b.searchable);
        Object.assign(v, { searchable: b.searchable });
      }
      return reply.send({ ok: true, lesson: await lessonView(v, await lessonOf(db, v, ctx.now()), 'teacher', userId) });
    });

    // Where someone is: the stretches really watched, joined on the server, so skipping to the end finishes nothing.
    app.post<{ Params: { id: string }; Body: { at?: unknown; watched?: unknown } }>('/v1/learn/lessons/:id/progress', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const o = await open(req.params.id, userId, reply);
      if (!o) return reply;
      const length = Number(o.v.seconds);
      const at = Number(req.body?.at);
      const spans = Array.isArray(req.body?.watched) ? (req.body!.watched as unknown[]).slice(0, 500) : [];
      if (!Number.isFinite(at) || at < 0) return fail(reply, 'invalid', 'Send where you are in the video.', { field: 'at' });
      const t = ctx.now().toISOString();
      const r = await db.transaction(async (tx) => {
        await tx.query('INSERT INTO learn_progress (user_id, lesson_id, updated_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, o.v.id, t]);
        const was = (await tx.query<Progress>('SELECT * FROM learn_progress WHERE user_id = $1 AND lesson_id = $2 FOR UPDATE', [userId, o.v.id]))[0]!;
        let watched = was.watched;
        for (const s of spans) {
          const [a, b] = Array.isArray(s) ? s.map(Number) : [NaN, NaN];
          if (Number.isFinite(a) && Number.isFinite(b)) watched = addWatched(watched, Math.max(0, a!), Math.min(length, b!));
        }
        // A YuhStep finished stays finished, even if the teacher moves the cuts later.
        const steps = [...new Set([...was.finished_steps.filter((k) => k < o.l.steps.length), ...stepsFinished(watched, o.l.steps)])].sort((a, b) => a - b);
        const done = Boolean(was.finished_at) || steps.length === o.l.steps.length;
        await tx.query('UPDATE learn_progress SET at = $3, watched = $4, finished_steps = $5, finished_at = coalesce(finished_at, $6), updated_at = $7 WHERE user_id = $1 AND lesson_id = $2', [userId, o.v.id, Math.min(at, length), JSON.stringify(watched), steps, done ? t : null, t]);
        return { steps, done, now: done && !was.finished_at };
      });
      const courses: string[] = [];
      if (r.now && o.access !== 'teacher') {
        await award(db, userId, 'lesson-complete', o.v.id, ctx.now());
        // A course is finished with its last lesson.
        for (const e of await db.query<{ course_id: string }>('SELECT e.course_id FROM learn_enrolments e JOIN learn_course_lessons l ON l.course_id = e.course_id WHERE e.user_id = $1 AND l.lesson_id = $2 AND e.finished_at IS NULL', [userId, o.v.id])) {
          const left = await db.query("SELECT 1 FROM learn_course_lessons l JOIN video_posts v ON v.id = l.lesson_id AND v.status = 'posted' WHERE l.course_id = $1 AND NOT EXISTS (SELECT 1 FROM learn_progress p WHERE p.user_id = $2 AND p.lesson_id = l.lesson_id AND p.finished_at IS NOT NULL) LIMIT 1", [e.course_id, userId]);
          if (left.length) continue;
          await db.query('UPDATE learn_enrolments SET finished_at = $3 WHERE course_id = $1 AND user_id = $2', [e.course_id, userId, t]);
          await award(db, userId, 'course-finish', e.course_id, ctx.now());
          courses.push(e.course_id);
        }
      }
      return reply.send({ ok: true, finishedSteps: r.steps, finished: r.done, finishedNow: r.now, coursesFinished: courses });
    });

    // ── Star ratings: public, only from people who finished, the average once 5 have rated ─────────────────────
    async function rated(kind: unknown, id: unknown, userId: string, reply: FastifyReply): Promise<{ kind: 'lesson' | 'course'; id: string; owner: string; finished: boolean } | null> {
      if (kind === 'lesson') {
        const o = await open(String(id), userId, reply);
        if (!o) return null;
        return { kind, id: o.v.id, owner: o.v.owner_id, finished: (await db.query('SELECT 1 FROM learn_progress WHERE user_id = $1 AND lesson_id = $2 AND finished_at IS NOT NULL', [userId, o.v.id])).length > 0 };
      }
      const c = kind === 'course' ? await courseOf(db, String(id)) : null;
      if (!c || !(await maySeeCourse(db, userId, c))) return gone(reply, 'YuhCourse');
      return { kind: 'course', id: c.id, owner: c.teacher_id, finished: Boolean((await enrolled(db, c.id, userId))?.finished_at) };
    }
    app.get<{ Querystring: { kind?: string; id?: string } }>('/v1/learn/ratings', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const r = await rated(req.query.kind, req.query.id, userId, reply);
      if (!r) return reply;
      const rows = await db.query<{ user_id: string; stars: number; words: string; at: string | Date; edited_at: string | Date | null }>(
        'SELECT user_id, stars, words, at, edited_at FROM learn_ratings r WHERE kind = $1 AND target_id = $2 AND words IS NOT NULL AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $3 AND b.blocked_id = r.user_id) OR (b.blocker_id = r.user_id AND b.blocked_id = $3)) ORDER BY coalesce(edited_at, at) DESC LIMIT 100',
        [r.kind, r.id, userId],
      );
      const who = await people(db, rows.map((x) => x.user_id), ctx.now());
      return reply.send({
        ok: true,
        canRate: r.finished && r.owner !== userId,
        ...(await ratingOf(db, r.kind, r.id, userId)),
        reviews: rows.map((x) => ({ userId: x.user_id, name: who.get(x.user_id)?.displayName ?? null, username: who.get(x.user_id)?.username ?? null, stars: x.stars, words: x.words, at: iso(x.at), editedAt: iso(x.edited_at), isYou: x.user_id === userId })),
      });
    });
    app.put<{ Body: { kind?: unknown; id?: unknown; stars?: unknown; words?: unknown } }>('/v1/learn/ratings', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      if (!(await checked(userId, reply, 'rating'))) return reply;
      const r = await rated(req.body?.kind, req.body?.id, userId, reply);
      if (!r) return reply;
      if (r.owner === userId) return fail(reply, 'forbidden', 'You can’t rate your own.');
      if (!r.finished) return fail(reply, 'forbidden', 'Finish it first, then rate it.');
      const stars = Number(req.body?.stars);
      if (!Number.isInteger(stars) || stars < L.ratings.min || stars > L.ratings.max) return fail(reply, 'invalid', 'Choose 1 to 5 stars.', { field: 'stars' });
      const words = typeof req.body?.words === 'string' ? req.body.words.trim() : '';
      if (long(words, L.ratings.wordsMaxChars)) return fail(reply, 'invalid', `Keep it under ${L.ratings.wordsMaxChars} characters.`, { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', NO_CONTACT, { field: 'words' });
      const t = ctx.now().toISOString();
      await db.query('INSERT INTO learn_ratings (kind, target_id, user_id, stars, words, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (kind, target_id, user_id) DO UPDATE SET stars = $4, words = $5, edited_at = $6', [r.kind, r.id, userId, stars, words || null, t]);
      return reply.send({ ok: true, ...(await ratingOf(db, r.kind, r.id, userId)) });
    });
    app.delete<{ Querystring: { kind?: string; id?: string } }>('/v1/learn/ratings', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      await db.query('DELETE FROM learn_ratings WHERE kind = $1 AND target_id = $2 AND user_id = $3', [String(req.query.kind ?? ''), String(req.query.id ?? ''), userId]);
      return reply.send({ ok: true });
    });

    // ── Questions and answers ──────────────────────────────────────────────────────────────────────────────────
    type Q = { id: string; lesson_id: string; step: number; user_id: string; words: string; at: string | Date; edited_at: string | Date | null; edits: number; answer: string | null; answered_at: string | Date | null; removed_at: string | Date | null };
    async function questions(v: Post, userId: string) {
      const rows = await db.query<Q>(
        `SELECT * FROM learn_questions q WHERE lesson_id = $1 AND removed_at IS NULL AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = q.user_id) OR (b.blocker_id = q.user_id AND b.blocked_id = $2)) ORDER BY at DESC, id DESC LIMIT ${L.questions.page}`,
        [v.id, userId],
      );
      const who = await people(db, [...new Set([...rows.map((q) => q.user_id), v.owner_id])], ctx.now());
      const t = ctx.now();
      const name = (id: string) => ({ userId: id, name: who.get(id)?.displayName ?? null, username: who.get(id)?.username ?? null });
      return rows.map((q) => ({
        id: q.id,
        step: q.step,
        words: q.words,
        at: iso(q.at),
        edited: Boolean(q.edited_at),
        by: name(q.user_id),
        isYou: q.user_id === userId,
        canEdit: q.user_id === userId && !q.answer && canEditWords({ sentAt: q.at, editedAt: t, edits: q.edits }).ok,
        answer: q.answer ? { words: q.answer, at: iso(q.answered_at), by: name(v.owner_id) } : null,
      }));
    }
    const asked = async (id: string) => (isId(id, 'lessonQuestion') ? ((await db.query<Q>('SELECT * FROM learn_questions WHERE id = $1 AND removed_at IS NULL', [id]))[0] ?? null) : null);
    // Where people write to people a web address is allowed (rule "link-previews"); contact and payment details never.
    const written = (raw: unknown, max: number, reply: FastifyReply): string | null => {
      const words = typeof raw === 'string' ? raw.trim() : '';
      if (!words) return (fail(reply, 'invalid', 'Write something first.', { field: 'words' }), null);
      if (long(words, max)) return (fail(reply, 'invalid', `Keep it under ${max} characters.`, { field: 'words' }), null);
      if (offPlatformWords(words)) return (fail(reply, 'invalid', NO_CONTACT, { field: 'words' }), null);
      return words;
    };
    app.get<{ Params: { id: string } }>('/v1/learn/lessons/:id/questions', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const o = await open(req.params.id, userId, reply);
      if (!o) return reply;
      return reply.send({ ok: true, questions: await questions(o.v, userId) });
    });
    app.post<{ Params: { id: string }; Body: { words?: unknown; step?: unknown } }>('/v1/learn/lessons/:id/questions', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      if (!(await checked(userId, reply, 'asking'))) return reply;
      const o = await open(req.params.id, userId, reply);
      if (!o) return reply;
      if (o.access === 'teacher') return fail(reply, 'forbidden', 'Learners ask here; you answer.');
      const words = written(req.body?.words, L.questions.maxChars, reply);
      if (!words) return reply;
      const step = Number.isInteger(req.body?.step) ? Math.max(0, Math.min(o.l.steps.length - 1, Number(req.body!.step))) : 0;
      await db.query('INSERT INTO learn_questions (id, lesson_id, step, user_id, words, at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('lessonQuestion'), o.v.id, step, userId, words, ctx.now().toISOString()]);
      return reply.send({ ok: true, questions: await questions(o.v, userId) });
    });
    app.put<{ Params: { id: string }; Body: { words?: unknown } }>('/v1/learn/questions/:id', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const q = await asked(req.params.id);
      if (!q || q.user_id !== userId) return fail(reply, 'notFound', 'This question isn’t available.');
      if (q.answer) return fail(reply, 'conflict', 'It has been answered, so it stays as it was asked.');
      const may = canEditWords({ sentAt: q.at, editedAt: ctx.now(), edits: q.edits });
      if (!may.ok) return fail(reply, 'conflict', 'The time for changing this has passed. You can delete it and ask again.');
      const words = written(req.body?.words, L.questions.maxChars, reply);
      if (!words) return reply;
      await db.query('UPDATE learn_questions SET words = $2, edited_at = $3, edits = edits + 1 WHERE id = $1', [q.id, words, ctx.now().toISOString()]);
      return reply.send({ ok: true, questions: await questions((await postFor(db, q.lesson_id))!, userId) });
    });
    app.post<{ Params: { id: string }; Body: { words?: unknown } }>('/v1/learn/questions/:id/answer', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const q = await asked(req.params.id);
      const v = q ? await postFor(db, q.lesson_id) : null;
      if (!q || !v || v.owner_id !== userId || (await blockedEitherWay(db, userId, q.user_id))) return fail(reply, 'notFound', 'This question isn’t available.');
      const words = written(req.body?.words, L.questions.answerMaxChars, reply);
      if (!words) return reply;
      await db.query('UPDATE learn_questions SET answer = $2, answered_at = $3 WHERE id = $1', [q.id, words, ctx.now().toISOString()]);
      return reply.send({ ok: true, questions: await questions(v, userId) });
    });
    // Taken away by the person who asked, or by the teacher under their own lesson.
    app.delete<{ Params: { id: string } }>('/v1/learn/questions/:id', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const q = await asked(req.params.id);
      const v = q ? await postFor(db, q.lesson_id) : null;
      if (!q || !v || (q.user_id !== userId && v.owner_id !== userId)) return fail(reply, 'notFound', 'This question isn’t available.');
      await db.query('UPDATE learn_questions SET removed_at = $2 WHERE id = $1', [q.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, questions: await questions(v, userId) });
    });

    // ── YuhCourses ─────────────────────────────────────────────────────────────────────────────────────────────
    const lessonsIn = (id: string) => db.query<Post>("SELECT v.* FROM learn_course_lessons l JOIN video_posts v ON v.id = l.lesson_id WHERE l.course_id = $1 AND v.status NOT IN ('deleted', 'escalated') ORDER BY l.position", [id]);

    async function courseView(c: Course, userId: string, whole: boolean) {
      const own = c.teacher_id === userId;
      const all = (await lessonsIn(c.id)).filter((v) => own || posted(v));
      const has = own ? null : await enrolled(db, c.id, userId);
      const t = (await people(db, [c.teacher_id], ctx.now())).get(c.teacher_id);
      const cards = await cardsOf(ctx, userId, all);
      const lessons: Array<Card & { open: boolean; preview: boolean }> = [];
      for (const [k, v] of all.entries()) lessons.push({ ...cards[k]!, open: Boolean(await lessonAccess(db, userId, v, ctx.now())), preview: c.preview_id === v.id });
      const learners = own ? Number((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM learn_enrolments WHERE course_id = $1', [c.id]))[0]?.n ?? 0) : 0;
      const finished = lessons.filter((x) => x.progress?.finished).length;
      return {
        id: c.id,
        title: c.title,
        about: c.about,
        subject: c.subject,
        level: c.level,
        language: c.language,
        outcomes: c.outcomes,
        audience: c.audience,
        // The teacher's own price; everyone else sees what they would pay where they live.
        priceCents: own || !c.price_cents ? c.price_cents : await priceHere(db, userId, c.price_cents),
        link: own && c.price_cents ? await ownLink(db, c, shareLink('course', { code: c.code, title: c.title })) : shareLink('course', { code: c.code, title: c.title }),
        teacher: t ? { userId: t.userId, username: t.username, displayName: t.displayName, country: t.country } : null,
        youTeach: own,
        status: own ? c.status : c.status === 'open' ? 'open' : 'closed',
        reason: own ? c.reason : null,
        searchable: own ? c.searchable : null,
        previewId: c.preview_id,
        tasterId: own ? c.taster_id : null,
        lessonCount: lessons.length,
        seconds: lessons.reduce((n, x) => n + x.seconds, 0),
        // The first lesson's picture stands for the course.
        still: lessons.find((x) => x.still)?.id ?? null,
        joined: Boolean(has),
        bought: Boolean(has?.paid),
        orderId: has?.order_id ?? null,
        finished: Boolean(has?.finished_at),
        share: lessons.length ? finished / lessons.length : 0,
        rating: (await ratingOf(db, 'course', c.id, userId)).average,
        learners: own && learners >= L.teacherTotalsFrom ? learners : null,
        ...(whole ? { lessons, ratings: await ratingOf(db, 'course', c.id, userId), next: lessons.find((x) => x.open && !x.progress?.finished)?.id ?? null } : {}),
      };
    }

    app.get<{ Querystring: { view?: string; subject?: string; level?: string; language?: string; by?: string } }>('/v1/learn/courses', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const q = req.query;
      const subject = L.subjects.includes(q.subject ?? '') ? q.subject! : null;
      const level = L.levels.includes(q.level ?? '') && q.level !== 'any' ? q.level! : null;
      const language = q.language && (languageCodes as readonly string[]).includes(q.language) ? q.language : null;
      const by = q.by && isId(q.by, 'user') ? q.by : null;
      const rows =
        q.view === 'teaching'
          ? await db.query<Course>('SELECT * FROM learn_courses WHERE teacher_id = $1 AND deleted_at IS NULL ORDER BY updated_at DESC', [userId])
          : q.view === 'started'
            ? await db.query<Course>('SELECT c.* FROM learn_courses c JOIN learn_enrolments e ON e.course_id = c.id AND e.user_id = $1 WHERE c.deleted_at IS NULL ORDER BY (e.finished_at IS NOT NULL), e.at DESC LIMIT 200', [userId])
            : await db.query<Course>(`SELECT * FROM learn_courses WHERE status = 'open' AND deleted_at IS NULL AND ($5::text IS NOT NULL OR teacher_id <> $1) AND ($2::text IS NULL OR subject = $2) AND ($3::text IS NULL OR level IN ($3, 'any')) AND ($4::text IS NULL OR language = $4) AND ($5::text IS NULL OR teacher_id = $5) ORDER BY opened_at DESC LIMIT ${L.listMax * 3}`, [userId, subject, level, language, by]);
      const out = [];
      const away = !q.view && !by ? await awayFor(db, userId) : new Set<string>();
      for (const c of rows) {
        if (away.has(c.teacher_id) || !(await maySeeCourse(db, userId, c))) continue;
        out.push(await courseView(c, userId, false));
        if (out.length >= L.listMax) break;
      }
      return reply.send({ ok: true, courses: out });
    });
    app.get<{ Params: { id: string } }>('/v1/learn/courses/:id', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const c = await courseOf(db, req.params.id);
      if (!c || !(await maySeeCourse(db, userId, c))) return fail(reply, 'notFound', 'This YuhCourse isn’t available.');
      return reply.send({ ok: true, course: await courseView(c, userId, true) });
    });

    /** Checks what a teacher typed; the clean values, or an answered problem. */
    async function courseFields(b: Record<string, unknown>, userId: string, was: Course | null, reply: FastifyReply) {
      const no = (field: string, message: string) => (fail(reply, 'invalid', message, { field }), null);
      const out = { title: was?.title ?? '', about: was?.about ?? null, subject: was?.subject ?? '', level: was?.level ?? 'any', language: was?.language ?? null, outcomes: was?.outcomes ?? [], audience: was?.audience ?? 'everyone', price_cents: was?.price_cents ?? null, preview_id: was?.preview_id ?? null, taster_id: was?.taster_id ?? null, searchable: was?.searchable ?? false, lessons: null as string[] | null };
      if (!was || b.title !== undefined) {
        out.title = tidy(b.title);
        if (out.title.length < 3 || long(out.title, C.titleMaxChars)) return no('title', `Give the YuhCourse a title of 3 to ${C.titleMaxChars} characters.`);
      }
      if (b.about !== undefined) {
        out.about = typeof b.about === 'string' ? b.about.trim() || null : null;
        if (out.about && long(out.about, C.aboutMaxChars)) return no('about', `Keep the description under ${C.aboutMaxChars} characters.`);
      }
      if (offPlatform(`${out.title}\n${out.about ?? ''}`)) return no(offPlatform(out.title) ? 'title' : 'about', NO_CONTACT);
      if (!was || b.subject !== undefined) {
        if (!L.subjects.includes(String(b.subject))) return no('subject', 'Choose a subject from the list.');
        out.subject = String(b.subject);
      }
      if (b.level !== undefined) {
        if (!L.levels.includes(String(b.level))) return no('level', 'Choose who this is for.');
        out.level = String(b.level);
      }
      if (b.language !== undefined) {
        if (b.language !== null && !(languageCodes as readonly unknown[]).includes(b.language)) return no('language', 'Choose a language from the list.');
        out.language = b.language as string | null;
      }
      if (b.outcomes !== undefined) {
        const o = outcomesFrom(b.outcomes);
        if (!Array.isArray(o)) return no('outcomes', o.problem);
        out.outcomes = o;
      }
      if (b.audience !== undefined) {
        if (!C.audiences.includes(String(b.audience))) return no('audience', 'Choose who can see the YuhCourse.');
        out.audience = b.audience as 'everyone' | 'connected';
      }
      if (b.priceCents !== undefined) {
        const p = b.priceCents === null ? null : Number(b.priceCents);
        if (p !== null && (!Number.isInteger(p) || p < C.paid.minCents || p > C.paid.maxCents)) return no('priceCents', `Set a price from US$${C.paid.minCents / 100} to US$${C.paid.maxCents / 100}, or make it free.`);
        out.price_cents = p;
      }
      if (b.lessons !== undefined) {
        const ids = Array.isArray(b.lessons) ? [...new Set(b.lessons.map(String))] : [];
        if (ids.length > C.lessonsMax) return no('lessons', `A YuhCourse holds up to ${C.lessonsMax} YuhLessons.`);
        const mine = new Set((await db.query<{ id: string }>("SELECT id FROM video_posts WHERE id = ANY($1) AND owner_id = $2 AND format = 'lessons' AND status NOT IN ('deleted', 'escalated', 'removed')", [ids, userId])).map((r) => r.id));
        if (ids.some((id) => !mine.has(id))) return no('lessons', 'Choose your own YuhLessons.');
        out.lessons = ids;
      }
      if (typeof b.searchable === 'boolean') out.searchable = b.searchable;
      if (b.previewId !== undefined) out.preview_id = b.previewId === null ? null : String(b.previewId);
      const inIt = out.lessons ?? (was ? (await lessonsIn(was.id)).map((v) => v.id) : []);
      if (out.preview_id && !inIt.includes(out.preview_id)) {
        if (b.previewId !== undefined && b.previewId !== null) return no('previewId', 'Choose the free preview from this YuhCourse’s lessons.');
        out.preview_id = null;
      }
      if (b.tasterId !== undefined) out.taster_id = b.tasterId === null ? null : String(b.tasterId);
      if (out.taster_id && !inIt.includes(out.taster_id)) {
        if (b.tasterId !== undefined && b.tasterId !== null) return no('tasterId', 'Choose the YuhShi Day lesson from this YuhCourse’s lessons.');
        out.taster_id = null;
      }
      return out;
    }
    const setLessons = async (tx: Db, id: string, ids: string[]) => {
      await tx.query('DELETE FROM learn_course_lessons WHERE course_id = $1', [id]);
      for (const [k, v] of ids.entries()) await tx.query('INSERT INTO learn_course_lessons (course_id, lesson_id, position) VALUES ($1, $2, $3)', [id, v, k]);
    };

    app.post<{ Body: Record<string, unknown> }>('/v1/learn/courses', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      if (!(await checked(userId, reply, 'teaching'))) return reply;
      const n = Number((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM learn_courses WHERE teacher_id = $1 AND deleted_at IS NULL', [userId]))[0]?.n ?? 0);
      if (n >= C.coursesPerTeacher) return fail(reply, 'rateLimited', `You can have up to ${C.coursesPerTeacher} YuhCourses.`);
      const f = await courseFields(req.body ?? {}, userId, null, reply);
      if (!f) return reply;
      const id = newId('course');
      let code: string;
      do code = newCode((k) => new Uint8Array(randomBytes(k)));
      while ((await db.query('SELECT 1 FROM learn_courses WHERE code = $1', [code])).length);
      const t = ctx.now().toISOString();
      await db.transaction(async (tx) => {
        await tx.query('INSERT INTO learn_courses (id, code, teacher_id, title, about, subject, level, language, outcomes, audience, price_cents, preview_id, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)', [id, code, userId, f.title, f.about, f.subject, f.level, f.language, JSON.stringify(f.outcomes), f.audience, f.price_cents, f.preview_id, t]);
        if (f.lessons) await setLessons(tx, id, f.lessons);
        await setSearchable(tx, 'learn_courses', id, f.searchable);
        await tx.query('UPDATE learn_courses SET taster_id = $2 WHERE id = $1', [id, f.taster_id]);
      });
      return reply.send({ ok: true, course: await courseView((await courseOf(db, id))!, userId, true) });
    });

    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/learn/courses/:id', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const c = await teaching(req.params.id, userId, reply);
      if (!c) return reply;
      const f = await courseFields(req.body ?? {}, userId, c, reply);
      if (!f) return reply;
      const live = c.status === 'open' || c.status === 'review';
      const had = (await lessonsIn(c.id)).map((v) => v.id);
      const moved = f.lessons !== null && f.lessons.some((id) => !had.includes(id));
      if (live && f.lessons) {
        const bad = await lessonsProblem(f.lessons);
        if (bad) return fail(reply, 'invalid', bad, { field: 'lessons' });
      }
      // Free stays free for the people in it, and turning it paid is a new course: nobody is ever asked to pay for what they have.
      if (live && Boolean(c.price_cents) !== Boolean(f.price_cents)) return fail(reply, 'conflict', 'Close the YuhCourse before changing between free and paid.', { field: 'priceCents' });
      // New lessons in a paid course are looked at by two people again before anyone new sees it.
      const again = Boolean(f.price_cents) && c.status === 'open' && moved;
      await db.transaction(async (tx) => {
        await tx.query('UPDATE learn_courses SET title = $2, about = $3, subject = $4, level = $5, language = $6, outcomes = $7, audience = $8, price_cents = $9, preview_id = $10, updated_at = $11 WHERE id = $1', [c.id, f.title, f.about, f.subject, f.level, f.language, JSON.stringify(f.outcomes), f.audience, f.price_cents, f.preview_id, ctx.now().toISOString()]);
        if (f.lessons) await setLessons(tx, c.id, f.lessons);
        await setSearchable(tx, 'learn_courses', c.id, f.searchable);
        await tx.query('UPDATE learn_courses SET taster_id = $2 WHERE id = $1', [c.id, f.taster_id]);
        if (again || (c.status === 'review' && moved)) await tx.query("UPDATE learn_courses SET status = 'review', approvals = '{}' WHERE id = $1", [c.id]);
        if (live && f.price_cents) await keepForCourse(tx, c.id, f.preview_id, userId);
        // Someone who had finished has more to finish once a lesson is added.
        if (moved) await tx.query('UPDATE learn_enrolments SET finished_at = NULL WHERE course_id = $1', [c.id]);
      });
      return reply.send({ ok: true, course: await courseView((await courseOf(db, c.id))!, userId, true) });
    });

    async function lessonsProblem(ids: string[]): Promise<string | null> {
      const vs = await db.query<Post>('SELECT * FROM video_posts WHERE id = ANY($1)', [ids]);
      if (vs.some((v) => !posted(v))) return 'One of the YuhLessons is still being checked. Try again once it is posted.';
      const bad = courseReady(vs.map((v) => Number(v.seconds)));
      return bad === 'few' ? 'A YuhCourse has at least 3 YuhLessons.' : bad === 'short' ? 'Each YuhLesson in a YuhCourse is at least 5 minutes long.' : null;
    }
    /** A paid course's lessons leave the open: only its teacher and the people who have it see them, except the preview. */
    async function keepForCourse(tx: Db, courseId: string, previewId: string | null, userId: string) {
      await tx.query("UPDATE video_posts SET visibility = 'only-me' WHERE owner_id = $1 AND id IN (SELECT lesson_id FROM learn_course_lessons WHERE course_id = $2) AND id IS DISTINCT FROM $3", [userId, courseId, previewId]);
    }

    // Open it. Free: at once. Paid: two different people at YuhShi look at it first.
    app.post<{ Params: { id: string } }>('/v1/learn/courses/:id/open', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      if (!(await checked(userId, reply, 'teaching'))) return reply;
      const c = await teaching(req.params.id, userId, reply);
      if (!c) return reply;
      if (c.status === 'open' || c.status === 'review') return fail(reply, 'conflict', 'This YuhCourse is already open or being looked at.');
      const vs = await lessonsIn(c.id);
      const bad = await lessonsProblem(vs.map((v) => v.id));
      if (bad) return fail(reply, 'invalid', bad, { field: 'lessons' });
      if (!c.price_cents) {
        // Every lesson of a free course must be open to the people the course is for, or they would meet a locked door.
        const hidden = vs.filter((v) => v.visibility === 'only-me' || (c.audience === 'everyone' && v.visibility !== 'everyone'));
        if (hidden.length) return fail(reply, 'invalid', `Fewer people can see “${hidden[0]!.title ?? 'one of the YuhLessons'}” than this YuhCourse. Change who sees it in Your videos first.`, { field: 'lessons' });
      }
      const t = ctx.now().toISOString();
      await db.transaction(async (tx) => {
        await tx.query('UPDATE learn_courses SET status = $2, approvals = $3, reason = NULL, opened_at = CASE WHEN $2 = \'open\' THEN $4::timestamptz ELSE opened_at END, updated_at = $4 WHERE id = $1', [c.id, c.price_cents ? 'review' : 'open', [], t]);
        if (c.price_cents) await keepForCourse(tx, c.id, c.preview_id, userId);
      });
      return reply.send({ ok: true, course: await courseView((await courseOf(db, c.id))!, userId, true) });
    });
    // Close it to new people. Everyone who has it keeps it.
    app.post<{ Params: { id: string } }>('/v1/learn/courses/:id/close', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const c = await teaching(req.params.id, userId, reply);
      if (!c) return reply;
      await db.query("UPDATE learn_courses SET status = 'closed', updated_at = $2 WHERE id = $1", [c.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, course: await courseView((await courseOf(db, c.id))!, userId, true) });
    });
    app.delete<{ Params: { id: string } }>('/v1/learn/courses/:id', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const c = await teaching(req.params.id, userId, reply);
      if (!c) return reply;
      if ((await db.query('SELECT 1 FROM learn_enrolments WHERE course_id = $1 AND paid LIMIT 1', [c.id])).length) return fail(reply, 'conflict', 'People have bought this YuhCourse, so it can’t be deleted. Close it instead: they keep it and nobody new joins.');
      // Its live classes still to come go too, and the people in it are told.
      await cancelClasses(ctx, c.id);
      await db.query('UPDATE learn_courses SET deleted_at = $2 WHERE id = $1', [c.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    /** Opened by the teacher's own link: kept for its days, and never told to the teacher. A wrong code changes nothing. */
    app.post<{ Params: { id: string }; Body: { by?: unknown } }>('/v1/learn/courses/:id/came', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      await db.query(
        'INSERT INTO learn_link_opens (course_id, user_id, at) SELECT l.course_id, $2, $4 FROM learn_course_links l JOIN learn_courses c ON c.id = l.course_id WHERE l.course_id = $1 AND l.code = $3 AND c.teacher_id <> $2 AND c.deleted_at IS NULL ON CONFLICT (course_id, user_id) DO UPDATE SET at = EXCLUDED.at',
        [req.params.id, userId, String(req.body?.by ?? ''), ctx.now().toISOString()],
      );
      return reply.send({ ok: true });
    });

    app.post<{ Params: { id: string } }>('/v1/learn/courses/:id/join', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      const c = await courseOf(db, req.params.id);
      if (!c || !(await maySeeCourse(db, userId, c))) return fail(reply, 'notFound', 'This YuhCourse isn’t available.');
      if (c.teacher_id === userId) return fail(reply, 'forbidden', 'This is your own YuhCourse.');
      if (!(await enrolled(db, c.id, userId))) {
        if (c.price_cents) return fail(reply, 'conflict', 'This YuhCourse is paid. Buy it from its page.');
        if (c.status !== 'open') return fail(reply, 'conflict', 'This YuhCourse is closed to new people.');
        await giveCourse(db, userId, c.id, false, ctx.now());
      }
      return reply.send({ ok: true, course: await courseView(c, userId, true) });
    });
    // Leaving a free course; a bought one stays yours. Where you are in its lessons is kept.
    app.post<{ Params: { id: string } }>('/v1/learn/courses/:id/leave', async (req, reply) => {
      const userId = await user(req, reply);
      if (!userId) return reply;
      await db.query('DELETE FROM learn_enrolments WHERE course_id = $1 AND user_id = $2 AND NOT paid', [req.params.id, userId]);
      const c = await courseOf(db, req.params.id);
      if (!c || !(await maySeeCourse(db, userId, c))) return reply.send({ ok: true, course: null });
      return reply.send({ ok: true, course: await courseView(c, userId, true) });
    });

    // ── Staff: paid YuhCourses waiting, approved by two different people or refused with the reason ────────────
    app.get('/internal/v1/learn/courses', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'content');
      if (!staff) return reply;
      const rows = await db.query<Course>("SELECT * FROM learn_courses WHERE status = 'review' AND deleted_at IS NULL ORDER BY updated_at");
      const who = await people(db, rows.map((c) => c.teacher_id), ctx.now());
      const out = [];
      for (const c of rows)
        out.push({
          id: c.id, title: c.title, about: c.about, subject: c.subject, level: c.level, outcomes: c.outcomes, priceCents: c.price_cents,
          teacher: who.get(c.teacher_id)?.username ?? null,
          sentAt: iso(c.updated_at),
          approvals: c.approvals.length,
          youApproved: c.approvals.includes(staff),
          lessons: (await lessonsIn(c.id)).map((v) => ({ id: v.id, title: v.title, about: v.description, seconds: Number(v.seconds), preview: c.preview_id === v.id })),
        });
      return reply.send({ ok: true, needed: C.paid.approvals, courses: out });
    });
    app.get<{ Params: { id: string } }>('/internal/v1/learn/lessons/:id/file', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'content');
      if (!staff) return reply;
      const v = await postFor(db, req.params.id);
      const waiting = v ? await db.query("SELECT 1 FROM learn_course_lessons l JOIN learn_courses c ON c.id = l.course_id WHERE l.lesson_id = $1 AND c.status = 'review' AND c.deleted_at IS NULL LIMIT 1", [v.id]) : [];
      if (!v || !waiting.length) return fail(reply, 'notFound', 'There is nothing here.');
      return (await serveStored(req, reply, ctx.files, v.copies.main.key, v.copies.main.type)) ?? fail(reply, 'notFound', 'There is nothing here.');
    });
    app.post<{ Params: { id: string }; Body: { approve?: unknown; reason?: unknown } }>('/internal/v1/learn/courses/:id/decide', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'content');
      if (!staff) return reply;
      const c = await courseOf(db, req.params.id);
      if (!c || c.status !== 'review') return fail(reply, 'notFound', 'This YuhCourse isn’t waiting.');
      if (c.teacher_id === staff) return fail(reply, 'forbidden', 'Someone else decides about your own YuhCourse.');
      const t = ctx.now().toISOString();
      if (req.body?.approve !== true) {
        const reason = tidy(req.body?.reason);
        if (!reason) return fail(reply, 'invalid', 'Say what the teacher needs to change.', { field: 'reason' });
        await db.query("UPDATE learn_courses SET status = 'refused', reason = $2, approvals = '{}', updated_at = $3 WHERE id = $1", [c.id, reason.slice(0, 500), t]);
        return reply.send({ ok: true, status: 'refused' });
      }
      if (c.approvals.includes(staff)) return fail(reply, 'conflict', 'You have approved it. A different person gives the second approval.');
      const approvals = [...c.approvals, staff];
      const opens = approvals.length >= C.paid.approvals;
      await db.query("UPDATE learn_courses SET approvals = $2, status = $3, opened_at = CASE WHEN $4 THEN coalesce(opened_at, $5::timestamptz) ELSE opened_at END WHERE id = $1", [c.id, approvals, opens ? 'open' : 'review', opens, t]);
      return reply.send({ ok: true, status: opens ? 'open' : 'review', approvals: approvals.length });
    });
  };
}
