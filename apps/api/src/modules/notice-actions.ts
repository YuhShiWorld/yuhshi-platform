import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { LANGUAGES, words } from '@yuhshi/i18n';
import type { KeepUpSetting } from '@yuhshi/registers/keepup';
import { actionsOf, clockIn, isQuiet, push as P, pushPrefs, startSetting, type AlertAction } from '@yuhshi/registers/push';
import { video } from '@yuhshi/registers/video';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { applyListOp } from './lists';
import type { Link } from './notifications';
import { people } from './posts';

/**
 * Buttons on alerts and under More on a notice (Keep up settings, improvement 21, LOCKED; registers/push.v1.json
 * actions): Join opens the Live, and "Remind me in 1 hour", "Save to Watch later" and "Pause {name} for a day" work
 * without opening YuhShi. Each does what the same choice does inside YuhShi, for the notice's own reader only.
 */
type Notice = { id: string; kind: string; actor: string | null; link: Link; /** A YuhPub that is still Live. */ live?: boolean };
const SAVES: readonly string[] = video.lists.formats;

/** The first video of a notice that a list can hold; a YuhYarn goes after its day, so it is not kept for later. */
const videosOf = (n: Pick<Notice, 'link'>) => (n.link.news ?? []).filter((x) => x[0] === 'video').map((x) => x[1]);

/** The buttons that make sense for each notice now, for this person. */
export async function actionsFor(db: Db, userId: string, notices: Notice[]): Promise<Map<string, AlertAction[]>> {
  const some = notices.filter((n) => actionsOf(n.kind).length);
  if (!some.length) return new Map();
  const keeps = new Set((await db.query<{ creator_id: string }>('SELECT creator_id FROM keep_up WHERE user_id = $1 AND creator_id = ANY($2)', [userId, some.map((n) => n.actor).filter(Boolean)])).map((k) => k.creator_id));
  const ids = some.flatMap(videosOf);
  const kept = new Set(ids.length ? (await db.query<{ id: string }>("SELECT id FROM video_posts WHERE id = ANY($1) AND status = 'posted' AND format = ANY($2) AND format <> 'yarns'", [ids, SAVES])).map((v) => v.id) : []);
  return new Map(some.map((n) => [n.id, actionsOf(n.kind).filter((a) => {
    if (a === 'pause') return !!n.actor && keeps.has(n.actor);
    if (a === 'watch-later') return videosOf(n).some((v) => kept.has(v));
    // A Live that has ended has nothing to join or come back to.
    if (n.kind === 'pub-live') return n.live !== false;
    return true;
  })]));
}

/** The words on a button. With names switched off in alerts, nobody is named. */
export function actionWords(lang: string, a: AlertAction, name: string | null): string {
  const w = words(lang);
  return a === 'pause' && name ? w.t('notice.do.pauseName' as never, { name } as never) : w.t(`notice.do.${a}` as never);
}

/** Every minute: notices whose hour has passed come back as new, unless what they were about has ended. */
export async function sendReminders(ctx: AppContext): Promise<{ back: number }> {
  const now = ctx.now().toISOString();
  await ctx.db.query("DELETE FROM notifications n USING pub_streams p WHERE n.remind_at <= $1 AND n.kind = 'pub-live' AND p.id = n.link->>'pubId' AND p.ended_at IS NOT NULL", [now]);
  return { back: (await ctx.db.query("UPDATE notifications SET remind_at = NULL, reminded = true, at = $1, read_at = NULL, push = 'wait' WHERE remind_at <= $1 RETURNING id", [now])).length };
}

export function noticeActionsModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    app.post<{ Params: { id: string }; Body: { action?: unknown; lang?: unknown } }>('/v1/notifications/:id/act', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now();
      const n = (await db.query<{ id: string; kind: string; subject: string; actor_id: string | null; link: Link; ended: boolean }>("SELECT n.*, p.ended_at IS NOT NULL AS ended FROM notifications n LEFT JOIN pub_streams p ON n.kind = 'pub-live' AND p.id = n.link->>'pubId' WHERE n.id = $1 AND n.user_id = $2", [req.params.id, me]))[0];
      if (!n) return fail(reply, 'notFound', 'This notice isn’t available any more.');
      const lang = LANGUAGES.some((l) => l.code === req.body?.lang) ? (req.body!.lang as string) : 'en';
      const w = words(lang);
      const said = (key: string, vars: Record<string, string> = {}) => w.t(`notice.done.${key}` as never, vars as never);
      const action = req.body?.action as AlertAction;
      const may = (await actionsFor(db, me, [{ id: n.id, kind: n.kind, actor: n.actor_id, link: n.link, live: !n.ended }])).get(n.id) ?? [];
      if (action === 'join' || !may.includes(action)) return fail(reply, 'conflict', n.ended ? 'This Live has ended.' : 'This can’t be done for this notice any more.');
      const read = () => db.query('UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND kind = $4 AND subject = $2 AND read_at IS NULL', [me, n.subject, now.toISOString(), n.kind]);

      if (action === 'remind-1h') {
        const at = new Date(now.getTime() + P.actions.remindMinutes * 60_000);
        await read();
        await db.query("UPDATE notifications SET remind_at = $2, push = CASE WHEN push = 'wait' THEN 'none' ELSE push END WHERE id = $1", [n.id, at.toISOString()]);
        const u = (await db.query<{ push_prefs: unknown; push_zone: string | null }>('SELECT push_prefs, push_zone FROM users WHERE id = $1', [me]))[0]!;
        const quiet = isQuiet(pushPrefs(u.push_prefs), clockIn(u.push_zone, at).hour);
        return reply.send({ ok: true, said: said(quiet ? 'remindQuiet' : 'remind', { time: new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit', timeZone: u.push_zone ?? 'UTC' }).format(at) }), remindAt: at.toISOString() });
      }

      if (action === 'watch-later') {
        const r = await db.transaction(async (tx) => {
          let last: Awaited<ReturnType<typeof applyListOp>> | null = null;
          for (const v of videosOf(n)) {
            last = await applyListOp(ctx, tx, me, { type: 'list.saved', subject: me, opId: newId('operation', now.getTime()), payload: { list: 'later', video: v } });
            if (!('refused' in last)) return last;
          }
          return last;
        });
        if (!r || 'refused' in r) return fail(reply, 'conflict', (r && 'refused' in r && r.refused.state === 'failed' && r.refused.message) || 'This video isn’t available.');
        await read();
        return reply.send({ ok: true, said: said('watch-later') });
      }

      // Pause: for a day, on top of whatever they had chosen; the person is never told.
      const until = new Date(now.getTime() + P.actions.pauseDays * 86_400_000).toISOString();
      const was = (await db.query<{ setting: KeepUpSetting }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'person' AND target_id = $2", [me, n.actor_id]))[0]?.setting ?? startSetting(pushPrefs((await db.query<{ push_prefs: unknown }>('SELECT push_prefs FROM users WHERE id = $1', [me]))[0]?.push_prefs).start);
      // A longer pause already chosen stays.
      const pausedUntil = was.pausedUntil && was.pausedUntil > until ? was.pausedUntil : until;
      await db.query("INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, 'person', $2, $3, $4) ON CONFLICT (user_id, target_kind, target_id) DO UPDATE SET setting = $3, updated_at = $4", [me, n.actor_id, JSON.stringify({ ...was, pausedUntil }), now.toISOString()]);
      await read();
      const p = (await people(db, [n.actor_id!], now)).get(n.actor_id!);
      return reply.send({ ok: true, said: said('pause', { name: p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone')) }) });
    });
  };
}
