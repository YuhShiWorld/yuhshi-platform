import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { LANGUAGES, words } from '@yuhshi/i18n';
import { keepUp, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { mayCalm, notice as NOTICE, stepDown, type Step } from '@yuhshi/registers/notice';
import { actionsOf, isAnswer, readyOf, clockIn, eventStart, isQuiet, isThing, push as P, pushPrefs, startSetting, thingStart, type PushPrefs, type AlertAction } from '@yuhshi/registers/push';
import { video } from '@yuhshi/registers/video';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { canChat } from './chat';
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
  const talks = some.some((n) => n.kind === 'chat') ? await answerable(db, userId, some.filter((n) => n.kind === 'chat').map((n) => n.actor!)) : null;
  return new Map(some.map((n) => [n.id, actionsOf(n.kind).filter((a) => {
    if (isAnswer(a)) return !!talks?.who.has(n.actor!) && talks.answers.includes(a);
    if (a === 'pause') return !!n.actor && keeps.has(n.actor);
    if (a === 'watch-later') return videosOf(n).some((v) => kept.has(v));
    // A Live that has ended has nothing to join or come back to.
    if (n.kind === 'pub-live') return n.live !== false;
    return true;
  })]));
}

/**
 * Who can get a ready answer now: someone this person has written to before, whose message is the newest, with nothing
 * waiting to go already, and only while both can write. And which answers the person wants offered.
 */
async function answerable(db: Db, userId: string, others: string[]): Promise<{ who: Set<string>; answers: PushPrefs['answers'] }> {
  const answers = pushPrefs((await db.query<{ push_prefs: unknown }>('SELECT push_prefs FROM users WHERE id = $1', [userId]))[0]?.push_prefs).answers;
  if (!answers.length) return { who: new Set(), answers };
  const rows = await db.query<{ other: string }>(
    `SELECT o.other FROM (SELECT id, CASE WHEN a_id = $1 THEN b_id ELSE a_id END AS other FROM chats WHERE a_id = $1 OR b_id = $1) o
      WHERE o.other = ANY($2)
        AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.chat_id = o.id AND m.sender_id = $1)
        AND (SELECT m.sender_id = o.other AND m.removed_at IS NULL FROM chat_messages m WHERE m.chat_id = o.id ORDER BY m.at DESC, m.id DESC LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM ready_answers r WHERE r.user_id = $1 AND r.other_id = o.other)`,
    [userId, others],
  );
  const who = new Set<string>();
  for (const r of rows) if (await canChat(db, userId, r.other)) who.add(r.other);
  return { who, answers };
}

/** The words on a button. With names switched off in alerts, nobody is named. */
export function actionWords(lang: string, a: AlertAction, name: string | null): string {
  const w = words(lang);
  if (isAnswer(a)) return w.t(`chat.ready.${readyOf(a)}` as never);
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
type Did = { until: string; /** A ready answer that has not gone yet. */ answer?: string; reads?: string[]; remind?: string; later?: string[]; target?: string; id?: string; was?: KeepUpSetting | null; set?: KeepUpSetting; calm?: string };
const SET = "INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, target_kind, target_id) DO UPDATE SET setting = $4, updated_at = $5";
const setCalm = (db: Db, userId: string, kind: string, on: boolean) => db.transaction(async (tx) => {
  const p = pushPrefs((await tx.query<{ push_prefs: unknown }>('SELECT push_prefs FROM users WHERE id = $1 FOR UPDATE', [userId]))[0]?.push_prefs);
  await tx.query('UPDATE users SET push_prefs = $2 WHERE id = $1', [userId, JSON.stringify(pushPrefs({ calm: on ? [...p.calm, kind] : p.calm.filter((k) => k !== kind) }, p))]);
});

/** Every minute: notices whose hour has passed come back as new, unless what they were about has ended. */
export async function sendReminders(ctx: AppContext): Promise<{ back: number }> {
  const now = ctx.now().toISOString();
  await ctx.db.query("DELETE FROM notifications n USING pub_streams p WHERE n.remind_at <= $1 AND n.kind = 'pub-live' AND p.id = n.link->>'pubId' AND p.ended_at IS NOT NULL", [now]);
  return { back: (await ctx.db.query("UPDATE notifications SET remind_at = NULL, remind_wifi = false, reminded = true, at = $1, read_at = NULL, push = 'wait' WHERE remind_at <= $1 RETURNING id", [now])).length };
}

/** A time zone the server knows, or null. */
function realZone(x: unknown): string | null {
  if (typeof x !== 'string' || x.length > 60) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: x });
    return x;
  } catch {
    return null;
  }
}

export function noticeActionsModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    app.post<{ Params: { id: string }; Body: { action?: unknown; lang?: unknown; when?: unknown; at?: unknown; zone?: unknown } }>('/v1/notifications/:id/act', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now();
      const n = (await db.query<{ id: string; kind: string; subject: string; actor_id: string | null; link: Link; why: Why | null; ended: boolean }>("SELECT n.*, p.ended_at IS NOT NULL AS ended FROM notifications n LEFT JOIN pub_streams p ON n.kind = 'pub-live' AND p.id = n.link->>'pubId' WHERE n.id = $1 AND n.user_id = $2", [req.params.id, me]))[0];
      if (!n) return fail(reply, 'notFound', 'This notice isn’t available any more.');
      const lang = LANGUAGES.some((l) => l.code === req.body?.lang) ? (req.body!.lang as string) : 'en';
      const w = words(lang);
      const said = (key: string, vars: Record<string, string> = {}) => w.t(`notice.done.${key}` as never, vars as never);
      const did = (d: Omit<Did, 'until'>, until = new Date(now.getTime() + (NOTICE.undo.seconds + NOTICE.undo.graceSeconds) * 1000)) => db.query('UPDATE notifications SET undo = $2 WHERE id = $1', [n.id, JSON.stringify({ ...d, until: until.toISOString() } satisfies Did)]);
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

      // Taken back at any time while it waits.
      if (req.body?.action === 'remind-off') {
        await db.query('UPDATE notifications SET remind_at = NULL, remind_wifi = false WHERE id = $1', [n.id]);
        return reply.send({ ok: true, said: said('remindOff'), remindAt: null });
      }

      // Remind me inside YuhShi, with a time by the device's own clock.
      const when = req.body?.action === 'remind' ? (req.body.when as string) : null;
      const action = (when ? 'remind-1h' : req.body?.action) as AlertAction;
      const may = (await actionsFor(db, me, [{ id: n.id, kind: n.kind, actor: n.actor_id, link: n.link, live: !n.ended }])).get(n.id) ?? [];
      if (action === 'join' || !may.includes(action)) return fail(reply, 'conflict', n.ended ? 'This Live has ended.' : 'This can’t be done for this notice any more.');
      const read = () => db.query<{ id: string }>('UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND kind = $4 AND subject = $2 AND read_at IS NULL RETURNING id', [me, n.subject, now.toISOString(), n.kind]);

      if (isAnswer(action)) {
        // It goes once it can't be undone any more; until then the other person sees nothing of it.
        const id = newId('message', now.getTime());
        const goes = new Date(now.getTime() + (NOTICE.undo.seconds + P.actions.answers.sendGraceSeconds) * 1000);
        const reads = await db.transaction(async (tx) => {
          if (!(await tx.query('INSERT INTO ready_answers (id, user_id, other_id, notification_id, ready, lang, goes_at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id', [id, me, n.actor_id, n.id, readyOf(action), lang, goes.toISOString()])).length) return null;
          const ids = (await tx.query<{ id: string }>('UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND kind = $4 AND subject = $2 AND read_at IS NULL RETURNING id', [me, n.subject, now.toISOString(), n.kind])).map((r) => r.id);
          await tx.query('UPDATE ready_answers SET reads = $2 WHERE id = $1', [id, ids]);
          return ids;
        });
        if (!reads) return fail(reply, 'conflict', 'An answer is already on its way.');
        await did({ reads, answer: id }, goes);
        return reply.send({ ok: true, undo, said: said('say', { words: actionWords(lang, action, null) }) });
      }

      if (action === 'remind-1h') {
        const u = (await db.query<{ push_prefs: unknown; push_zone: string | null }>('SELECT push_prefs, push_zone FROM users WHERE id = $1', [me]))[0]!;
        const prefs = pushPrefs(u.push_prefs);
        const zone = u.push_zone ?? realZone(req.body?.zone);
        const R = P.actions.remind;
        const live = (P.liveKinds as string[]).includes(n.kind);
        let at = new Date(now.getTime() + P.actions.remindMinutes * 60_000);
        if (when === 'wifi') at = new Date(now.getTime() + R.wifiDays * 86_400_000);
        else if (when && when !== 'hour') {
          at = new Date(typeof req.body?.at === 'string' ? req.body.at : NaN);
          if (!['tonight', 'morning'].includes(when) || Number.isNaN(at.getTime()) || at <= now || at.getTime() > now.getTime() + 2 * 86_400_000) return fail(reply, 'invalid', 'Choose when to be reminded.');
          // In the morning means once quiet hours are over, up to noon.
          if (when === 'morning') for (let h = R.morning; h < R.morningLatest && isQuiet(prefs, clockIn(zone, at)); h++) at = new Date(at.getTime() + 3_600_000);
        }
        if (live && when && when !== 'hour') return fail(reply, 'conflict', 'Something live can only be in 1 hour.');
        const reads = (await read()).map((r) => r.id);
        await db.query("UPDATE notifications SET remind_at = $2, remind_wifi = $3, push = CASE WHEN push = 'wait' THEN 'none' ELSE push END WHERE id = $1", [n.id, at.toISOString(), when === 'wifi']);
        await did({ reads, remind: at.toISOString() });
        if (when === 'wifi') return reply.send({ ok: true, undo, said: said('remindWifi'), remindAt: at.toISOString(), wifi: true });
        const quiet = isQuiet(prefs, clockIn(zone, at));
        const today = clockIn(zone, at).date === clockIn(zone, now).date;
        return reply.send({ ok: true, undo, said: said(quiet ? 'remindQuiet' : today ? 'remind' : 'remindDay', { time: new Intl.DateTimeFormat(lang, { ...(today ? {} : { weekday: 'long' as const }), hour: 'numeric', minute: '2-digit', timeZone: zone ?? 'UTC' }).format(at) }), remindAt: at.toISOString() });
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
    // This device is on Wi-Fi now, and something waits for that.
    app.post('/v1/notifications/wifi', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      await db.query('UPDATE notifications SET remind_at = $2 WHERE user_id = $1 AND remind_wifi AND remind_at > $2', [me, ctx.now().toISOString()]);
      return reply.send({ ok: true });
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
        // Gone already: the message stands, and can be removed in YuhChat like any other.
        if (x.answer && !(await tx.query('DELETE FROM ready_answers WHERE id = $1 AND user_id = $2 RETURNING id', [x.answer, me])).length) return null;
        if (x.remind) await tx.query('UPDATE notifications SET remind_at = NULL, remind_wifi = false WHERE id = $1 AND remind_at = $2', [req.params.id, x.remind]);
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
