import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { LANGUAGES, words } from '@yuhshi/i18n';
import { keepUp, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { mayCalm, notice as NOTICE, stepDown, type Step } from '@yuhshi/registers/notice';
import { actionsOf, clockIn, eventStart, isQuiet, isThing, push as P, pushPrefs, startSetting, thingStart, type PushPrefs, type AlertAction } from '@yuhshi/registers/push';
import { video } from '@yuhshi/registers/video';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { applyListOp } from './lists';
import type { Link, Why } from './notifications';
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

type About = { kind: string; actor: string | null; link: Link; why: Why | null };
type Less = { target: string; id: string; was: KeepUpSetting | null; set: KeepUpSetting; to: Step; what: string } | { calm: string };
type Settings = ReadonlyMap<string, KeepUpSetting>;
/**
 * "Fewer like this" for one notice: that kind from that person, event or place one step less often, or that kind of
 * notice without an alert. Null where it can't come any less, or never may (registers/notice.v1.json fewer).
 */
export function lessOf(n: About, prefs: PushPrefs, settings: Settings): Less | null {
  if (!mayCalm(n.kind)) return null;
  const what = n.why?.what;
  const thing = n.link.thing;
  const [target, id] = n.why?.because === 'event' ? ['event', n.link.eventId] : n.why?.because === 'thing' ? [thing?.target, thing?.id] : ['everything', 'choice', 'live-only', 'important'].includes(n.why?.because ?? '') ? ['person', n.actor] : [null, null];
  if (target && id && what && (target === 'event' || target === 'person' || isThing(target))) {
    const was = settings.get(`${target}:${id}`) ?? null;
    const now = was ?? (target === 'event' ? eventStart() : target === 'person' ? startSetting(prefs.start) : isThing(target) ? thingStart(target) : null)!;
    const next = stepDown(now, what, keepUp.liveKinds);
    if (!next) return null;
    // An event's own alerts are on or off: there is no round-up of them.
    const to: Step = target === 'event' ? 'off' : next.to;
    return { target, id, was, set: { ...next.setting, kinds: { ...next.setting.kinds, [what]: to } }, to, what };
  }
  // Nothing of one person's may quieten everyone's: their first new thing, an invitation to a Live.
  if (['pub-live', 'keep-up-new', 'keep-up-thing'].includes(n.kind)) return null;
  return prefs.calm.includes(n.kind) ? null : { calm: n.kind };
}
/** Everything needed to say what could come less often, for several notices at once. */
export async function lessFor(db: Db, userId: string, notices: (About & { id: string })[]): Promise<Map<string, Less>> {
  const prefs = pushPrefs((await db.query<{ push_prefs: unknown }>('SELECT push_prefs FROM users WHERE id = $1', [userId]))[0]?.push_prefs);
  const ids = [...new Set(notices.flatMap((n) => [n.actor, n.link.eventId, n.link.thing?.id]).filter((x): x is string => !!x))];
  const settings = new Map((ids.length ? await db.query<{ target_kind: string; target_id: string; setting: KeepUpSetting }>('SELECT target_kind, target_id, setting FROM keep_up_settings WHERE user_id = $1 AND target_id = ANY($2)', [userId, ids]) : []).map((s) => [`${s.target_kind}:${s.target_id}`, s.setting]));
  return new Map(notices.flatMap((n) => {
    const l = lessOf(n, prefs, settings);
    return l ? [[n.id, l] as const] : [];
  }));
}
/** What a button did, so Undo can put it back while it still stands as it was left. */
type Did = { until: string; reads?: string[]; remind?: string; later?: string[]; target?: string; id?: string; was?: KeepUpSetting | null; set?: KeepUpSetting; calm?: string };
const SET = "INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, target_kind, target_id) DO UPDATE SET setting = $4, updated_at = $5";
const setCalm = (db: Db, userId: string, kind: string, on: boolean) => db.transaction(async (tx) => {
  const p = pushPrefs((await tx.query<{ push_prefs: unknown }>('SELECT push_prefs FROM users WHERE id = $1 FOR UPDATE', [userId]))[0]?.push_prefs);
  await tx.query('UPDATE users SET push_prefs = $2 WHERE id = $1', [userId, JSON.stringify(pushPrefs({ calm: on ? [...p.calm, kind] : p.calm.filter((k) => k !== kind) }, p))]);
});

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
      const n = (await db.query<{ id: string; kind: string; subject: string; actor_id: string | null; link: Link; why: Why | null; ended: boolean }>("SELECT n.*, p.ended_at IS NOT NULL AS ended FROM notifications n LEFT JOIN pub_streams p ON n.kind = 'pub-live' AND p.id = n.link->>'pubId' WHERE n.id = $1 AND n.user_id = $2", [req.params.id, me]))[0];
      if (!n) return fail(reply, 'notFound', 'This notice isn’t available any more.');
      const lang = LANGUAGES.some((l) => l.code === req.body?.lang) ? (req.body!.lang as string) : 'en';
      const w = words(lang);
      const said = (key: string, vars: Record<string, string> = {}) => w.t(`notice.done.${key}` as never, vars as never);
      const did = (d: Omit<Did, 'until'>) => db.query('UPDATE notifications SET undo = $2 WHERE id = $1', [n.id, JSON.stringify({ ...d, until: new Date(now.getTime() + (NOTICE.undo.seconds + NOTICE.undo.graceSeconds) * 1000).toISOString() } satisfies Did)]);
      const undo = NOTICE.undo.seconds;

      if (req.body?.action === 'fewer') {
        const l = (await lessFor(db, me, [{ id: n.id, kind: n.kind, actor: n.actor_id, link: n.link, why: n.why }])).get(n.id);
        if (!l) return fail(reply, 'conflict', 'These don’t come any less often.');
        if ('calm' in l) {
          await setCalm(db, me, l.calm, true);
          await did({ calm: l.calm });
          return reply.send({ ok: true, undo, said: said('fewer.calm', { what: w.t(`notifications.setting.${n.kind}` as never) }) });
        }
        await db.query(SET, [me, l.target, l.id, JSON.stringify(l.set), now.toISOString()]);
        await did({ target: l.target, id: l.id, was: l.was, set: l.set });
        return reply.send({ ok: true, undo, said: said(`fewer.${l.to}`, { what: w.t(`keepUpSettings.kind.${l.what}` as never) }) });
      }

      const action = req.body?.action as AlertAction;
      const may = (await actionsFor(db, me, [{ id: n.id, kind: n.kind, actor: n.actor_id, link: n.link, live: !n.ended }])).get(n.id) ?? [];
      if (action === 'join' || !may.includes(action)) return fail(reply, 'conflict', n.ended ? 'This Live has ended.' : 'This can’t be done for this notice any more.');
      const read = () => db.query<{ id: string }>('UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND kind = $4 AND subject = $2 AND read_at IS NULL RETURNING id', [me, n.subject, now.toISOString(), n.kind]);

      if (action === 'remind-1h') {
        const at = new Date(now.getTime() + P.actions.remindMinutes * 60_000);
        const reads = (await read()).map((r) => r.id);
        await db.query("UPDATE notifications SET remind_at = $2, push = CASE WHEN push = 'wait' THEN 'none' ELSE push END WHERE id = $1", [n.id, at.toISOString()]);
        await did({ reads, remind: at.toISOString() });
        const u = (await db.query<{ push_prefs: unknown; push_zone: string | null }>('SELECT push_prefs, push_zone FROM users WHERE id = $1', [me]))[0]!;
        const quiet = isQuiet(pushPrefs(u.push_prefs), clockIn(u.push_zone, at));
        return reply.send({ ok: true, undo, said: said(quiet ? 'remindQuiet' : 'remind', { time: new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit', timeZone: u.push_zone ?? 'UTC' }).format(at) }), remindAt: at.toISOString() });
      }

      if (action === 'watch-later') {
        // Only what this button adds is taken out again.
        const had = new Set((await db.query<{ video_id: string }>("SELECT i.video_id FROM saved_list_items i JOIN saved_lists l ON l.id = i.list_id WHERE l.owner_id = $1 AND l.kind = 'later' AND i.video_id = ANY($2)", [me, videosOf(n)])).map((v) => v.video_id));
        const r = await db.transaction(async (tx) => {
          let last: Awaited<ReturnType<typeof applyListOp>> | null = null;
          for (const v of videosOf(n)) {
            last = await applyListOp(ctx, tx, me, { type: 'list.saved', subject: me, opId: newId('operation', now.getTime()), payload: { list: 'later', video: v } });
            if (!('refused' in last)) return last;
          }
          return last;
        });
        if (!r || 'refused' in r) return fail(reply, 'conflict', (r && 'refused' in r && r.refused.state === 'failed' && r.refused.message) || 'This video isn’t available.');
        await did({ reads: (await read()).map((x) => x.id), later: (await db.query<{ video_id: string }>("SELECT i.video_id FROM saved_list_items i JOIN saved_lists l ON l.id = i.list_id WHERE l.owner_id = $1 AND l.kind = 'later' AND i.video_id = ANY($2)", [me, videosOf(n).filter((v) => !had.has(v))])).map((v) => v.video_id) });
        return reply.send({ ok: true, undo, said: said('watch-later') });
      }

      // Pause: for a day, on top of whatever they had chosen; the person is never told.
      const until = new Date(now.getTime() + P.actions.pauseDays * 86_400_000).toISOString();
      const kept = (await db.query<{ setting: KeepUpSetting }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'person' AND target_id = $2", [me, n.actor_id]))[0]?.setting ?? null;
      const was = kept ?? startSetting(pushPrefs((await db.query<{ push_prefs: unknown }>('SELECT push_prefs FROM users WHERE id = $1', [me]))[0]?.push_prefs).start);
      // A longer pause already chosen stays.
      const pausedUntil = was.pausedUntil && was.pausedUntil > until ? was.pausedUntil : until;
      const set = { ...was, pausedUntil };
      await db.query(SET, [me, 'person', n.actor_id, JSON.stringify(set), now.toISOString()]);
      await did({ reads: (await read()).map((x) => x.id), target: 'person', id: n.actor_id!, was: kept, set });
      const p = (await people(db, [n.actor_id!], now)).get(n.actor_id!);
      return reply.send({ ok: true, undo, said: said('pause', { name: p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone')) }) });
    });
    // Undo, for a few seconds after a button: once, and only what still stands as the button left it.
    app.post<{ Params: { id: string }; Body: { lang?: unknown } }>('/v1/notifications/:id/undo', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now().toISOString();
      const lang = LANGUAGES.some((l) => l.code === req.body?.lang) ? (req.body!.lang as string) : 'en';
      const d = await db.transaction(async (tx) => {
        const x = (await tx.query<{ undo: Did | null }>('SELECT undo FROM notifications WHERE id = $1 AND user_id = $2 FOR UPDATE', [req.params.id, me]))[0]?.undo;
        await tx.query('UPDATE notifications SET undo = NULL WHERE id = $1 AND user_id = $2', [req.params.id, me]);
        if (!x || x.until < now) return null;
        if (x.remind) await tx.query('UPDATE notifications SET remind_at = NULL WHERE id = $1 AND remind_at = $2', [req.params.id, x.remind]);
        if (x.reads?.length) await tx.query('UPDATE notifications SET read_at = NULL WHERE user_id = $1 AND id = ANY($2)', [me, x.reads]);
        if (x.later?.length) await tx.query("DELETE FROM saved_list_items i USING saved_lists l WHERE l.id = i.list_id AND l.owner_id = $1 AND l.kind = 'later' AND i.video_id = ANY($2)", [me, x.later]);
        if (x.set && x.was) await tx.query('UPDATE keep_up_settings SET setting = $4, updated_at = $6 WHERE user_id = $1 AND target_kind = $2 AND target_id = $3 AND setting = $5::jsonb', [me, x.target, x.id, JSON.stringify(x.was), JSON.stringify(x.set), now]);
        else if (x.set) await tx.query('DELETE FROM keep_up_settings WHERE user_id = $1 AND target_kind = $2 AND target_id = $3 AND setting = $4::jsonb', [me, x.target, x.id, JSON.stringify(x.set)]);
        return x;
      });
      if (!d) return fail(reply, 'conflict', 'It’s too late to undo this here. You can change it in Settings.');
      if (d.calm) await setCalm(db, me, d.calm, false);
      return reply.send({ ok: true, said: words(lang).t('notice.done.undo' as never) });
    });
  };
}
