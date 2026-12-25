import type { FastifyInstance } from 'fastify';
import { NOT_REMINDED, pausedKindly } from '../kindly';
import type { Db } from '@yuhshi/db';
import { deliveryFor, isPaused, presetOf, type KeepUpSetting, type KeepUpTiming } from '@yuhshi/registers/keepup';
import { notifications as N } from '@yuhshi/registers/notifications';
import { clockIn, isQuiet, isThing, push, pushPrefs, roundUpAt, saves, startSetting, type PushPrefs } from '@yuhshi/registers/push';
import { words } from '@yuhshi/i18n';
import { appOrigin, requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { post } from '../post/send';
import { maySeePub } from './pub';
import { thingNames, thingsFor, thingsNow, type ThingName } from './keep-up-things';
import { notify, type News, type Why } from './notifications';
import { item, keepUpsOnly, maySee, people, type Post } from './posts';

/**
 * News from the people you keep up with, exactly as Keep up settings say (build-brief-2026-12-17-keep-up-settings.md,
 * LOCKED): right away, in a daily or weekly round-up at your hour on your own clock, or not at all. YuhShi never picks.
 * Nothing you may not see, nothing across a block, one notice an hour for each person, never a count, and nobody ever
 * learns what anyone else chose. Live comes by itself when a YuhPub starts (modules/pub.ts).
 */
const MINUTE = 60_000;
const DAY = 24 * 3600_000;
type Thing = { owner: string; kind: string; what: 'video' | 'event' | 'listing' | 'list' | 'course' | 'missed'; id: string; at: string };
/** What someone posted in this time: videos shown to others, YuhEvents, YuhMarket items and lists made public. */
async function things(db: Db, from: string, to: string, owners: string[] | null = null): Promise<Thing[]> {
  const who = (col: string) => `($3::text[] IS NULL OR ${col} = ANY($3))`;
  const rows = [
    ...(await db.query<Thing & { format: string; text: boolean }>(`SELECT owner_id AS owner, id, posted_at AS at, format, card IS NOT NULL AS text FROM video_posts WHERE status = 'posted' AND visibility IN ('everyone', 'connected') AND posted_at > $1 AND posted_at <= $2 AND ${who('owner_id')}`, [from, to, owners])).map((v) => ({ owner: v.owner, id: v.id, at: v.at, what: 'video' as const, kind: v.format === 'yarns' ? (v.text ? 'text-yarns' : 'yarns') : v.format === 'lessons' ? 'lessons' : 'glints' })),
    ...(await db.query<Thing>(`SELECT host_id AS owner, id, created_at AS at FROM yuh_events WHERE space_id IS NULL AND cancelled_at IS NULL AND created_at > $1 AND created_at <= $2 AND ${who('host_id')}`, [from, to, owners])).map((e) => ({ ...e, what: 'event' as const, kind: 'events' })),
    ...(await db.query<Thing>(`SELECT owner_id AS owner, id, listed_at AS at FROM market_listings WHERE live IS NOT NULL AND paused_at IS NULL AND taken_down_at IS NULL AND listed_at > $1 AND listed_at <= $2 AND ${who('owner_id')}`, [from, to, owners])).map((l) => ({ ...l, what: 'listing' as const, kind: 'listings' })),
    ...(await db.query<Thing>(`SELECT owner_id AS owner, id, public_at AS at FROM saved_lists WHERE visibility = 'public' AND deleted_at IS NULL AND public_at > $1 AND public_at <= $2 AND ${who('owner_id')}`, [from, to, owners])).map((l) => ({ ...l, what: 'list' as const, kind: 'public-lists' })),
  ];
  return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() })).sort((a, b) => a.at.localeCompare(b.at));
}
async function maySeeThing(db: Db, me: string, t: Pick<Thing, 'what' | 'id' | 'owner'>, now: Date): Promise<boolean> {
  if ((await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [me, t.owner])).length || (await pausedKindly(db, me, t.owner))) return false;
  if (t.what === 'video') {
    const v = (await db.query<Post>('SELECT * FROM video_posts WHERE id = $1', [t.id]))[0];
    if (!v || !(await maySee(db, me, v))) return false;
    if (v.format !== 'yarns') return true;
    // A YuhYarn is gone after its day, and someone whose YuhYarns you paused leaves your rows.
    return now.getTime() - new Date(v.posted_at!).getTime() < DAY && !(await db.query('SELECT 1 FROM yarn_pauses WHERE user_id = $1 AND creator_id = $2', [me, t.owner])).length;
  }
  if (t.what === 'event') {
    const e = (await db.query<{ audience: string }>('SELECT audience FROM yuh_events WHERE id = $1 AND cancelled_at IS NULL AND starts_at > $2', [t.id, now.toISOString()]))[0];
    return !!e && (e.audience === 'public' || (await keepUpsOnly(db, me, t.owner)));
  }
  // A public list counts once it holds something this person may watch.
  if (t.what === 'list') {
    if (!(await db.query("SELECT 1 FROM saved_lists WHERE id = $1 AND visibility = 'public' AND deleted_at IS NULL", [t.id])).length) return false;
    for (const v of await db.query<Post>('SELECT v.* FROM saved_list_items i JOIN video_posts v ON v.id = i.video_id WHERE i.list_id = $1 LIMIT 50', [t.id])) if (await maySee(db, me, v)) return true;
    return false;
  }
  if (t.what === 'course') {
    const c = (await db.query<{ audience: 'everyone' | 'connected' }>("SELECT audience FROM learn_courses WHERE id = $1 AND status = 'open' AND deleted_at IS NULL", [t.id]))[0];
    return !!c && maySee(db, me, { owner_id: t.owner, status: 'posted', visibility: c.audience });
  }
  if (t.what === 'missed') {
    const s = (await db.query<Parameters<typeof maySeePub>[1]>('SELECT * FROM pub_streams WHERE id = $1 AND ended_at IS NOT NULL', [t.id]))[0];
    const viewer = (await db.query<Parameters<typeof maySeePub>[2]>('SELECT id, pass_plan AS plan, country, age_checked_at FROM users WHERE id = $1', [me]))[0];
    return !!s && !!viewer && maySeePub(db, s, viewer);
  }
  return (await db.query('SELECT 1 FROM market_listings WHERE id = $1 AND live IS NOT NULL AND paused_at IS NULL AND taken_down_at IS NULL', [t.id])).length > 0;
}

type Reader = { user_id: string; creator_id: string; since: string | Date; setting: KeepUpSetting | null; prefs: unknown; zone: string | null; saver: boolean; seen: string | Date | null };
const READERS = `SELECT k.user_id, k.creator_id, k.at AS since, s.setting, u.push_prefs AS prefs, u.push_zone AS zone, u.push_saver AS saver, u.push_seen_at AS seen
  FROM keep_up k JOIN users u ON u.id = k.user_id LEFT JOIN keep_up_settings s ON s.user_id = k.user_id AND s.target_kind = 'person' AND s.target_id = k.creator_id`;
/** Someone who hasn't opened YuhShi for 30 days hears once a week, until they come back. */
const away = (r: Pick<Reader, 'seen'>, now: Date) => r.seen !== null && now.getTime() - new Date(r.seen).getTime() > N.keepUp.inactiveDays * DAY;
const onHoliday = (p: PushPrefs, now: Date) => p.holidayUntil !== null && Date.parse(p.holidayUntil) > now.getTime();

/** When this thing reaches this person. Quiet hours count only for what would come right away. */
function timingOf(r: Reader, p: PushPrefs, kind: string, quietHours: boolean, now: Date): KeepUpTiming | null {
  const setting = r.setting ?? startSetting(p.start);
  const t = deliveryFor(setting, kind, { now, quietHours, teen: false });
  if (t && away(r, now)) return 'weekly';
  return t === 'now' && saves(p, r.saver, kind) ? setting.roundUp : t;
}

/** Every minute: what came since the last time, to the people who want it right away. */
export async function tellKeepUps(ctx: AppContext): Promise<{ told: number }> {
  const { db } = ctx;
  const now = ctx.now();
  // One copy of the server takes each stretch of time; the very first start tells nobody about old things.
  const from = await db.transaction(async (tx) => {
    const was = (await tx.query<{ at: string | Date }>('SELECT at FROM push_news WHERE id = 1 FOR UPDATE'))[0];
    await tx.query('INSERT INTO push_news (id, at) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET at = GREATEST(push_news.at, EXCLUDED.at)', [now.toISOString()]);
    return was ? new Date(was.at) : null;
  });
  if (!from) return { told: 0 };
  let told = 0;
  for (const t of await things(db, from.toISOString(), now.toISOString())) {
    for (const r of await db.query<Reader>(`${READERS} WHERE k.creator_id = $1`, [t.owner])) {
      const p = pushPrefs(r.prefs);
      if (onHoliday(p, now)) continue;
      let timing = timingOf(r, p, t.kind, isQuiet(p, clockIn(r.zone, now)), now);
      if (!timing) continue;
      let first = false;
      // The first new thing from someone you just kept up with comes right away, so you feel the Keep up worked.
      if (timing !== 'now' && !away(r, now) && !saves(p, r.saver, t.kind) && !isQuiet(p, clockIn(r.zone, now))) {
        first = (await things(db, new Date(r.since).toISOString(), t.at, [t.owner]))[0]?.id === t.id;
        if (first) timing = 'now';
      }
      if (timing !== 'now' || !(await maySeeThing(db, r.user_id, t, now))) continue;
      // No floods: several close together are one notice, never a count.
      const lately = new Date(now.getTime() - N.keepUp.noFlood.withinMinutes * MINUTE).toISOString();
      if ((await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'keep-up-new' AND subject = $2 AND at > $3 AND NOT reminded LIMIT 1", [r.user_id, t.owner, lately])).length) continue;
      await db.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'keep-up-new' AND subject = $2 AND read_at IS NULL AND remind_at IS NULL AND NOT reminded", [r.user_id, t.owner]);
      if (await notify(db, { userId: r.user_id, kind: 'keep-up-new', subject: t.owner, actorId: t.owner, link: { news: [[t.what, t.id]] }, why: first ? { because: 'first' } : { because: (r.setting ?? startSetting(p.start)).level as Why['because'], what: t.kind }, now })) told += 1;
    }
  }
  // More than people: a YuhSpace's live room, a YuhCourse, a shop… (keep-up-things.ts), one notice an hour for each.
  const readers = new Map<string, Awaited<ReturnType<typeof readerOf>>>();
  told += await thingsNow(db, from.toISOString(), now, async (k, h) => {
    const subject = `${k.target}:${k.id}`;
    const lately = new Date(now.getTime() - N.keepUp.noFlood.withinMinutes * MINUTE).toISOString();
    if ((await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'keep-up-thing' AND subject = $2 AND at > $3 AND NOT reminded AND link->>'live' IS NOT DISTINCT FROM $4 LIMIT 1", [k.user_id, subject, lately, h.kind === 'live' ? 'yes' : null])).length) return false;
    const n = (await thingNames(db, k.user_id, [k], now)).get(subject);
    if (!n) return false;
    await db.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'keep-up-thing' AND subject = $2 AND read_at IS NULL AND remind_at IS NULL AND NOT reminded", [k.user_id, subject]);
    const where = k.setting?.where ?? ['phone', 'app'];
    return notify(db, { userId: k.user_id, kind: 'keep-up-thing', subject, link: { thing: n, ...(h.kind === 'live' ? { live: 'yes' as const } : {}) }, why: { because: 'thing', what: h.kind }, where, now });
  }, async (id) => {
    if (!readers.has(id)) readers.set(id, await readerOf(db, id, now));
    return readers.get(id)!;
  });
  return { told };
}

/** Someone's own clock, quiet hours and choices; null while on holiday from Keep up news. */
async function readerOf(db: Db, id: string, now: Date) {
  const u = (await db.query<{ prefs: unknown; zone: string | null; saver: boolean; seen: string | Date | null }>('SELECT push_prefs AS prefs, push_zone AS zone, push_saver AS saver, push_seen_at AS seen FROM users WHERE id = $1', [id]))[0];
  if (!u) return null;
  const prefs = pushPrefs(u.prefs);
  return onHoliday(prefs, now) ? null : { prefs, zone: u.zone, saver: u.saver, away: away(u, now) };
}

/** What a person's round-up holds at this moment: the day's things, and on the weekly day the week's. */
async function roundUp(db: Db, u: { id: string; zone: string | null }, p: PushPrefs, now: Date): Promise<News[]> {
  const readers = await db.query<Reader>(`${READERS} WHERE k.user_id = $1`, [u.id]);
  const by = new Map(readers.map((r) => [r.creator_id, r]));
  const weekly = clockIn(u.zone, now).weekday === push.roundUp.weeklyDay;
  const days = weekly ? 7 : 1;
  // What was told right away already is not told twice.
  const told = new Set((await db.query<{ link: { news?: News[] } }>("SELECT link FROM notifications WHERE user_id = $1 AND kind = 'keep-up-new' AND at > $2", [u.id, new Date(now.getTime() - 8 * DAY).toISOString()])).flatMap((n) => (n.link.news ?? []).map((x) => x[1])));
  const news: News[] = [];
  for (const t of await things(db, new Date(now.getTime() - days * DAY).toISOString(), now.toISOString(), [...by.keys()])) {
    const r = by.get(t.owner)!;
    if (told.has(t.id) || t.at < new Date(r.since).toISOString()) continue;
    // Only in YuhLetter: the week's email has it.
    if (r.setting && !r.setting.where.some((x) => x !== 'letter')) continue;
    // What came in quiet hours didn't ring, so it is here instead.
    const timing = timingOf(r, p, t.kind, isQuiet(p, clockIn(u.zone, new Date(t.at))), now);
    const fits = timing === 'weekly' ? weekly : timing === 'daily' && now.getTime() - Date.parse(t.at) <= DAY;
    if (fits && news.length < push.roundUp.most && (await maySeeThing(db, u.id, t, now))) news.push([t.what, t.id]);
  }
  const me = await readerOf(db, u.id, now);
  if (me) for (const t of await thingsFor(db, u.id, me, { days, weekly, now })) if (news.length < push.roundUp.most) news.push([t.target, t.id, ...t.kinds]);
  return news;
}

/**
 * The calm week (improvement 29): new YuhCourses, YuhEvents of the coming days and Lives missed, from everyone who
 * isn't set to Nothing or paused, and only the kinds they chose to hear about.
 */
async function calmWeek(db: Db, u: { id: string }, p: PushPrefs, now: Date): Promise<Thing[]> {
  const W = push.week;
  const by = new Map((await db.query<Reader>(`${READERS} WHERE k.user_id = $1`, [u.id])).map((r) => [r.creator_id, r]));
  const [from, to] = [new Date(now.getTime() - W.days * DAY).toISOString(), new Date(now.getTime() + W.days * DAY).toISOString()];
  const owners = [...by.keys()];
  const found: Thing[] = [
    ...(await db.query<Thing>("SELECT teacher_id AS owner, id, opened_at AS at FROM learn_courses WHERE teacher_id = ANY($1) AND status = 'open' AND deleted_at IS NULL AND opened_at > $2 AND opened_at <= $3 ORDER BY opened_at", [owners, from, now.toISOString()])).map((c) => ({ ...c, what: 'course' as const, kind: 'lessons' })),
    ...(await db.query<Thing>('SELECT host_id AS owner, id, starts_at AS at FROM yuh_events WHERE host_id = ANY($1) AND space_id IS NULL AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2 AND starts_at <= $3 ORDER BY starts_at', [owners, now.toISOString(), to])).map((e) => ({ ...e, what: 'event' as const, kind: 'events' })),
    ...(await db.query<Thing>('SELECT s.host_id AS owner, s.id, s.started_at AS at FROM pub_streams s JOIN keep_up k ON k.user_id = $3 AND k.creator_id = s.host_id AND k.at <= s.started_at WHERE s.host_id = ANY($1) AND s.started_at > $2 AND s.ended_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pub_people x WHERE x.stream_id = s.id AND x.user_id = $3) ORDER BY s.started_at', [owners, from, u.id])).map((l) => ({ ...l, what: 'missed' as const, kind: 'live' })),
  ];
  const out: Thing[] = [];
  for (const t of found) {
    const r = by.get(t.owner)!;
    if (out.length < W.most && deliveryFor(r.setting ?? startSetting(p.start), t.kind, { now, quietHours: false, teen: false }) && (await maySeeThing(db, u.id, t, now))) out.push(t);
  }
  return out;
}

/** The week by email: what is new from people set to "In YuhLetter", and the calm week when it goes there. */
async function weekLetter(ctx: AppContext, u: { id: string }, calm: Thing[], date: string): Promise<boolean> {
  const { db } = ctx;
  const now = ctx.now();
  const readers = new Map((await db.query<Reader>(`${READERS} WHERE k.user_id = $1 AND s.setting->'where' @> '["letter"]'::jsonb`, [u.id])).map((r) => [r.creator_id, r]));
  const list = [...calm];
  for (const t of readers.size ? await things(db, new Date(now.getTime() - push.week.days * DAY).toISOString(), now.toISOString(), [...readers.keys()]) : []) {
    const r = readers.get(t.owner)!;
    // A YuhYarn is gone after its day, so there would be nothing to open.
    if (t.at < new Date(r.since).toISOString() || t.kind === 'yarns' || t.kind === 'text-yarns' || list.some((x) => x.id === t.id)) continue;
    if (list.length < push.week.most && deliveryFor(r.setting!, t.kind, { now, quietHours: false, teen: false }) && (await maySeeThing(db, u.id, t, now))) list.push(t);
  }
  const me = await readerOf(db, u.id, now);
  const more_ = me ? await thingsFor(db, u.id, me, { days: push.week.days, weekly: true, letter: true, now }) : [];
  if (!list.length && !more_.length) return false;
  const my = (await db.query<{ email_lang: string | null; push_zone: string | null }>('SELECT email_lang, push_zone FROM users WHERE id = $1', [u.id]))[0]!;
  const lang = my.email_lang ?? 'en';
  const w = words(lang);
  const who = await people(db, [...new Set(list.map((t) => t.owner))], now);
  const titles: Record<Thing['what'], string> = {
    video: 'SELECT id, title FROM video_posts WHERE id = ANY($1)',
    event: 'SELECT id, title, starts_at AS at FROM yuh_events WHERE id = ANY($1)',
    course: 'SELECT id, title FROM learn_courses WHERE id = ANY($1)',
    list: 'SELECT id, name AS title FROM saved_lists WHERE id = ANY($1)',
    listing: "SELECT id, live->>'title' AS title FROM market_listings WHERE id = ANY($1)",
    missed: 'SELECT id, title FROM pub_streams WHERE id = ANY($1)',
  };
  const facts = new Map<string, { title: string | null; at?: string | Date }>();
  for (const what of new Set(list.map((t) => t.what))) for (const x of await db.query<{ id: string; title: string | null; at?: string | Date }>(titles[what], [list.filter((t) => t.what === what).map((t) => t.id)])) facts.set(x.id, x);
  const lines = list.map((t) => {
    const o = who.get(t.owner);
    const name = o?.displayName ?? (o?.username ? `@${o.username}` : w.t('video.someone'));
    const f = facts.get(t.id);
    const when = w.date(new Date(f?.at ?? t.at).toISOString(), { dateStyle: 'medium', timeStyle: 'short', timeZone: my.push_zone ?? 'UTC' });
    return w.t(`week.line.${f?.title ? t.what : `${t.what}Plain`}` as never, { name, title: f?.title ?? '', when } as never);
  });
  const names = await thingNames(db, u.id, more_, now);
  for (const t of more_) {
    const n = names.get(`${t.target}:${t.id}`);
    if (n && lines.length < push.week.most) lines.push(`${thingWords(w, n)}: ${t.kinds.map((k) => w.t(`keepUpSettings.kind.${k}` as never)).join(', ')}`);
  }
  if (!lines.length) return false;
  return (await post(ctx, { kind: 'week', key: `${u.id}:${date}`, userId: u.id, lang, said: { lines } })) !== 'already';
}

/** A YuhKin's interest and a place in the reader's own language; anything else by its name. */
export const thingWords = (w: ReturnType<typeof words>, n: ThingName): string => (n.interest ? w.t(`interest.${n.interest}` as never) : n.target === 'place' ? w.country(n.id) : (n.name ?? w.t('video.someone')));

/** Every minute: an hour before a YuhEvent, for who chose that, and once a recording can be watched. */
export async function tellEvents(ctx: AppContext): Promise<{ told: number }> {
  const { db } = ctx;
  const now = ctx.now();
  let told = 0;
  const hour = await db.query<{ event_id: string; user_id: string; host_id: string }>(
    `UPDATE yuh_event_people p SET reminded = array_append(p.reminded, 'hour') FROM yuh_events e, keep_up_settings s
      WHERE e.id = p.event_id AND s.user_id = p.user_id AND s.target_kind = 'event' AND s.target_id = e.id AND s.setting->'kinds'->>'hour-before' = 'now'
        AND p.going_at IS NOT NULL AND p.removed_at IS NULL AND e.cancelled_at IS NULL AND e.started_at IS NULL AND e.ended_at IS NULL AND e.starts_at > $1 AND e.starts_at <= $2 AND NOT 'hour' = ANY(p.reminded)
      RETURNING p.event_id, p.user_id, e.host_id`, [new Date(now.getTime() + 10 * MINUTE).toISOString(), new Date(now.getTime() + push.eventAlerts.hourBeforeMinutes * MINUTE).toISOString()]);
  for (const h of hour) if (await notify(db, { userId: h.user_id, kind: 'event-reminder', subject: h.event_id, actorId: h.host_id, link: { eventId: h.event_id }, why: { because: 'event', what: 'hour-before' }, now })) told += 1;
  const ready = await db.query<{ event_id: string; user_id: string; host_id: string }>(
    `UPDATE yuh_event_people p SET recording_told = true FROM yuh_events e WHERE e.id = p.event_id AND NOT p.recording_told AND e.recording_status = 'ready' AND e.recording_shared AND p.user_id <> e.host_id AND p.removed_at IS NULL AND (p.going_at IS NOT NULL OR p.attended)
      RETURNING p.event_id, p.user_id, e.host_id`, []);
  for (const r of ready) if (await notify(db, { userId: r.user_id, kind: 'event-recording', subject: r.event_id, actorId: r.host_id, link: { eventId: r.event_id }, now })) told += 1;
  return { told };
}

/** Every five minutes: round-ups whose hour has come on the person's own clock. One calm notice, once a day at most. */
export async function sendRoundUps(ctx: AppContext): Promise<{ sent: number }> {
  const { db } = ctx;
  const now = ctx.now();
  let sent = 0;
  // 20 hours, not 24, so an hour chosen earlier or a flight east never skips a day.
  const due = await db.query<{ id: string; prefs: unknown; zone: string | null; last: string | Date | null }>('SELECT u.id, u.push_prefs AS prefs, u.push_zone AS zone, u.push_round_up_at AS last FROM users u WHERE (u.push_round_up_at IS NULL OR u.push_round_up_at < $1) AND (EXISTS (SELECT 1 FROM keep_up k WHERE k.user_id = u.id) OR EXISTS (SELECT 1 FROM kin_members k WHERE k.user_id = u.id) OR EXISTS (SELECT 1 FROM yuh_space_members k WHERE k.user_id = u.id) OR EXISTS (SELECT 1 FROM learn_enrolments k WHERE k.user_id = u.id) OR EXISTS (SELECT 1 FROM keep_up_settings k WHERE k.user_id = u.id)) LIMIT 5000', [new Date(now.getTime() - 20 * 3600_000).toISOString()]);
  for (const u of due) {
    const p = pushPrefs(u.prefs);
    const local = clockIn(u.zone, now);
    if (local.hour !== roundUpAt(p, local.weekday)) continue;
    if (!(await db.query('UPDATE users SET push_round_up_at = $2 WHERE id = $1 AND push_round_up_at IS NOT DISTINCT FROM $3 RETURNING id', [u.id, now.toISOString(), u.last === null ? null : new Date(u.last).toISOString()])).length || onHoliday(p, now)) continue;
    const news = await roundUp(db, u, p, now);
    if (news.length && (await notify(db, { userId: u.id, kind: 'keep-up-round-up', subject: `round-up:${local.date}`, link: { news }, why: { because: 'round-up' }, now }))) sent += 1;
    if (local.weekday !== push.roundUp.weeklyDay) continue;
    const calm = p.week === 'off' ? [] : await calmWeek(db, u, p, now);
    if (p.week === 'app' && calm.length && (await notify(db, { userId: u.id, kind: 'keep-up-week', subject: `week:${local.date}`, link: { news: calm.map((t): News => [t.what, t.id]) }, why: { because: 'round-up' }, now }))) sent += 1;
    if (await weekLetter(ctx, u, p.week === 'letter' ? calm : [], local.date)) sent += 1;
  }
  return { sent };
}

export function keepUpNewsModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    /**
     * "Make it quieter?" (improvement 9): someone whose notices went unopened for 60 days, at most one person a month.
     * It only suggests; the person chooses, and the other one is never told.
     */
    app.get('/v1/me/keep-ups/quieter', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now();
      const Q = N.keepUp.assist;
      const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
      const u = (await db.query<{ last: { person: string; at: string; done: boolean } | null; prefs: unknown }>('SELECT push_quieter AS last, push_prefs AS prefs FROM users WHERE id = $1', [me]))[0]!;
      const recent = u.last && u.last.at > ago(30);
      if (recent && (u.last!.done || u.last!.at < ago(7))) return reply.send({ ok: true, person: null });
      const rows = await db.query<{ id: string; setting: KeepUpSetting | null }>(
        `SELECT k.creator_id AS id, s.setting FROM keep_up k
           JOIN notifications n ON n.user_id = k.user_id AND n.actor_id = k.creator_id AND n.kind IN ('keep-up-new', 'pub-live') AND n.at > $2
           LEFT JOIN keep_up_settings s ON s.user_id = k.user_id AND s.target_kind = 'person' AND s.target_id = k.creator_id
         WHERE k.user_id = $1 AND ${NOT_REMINDED('$1', 'k.creator_id')} AND k.at < $2 AND ($3::text IS NULL OR k.creator_id = $3)
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = k.creator_id) OR (b.blocker_id = k.creator_id AND b.blocked_id = $1))
         GROUP BY k.creator_id, s.setting HAVING count(*) + (SELECT count(*) FROM video_posts v WHERE v.owner_id = k.creator_id AND v.status = 'posted' AND v.posted_at > $2) >= $4 AND bool_and(n.read_at IS NULL) ORDER BY count(*) DESC, k.creator_id LIMIT 20`,
        [me, ago(Q.suggestQuieterAfterDays), recent ? u.last!.person : null, push.quieter.from],
      );
      // Someone already quiet is left alone.
      const loud = rows.find((r) => { const s = r.setting ?? startSetting(pushPrefs(u.prefs).start); return !isPaused(s, now) && !(push.quieter.leaves as string[]).includes(presetOf('person', s)); });
      const person = loud ? ((await people(db, [loud.id], now)).get(loud.id) ?? null) : null;
      if (person && !recent) await db.query('UPDATE users SET push_quieter = $2 WHERE id = $1', [me, JSON.stringify({ person: loud!.id, at: now.toISOString(), done: false })]);
      return reply.send({ ok: true, person });
    });
    /**
     * The videos to keep ready without a connection (improvement 23): those of the newest round-up, and those the next
     * one already holds. The device decides whether to keep them (Wi-Fi, room, Data Saver).
     */
    app.get('/v1/me/keep-ups/ready', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now();
      const u = (await db.query<{ id: string; prefs: unknown; zone: string | null }>('SELECT id, push_prefs AS prefs, push_zone AS zone FROM users WHERE id = $1', [me]))[0]!;
      const p = pushPrefs(u.prefs);
      const last = (await db.query<{ link: { news?: News[] } }>("SELECT link FROM notifications WHERE user_id = $1 AND kind = 'keep-up-round-up' AND at > $2 ORDER BY at DESC LIMIT 1", [me, new Date(now.getTime() - 2 * DAY).toISOString()]))[0]?.link.news ?? [];
      const next = onHoliday(p, now) ? [] : await roundUp(db, u, p, now);
      const ids = [...new Set([...last, ...next].filter((x) => x[0] === 'video').map((x) => x[1]))];
      const videos: Post[] = [];
      for (const v of await db.query<Post>("SELECT * FROM video_posts WHERE id = ANY($1) AND status = 'posted' AND format IN ('glints', 'sagas') ORDER BY posted_at DESC", [ids])) if (videos.length < push.roundUp.offline.most && (await maySee(db, me, v))) videos.push(v);
      const who = await people(db, [...new Set(videos.map((v) => v.owner_id))], now);
      return reply.send({ ok: true, items: videos.map((v) => item(v, who.get(v.owner_id))) });
    });
    /** What the alerts of one YuhEvent need to say, for someone going: quiet hours at its start, whether it is recorded, and its host. */
    app.get<{ Params: { id: string } }>('/v1/me/event-alerts/:id', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const e = (await db.query<{ title: string; about: string | null; starts_at: string | Date; minutes: number; record: boolean; space_id: string | null; host_id: string; paid: boolean; prefs: unknown; zone: string | null; kept: boolean }>(
        `SELECT e.title, e.about, e.starts_at, e.minutes, e.record, e.space_id, e.host_id, p.paid, u.push_prefs AS prefs, u.push_zone AS zone, EXISTS (SELECT 1 FROM keep_up k WHERE k.user_id = $2 AND k.creator_id = e.host_id) AS kept
           FROM yuh_events e JOIN yuh_event_people p ON p.event_id = e.id AND p.user_id = $2 JOIN users u ON u.id = $2 WHERE e.id = $1 AND e.cancelled_at IS NULL AND p.going_at IS NOT NULL AND p.removed_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = e.host_id) OR (b.blocker_id = e.host_id AND b.blocked_id = $2))`, [req.params.id, me]))[0];
      if (!e) return fail(reply, 'notFound', 'This event isn’t available.');
      const starts = new Date(e.starts_at);
      const host = e.host_id === me ? null : ((await people(db, [e.host_id], ctx.now())).get(e.host_id) ?? null);
      return reply.send({ ok: true, title: e.title, about: e.about, startsAt: starts.toISOString(), minutes: e.minutes, link: `${appOrigin(ctx.siteOrigin)}/world/events/${req.params.id}`, recorded: e.record, spaceId: e.space_id, ticket: e.paid, quiet: isQuiet(pushPrefs(e.prefs), clockIn(e.zone, starts)), host, keepsUp: e.kept });
    });
    /** Answered, whichever way: nothing more for a month. The choice itself goes the usual way, with the settings. */
    app.post('/v1/me/keep-ups/quieter', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      await db.query("UPDATE users SET push_quieter = push_quieter || '{\"done\": true}'::jsonb WHERE id = $1 AND push_quieter IS NOT NULL", [me]);
      return reply.send({ ok: true });
    });

    /** What a notice from Keep ups holds, by person and oldest first; only what may still be seen. */
    app.get<{ Params: { id: string } }>('/v1/me/keep-up-news/:id', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now();
      const n = (await db.query<{ link: { news?: News[] }; at: string | Date }>("SELECT link, at FROM notifications WHERE id = $1 AND user_id = $2 AND kind IN ('keep-up-new', 'keep-up-round-up', 'keep-up-week')", [req.params.id, me]))[0];
      if (!n) return fail(reply, 'notFound', 'This round-up isn’t available any more.');
      const ids = (what: string) => (n.link.news ?? []).filter((x) => x[0] === what && x.length === 2).map((x) => x[1]);
      const videos = await db.query<Post>('SELECT * FROM video_posts WHERE id = ANY($1)', [ids('video')]);
      const events = await db.query<{ id: string; host_id: string; title: string; starts_at: string | Date; created_at: string | Date }>('SELECT id, host_id, title, starts_at, created_at FROM yuh_events WHERE id = ANY($1)', [ids('event')]);
      const listings = await db.query<{ id: string; owner_id: string; live: { title?: string }; listed_at: string | Date }>('SELECT id, owner_id, live, listed_at FROM market_listings WHERE id = ANY($1) AND live IS NOT NULL', [ids('listing')]);
      const lists = await db.query<{ id: string; owner_id: string; kind: string; name: string | null; public_at: string | Date }>("SELECT id, owner_id, kind, name, public_at FROM saved_lists WHERE id = ANY($1) AND visibility = 'public' AND deleted_at IS NULL", [ids('list')]);
      const courses = await db.query<{ id: string; teacher_id: string; title: string; opened_at: string | Date }>('SELECT id, teacher_id, title, opened_at FROM learn_courses WHERE id = ANY($1)', [ids('course')]);
      const missed = await db.query<{ id: string; host_id: string; title: string | null; started_at: string | Date }>('SELECT id, host_id, title, started_at FROM pub_streams WHERE id = ANY($1)', [ids('missed')]);
      const all = [
        ...videos.map((v) => ({ owner: v.owner_id, what: 'video' as const, id: v.id, format: v.format, title: v.title ?? v.topic ?? null, wide: v.width > v.height, startsAt: null as string | null, at: new Date(v.posted_at ?? v.created_at).toISOString() })),
        ...events.map((e) => ({ owner: e.host_id, what: 'event' as const, id: e.id, format: 'event', title: e.title as string | null, wide: false, startsAt: new Date(e.starts_at).toISOString() as string | null, at: new Date(e.created_at).toISOString() })),
        ...listings.map((l) => ({ owner: l.owner_id, what: 'listing' as const, id: l.id, format: 'listing', title: l.live.title ?? null, wide: false, startsAt: null as string | null, at: new Date(l.listed_at).toISOString() })),
        ...courses.map((c) => ({ owner: c.teacher_id, what: 'course' as const, id: c.id, format: 'course', title: c.title as string | null, wide: false, startsAt: null as string | null, at: new Date(c.opened_at).toISOString() })),
        ...missed.map((l) => ({ owner: l.host_id, what: 'missed' as const, id: l.id, format: 'missed', title: l.title, wide: false, startsAt: new Date(l.started_at).toISOString() as string | null, at: new Date(l.started_at).toISOString() })),
        ...lists.map((l) => ({ owner: l.owner_id, what: 'list' as const, id: l.kind === 'own' ? l.id : l.kind, format: l.kind === 'own' ? 'list' : l.kind, title: l.name, wide: false, startsAt: null as string | null, at: new Date(l.public_at).toISOString(), row: l.id })),
      ].sort((a, b) => a.at.localeCompare(b.at));
      const shown: typeof all = [];
      for (const t of all) if (await maySeeThing(db, me, 'row' in t ? { ...t, id: t.row } : t, now)) shown.push(t);
      const who = await people(db, [...new Set(shown.map((t) => t.owner))], now);
      const groups = [...new Set(shown.map((t) => t.owner))].map((o) => ({ person: who.get(o) ?? null, things: shown.filter((t) => t.owner === o).map((t) => ({ what: t.what, id: t.id, format: t.format, title: t.title, wide: t.wide, startsAt: t.startsAt, at: t.at })) }));
      const more_ = (n.link.news ?? []).flatMap(([target, id, ...kinds]) => (isThing(target) && kinds.length ? [{ target, id, kinds }] : []));
      const names = await thingNames(db, me, more_, now);
      return reply.send({ ok: true, at: new Date(n.at).toISOString(), groups, things: more_.flatMap((t) => { const x = names.get(`${t.target}:${t.id}`); return x ? [{ ...x, kinds: t.kinds }] : []; }) });
    });
  };
}
