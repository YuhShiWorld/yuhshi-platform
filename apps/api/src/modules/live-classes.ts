import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { canOpen, events as E, remindersDue } from '@yuhshi/registers/events';
import { overlaps } from '@yuhshi/registers/explore';
import { deliveryFor, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { classTimeAllowed, learn as L } from '@yuhshi/registers/learn';
import { NOTIFICATION_KINDS, type NotificationKind } from '@yuhshi/registers/notifications';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { hostedTimes, isOn, isOver, overAt, stageRoom } from '../stage-room';
import { courseOf, enrolled, maySeeCourse } from './learn';
import { notify } from './notifications';
import { offPlatform, people } from './posts';
import { tellRoomServer } from './rooms';
import { blockedEitherWay } from './safety';

/**
 * Live classes in a YuhCourse (registers/learn.v1.json classes): the teacher meets the people in the course live, at
 * times the teacher chooses. Being in the course is the only way in; there is nothing to book and nothing more to pay.
 * The room is the shared one (../stage-room.ts). Notices follow each person's own Keep up settings for the course.
 */
const C = L.classes;
const MIN = 60_000;
/** The longest one can still be on after its start: older ones are never looked at. */
const PAST = (Math.max(...C.minutes) + E.graceMinutesAfter) * MIN;
const AGE = 'Check your age first. Live classes are for adults.';
const NO_CONTACT = 'This can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.';
const roomOf = (id: string) => `class-${id}`;
type Course = NonNullable<Awaited<ReturnType<typeof courseOf>>>;
type LiveClass = { id: string; course_id: string; title: string; about: string | null; minutes: number; starts_at: string | Date; started_at: string | Date | null; ended_at: string | Date | null; cancelled_at: string | Date | null };
type Kind = 'class-reminder' | 'class-live' | 'class-changed';

const classOf = async (db: Db, id: string) => (isId(id, 'liveClass') ? ((await db.query<LiveClass>('SELECT * FROM learn_classes WHERE id = $1', [id]))[0] ?? null) : null);
/** In the course, never across a block with its teacher. */
const inCourse = async (db: Db, c: Course, userId: string) => c.teacher_id === userId || (Boolean(await enrolled(db, c.id, userId)) && !(await blockedEitherWay(db, c.teacher_id, userId)));

/** Whether YuhShi can really tell people (the notices are in the register); until then nothing is promised. */
const TELLS = (NOTIFICATION_KINDS as readonly string[]).includes('class-reminder');
/**
 * One notice, as this person set the course in Keep up settings: right away unless they chose otherwise. A change is
 * told to everyone who hears of live classes at all, so nobody waits in front of a class that isn't there.
 */
async function tell(ctx: AppContext, kind: Kind, c: Course, k: LiveClass, userId: string): Promise<boolean> {
  if (!TELLS) return false;
  const s = (await ctx.db.query<{ setting: KeepUpSetting }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'course' AND target_id = $2", [userId, c.id]))[0]?.setting ?? null;
  const when = s ? deliveryFor(s, 'live-classes', { now: ctx.now(), quietHours: false, teen: false }) : 'now';
  if (!when || (when !== 'now' && kind !== 'class-changed')) return false;
  return notify(ctx.db, { userId, kind: kind as NotificationKind, subject: k.id, actorId: c.teacher_id, link: { thing: { target: 'course', id: c.id, name: c.title } }, why: { because: 'thing', what: 'live-classes' }, ...(s ? { where: s.where } : {}), now: ctx.now() });
}
async function tellAll(ctx: AppContext, kind: Kind, c: Course, k: LiveClass): Promise<void> {
  for (const p of await ctx.db.query<{ user_id: string }>('SELECT user_id FROM learn_enrolments e WHERE course_id = $1 AND user_id <> $2 AND NOT EXISTS (SELECT 1 FROM learn_class_people p WHERE p.class_id = $3 AND p.user_id = e.user_id AND p.removed_at IS NOT NULL)', [c.id, c.teacher_id, k.id])) await tell(ctx, kind, c, k, p.user_id);
}
/** What is still ahead or on in a course. */
const ahead = (db: Db, courseId: string, now: Date) => db.query<LiveClass>('SELECT * FROM learn_classes WHERE course_id = $1 AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2 ORDER BY starts_at, id', [courseId, new Date(now.getTime() - PAST).toISOString()]);
async function cancelOne(ctx: AppContext, c: Course, k: LiveClass): Promise<void> {
  const now = ctx.now().toISOString();
  await ctx.db.query('UPDATE learn_classes SET cancelled_at = $2, ended_at = CASE WHEN started_at IS NOT NULL THEN coalesce(ended_at, $2::timestamptz) END WHERE id = $1', [k.id, now]);
  await tellAll(ctx, 'class-changed', c, k);
  if (k.started_at) await tellRoomServer(ctx, 'DeleteRoom', { room: roomOf(k.id) });
}
/** Everything a course still had to come, when the course goes. */
export async function cancelClasses(ctx: AppContext, courseId: string): Promise<void> {
  const c = await courseOf(ctx.db, courseId);
  if (c) for (const k of await ahead(ctx.db, courseId, ctx.now())) if (!isOver(k, ctx.now())) await cancelOne(ctx, c, k);
}

export function liveClassesModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    async function who(req: FastifyRequest, reply: FastifyReply): Promise<{ id: string; age_checked_at: string | Date | null } | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<{ id: string; age_checked_at: string | Date | null }>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    const GONE = 'This YuhCourse isn’t available.';
    /** The person and a course they may see, or null after the problem was sent. */
    async function course(id: string, req: FastifyRequest, reply: FastifyReply, teaching = false) {
      const m = await who(req, reply);
      if (!m) return null;
      const c = await courseOf(db, id);
      if (!c || !(await maySeeCourse(db, m.id, c)) || (c.teacher_id !== m.id && (await blockedEitherWay(db, c.teacher_id, m.id)))) return (fail(reply, 'notFound', GONE), null);
      if (teaching && c.teacher_id !== m.id) return (fail(reply, 'forbidden', 'Only the teacher can do this.'), null);
      return { m, c };
    }
    /** The same for one class; its room is only for people in the course. */
    async function at(req: FastifyRequest, reply: FastifyReply, teaching = false) {
      const k = await classOf(db, (req.params as { id: string }).id);
      if (!k) return (await who(req, reply)) ? (fail(reply, 'notFound', 'This class isn’t available.'), null) : null;
      const r = await course(k.course_id, req, reply, teaching);
      return r && { ...r, k };
    }
    async function view(c: Course, k: LiveClass, userId: string) {
      const now = ctx.now();
      const own = c.teacher_id === userId;
      const me = (await db.query<{ removed_at: string | Date | null }>('SELECT removed_at FROM learn_class_people WHERE class_id = $1 AND user_id = $2', [k.id, userId]))[0];
      return {
        id: k.id,
        title: k.title,
        about: k.about,
        minutes: k.minutes,
        startsAt: new Date(k.starts_at).toISOString(),
        live: isOn(k, now),
        canOpen: own && !k.started_at && !k.cancelled_at && canOpen({ startsAt: new Date(k.starts_at), minutes: k.minutes, now }),
        cancelled: Boolean(k.cancelled_at),
        removed: Boolean(me?.removed_at),
      };
    }
    async function send(reply: FastifyReply, c: Course, userId: string) {
      const now = ctx.now();
      const inIt = await inCourse(db, c, userId);
      const rows = await db.query<LiveClass>('SELECT * FROM learn_classes WHERE course_id = $1 AND starts_at > $2 ORDER BY starts_at, id', [c.id, new Date(now.getTime() - PAST).toISOString()]);
      const list = [];
      // A cancelled one stays until its time has passed, for the people who may have been waiting for it.
      for (const k of rows) if (k.cancelled_at ? inIt && !k.started_at && now <= overAt(k) : !isOver(k, now)) list.push(await view(c, k, userId));
      return reply.send({ ok: true, classes: list, inCourse: inIt, reminds: TELLS });
    }

    app.get<{ Params: { id: string } }>('/v1/learn/courses/:id/classes', async (req, reply) => {
      const r = await course(req.params.id, req, reply);
      return r ? send(reply, r.c, r.m.id) : reply;
    });
    // The next ones across everything someone learns and teaches: at most one for each course.
    app.get('/v1/learn/classes', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const now = ctx.now();
      const rows = await db.query<LiveClass>(
        `SELECT DISTINCT ON (k.course_id) k.* FROM learn_classes k JOIN learn_courses c ON c.id = k.course_id AND c.deleted_at IS NULL
          WHERE k.cancelled_at IS NULL AND k.ended_at IS NULL AND k.starts_at > $2 AND k.starts_at + (k.minutes + $3) * interval '1 minute' >= $4
            AND (c.teacher_id = $1 OR EXISTS (SELECT 1 FROM learn_enrolments e WHERE e.course_id = c.id AND e.user_id = $1)) ORDER BY k.course_id, k.starts_at, k.id`,
        [m.id, new Date(now.getTime() - PAST).toISOString(), E.graceMinutesAfter, now.toISOString()],
      );
      const list = [];
      for (const k of rows.sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())) {
        const c = (await courseOf(db, k.course_id))!;
        if (!(await inCourse(db, c, m.id))) continue;
        const v = await view(c, k, m.id);
        if (v.removed) continue;
        const t = (await people(db, [c.teacher_id], now)).get(c.teacher_id);
        list.push({ ...v, course: { id: c.id, title: c.title }, youTeach: c.teacher_id === m.id, teacher: t ? { userId: t.userId, username: t.username, displayName: t.displayName, country: t.country } : null });
        if (list.length >= 20) break;
      }
      return reply.send({ ok: true, classes: list });
    });

    /** The words, length and times as typed, or which field is wrong and why. */
    function words(b: Record<string, unknown>): { title: string; about: string | null; minutes: number } | { field: string; problem: string } {
      const no = (field: string, problem: string) => ({ field, problem });
      const title = typeof b.title === 'string' ? b.title.replace(/\s+/g, ' ').trim() : '';
      if ([...title].length < 3 || [...title].length > C.titleMaxChars) return no('title', `Give it a title of 3 to ${C.titleMaxChars} characters.`);
      const about = typeof b.about === 'string' ? b.about.trim() : '';
      if ([...about].length > C.aboutMaxChars) return no('about', `Keep this under ${C.aboutMaxChars} characters.`);
      if (offPlatform(title)) return no('title', NO_CONTACT);
      if (offPlatform(about)) return no('about', NO_CONTACT);
      if (!C.minutes.includes(Number(b.minutes))) return no('minutes', 'Choose how long it lasts.');
      return { title, about: about || null, minutes: Number(b.minutes) };
    }
    /** Times as asked for, or null after the problem was sent: allowed, and never two things to host at once. */
    async function times(raw: unknown, minutes: number, teacherId: string, reply: FastifyReply, except?: string): Promise<Date[] | null> {
      const now = ctx.now();
      const all = (Array.isArray(raw) ? raw : [raw]).map((x) => (typeof x === 'string' ? new Date(x) : new Date(NaN)));
      if (!all.length || all.length > C.weeksMax || all.some((d) => Number.isNaN(d.getTime()) || !classTimeAllowed(d, now))) return (fail(reply, 'invalid', `Choose a time from ${C.aheadMinutes} minutes to ${C.aheadDays} days from now.`, { field: 'startsAt' }), null);
      const others = (await hostedTimes(db, teacherId, new Date(now.getTime() - PAST))).filter((x) => x.id !== except);
      if (all.some((startsAt, i) => others.some((x) => overlaps({ startsAt, minutes }, x)) || all.some((y, j) => i !== j && overlaps({ startsAt, minutes }, { startsAt: y, minutes })))) return (fail(reply, 'conflict', 'You are already hosting at that time.', { field: 'startsAt' }), null);
      return all;
    }
    app.post<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/learn/courses/:id/classes', async (req, reply) => {
      const r = await course(req.params.id, req, reply, true);
      if (!r) return reply;
      if (!r.m.age_checked_at) return fail(reply, 'ageCheckNeeded', AGE);
      if (r.c.status !== 'open' && r.c.status !== 'closed') return fail(reply, 'conflict', 'Open your YuhCourse first, so people can be in it.');
      const f = words(req.body ?? {});
      if ('problem' in f) return fail(reply, 'invalid', f.problem, { field: f.field });
      const when = await times(req.body?.startsAt, f.minutes, r.m.id, reply);
      if (!when) return reply;
      if ((await ahead(db, r.c.id, ctx.now())).length + when.length > C.upcomingPerCourse) return fail(reply, 'rateLimited', `You can have up to ${C.upcomingPerCourse} classes ahead.`, { field: 'startsAt' });
      await db.transaction(async (tx) => {
        for (const d of when) await tx.query('INSERT INTO learn_classes (id, course_id, title, about, minutes, starts_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [newId('liveClass'), r.c.id, f.title, f.about, f.minutes, d.toISOString(), ctx.now().toISOString()]);
      });
      return send(reply, r.c, r.m.id);
    });
    // A new time is told, and reminded of again; new words alone are not news.
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/learn/classes/:id', async (req, reply) => {
      const r = await at(req, reply, true);
      if (!r) return reply;
      if (r.k.cancelled_at || r.k.started_at || isOver(r.k, ctx.now())) return fail(reply, 'conflict', 'This class can no longer be changed.');
      const f = words(req.body ?? {});
      if ('problem' in f) return fail(reply, 'invalid', f.problem, { field: f.field });
      const was = new Date(r.k.starts_at).getTime();
      const same = typeof req.body?.startsAt === 'string' && new Date(req.body.startsAt).getTime() === was;
      // The same time with a new length still may not run into something else.
      const when = same && f.minutes <= r.k.minutes ? [new Date(was)] : await times(req.body?.startsAt, f.minutes, r.m.id, reply, r.k.id);
      if (!when) return reply;
      if (when.length !== 1) return fail(reply, 'invalid', 'Choose one time.', { field: 'startsAt' });
      await db.query('UPDATE learn_classes SET title = $2, about = $3, minutes = $4, starts_at = $5 WHERE id = $1', [r.k.id, f.title, f.about, f.minutes, when[0]!.toISOString()]);
      if (!same) {
        await db.query("UPDATE learn_class_people SET reminded = '{}' WHERE class_id = $1", [r.k.id]);
        await tellAll(ctx, 'class-changed', r.c, (await classOf(db, r.k.id))!);
      }
      return send(reply, r.c, r.m.id);
    });
    app.post<{ Params: { id: string } }>('/v1/learn/classes/:id/cancel', async (req, reply) => {
      const r = await at(req, reply, true);
      if (!r) return reply;
      if (r.k.cancelled_at || isOver(r.k, ctx.now())) return fail(reply, 'conflict', 'This class has already finished or been cancelled.');
      await cancelOne(ctx, r.c, r.k);
      return send(reply, r.c, r.m.id);
    });

    stageRoom(app, ctx, {
      base: '/v1/learn/classes',
      name: 'Live class',
      sessions: 'learn_classes',
      people: 'learn_class_people',
      key: 'class_id',
      reportKind: 'live-class',
      roomOf,
      at: async (req, reply, hosting) => {
        const r = await at(req, reply, hosting);
        if (!r) return null;
        if (!(await inCourse(db, r.c, r.m.id))) return (fail(reply, 'forbidden', 'This class is for people in the YuhCourse.'), null);
        return { userId: r.m.id, ageChecked: Boolean(r.m.age_checked_at), id: r.k.id, hostId: r.c.teacher_id, title: r.k.title, minutes: r.k.minutes, starts_at: r.k.starts_at, started_at: r.k.started_at, ended_at: r.k.ended_at, cancelled_at: r.k.cancelled_at };
      },
      age: AGE,
      mayEnter: async () => null,
      most: C.roomMax,
      opened: async (r) => {
        const k = (await classOf(db, r.id))!;
        await tellAll(ctx, 'class-live', (await courseOf(db, k.course_id))!, k);
      },
    });
  };
}

/** Reminders a day and 10 minutes before (a YuhEvent's), each sent once, to everyone in the course then. */
export async function sweepClassReminders(ctx: AppContext): Promise<{ sent: number }> {
  if (!TELLS) return { sent: 0 };
  const now = ctx.now();
  const until = new Date(now.getTime() + Math.max(...E.reminders.map((r) => r.minutesBefore)) * MIN).toISOString();
  const rows = await ctx.db.query<{ class_id: string; user_id: string; reminded: string[] | null }>(
    `SELECT k.id AS class_id, e.user_id, p.reminded FROM learn_classes k JOIN learn_courses c ON c.id = k.course_id AND c.deleted_at IS NULL JOIN learn_enrolments e ON e.course_id = k.course_id AND e.user_id <> c.teacher_id
      LEFT JOIN learn_class_people p ON p.class_id = k.id AND p.user_id = e.user_id WHERE k.cancelled_at IS NULL AND k.started_at IS NULL AND k.starts_at > $1 AND k.starts_at <= $2 AND p.removed_at IS NULL`,
    [now.toISOString(), until],
  );
  let sent = 0;
  for (const r of rows) {
    const k = (await classOf(ctx.db, r.class_id))!;
    const due = remindersDue({ startsAt: new Date(k.starts_at), now, sent: r.reminded ?? [] });
    if (!due.length) continue;
    const near = E.reminders.find((x) => x.id === due[0])!.minutesBefore;
    const done = [...new Set([...(r.reminded ?? []), ...E.reminders.filter((x) => x.minutesBefore >= near).map((x) => x.id)])];
    await ctx.db.query('INSERT INTO learn_class_people (class_id, user_id, reminded) VALUES ($1, $2, $3) ON CONFLICT (class_id, user_id) DO UPDATE SET reminded = $3', [r.class_id, r.user_id, done]);
    if (await tell(ctx, 'class-reminder', (await courseOf(ctx.db, k.course_id))!, k, r.user_id)) sent++;
  }
  return { sent };
}
