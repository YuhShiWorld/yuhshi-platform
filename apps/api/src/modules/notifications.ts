import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { grouped, notifications as N, NOTIFICATION_KINDS, wants, type NotificationKind } from '@yuhshi/registers/notifications';
import { deliveryFor, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { people } from './posts';

/**
 * Notifications (owner, 2026-12-09; registers/notifications.v1.json): replies, mentions, YuhShi turns, stamps and
 * comments waiting, each switchable in Settings › Notifications. Never popularity, never from blocked people, kept
 * 90 days. Shown in YuhShi, and as alerts on
 * the devices the person chose (modules/push.ts).
 */
const DAY = 86_400_000;

/** What a Keep up round-up holds: the kind of thing and its id. */
export type News = [kind: string, id: string];
export type Link = { videoId?: string; commentId?: string; exchangeId?: string; country?: string; eventId?: string; experienceId?: string; spaceId?: string; discussionId?: string; kinId?: string; pubId?: string; /** YuhChat with this person. */ chatWith?: string; /** A YuhSupport case of yours. */ supportId?: string; /** A Keep up round-up. */ news?: News[] };

/** Adds a notification if the person wants this kind and nobody involved is blocked either way. */
export async function notify(db: Db, o: { userId: string; kind: NotificationKind; subject: string; actorId?: string | null; link?: Link; now: Date }): Promise<boolean> {
  if (o.actorId && o.actorId === o.userId) return false;
  const u = (await db.query<{ notify: Record<string, boolean> | null }>('SELECT notify FROM users WHERE id = $1', [o.userId]))[0];
  if (!u || !wants(u.notify, o.kind)) return false;
  if (o.actorId) {
    const blocked = await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [o.userId, o.actorId]);
    if (blocked.length) return false;
  }
  // What Keep up settings say about this person (rule "keep-up-settings"): not at all, only in YuhShi, or as an alert too.
  let inApp = true;
  let alert = true;
  if (o.actorId && (o.kind === 'pub-live' || o.kind === 'keep-up-new')) {
    const s = (await db.query<{ setting: KeepUpSetting }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'person' AND target_id = $2", [o.userId, o.actorId]))[0]?.setting;
    if (o.kind === 'pub-live' && s && deliveryFor(s, 'live', { now: o.now, quietHours: false, teen: false }) !== 'now') return false;
    if (s) [inApp, alert] = [s.where.includes('app'), s.where.includes('phone')];
    if (!inApp && !alert) return false;
  }
  const at = o.now.toISOString();
  await db.query('INSERT INTO notifications (id, user_id, kind, subject, actor_id, link, at, read_at, push) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [newId('event', o.now.getTime()), o.userId, o.kind, o.subject, o.actorId ?? null, JSON.stringify(o.link ?? {}), at, inApp ? null : at, alert ? 'wait' : 'none']);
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

export function notificationsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get('/v1/notifications', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await ctx.db.query<{ id: string; kind: string; subject: string; actor_id: string | null; link: Link; at: string | Date; read_at: string | Date | null }>(
        `SELECT n.* FROM notifications n WHERE n.user_id = $1
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE n.actor_id IS NOT NULL AND ((b.blocker_id = $1 AND b.blocked_id = n.actor_id) OR (b.blocker_id = n.actor_id AND b.blocked_id = $1)))
         ORDER BY n.at DESC LIMIT 300`,
        [userId],
      );
      const items = grouped(rows.map((r) => ({ id: r.id, kind: r.kind, subject: r.subject, actor: r.actor_id, link: r.link, at: new Date(r.at).toISOString(), readAt: r.read_at ? new Date(r.read_at).toISOString() : null })));
      const who = await people(ctx.db, [...new Set(items.map((i) => i.actor).filter((x): x is string => !!x))], ctx.now());
      return reply.send({
        ok: true,
        unread: items.filter((i) => i.unread).length,
        items: items.map((i) => ({ id: i.id, kind: i.kind, subject: i.subject, at: i.at, unread: i.unread, others: i.others, link: i.link, person: i.actor ? (who.get(i.actor) ?? null) : null })),
      });
    });

    // Read: one thing (all its rows), or everything.
    app.post<{ Body: { subject?: unknown; all?: unknown } }>('/v1/notifications/read', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now().toISOString();
      if (req.body?.all === true) await ctx.db.query('UPDATE notifications SET read_at = $2 WHERE user_id = $1 AND read_at IS NULL', [userId, now]);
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
