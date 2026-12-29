import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { LANGUAGES, words } from '@yuhshi/i18n';
import { alarmId, holds, isAlarmKind, notice as N, type Alarm, type AlarmKind, type Coming } from '@yuhshi/registers/notice';
import { ALARM_ACTIONS, pushPrefs } from '@yuhshi/registers/push';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import type { Link } from './notifications';
import { people } from './posts';
import { devicesOf, line, sendOne, soundTo } from './push';

/**
 * Don't let me miss this (NOTICE 122; registers/notice.v1.json alarm): one thing someone chose rings like an alarm, on
 * every device with alerts on, until it is stopped on one of them. Asked of each service every time, so something
 * cancelled, moved or given back never rings wrongly. A phone app that keeps it rings by itself and isn't told too.
 */
const A = N.alarm;
const MIN = 60_000;
type Row = { user_id: string; kind: AlarmKind; subject: string; minutes: number; stopped_for: string | Date | null; later_for: string | Date | null; later_to: string | Date | null; told_at: string | Date | null; starts: string | Date; host: string; opens: string; title: string | null };
const ms = (d: string | Date) => new Date(d).getTime();
const clear = (host: string) => `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = a.user_id AND b.blocked_id = ${host}) OR (b.blocker_id = ${host} AND b.blocked_id = a.user_id))`;
/** What each alarm is about, only while the person really has it: going, booked, in the course, the lesson's two people, or hosting. */
const THING = `LATERAL (
  SELECT e.starts_at AS starts, e.host_id AS host, e.id AS opens, NULL::text AS title FROM yuh_events e WHERE a.kind = 'event' AND e.id = a.subject AND e.cancelled_at IS NULL AND e.ended_at IS NULL AND ${clear('e.host_id')}
    AND (e.host_id = a.user_id OR EXISTS (SELECT 1 FROM yuh_event_people p WHERE p.event_id = e.id AND p.user_id = a.user_id AND p.going_at IS NOT NULL AND p.removed_at IS NULL))
  UNION ALL SELECT s.starts_at, x.host_id, s.experience_id, NULL FROM explore_sessions s JOIN explore_experiences x ON x.id = s.experience_id WHERE a.kind = 'experience' AND s.id = a.subject AND s.cancelled_at IS NULL AND ${clear('x.host_id')}
    AND (x.host_id = a.user_id OR EXISTS (SELECT 1 FROM explore_people p WHERE p.session_id = s.id AND p.user_id = a.user_id AND p.booked_at IS NOT NULL AND p.removed_at IS NULL))
  UNION ALL SELECT k.starts_at, c.teacher_id, k.course_id, c.title FROM learn_classes k JOIN learn_courses c ON c.id = k.course_id AND c.deleted_at IS NULL WHERE a.kind = 'class' AND k.id = a.subject AND k.cancelled_at IS NULL AND k.ended_at IS NULL AND ${clear('c.teacher_id')}
    AND (c.teacher_id = a.user_id OR (EXISTS (SELECT 1 FROM learn_enrolments e WHERE e.course_id = c.id AND e.user_id = a.user_id) AND NOT EXISTS (SELECT 1 FROM learn_class_people p WHERE p.class_id = k.id AND p.user_id = a.user_id AND p.removed_at IS NOT NULL)))
  UNION ALL SELECT l.starts_at, CASE WHEN l.tutor_id = a.user_id THEN l.learner_id ELSE l.tutor_id END, l.id, NULL FROM tutor_lessons l WHERE a.kind = 'lesson' AND l.id = a.subject AND l.booked_at IS NOT NULL AND l.cancelled_at IS NULL AND l.ended_at IS NULL AND a.user_id IN (l.tutor_id, l.learner_id) AND ${clear('CASE WHEN l.tutor_id = a.user_id THEN l.learner_id ELSE l.tutor_id END')}
) t`;

/** When it rings next, or null once it was stopped for this start. */
function ringsAt(r: Row): number | null {
  const starts = ms(r.starts);
  if (r.stopped_for && ms(r.stopped_for) === starts) return null;
  return r.later_for && r.later_to && ms(r.later_for) === starts ? ms(r.later_to) : starts - r.minutes * MIN;
}
const opens = (r: Row): Coming['open'] => (r.kind === 'event' ? { event: r.opens } : r.kind === 'experience' ? { experience: r.opens } : r.kind === 'class' ? { course: r.opens } : { lesson: r.opens });
/** Its page, as an address of the app (registers/navigation.v1.json). */
const page = (r: Row): string => `${{ event: '/world/events/event', experience: '/world/explore/experience', class: '/home/lessons/course', lesson: '/home/lessons/tutoring/lesson' }[r.kind]}?id=${encodeURIComponent(r.opens)}`;
const link = (r: Row): Link => (r.kind === 'event' ? { eventId: r.opens } : r.kind === 'experience' ? { experienceId: r.opens } : r.kind === 'class' ? { thing: { target: 'course', id: r.opens, name: r.title } } : {}) as Link;
/** The same line as its reminder; what someone hosts themselves is said as theirs. */
function says(lang: string, r: Row, name: string | null, names: boolean): string {
  if (!names) return words(lang).t('alarm.plain' as never);
  return r.host === r.user_id ? words(lang).t('alarm.mine' as never) : line(lang, { kind: A.kinds[r.kind], link: link(r) }, name, true);
}
const nameOf = (p: { displayName?: string | null; username?: string | null } | undefined) => p?.displayName ?? (p?.username ? `@${p.username}` : null);

/** Every alarm this person has that can still ring, soonest first. */
export async function alarmsOf(db: Db, userId: string, lang: string, now: Date): Promise<Alarm[]> {
  const rows = (await db.query<Row>(`SELECT a.*, t.* FROM alarms a JOIN ${THING} ON true WHERE a.user_id = $1`, [userId])).flatMap((r) => {
    const at = ringsAt(r);
    return at === null || at + A.ringMinutes * MIN <= now.getTime() ? [] : [{ r, at }];
  });
  if (!rows.length) return [];
  const who = await people(db, [...new Set(rows.map(({ r }) => r.host))], now);
  return rows.sort((x, y) => x.at - y.at).map(({ r, at }) => ({ kind: r.kind, subject: r.subject, minutes: r.minutes, at: new Date(at).toISOString(), starts: new Date(r.starts).toISOString(), title: says(lang, r, nameOf(who.get(r.host)), true), open: opens(r) }));
}

/** Every few seconds: each alarm that is ringing, once a minute, until it is stopped or its time is over. */
export async function ringAlarms(ctx: AppContext): Promise<{ rang: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const near = new Date(now.getTime() + (Math.max(...A.minutes) + 15) * MIN).toISOString();
  const rows = await db.query<Row>(`SELECT a.*, t.* FROM alarms a JOIN ${THING} ON true WHERE a.starts_at < $1 AND (a.told_at IS NULL OR a.told_at <= $2)`, [near, new Date(now.getTime() - (A.everySeconds - 2) * 1000).toISOString()]);
  const due = rows.filter((r) => {
    const at = ringsAt(r);
    return at !== null && now.getTime() >= at && now.getTime() < at + A.ringMinutes * MIN;
  });
  if (!due.length) return { rang: 0 };
  const devices = await devicesOf(db, due.map((r) => r.user_id), now);
  const who = await people(db, [...new Set(due.map((r) => r.host))], now);
  let rang = 0;
  for (const r of due) {
    // Written down first: one minute rings once, whichever server looks.
    if (!(await db.query('UPDATE alarms SET told_at = $4 WHERE user_id = $1 AND kind = $2 AND subject = $3 AND told_at IS NOT DISTINCT FROM $5::timestamptz RETURNING subject', [r.user_id, r.kind, r.subject, now.toISOString(), r.told_at ? new Date(r.told_at).toISOString() : null])).length) continue;
    const at = ringsAt(r)!;
    const to = devices.filter((d) => d.user_id === r.user_id && !holds(d.keeps, { kind: `alarm-${r.kind}`, subject: r.subject, at }));
    if (!to.length) continue;
    const prefs = pushPrefs((await db.query<{ push_prefs: unknown }>('SELECT push_prefs FROM users WHERE id = $1', [r.user_id]))[0]?.push_prefs);
    const said = await Promise.all(to.map(async (d) => {
      const sound = soundTo(d, 'events', true, A.kinds[r.kind]);
      const x = await sendOne(ctx, d, {
        id: alarmId(r),
        tag: alarmId(r),
        title: says(d.lang, r, nameOf(who.get(r.host)), prefs.names),
        url: page(r),
        lang: d.lang,
        live: true,
        keep: A.everySeconds,
        // Asked for, so it is heard also where reminders are quiet.
        sound: sound === null ? 'device' : sound,
        group: 'events',
        kind: A.kinds[r.kind],
        ring: 'on',
        again: true,
        actions: ALARM_ACTIONS.map((id) => ({ id, title: words(d.lang).t(`alarm.${id}` as never) })),
      });
      if (x === 'gone') await db.query('DELETE FROM push_devices WHERE id = $1', [d.id]);
      return x;
    }));
    if (said.includes('ok')) rang += 1;
  }
  return { rang };
}

/** Starts that moved are followed, and what is over or given back is forgotten. */
export async function followAlarms(ctx: AppContext): Promise<{ moved: number; removed: number }> {
  const moved = (await ctx.db.query(`UPDATE alarms m SET starts_at = q.starts FROM (SELECT a.user_id, a.kind, a.subject, t.starts FROM alarms a JOIN ${THING} ON true WHERE t.starts <> a.starts_at) q WHERE m.user_id = q.user_id AND m.kind = q.kind AND m.subject = q.subject RETURNING m.subject`)).length;
  const removed = (await ctx.db.query('DELETE FROM alarms WHERE starts_at < $1 RETURNING subject', [new Date(ctx.now().getTime() - 1440 * MIN).toISOString()])).length;
  return { moved, removed };
}

/** It rings nowhere any more: browsers say so for a moment, phones take it away. */
async function quietElsewhere(ctx: AppContext, userId: string, sessionId: string, id: string): Promise<void> {
  for (const d of (await devicesOf(ctx.db, [userId], ctx.now())).filter((x) => x.session_id !== sessionId))
    await sendOne(ctx, d, d.kind === 'web' ? { id, tag: id, title: words(d.lang).t('alarm.stopped' as never), url: '/', lang: d.lang, live: true, keep: A.everySeconds, sound: null, ring: 'off' } : { id: 'gone', title: '', tag: 'gone', url: '/', lang: d.lang, live: false, keep: 3600, gone: [id] });
}

export function alarmsModule(ctx: AppContext) {
  const { db } = ctx;
  const langOf = (x: unknown) => (typeof x === 'string' && LANGUAGES.some((l) => l.code === x) ? x : 'en');
  const one = async (userId: string, kind: string, subject: string) => (await db.query<{ starts: string | Date }>(`SELECT t.starts FROM (SELECT $1::text AS user_id, $2::text AS kind, $3::text AS subject) a JOIN ${THING} ON true`, [userId, kind, subject]))[0];
  return async (app: FastifyInstance) => {
    // Set, changed (another number of minutes) or taken away (null).
    app.put<{ Body: { kind?: unknown; subject?: unknown; minutes?: unknown; lang?: unknown } }>('/v1/me/alarms', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const { kind, subject, minutes, lang } = req.body ?? {};
      if (!isAlarmKind(kind) || typeof subject !== 'string' || (minutes !== null && !(A.minutes as unknown[]).includes(minutes))) return fail(reply, 'invalid', 'Choose when it should ring.');
      const now = ctx.now();
      if (minutes === null) await db.query('DELETE FROM alarms WHERE user_id = $1 AND kind = $2 AND subject = $3', [s.userId, kind, subject]);
      else {
        const t = await one(s.userId, kind, subject);
        if (!t) return fail(reply, 'notFound', 'This isn’t in your plans any more.');
        const starts = ms(t.starts);
        if (starts - (minutes as number) * MIN <= now.getTime()) return fail(reply, 'conflict', 'That moment has passed. Choose a later one.');
        const others = await db.query('SELECT 1 FROM alarms WHERE user_id = $1 AND NOT (kind = $2 AND subject = $3) AND starts_at > $4', [s.userId, kind, subject, now.toISOString()]);
        if (others.length >= A.most) return fail(reply, 'conflict', `You can have ${A.most} alarms at a time. Take one away first.`);
        await db.query('INSERT INTO alarms (user_id, kind, subject, minutes, starts_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, kind, subject) DO UPDATE SET minutes = excluded.minutes, starts_at = excluded.starts_at, stopped_for = NULL, later_for = NULL, later_to = NULL, told_at = NULL', [s.userId, kind, subject, minutes, new Date(starts).toISOString()]);
      }
      return reply.send({ ok: true, alarms: await alarmsOf(db, s.userId, langOf(lang), now) });
    });
    // Stop, or once more in a few minutes. The same answer whether it still rang or not.
    app.post<{ Body: { id?: unknown; later?: unknown; lang?: unknown } }>('/v1/me/alarms/stop', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const [, kind, subject] = /^alarm:([a-z]+):([\w-]{1,120})$/.exec(String(req.body?.id ?? '')) ?? [];
      if (!isAlarmKind(kind) || !subject) return fail(reply, 'invalid', 'Say which alarm.');
      const now = ctx.now();
      const t = await one(s.userId, kind, subject);
      if (t) {
        const starts = new Date(t.starts).toISOString();
        const key = [s.userId, kind, subject, starts];
        const done = req.body?.later === true
          ? await db.query('UPDATE alarms SET later_for = $4, later_to = $5, told_at = NULL WHERE user_id = $1 AND kind = $2 AND subject = $3 AND stopped_for IS DISTINCT FROM $4::timestamptz RETURNING subject', [...key, new Date(now.getTime() + A.laterMinutes * MIN).toISOString()])
          : await db.query('UPDATE alarms SET stopped_for = $4 WHERE user_id = $1 AND kind = $2 AND subject = $3 AND stopped_for IS DISTINCT FROM $4::timestamptz RETURNING subject', key);
        if (done.length) await quietElsewhere(ctx, s.userId, s.sessionId, alarmId({ kind, subject }));
      }
      return reply.send({ ok: true, said: words(langOf(req.body?.lang)).t((req.body?.later === true ? 'alarm.laterSaid' : 'alarm.stopped') as never), alarms: await alarmsOf(db, s.userId, langOf(req.body?.lang), now) });
    });
  };
}
