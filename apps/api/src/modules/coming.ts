import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { LANGUAGES } from '@yuhshi/i18n';
import { deliveryFor, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { holdKey, mayAlert, notice as N, type Coming } from '@yuhshi/registers/notice';
import { wants, type NotificationKind } from '@yuhshi/registers/notifications';
import { clockIn, eventStart, isQuiet, push as P, pushPrefs } from '@yuhshi/registers/push';
import { events as E } from '@yuhshi/registers/events';
import { yuhshiDay as D, dayDate, dayTimes, momentIn } from '@yuhshi/registers/yuhshi-day';
import { exchanges } from '@yuhshi/registers';
import { requireSession } from '../auth';
import { alarmsOf } from './alarms';
import { awayFor, notAway, STILL } from '../kindly';
import { fail, type AppContext } from '../server';
import type { Link } from './notifications';
import { people } from './posts';
import { line } from './push';

/**
 * NOTICE, part 2 (registers/notice.v1.json coming and waiting). Coming dates are given to the device with every choice
 * already applied (kinds switched off, what they chose for the event or course, blocks, quiet hours, Only calls and
 * safety), so it only has to ring them. Waiting on me asks each service what is still open: something answered
 * elsewhere is gone, and something only looked at is not.
 */
const MIN = 60_000;
const DAY = 1440 * MIN;
const ms = (d: string | Date) => new Date(d).getTime();
type Due = { kind: NotificationKind; subject: string; at: number; starts?: number; host: string | null; /** Paid for: still told, whoever it is from (kindly.ts). */ paid?: boolean; link: Link; open: Coming['open'] };
const NOT_BLOCKED = (host: string) => `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = ${host}) OR (b.blocker_id = ${host} AND b.blocked_id = $1))`;

/** Everything ahead for this person that would ring, soonest first. */
export async function comingFor(db: Db, userId: string, lang: string, now: Date): Promise<Coming[]> {
  const u = (await db.query<{ notify: Record<string, boolean> | null; push_prefs: unknown; push_zone: string | null }>('SELECT notify, push_prefs, push_zone FROM users WHERE id = $1', [userId]))[0];
  if (!u) return [];
  const until = new Date(now.getTime() + N.coming.days * DAY).toISOString();
  const from = now.toISOString();
  const [settings, events, sessions, classes, days, asked, backs, lessons] = await Promise.all([
    db.query<{ target_kind: string; target_id: string; setting: KeepUpSetting }>("SELECT target_kind, target_id, setting FROM keep_up_settings WHERE user_id = $1 AND target_kind IN ('event', 'course')", [userId]),
    db.query<{ id: string; host_id: string; starts_at: string | Date; paid: boolean }>(`SELECT e.id, e.host_id, e.starts_at, p.paid FROM yuh_event_people p JOIN yuh_events e ON e.id = p.event_id WHERE p.user_id = $1 AND p.going_at IS NOT NULL AND p.removed_at IS NULL AND e.cancelled_at IS NULL AND e.started_at IS NULL AND e.ended_at IS NULL AND e.starts_at > $2 AND e.starts_at <= $3 AND e.host_id <> $1 AND ${NOT_BLOCKED('e.host_id')}`, [userId, from, until]),
    db.query<{ id: string; experience_id: string; host_id: string; starts_at: string | Date; paid: boolean }>(`SELECT s.id, s.experience_id, x.host_id, s.starts_at, p.paid FROM explore_people p JOIN explore_sessions s ON s.id = p.session_id JOIN explore_experiences x ON x.id = s.experience_id WHERE p.user_id = $1 AND p.booked_at IS NOT NULL AND p.removed_at IS NULL AND s.cancelled_at IS NULL AND s.started_at IS NULL AND s.starts_at > $2 AND s.starts_at <= $3 AND x.host_id <> $1 AND ${NOT_BLOCKED('x.host_id')}`, [userId, from, until]),
    db.query<{ id: string; course_id: string; title: string; teacher_id: string; starts_at: string | Date; paid: boolean }>(`SELECT k.id, k.course_id, c.title, c.teacher_id, k.starts_at, e.order_id IS NOT NULL AS paid FROM learn_classes k JOIN learn_courses c ON c.id = k.course_id AND c.deleted_at IS NULL JOIN learn_enrolments e ON e.course_id = c.id AND e.user_id = $1 WHERE k.cancelled_at IS NULL AND k.started_at IS NULL AND k.starts_at > $2 AND k.starts_at <= $3 AND c.teacher_id <> $1 AND NOT EXISTS (SELECT 1 FROM learn_class_people p WHERE p.class_id = k.id AND p.user_id = $1 AND p.removed_at IS NOT NULL) AND ${NOT_BLOCKED('c.teacher_id')}`, [userId, from, until]),
    db.query<{ year: number; time_zone: string; remind: boolean; reminded_at: unknown; started_at: unknown; adult: boolean }>('SELECT p.year, p.time_zone, p.remind, p.reminded_at, p.started_at, u.age_checked_at IS NOT NULL AS adult FROM day_people p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1 AND p.year >= $2', [userId, now.getUTCFullYear()]),
    // "Remind me in 1 hour". A Live may be over by then, so only YuhShi itself can say it.
    db.query<{ id: string; kind: string; subject: string; actor_id: string | null; link: Link; remind_at: string | Date }>("SELECT id, kind, subject, actor_id, link, remind_at FROM notifications WHERE user_id = $1 AND remind_at > $2 AND kind NOT LIKE '%-live'", [userId, from]),
    db.query<{ call_id: string; with_id: string; at: string | Date }>(`SELECT call_id, with_id, at FROM call_backs WHERE user_id = $1 AND told_at IS NULL AND at > $2 AND ${NOT_BLOCKED('with_id')}`, [userId, from]),
    // Lessons with a tutor, for both of them.
    db.query<{ id: string; other: string; starts_at: string | Date; paid: boolean }>(`SELECT id, other, starts_at, paid FROM (SELECT id, CASE WHEN tutor_id = $1 THEN learner_id ELSE tutor_id END AS other, starts_at, order_id IS NOT NULL AS paid FROM tutor_lessons WHERE (tutor_id = $1 OR learner_id = $1) AND booked_at IS NOT NULL AND cancelled_at IS NULL AND started_at IS NULL AND starts_at > $2 AND starts_at <= $3) l WHERE ${NOT_BLOCKED('l.other')}`, [userId, from, until]),
  ]);
  const chosen = (kind: string, id: string) => settings.find((s) => s.target_kind === kind && s.target_id === id)?.setting;
  const rings = (s: KeepUpSetting, what: string) => deliveryFor(s, what, { now, quietHours: false, teen: false }) === 'now';
  const due: Due[] = [];
  const before = E.reminders.map((r) => r.minutesBefore);
  for (const e of events) {
    const s = chosen('event', e.id) ?? eventStart();
    if (!s.where.includes('phone')) continue;
    const hour = s.kinds['hour-before'] === 'now' ? [P.eventAlerts.hourBeforeMinutes] : [];
    for (const m of [...before, ...hour]) {
      const what = m === P.eventAlerts.hourBeforeMinutes ? 'hour-before' : m > P.eventAlerts.dayBeforeFromMinutes ? 'day-before' : 'starting';
      if (rings(s, what)) due.push({ kind: 'event-reminder', subject: e.id, at: ms(e.starts_at) - m * MIN, starts: ms(e.starts_at), host: e.host_id, paid: e.paid, link: { eventId: e.id }, open: { event: e.id } });
    }
  }
  for (const x of sessions) for (const m of before) due.push({ kind: 'explore-reminder', subject: x.id, at: ms(x.starts_at) - m * MIN, starts: ms(x.starts_at), host: x.host_id, paid: x.paid, link: { experienceId: x.experience_id }, open: { experience: x.experience_id } });
  for (const l of lessons) for (const m of before) due.push({ kind: 'tutoring-reminder', subject: l.id, at: ms(l.starts_at) - m * MIN, starts: ms(l.starts_at), host: l.other, paid: l.paid, link: {}, open: { lesson: l.id } });
  for (const k of classes) {
    const s = chosen('course', k.course_id);
    if (s && (!rings(s, 'live-classes') || !s.where.includes('phone'))) continue;
    for (const m of before) due.push({ kind: 'class-reminder', subject: k.id, at: ms(k.starts_at) - m * MIN, starts: ms(k.starts_at), host: k.teacher_id, paid: k.paid, link: { thing: { target: 'course', id: k.course_id, name: k.title } }, open: { course: k.course_id } });
  }
  for (const d of days) {
    const date = dayDate(d.year);
    const eve = new Date(ms(`${date}T00:00:00Z`) - D.before.reminder.daysBefore * DAY).toISOString().slice(0, 10);
    if (d.remind && !d.reminded_at) due.push({ kind: 'day-reminder', subject: String(d.year), at: momentIn(eve, D.before.reminder.hour, d.time_zone).getTime(), starts: dayTimes(d.year, d.time_zone).startsAt.getTime(), host: null, link: {}, open: { day: true } });
    if (d.adult && !d.started_at && now < dayTimes(d.year, d.time_zone).endsAt) due.push({ kind: 'day-started', subject: String(d.year), at: momentIn(date, D.started.hour, d.time_zone).getTime(), starts: dayTimes(d.year, d.time_zone).startsAt.getTime(), host: null, link: {}, open: { day: true } });
  }
  for (const c of backs) due.push({ kind: 'call-back', subject: c.call_id, at: ms(c.at), host: c.with_id, link: {}, open: { call: true } });
  for (const n of asked) due.push({ kind: n.kind as NotificationKind, subject: n.subject, at: ms(n.remind_at), host: n.actor_id, link: n.link, open: { note: n.id } });

  const prefs = pushPrefs(u.push_prefs);
  const away = await awayFor(db, userId);
  const ahead = due
    .filter((d) => (!d.host || d.paid || STILL.includes(d.kind) || !away.has(d.host)) && d.at > now.getTime() && d.at <= now.getTime() + N.coming.days * DAY && wants(u.notify, d.kind) && !prefs.calm.includes(d.kind) && mayAlert(d.kind, { mode: prefs.mode, quiet: isQuiet(prefs, clockIn(u.push_zone, new Date(d.at))), today: 0 }))
    .sort((a, b) => a.at - b.at)
    .slice(0, N.coming.most);
  const who = await people(db, [...new Set(ahead.map((d) => d.host).filter((x): x is string => !!x))], now);
  return ahead.map((d) => {
    const p = d.host ? who.get(d.host) : null;
    const at = new Date(d.at).toISOString();
    return { id: holdKey({ ...d, at }), kind: d.kind, subject: d.subject, at, ...(d.starts ? { starts: new Date(d.starts).toISOString() } : {}), title: line(lang, d, p?.displayName ?? (p?.username ? `@${p.username}` : null), prefs.names), open: d.open };
  });
}

/** What still waits for this person's answer: the service says so, not the notice. Newest first. */
const OPEN = `
  SELECT 'drop-ask' AS kind, d.id AS subject, d.starter_id AS actor, jsonb_build_object('dropId', d.id) AS link, p.asked_at AS at FROM drop_people p JOIN drops d ON d.id = p.drop_id WHERE p.user_id = $1 AND p.answer = 'asked' AND d.status IN ('gathering', 'live')
  UNION ALL SELECT 'duet-asked', video_id, maker_id, '{}', asked_at FROM duets WHERE creator_id = $1 AND status = 'waiting' AND asked_at IS NOT NULL
  UNION ALL SELECT 'show-asked', x.id, x.owner_id, '{}', min(k.asked_at) FROM exhibition_works k JOIN exhibitions x ON x.id = k.exhibition_id WHERE k.maker_id = $1 AND k.answer = 'waiting' GROUP BY x.id, x.owner_id
  UNION ALL SELECT 'turn', x.id, CASE WHEN x.asker_id = $1 THEN x.partner_id ELSE x.asker_id END, jsonb_build_object('exchangeId', x.id), coalesce((SELECT max(created_at) FROM exchange_turns t WHERE t.exchange_id = x.id), x.matched_at) FROM exchanges x WHERE x.status = 'active' AND x.due_at > $2 AND $1 IN (x.asker_id, x.partner_id)
    AND CASE WHEN x.capsule THEN NOT EXISTS (SELECT 1 FROM exchange_turns t WHERE t.exchange_id = x.id AND t.user_id = $1) ELSE CASE WHEN x.asker_id = $1 THEN 'asker' ELSE 'partner' END = ($3::text[])[1 + (SELECT count(*) FROM exchange_turns t WHERE t.exchange_id = x.id)] END
  UNION ALL SELECT 'turn-asked', x.id, x.asker_id, jsonb_build_object('exchangeId', x.id), x.created_at FROM exchanges x WHERE x.status = 'asked' AND x.asked_to = $1 AND x.due_at > $2
  UNION ALL SELECT 'comments-waiting', v.id, NULL, jsonb_build_object('videoId', v.id), max(c.at) FROM video_comments c JOIN video_posts v ON v.id = c.video_id WHERE v.owner_id = $1 AND v.status = 'posted' AND c.status = 'waiting' GROUP BY v.id
  UNION ALL SELECT 'spotlight', s.video_id, NULL, jsonb_build_object('videoId', s.video_id), s.asked_at FROM spotlight s JOIN video_posts v ON v.id = s.video_id WHERE v.owner_id = $1 AND v.status = 'posted' AND s.answer IS NULL AND s.removed_at IS NULL
  UNION ALL SELECT 'space-invite', a.space_id, a.by_id, jsonb_build_object('spaceId', a.space_id), a.at FROM yuh_space_asks a JOIN yuh_spaces s ON s.id = a.space_id AND s.deleted_at IS NULL WHERE a.user_id = $1 AND a.kind = 'invite' AND a.answered_at IS NULL
  UNION ALL SELECT 'space-request', a.space_id, a.user_id, jsonb_build_object('spaceId', a.space_id), a.at FROM yuh_space_asks a JOIN yuh_spaces s ON s.id = a.space_id AND s.deleted_at IS NULL JOIN yuh_space_members m ON m.space_id = s.id AND m.user_id = $1 AND m.role IN ('founder', 'owner', 'administrator', 'moderator') WHERE a.kind = 'request' AND a.answered_at IS NULL
  UNION ALL SELECT 'family-invite', 'family:' || owner_id, owner_id, '{}', at FROM pay_family WHERE member_id = $1 AND state = 'invited'
  UNION ALL SELECT 'keep-ask', asker_id, asker_id, '{}', at FROM keep_asks WHERE person_id = $1 AND no_at IS NULL
  UNION ALL SELECT 'gift-pass', 'gift-pass:' || order_id, giver_id, '{}', at FROM gift_passes WHERE receiver_id = $1 AND state = 'waiting' AND open_until > $2
  UNION ALL SELECT 'org-invite', 'org:' || p.org_id, o.user_id, '{}', p.at FROM org_people p JOIN org_people o ON o.org_id = p.org_id AND o.role = 'owner' AND o.state = 'in' WHERE p.user_id = $1 AND p.state = 'invited'
  UNION ALL SELECT CASE WHEN mine THEN 'order-check' ELSE 'order-answer' END, id, NULL, '{}', updated FROM (SELECT o.id, o.buyer_id = $1 AS mine, (SELECT max(at) FROM market_order_steps s WHERE s.order_id = o.id) AS updated FROM market_orders o WHERE (o.buyer_id = $1 AND o.step = 'delivered' AND o.kind <> 'work') OR (o.seller_id = $1 AND o.problem_at IS NOT NULL AND o.seller_answer IS NULL AND o.decision IS NULL AND o.money = 'held')) q
  UNION ALL SELECT 'group-answer', r.id, NULL, '{}', coalesce((SELECT max(c.clue_at) FROM group_people c WHERE c.group_id = r.id AND c.user_id <> $1), r.created_at) FROM group_rounds r JOIN group_people m ON m.group_id = r.id AND m.user_id = $1 AND m.left_at IS NULL WHERE r.due_at > $2 AND (
    (r.status = 'clues' AND m.clue_at IS NULL) OR (r.status = 'guesses' AND EXISTS (SELECT 1 FROM group_people c WHERE c.group_id = r.id AND c.user_id <> $1 AND c.left_at IS NULL AND c.clue_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM group_guesses g WHERE g.group_id = r.id AND g.of_id = c.user_id AND g.by_id = $1) AND ${NOT_BLOCKED('c.user_id')})))
  UNION ALL SELECT 'card-asked', k.id, k.word_by, '{}', coalesce((SELECT max(n.at) FROM notifications n WHERE n.user_id = $1 AND n.kind = 'card-asked' AND n.subject = k.id), k.made_at) FROM keepsakes k WHERE k.word IS NOT NULL AND k.word_by <> $1 AND ((k.a_id = $1 AND NOT k.a_yes) OR (k.b_id = $1 AND NOT k.b_yes))
  UNION ALL SELECT 'renew-fix', kind || ':' || item_id, NULL, '{}', coalesce(tried_at, told_at, ends_at) FROM pay_renewals WHERE user_id = $1 AND problem IS NOT NULL AND ends_at > $2
  UNION ALL SELECT 'survey-finish', id, NULL, '{}', started_at FROM survey_takes WHERE user_id = $1 AND state = 'started' AND until > $2
  UNION ALL SELECT 'survey-open', id, NULL, '{}', decided_at FROM surveys WHERE maker_id = $1 AND state = 'ready'
  UNION ALL SELECT 'licence-asked', id, asker_id, '{}', moved_at FROM market_licence_asks WHERE maker_id = $1 AND state = 'asked'
  UNION ALL SELECT 'licence-priced', id, maker_id, '{}', moved_at FROM market_licence_asks WHERE asker_id = $1 AND state = 'priced' AND good_until > $2
  UNION ALL SELECT 'work-asked', id, buyer_id, '{}', moved_at FROM work_jobs WHERE seller_id = $1 AND state = 'asked'
  UNION ALL SELECT 'work-quoted', id, seller_id, '{}', moved_at FROM work_jobs WHERE buyer_id = $1 AND state = 'quoted' AND quote_until > $2
  UNION ALL SELECT CASE WHEN j.seller_id = $1 THEN 'work-stop' WHEN o.step = 'delivered' THEN 'work-check' ELSE 'work-date' END, j.id, CASE WHEN j.seller_id = $1 THEN j.buyer_id ELSE j.seller_id END, '{}', max(j.moved_at) FROM work_stages s JOIN work_jobs j ON j.id = s.job_id JOIN market_orders o ON o.id = s.order_id
    WHERE (j.buyer_id = $1 AND (o.step = 'delivered' AND o.problem_at IS NULL OR o.step IN ('accepted', 'in-progress') AND s.new_due_at IS NOT NULL)) OR (j.seller_id = $1 AND o.step IN ('accepted', 'in-progress') AND s.cancel_asked IS NOT NULL) GROUP BY 1, 2, 3`;

export async function waitingOn(db: Db, userId: string, now: Date) {
  const rows = await db.query<{ kind: string; subject: string; actor: string | null; link: Link; at: string | Date }>(`SELECT q.* FROM (${OPEN}) q WHERE q.at IS NOT NULL AND (q.actor IS NULL OR ${NOT_BLOCKED('q.actor')}) AND (q.actor IS NULL OR q.kind = ANY($4::text[]) OR ${notAway('$1', 'q.actor')}) ORDER BY q.at DESC, q.kind, q.subject LIMIT ${N.waiting.most}`, [userId, now.toISOString(), exchanges.turns.order.map((o) => o[0]), STILL]);
  const who = await people(db, [...new Set(rows.map((r) => r.actor).filter((x): x is string => !!x))], now);
  return rows.map((r) => ({ id: `wait:${r.kind}:${r.subject}:${r.actor ?? ''}`, kind: r.kind, subject: r.subject, at: new Date(r.at).toISOString(), unread: false, others: 0, link: r.link, person: r.actor ? (who.get(r.actor) ?? null) : null, actions: [], why: null, remindAt: null }));
}

export function comingModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get<{ Querystring: { lang?: string } }>('/v1/me/coming', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const lang = LANGUAGES.some((l) => l.code === req.query.lang) ? req.query.lang! : 'en';
      // Never on a shared device, like every alert.
      const shared = (await ctx.db.query<{ shared: boolean }>('SELECT shared FROM sessions WHERE id = $1', [s.sessionId]))[0]?.shared;
      return reply.send({ ok: true, shared: !!shared, coming: shared ? [] : await comingFor(ctx.db, s.userId, lang, ctx.now()), alarms: shared ? [] : await alarmsOf(ctx.db, s.userId, lang, ctx.now()) });
    });
    // A phone app that has them ready says which: those reminders are then not sent to it too.
    app.post<{ Body: { keeps?: unknown } }>('/v1/me/coming/kept', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const k = req.body?.keeps;
      if (!Array.isArray(k) || k.length > N.coming.most || !k.every((x) => typeof x === 'string' && /^[a-z-]{1,40}\|[^|]{1,120}\|\d{1,12}$/.test(x))) return fail(reply, 'invalid', 'Say which dates this device keeps.');
      // A browser can't promise to ring them, so it always gets the reminder.
      await ctx.db.query("UPDATE push_devices SET keeps = $2 WHERE session_id = $1 AND kind <> 'web'", [s.sessionId, JSON.stringify(k)]);
      return reply.send({ ok: true });
    });
    app.get('/v1/me/waiting', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      return s ? reply.send({ ok: true, items: await waitingOn(ctx.db, s.userId, ctx.now()) }) : reply;
    });
  };
}
