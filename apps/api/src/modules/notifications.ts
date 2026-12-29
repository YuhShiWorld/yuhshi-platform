import type { FastifyInstance } from 'fastify';
import { notice as NOTICE } from '@yuhshi/registers/notice';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { grouped, notifications as N, NOTIFICATION_KINDS, wants, type NotificationKind } from '@yuhshi/registers/notifications';
import { deliveryFor, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { eventStart, push as P, pushPrefs, startSetting } from '@yuhshi/registers/push';
import { requireUser } from '../auth';
import { isAway, STILL } from '../kindly';
import { underFor } from '../cause';
import { fail, type AppContext } from '../server';
import { actionsFor, lessFor } from './notice-actions';
import { people } from './posts';

/**
 * Notifications (owner, 2026-12-09; registers/notifications.v1.json): replies, mentions, YuhShi turns, stamps and
 * comments waiting, each switchable in Settings › Notifications. Never popularity, never from blocked people, kept
 * 90 days. Shown in YuhShi, and as alerts on
 * the devices the person chose (modules/push.ts).
 */
const DAY = 86_400_000;
/** The one line for several Keep ups that are Live at once. */
export const SEVERAL = 'live';

/** What a Keep up round-up holds: the kind of thing and its id. */
export type News = [kind: string, id: string, ...what: string[]];
export type Link = { videoId?: string; commentId?: string; exchangeId?: string; country?: string; eventId?: string; experienceId?: string; spaceId?: string; /** The part of YuhShi that isn't working, when it worked again, and whether something still needs them. */ part?: string; back?: string; needs?: boolean; discussionId?: string; kinId?: string; /** The YuhKin post someone answered. */ postId?: string; pubId?: string; /** A YuhDrop that asks this person. */ dropId?: string; /** YuhChat with this person. */ chatWith?: string; /** A YuhSupport case of yours. */ supportId?: string; /** A Keep up round-up. */ news?: News[]; /** A YuhKin, a YuhSpace, a YuhCourse, a shop… (keep-up-things.ts). */ thing?: { target: string; id: string; name: string | null; interest?: string; item?: string }; live?: 'yes'; /** A Gift Circle. */ circleId?: string };

/** Why someone got a Keep up notice: the level they chose then, and the kind of thing; or the first one, or a round-up. */
export type Why = { because: 'everything' | 'choice' | 'live-only' | 'first' | 'round-up' | 'invited' | 'important' | 'event' | 'thing'; what?: string };

/** Which of an event's own kinds a notice is. The reminder a day before and the one just before are one notice elsewhere. */
async function eventKind(db: Db, kind: string, eventId: string, now: Date): Promise<string> {
  if (kind === 'event-changed') return 'changes';
  if (kind === 'event-recording') return 'recordings';
  if (kind === 'event-live') return 'starting';
  const at = (await db.query<{ starts_at: string | Date }>('SELECT starts_at FROM yuh_events WHERE id = $1', [eventId]))[0]?.starts_at;
  return at && new Date(at).getTime() - now.getTime() > P.eventAlerts.dayBeforeFromMinutes * 60_000 ? 'day-before' : 'starting';
}

/** A place at an event or an experience that this person paid for. */
async function paidPlace(db: Db, userId: string, kind: string, subject: string, link?: Link): Promise<boolean> {
  if (link?.eventId && kind.startsWith('event-')) return (await db.query('SELECT 1 FROM yuh_event_people WHERE event_id = $1 AND user_id = $2 AND paid', [link.eventId, userId])).length > 0;
  if (kind.startsWith('explore-')) return (await db.query('SELECT 1 FROM explore_people WHERE session_id = $1 AND user_id = $2 AND paid', [subject, userId])).length > 0;
  if (kind.startsWith('tutoring-')) return (await db.query('SELECT 1 FROM tutor_lessons WHERE id = $1 AND (learner_id = $2 OR tutor_id = $2) AND order_id IS NOT NULL', [subject, userId])).length > 0;
  return kind.startsWith('class-') && (await db.query('SELECT 1 FROM learn_classes k JOIN learn_enrolments e ON e.course_id = k.course_id WHERE k.id = $1 AND e.user_id = $2 AND e.order_id IS NOT NULL', [subject, userId])).length > 0;
}

/** Adds a notification if the person wants this kind and nobody involved is blocked either way. */
export async function notify(db: Db, o: { userId: string; kind: NotificationKind; subject: string; actorId?: string | null; link?: Link; why?: Why; /** The one Live a week its host marked as important (modules/important-live.ts). */ important?: boolean; /** Where it goes, when the sender has the setting already. */ where?: readonly string[]; now: Date }): Promise<boolean> {
  if (o.actorId && o.actorId === o.userId) return false;
  const u = (await db.query<{ notify: Record<string, boolean> | null; push_prefs: unknown }>('SELECT notify, push_prefs FROM users WHERE id = $1', [o.userId]))[0];
  if (!u || !wants(u.notify, o.kind)) return false;
  if (o.actorId) {
    const blocked = await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [o.userId, o.actorId]);
    if (blocked.length) return false;
    // Someone they don't want to be reminded of (kindly.ts). What they paid for is still told: money is in it.
    if (!STILL.includes(o.kind) && (await isAway(db, o.userId, o.actorId)) && !(await paidPlace(db, o.userId, o.kind, o.subject, o.link))) return false;
  }
  // What Keep up settings say about this person (rule "keep-up-settings"): not at all, only in YuhShi, or as an alert too.
  let inApp = true;
  let alert = true;
  let why = o.why ?? null;
  if (o.where) [inApp, alert] = [o.where.includes('app'), o.where.includes('phone')];
  if (!inApp && !alert) return false;
  // A YuhEvent they are going to follows its own alerts (improvement 10); no setting: as every event starts.
  if (o.link?.eventId && o.kind.startsWith('event-')) {
    const what = why?.what ?? (await eventKind(db, o.kind, o.link.eventId, o.now));
    const s = (await db.query<{ setting: KeepUpSetting }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'event' AND target_id = $2", [o.userId, o.link.eventId]))[0]?.setting ?? eventStart();
    const on = deliveryFor(s, what, { now: o.now, quietHours: false, teen: false }) === 'now';
    // Money is in it: a change or a cancelled event always reaches someone with a ticket.
    const must = what === 'changes' && (await db.query('SELECT 1 FROM yuh_event_people WHERE event_id = $1 AND user_id = $2 AND paid', [o.link.eventId, o.userId])).length > 0;
    if (!on && !must) return false;
    why = { because: 'event', what };
  }
  if (o.actorId && (o.kind === 'pub-live' || o.kind === 'keep-up-new')) {
    const keeps = (await db.query('SELECT 1 FROM keep_up WHERE user_id = $1 AND creator_id = $2', [o.userId, o.actorId])).length > 0;
    // Never set for this person: their own start for new Keep ups. An invitation from someone else has no setting.
    const s = (await db.query<{ setting: KeepUpSetting }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'person' AND target_id = $2", [o.userId, o.actorId]))[0]?.setting ?? (keeps ? startSetting(pushPrefs(u.push_prefs).start) : undefined);
    if (o.kind === 'pub-live' && s) {
      const t = deliveryFor(s, 'live', { now: o.now, quietHours: false, teen: false });
      // An important Live also reaches people who hear of Live in a round-up; never Nothing, a pause, or Live not chosen.
      if (t !== 'now' && !(o.important && t)) return false;
      if (t !== 'now') why = { because: 'important', what: 'live' };
    }
    if (o.kind === 'pub-live' && !why) {
      why = keeps ? { because: s && s.level !== 'nothing' ? (s.level as Why['because']) : 'choice', what: 'live' } : { because: 'invited' };
    }
    if (s) [inApp, alert] = [s.where.includes('app'), s.where.includes('phone')];
    if (!inApp && !alert) return false;
  }
  const at = o.now.toISOString();
  // A part of YuhShi this can't do without isn't working: one line says so, and this stands under it (cause.ts).
  const under = await underFor(db, o.userId, o.kind, o.now);
  if (under) alert = false;
  await db.query('INSERT INTO notifications (id, user_id, kind, subject, actor_id, link, at, read_at, push, under, why) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $11, $10)', [newId('event', o.now.getTime()), o.userId, o.kind, o.subject, o.actorId ?? null, JSON.stringify(o.link ?? {}), at, inApp ? null : at, alert ? 'wait' : 'none', why ? JSON.stringify(why) : null, under]);
  return true;
}

/** A block clears what the blocked person caused, both ways. */
export async function clearBetween(db: Db, a: string, b: string): Promise<void> {
  await db.query('DELETE FROM notifications WHERE (user_id = $1 AND actor_id = $2) OR (user_id = $2 AND actor_id = $1)', [a, b]);
  // A block ends Keep up both ways too, so nothing started in a call (or anywhere) outlives it (owner, 2026-12-10).
  await db.query('DELETE FROM keep_up WHERE (user_id = $1 AND creator_id = $2) OR (user_id = $2 AND creator_id = $1)', [a, b]);
}

/** Notifications older than the register's 90 days are deleted. */
export async function sweepNotifications(ctx: AppContext): Promise<{ removed: number }> {
  const before = new Date(ctx.now().getTime() - N.keepDays * DAY).toISOString();
  return { removed: (await ctx.db.query('DELETE FROM notifications WHERE at < $1 RETURNING id', [before])).length };
}

/** Alerts this person has opened or put away elsewhere, so other devices can take them off the screen: the newest first. */
export async function goneFor(db: Db, userId: string, now: Date): Promise<string[]> {
  const rows = await db.query<{ id: string }>('SELECT id FROM notifications WHERE user_id = $1 AND alerted_at IS NOT NULL AND read_at > alerted_at AND read_at > $2 ORDER BY read_at DESC, id LIMIT $3', [userId, new Date(now.getTime() - NOTICE.everywhere.forDays * 86_400_000).toISOString(), NOTICE.everywhere.most]);
  // "Several are Live" is one alert for all of them.
  const live = await db.query("SELECT 1 FROM notifications n JOIN pub_streams p ON p.id = n.link->>'pubId' AND p.ended_at IS NULL WHERE n.user_id = $1 AND n.kind = 'pub-live' AND n.read_at IS NULL LIMIT 1", [userId]);
  return [...rows.map((r) => r.id), ...(live.length ? [] : [SEVERAL])];
}
export function notificationsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get('/v1/notifications', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const rows = await ctx.db.query<{ id: string; kind: string; subject: string; actor_id: string | null; link: Link; at: string | Date; read_at: string | Date | null; remind_at: string | Date | null; remind_wifi: boolean; under: string | null; why: Why | null; still: boolean | null }>(
        `SELECT n.*, p.id IS NOT NULL AND p.ended_at IS NULL AS still FROM notifications n LEFT JOIN pub_streams p ON n.kind = 'pub-live' AND p.id = n.link->>'pubId' WHERE n.user_id = $1
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE n.actor_id IS NOT NULL AND ((b.blocker_id = $1 AND b.blocked_id = n.actor_id) OR (b.blocker_id = n.actor_id AND b.blocked_id = $1)))
           -- A Live that ended before it was opened leaves the list: there is nothing left to join, and a recording is only its host's.
           AND NOT (n.kind = 'pub-live' AND n.read_at IS NULL AND p.ended_at IS NOT NULL)
         ORDER BY n.at DESC, n.id DESC LIMIT 300`,
        [userId],
      );
      // What stands under one cause isn't a line of its own; it comes with that line.
      const held = rows.filter((r) => r.under);
      let items = grouped(rows.filter((r) => !r.under).map((r) => ({ id: r.id, kind: r.kind, subject: r.subject, actor: r.actor_id, link: r.link, why: r.why, live: r.still === true, remindAt: r.remind_at ? new Date(r.remind_at).toISOString() : null, wifi: r.remind_wifi, at: new Date(r.at).toISOString(), readAt: r.read_at ? new Date(r.read_at).toISOString() : null })));
      // Several Keep ups Live at once are one line, never how many (Keep up settings, improvement 28).
      const live = items.filter((i) => i.kind === 'pub-live' && i.live);
      if (live.length > 1) items = items.filter((i) => i === live[0] || !live.includes(i));
      const may = await actionsFor(ctx.db, userId, items.map((i) => ({ id: i.id, kind: i.kind, actor: i.actor, link: i.link, live: i.live })));
      const less = await lessFor(ctx.db, userId, items.map((i) => ({ id: i.id, kind: i.kind, actor: i.actor, link: i.link, why: i.why })));
      const who = await people(ctx.db, [...new Set([...items.map((i) => i.actor), ...held.map((h) => h.actor_id)].filter((x): x is string => !!x))], now);
      return reply.send({
        ok: true,
        // Opened on another device: this one takes their alerts off its screen.
        gone: await goneFor(ctx.db, userId, now),
        unread: items.filter((i) => i.unread).length,
        items: items.map((i) => (live.length > 1 && i === live[0]
          ? { id: SEVERAL, kind: i.kind, subject: SEVERAL, at: i.at, unread: live.some((x) => x.unread), others: 0, several: true, link: {}, person: null, actions: [], why: null, remindAt: null }
          : { id: i.id, kind: i.kind, subject: i.subject, at: i.at, unread: i.unread, others: i.others, link: i.link, ...(i.kind === 'service-trouble' ? { held: held.filter((h) => h.under === i.id).slice(0, NOTICE.waiting.most).map((h) => ({ id: h.id, kind: h.kind, subject: h.subject, at: new Date(h.at).toISOString(), unread: !h.read_at, others: 0, link: h.link, person: h.actor_id ? (who.get(h.actor_id) ?? null) : null, actions: [], why: h.why, remindAt: null })) } : {}), person: i.actor ? (who.get(i.actor) ?? null) : null, actions: may.get(i.id) ?? [], why: i.why, fewer: less.has(i.id), remindAt: i.remindAt, ...(i.wifi ? { remindWifi: true } : {}) })),
      });
    });

    // Read: one thing (all its rows), or everything.
    app.post<{ Body: { subject?: unknown; all?: unknown } }>('/v1/notifications/read', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now().toISOString();
      if (req.body?.all === true) await ctx.db.query('UPDATE notifications SET read_at = $2 WHERE user_id = $1 AND read_at IS NULL', [userId, now]);
      else if (req.body?.subject === SEVERAL) await ctx.db.query("UPDATE notifications SET read_at = $2 WHERE user_id = $1 AND kind = 'pub-live' AND read_at IS NULL", [userId, now]);
      else if (typeof req.body?.subject === 'string') await ctx.db.query('UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND subject = $2 AND read_at IS NULL', [userId, req.body.subject, now]);
      else return fail(reply, 'invalid', 'Choose what to mark as read.');
      return reply.send({ ok: true });
    });

    app.get('/v1/me/notification-settings', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const u = (await ctx.db.query<{ notify: Record<string, boolean> | null }>('SELECT notify FROM users WHERE id = $1', [userId]))[0];
      return reply.send({ ok: true, settings: Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k, wants(u?.notify, k)])) });
    });

    app.post<{ Body: Record<string, unknown> }>('/v1/me/notification-settings', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const u = (await ctx.db.query<{ notify: Record<string, boolean> | null }>('SELECT notify FROM users WHERE id = $1', [userId]))[0];
      const next: Record<string, boolean> = { ...(u?.notify ?? {}) };
      for (const k of NOTIFICATION_KINDS) if (typeof req.body?.[k] === 'boolean') next[k] = req.body[k] as boolean;
      await ctx.db.query('UPDATE users SET notify = $2 WHERE id = $1', [userId, JSON.stringify(next)]);
      return reply.send({ ok: true, settings: Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k, wants(next, k)])) });
    });
  };
}
