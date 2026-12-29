import { isAway } from '../kindly';
import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { placeByCode } from '@yuhshi/registers';
import { cultureDayNews } from '@yuhshi/registers/culture-days';
import { deliveryFor, type KeepUpSetting, type KeepUpTiming } from '@yuhshi/registers/keepup';
import { kinEventTopics } from '@yuhshi/registers/kin';
import { byBeingIn, clockIn, isQuiet, isStopped, push, saves, THINGS, thingStart, type PushPrefs, type ThingTarget } from '@yuhshi/registers/push';
import { hashtagOf, topicKey, topicName } from '@yuhshi/registers/topics';
import { world } from '@yuhshi/registers/world';
import { requireUser } from '../auth';
import type { AppContext } from '../server';
import { maySee, people, type Post } from './posts';

/**
 * Keep up with more than people (Keep up settings, section 1, LOCKED; build session M1): a YuhKin, a YuhSpace and a
 * YuhShi Course someone is in, and a shop, a YuhTopic, a YuhAtlas place and a YuhBlog topic they chose. The same settings,
 * round-ups and quiet hours as for people. Each is one line with the kinds of new things in it, never how many; nothing
 * they may not see, nothing across a block, and nobody learns what anyone chose.
 */
export type Kept = { user_id: string; target: ThingTarget; id: string; since: string | Date; setting: KeepUpSetting | null };
/** Something new in one of them. `by`: whoever made it, never told about their own and never across a block. */
type Happening = { target: ThingTarget; id: string; kind: string; ref: string; by: string | null; at: string; /** For this one person alone: an answer to them. */ to?: string | null };
/** One line: which one, and the kinds of new things in it. */
export type ThingNews = { target: ThingTarget; id: string; kinds: string[] };
export type ThingName = { target: ThingTarget; id: string; name: string | null; /** A YuhKin of an interest: the interest's own word. */ interest?: string; /** A shop's newest item: a shop has no page of its own yet, so that opens. */ item?: string };

const CHOSEN = THINGS.filter((t) => !byBeingIn(t));
const DAILY = [...new Set(world.daily.areas.flatMap((a) => a.topics.map(topicKey)))];

/** What someone, or everyone, keeps up with besides people. */
async function kept(db: Db, where: { user?: string; target?: ThingTarget; id?: string }): Promise<Kept[]> {
  const rows = await db.query<Kept>(
    `SELECT x.*, s.setting FROM (
       SELECT user_id, 'kin' AS target, group_id AS id, joined_at AS since FROM kin_members
       UNION ALL SELECT user_id, 'space', space_id, joined_at FROM yuh_space_members
       UNION ALL SELECT user_id, 'course', course_id, at FROM learn_enrolments
       UNION ALL SELECT user_id, target_kind, target_id, 'epoch'::timestamptz FROM keep_up_settings WHERE target_kind = ANY($4)) x
     LEFT JOIN keep_up_settings s ON s.user_id = x.user_id AND s.target_kind = x.target AND s.target_id = x.id
     WHERE ($1::text IS NULL OR x.user_id = $1) AND ($2::text IS NULL OR x.target = $2) AND ($3::text IS NULL OR x.id = $3)
     ORDER BY x.target, x.id LIMIT 20000`,
    [where.user ?? null, where.target ?? null, where.id ?? null, CHOSEN],
  );
  return rows.filter((r) => !r.setting || !isStopped(r.setting));
}

/** Everything that happened in this time in all of them, or only in these. */
async function happenings(db: Db, from: string, to: string, only: Pick<Kept, 'target' | 'id'>[] | null): Promise<Happening[]> {
  const ids = (t: ThingTarget) => (only ? only.filter((k) => k.target === t).map((k) => k.id) : null);
  const some = (t: ThingTarget) => !only || ids(t)!.length > 0;
  const q = (sql: string, t: ThingTarget, more: unknown[] = []) => (some(t) ? db.query<{ id: string; kind: string; ref: string; by: string | null; at: string | Date; to?: string | null }>(sql, [from, to, ids(t), ...more]) : Promise.resolve([]));
  const out: Happening[] = [];
  const add = (target: ThingTarget, rows: { id: string; kind: string; ref: string; by: string | null; at: string | Date; to?: string | null }[]) => out.push(...rows.map((r) => ({ ...r, target, at: new Date(r.at).toISOString() })));
  add('kin', await q(`SELECT group_id AS id, 'posts' AS kind, id AS ref, author_id AS by, created_at AS at, NULL AS to FROM kin_posts WHERE created_at > $1 AND created_at <= $2 AND deleted_at IS NULL AND hidden_at IS NULL AND ($3::text[] IS NULL OR group_id = ANY($3))
    UNION ALL SELECT p.group_id, 'replies', r.id, r.author_id, r.created_at, x.who FROM kin_replies r JOIN kin_posts p ON p.id = r.post_id LEFT JOIN kin_replies t ON t.id = r.to_id CROSS JOIN LATERAL (SELECT p.author_id AS who WHERE p.deleted_at IS NULL AND p.hidden_at IS NULL UNION SELECT t.author_id WHERE t.author_id IS NOT NULL) x WHERE r.created_at > $1 AND r.created_at <= $2 AND r.hidden_at IS NULL AND ($3::text[] IS NULL OR p.group_id = ANY($3))
    UNION ALL SELECT group_id, 'announcements', id, NULL, decided_at, NULL FROM kin_announcements WHERE approved AND decided_at > $1 AND decided_at <= $2 AND until_at > $2 AND ($3::text[] IS NULL OR group_id = ANY($3))`, 'kin'));
  // A YuhKin shows the public YuhEvents on its interest; a new one there is news.
  if (some('kin')) {
    const events = await db.query<{ id: string; topic: string; host_id: string; created_at: string | Date }>("SELECT id, topic, host_id, created_at FROM yuh_events WHERE audience = 'public' AND space_id IS NULL AND cancelled_at IS NULL AND created_at > $1 AND created_at <= $2 AND starts_at > $2", [from, to]);
    if (events.length) for (const g of await db.query<{ id: string; interest: string }>('SELECT id, interest FROM kin_groups WHERE approved_at IS NOT NULL AND removed_at IS NULL AND ($1::text[] IS NULL OR id = ANY($1))', [ids('kin')]))
      add('kin', events.filter((e) => kinEventTopics(g.interest).includes(e.topic)).map((e) => ({ id: g.id, kind: 'events', ref: e.id, by: e.host_id, at: e.created_at })));
  }
  // In a YuhSpace, what the people who run it post to everyone is an announcement.
  add('space', await q(`SELECT p.space_id AS id, CASE WHEN m.role IN ('founder', 'owner', 'administrator') THEN 'announcements' ELSE 'posts' END AS kind, p.id AS ref, p.author_id AS by, p.created_at AS at
      FROM yuh_space_posts p LEFT JOIN yuh_space_members m ON m.space_id = p.space_id AND m.user_id = p.author_id WHERE p.created_at > $1 AND p.created_at <= $2 AND p.hidden_at IS NULL AND ($3::text[] IS NULL OR p.space_id = ANY($3))
    UNION ALL SELECT space_id, 'posts', id, author_id, created_at FROM yuh_space_discussions WHERE created_at > $1 AND created_at <= $2 AND hidden_at IS NULL AND ($3::text[] IS NULL OR space_id = ANY($3))
    UNION ALL SELECT space_id, 'live', id, opened_by, opened_at FROM yuh_space_rooms WHERE opened_at > $1 AND opened_at <= $2 AND closed_at IS NULL AND ($3::text[] IS NULL OR space_id = ANY($3))`, 'space'));
  // A lesson still being checked when it was added counts from when it can be watched.
  add('course', await q(`SELECT h.target_id AS id, h.kind, h.ref, c.teacher_id AS by, GREATEST(h.at, v.posted_at) AS at FROM keep_up_happenings h JOIN learn_courses c ON c.id = h.target_id AND c.deleted_at IS NULL JOIN video_posts v ON v.id = h.ref AND v.status = 'posted'
      WHERE h.target = 'course' AND h.kind = 'lessons' AND h.at > 'epoch' AND GREATEST(h.at, v.posted_at) > $1 AND GREATEST(h.at, v.posted_at) <= $2 AND ($3::text[] IS NULL OR h.target_id = ANY($3)) AND EXISTS (SELECT 1 FROM learn_course_lessons l WHERE l.course_id = h.target_id AND l.lesson_id = h.ref)
    UNION ALL SELECT h.target_id, h.kind, h.ref, c.teacher_id, h.at FROM keep_up_happenings h JOIN learn_courses c ON c.id = h.target_id AND c.deleted_at IS NULL WHERE h.target = 'course' AND h.kind = 'changes' AND h.at > $1 AND h.at <= $2 AND ($3::text[] IS NULL OR h.target_id = ANY($3))
    UNION ALL SELECT k.course_id, 'live-classes', k.id, c.teacher_id, k.created_at FROM learn_classes k JOIN learn_courses c ON c.id = k.course_id AND c.deleted_at IS NULL WHERE k.cancelled_at IS NULL AND k.created_at > $1 AND k.created_at <= $2 AND ($3::text[] IS NULL OR k.course_id = ANY($3))`, 'course'));
  add('shop', await q(`SELECT owner_id AS id, 'listings' AS kind, id AS ref, owner_id AS by, listed_at AS at FROM market_listings WHERE live IS NOT NULL AND paused_at IS NULL AND taken_down_at IS NULL AND listed_at > $1 AND listed_at <= $2 AND ($3::text[] IS NULL OR owner_id = ANY($3))
    UNION ALL SELECT h.target_id, h.kind, h.ref, l.owner_id, h.at FROM keep_up_happenings h JOIN market_listings l ON l.id = h.ref AND l.live IS NOT NULL AND l.paused_at IS NULL AND l.taken_down_at IS NULL WHERE h.target = 'shop' AND h.at > $1 AND h.at <= $2 AND ($3::text[] IS NULL OR h.target_id = ANY($3))`, 'shop'));
  if (some('topic') || some('place')) {
    const topics = ids('topic') ?? (await db.query<{ id: string }>("SELECT DISTINCT target_id AS id FROM keep_up_settings WHERE target_kind = 'topic'")).map((x) => x.id);
    const chosen = new Set(ids('place') ?? (await db.query<{ id: string }>("SELECT DISTINCT target_id AS id FROM keep_up_settings WHERE target_kind = 'place'")).map((x) => x.id));
    const videos = topics.length || chosen.size ? await db.query<{ id: string; owner_id: string; topic: string | null; hashtags: string[]; country: string | null; posted_at: string | Date }>(
      `SELECT id, owner_id, lower(topic) AS topic, hashtags, country, posted_at FROM video_posts WHERE status = 'posted' AND visibility = 'everyone' AND format <> 'yarns' AND posted_at > $1 AND posted_at <= $2
         AND (lower(topic) = ANY($3) OR hashtags && $4 OR (country = ANY($5) AND lower(topic) = ANY($6)))`, [from, to, topics, topics.map(hashtagOf).filter(Boolean), [...chosen], DAILY]) : [];
    for (const v of videos) {
      add('topic', topics.filter((t) => v.topic === t || v.hashtags.includes(hashtagOf(t))).map((t) => ({ id: t, kind: 'round-up', ref: v.id, by: v.owner_id, at: v.posted_at })));
      // YuhDaily from a place: everyday life there, on YuhDaily's own YuhTopics.
      if (v.country && chosen.has(v.country) && v.topic && DAILY.includes(v.topic)) add('place', [{ id: v.country, kind: 'daily', ref: v.id, by: v.owner_id, at: v.posted_at }]);
    }
  }
  if (some('place') || some('blog-topic')) {
    const [places, topics] = [ids('place'), ids('blog-topic')];
    // A culture day there, a few days ahead (registers/culture-days.v1.json); the same for everyone, so nothing is looked up.
    if (some('place')) add('place', cultureDayNews(new Date(from), new Date(to)).filter((n) => !places || places.includes(n.place)).map((n) => ({ id: n.place, kind: 'culture-days', ref: n.id, by: null, at: n.at })));
    for (const p of await db.query<{ id: string; countries: string[]; topics: string[]; at: string | Date }>("SELECT id, countries, COALESCE(live_topics, '{}') AS topics, COALESCE(publish_at, published_at) AS at FROM blog_posts WHERE status <> 'unpublished' AND live_title IS NOT NULL AND COALESCE(publish_at, published_at) > $1 AND COALESCE(publish_at, published_at) <= $2", [from, to])) {
      add('place', p.countries.filter((c) => !places || places.includes(c)).map((id) => ({ id, kind: 'blog-posts', ref: p.id, by: null, at: p.at })));
      add('blog-topic', p.topics.filter((t) => !topics || topics.includes(t)).map((id) => ({ id, kind: 'posts', ref: p.id, by: null, at: p.at })));
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** May this person be told: never their own, never across a block, never a video or an item they can't see. */
async function may(db: Db, me: string, h: Happening): Promise<boolean> {
  if (h.by === me || (h.to && h.to !== me)) return false;
  if (h.by && (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [me, h.by])).length) return false;
  if (h.by && h.kind !== 'price-drops' && (await isAway(db, me, h.by))) return false;
  if (h.kind === 'price-drops') return (await db.query('SELECT 1 FROM market_list_items i JOIN saved_lists l ON l.id = i.list_id AND l.deleted_at IS NULL WHERE l.owner_id = $1 AND i.listing_id = $2 LIMIT 1', [me, h.ref])).length > 0;
  if (h.kind === 'round-up' || h.kind === 'daily') {
    const v = (await db.query<Post>('SELECT * FROM video_posts WHERE id = $1', [h.ref]))[0];
    return !!v && maySee(db, me, v);
  }
  return true;
}

type Reader = { prefs: PushPrefs; zone: string | null; saver: boolean; away: boolean };
/** The same rules as for people: their setting, quiet hours, Data Saver, and once a week for someone who has been away. */
function timingOf(k: Kept, r: Reader, kind: string, quiet: boolean, now: Date): KeepUpTiming | null {
  const s = k.setting ?? thingStart(k.target);
  let t = deliveryFor(s, kind, { now, quietHours: quiet, teen: false });
  if (t === 'now' && (push.things.neverRightAway.includes(k.target) || saves(r.prefs, r.saver, kind))) t = s.roundUp;
  return t && r.away ? 'weekly' : t;
}

/** What goes in a round-up now, one line for each; `letter`: the week's email instead, for those who chose it there. */
export async function thingsFor(db: Db, me: string, r: Reader, o: { days: number; weekly: boolean; letter?: boolean; now: Date }): Promise<ThingNews[]> {
  const mine = (await kept(db, { user: me })).filter((k) => {
    const where = (k.setting ?? thingStart(k.target)).where;
    return o.letter ? where.includes('letter') : where.some((x) => x !== 'letter');
  }).slice(0, push.things.most);
  if (!mine.length) return [];
  const by = new Map(mine.map((k) => [`${k.target}:${k.id}`, k]));
  const lines = new Map<string, ThingNews>();
  for (const h of await happenings(db, new Date(o.now.getTime() - o.days * 86_400_000).toISOString(), o.now.toISOString(), mine)) {
    const key = `${h.target}:${h.id}`;
    const k = by.get(key);
    if (!k || h.at < new Date(k.since).toISOString() || lines.get(key)?.kinds.includes(h.kind)) continue;
    const t = timingOf(k, r, h.kind, isQuiet(r.prefs, clockIn(r.zone, new Date(h.at))), o.now);
    // By email everything chosen comes, whenever it was to come.
    const fits = o.letter ? t !== null : t === 'weekly' ? o.weekly : t === 'daily' && o.now.getTime() - Date.parse(h.at) <= 86_400_000;
    if (!fits || !(await may(db, me, h))) continue;
    const line = lines.get(key) ?? { target: k.target, id: k.id, kinds: [] };
    line.kinds.push(h.kind);
    lines.set(key, line);
  }
  return [...lines.values()];
}

/** Every minute: what came since, to those who want it right away. `tell` sends the one notice an hour for each. */
export async function thingsNow(db: Db, from: string, now: Date, tell: (k: Kept, h: Happening) => Promise<boolean>, reader: (id: string) => Promise<Reader | null>): Promise<number> {
  let told = 0;
  const seen = new Set<string>();
  for (const h of await happenings(db, from, now.toISOString(), null)) {
    // An answer to someone was told at once, by name, when it was written (kin-talk.ts).
    if (push.things.neverRightAway.includes(h.target) || h.to) continue;
    for (const k of await kept(db, { target: h.target, id: h.id })) {
      const key = `${k.user_id}:${h.target}:${h.id}`;
      if (seen.has(key) || h.at < new Date(k.since).toISOString()) continue;
      const s = k.setting ?? thingStart(k.target);
      // Most want this in a round-up: decided from the setting alone, before anything else is read.
      if (deliveryFor(s, h.kind, { now, quietHours: false, teen: false }) !== 'now') continue;
      const r = await reader(k.user_id);
      if (!r || timingOf(k, r, h.kind, isQuiet(r.prefs, clockIn(r.zone, now)), now) !== 'now' || !(await may(db, k.user_id, h))) continue;
      seen.add(key);
      if (await tell(k, h)) told += 1;
    }
  }
  return told;
}

/** The names people know them by. One that is gone, or behind a block, has none and is left out. */
export async function thingNames(db: Db, me: string, list: { target: ThingTarget; id: string }[], now: Date): Promise<Map<string, ThingName>> {
  const ids = (t: ThingTarget) => list.filter((x) => x.target === t).map((x) => x.id);
  const out = new Map<string, ThingName>();
  const put = (target: ThingTarget, id: string, name: string | null, interest?: string) => out.set(`${target}:${id}`, { target, id, name, ...(interest ? { interest } : {}) });
  for (const g of await db.query<{ id: string; interest: string; core: boolean; name: string | null }>('SELECT id, interest, core, name FROM kin_groups WHERE id = ANY($1) AND approved_at IS NOT NULL AND removed_at IS NULL', [ids('kin')])) put('kin', g.id, g.core ? null : g.name, g.core ? g.interest : undefined);
  for (const s of await db.query<{ id: string; name: string }>('SELECT s.id, s.name FROM yuh_spaces s JOIN yuh_space_members m ON m.space_id = s.id AND m.user_id = $2 WHERE s.id = ANY($1) AND s.deleted_at IS NULL', [ids('space'), me])) put('space', s.id, s.name);
  for (const c of await db.query<{ id: string; title: string }>('SELECT id, title FROM learn_courses WHERE id = ANY($1) AND deleted_at IS NULL', [ids('course')])) put('course', c.id, c.title);
  const shops = ids('shop');
  if (shops.length) {
    const open = (await db.query<{ id: string; item: string }>('SELECT DISTINCT ON (l.owner_id) l.owner_id AS id, l.id AS item FROM market_listings l WHERE l.owner_id = ANY($1) AND l.live IS NOT NULL AND l.paused_at IS NULL AND l.taken_down_at IS NULL AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = l.owner_id) OR (b.blocker_id = l.owner_id AND b.blocked_id = $2)) ORDER BY l.owner_id, l.listed_at DESC', [shops, me]));
    const who = await people(db, open.map((x) => x.id), now);
    for (const { id, item } of open) {
      const p = who.get(id);
      if (p) out.set(`shop:${id}`, { target: 'shop', id, name: p.username ? `@${p.username}` : p.displayName, item });
    }
  }
  for (const t of ids('topic')) if (topicKey(t) === t && t) put('topic', t, topicName(t));
  // A place's name is said in the reader's own language, from its code.
  for (const c of ids('place')) if (placeByCode(c)) put('place', c, null);
  for (const t of await db.query<{ id: string; name: string }>('SELECT id, name FROM blog_topics WHERE id = ANY($1)', [ids('blog-topic')])) put('blog-topic', t.id, t.name);
  return out;
}

/**
 * Every few minutes: what has no time of its own is noted when it is first seen (a YuhLesson put in a YuhShi Course, a
 * course that closed or opened again, a lower price). What was there before the first look is not news, and a lesson
 * that is only moved about isn't either.
 */
export async function noteThings(ctx: AppContext): Promise<{ noted: number }> {
  const now = ctx.now().toISOString();
  const lately = new Date(ctx.now().getTime() - 86_400_000).toISOString();
  return ctx.db.transaction(async (tx) => {
    let noted = (await tx.query("INSERT INTO keep_up_happenings (target, target_id, kind, ref, at) SELECT 'course', l.course_id, 'lessons', l.lesson_id, CASE WHEN EXISTS (SELECT 1 FROM keep_up_happenings h WHERE h.target = 'course' AND h.target_id = l.course_id AND h.kind = 'changes') THEN $1::timestamptz ELSE 'epoch'::timestamptz END FROM learn_course_lessons l WHERE NOT EXISTS (SELECT 1 FROM keep_up_happenings h WHERE h.target = 'course' AND h.target_id = l.course_id AND h.kind = 'lessons' AND h.ref = l.lesson_id) ON CONFLICT DO NOTHING RETURNING ref", [now])).length;
    noted += (await tx.query("UPDATE keep_up_happenings h SET was = to_jsonb(c.status), at = CASE WHEN c.status IN ('open', 'closed') THEN $1::timestamptz ELSE h.at END FROM learn_courses c WHERE h.target = 'course' AND h.target_id = c.id AND h.kind = 'changes' AND c.updated_at > $2 AND c.status IN ('open', 'closed') AND h.was IS DISTINCT FROM to_jsonb(c.status) RETURNING h.ref", [now, lately])).length;
    await tx.query("INSERT INTO keep_up_happenings (target, target_id, kind, ref, at, was) SELECT 'course', c.id, 'changes', 'status', 'epoch', to_jsonb(c.status) FROM learn_courses c WHERE c.status IN ('open', 'closed') AND c.deleted_at IS NULL ON CONFLICT DO NOTHING");
    // Going up is never news, but it is remembered, so coming back to the old price isn't told as a drop from nowhere.
    noted += (await tx.query(`UPDATE keep_up_happenings h SET was = l.live->'prices', at = CASE WHEN EXISTS (SELECT 1 FROM jsonb_each_text(h.was) o JOIN jsonb_each_text(l.live->'prices') n ON n.key = o.key WHERE o.value ~ '^[0-9]+$' AND n.value ~ '^[0-9]+$' AND n.value::bigint < o.value::bigint) THEN $1::timestamptz ELSE 'epoch'::timestamptz END
      FROM market_listings l WHERE h.target = 'shop' AND h.kind = 'price-drops' AND h.ref = l.id AND l.updated_at > $2 AND jsonb_typeof(l.live->'prices') = 'object' AND h.was IS DISTINCT FROM l.live->'prices' RETURNING h.ref`, [now, lately])).length;
    await tx.query("INSERT INTO keep_up_happenings (target, target_id, kind, ref, at, was) SELECT 'shop', l.owner_id, 'price-drops', l.id, 'epoch', l.live->'prices' FROM market_listings l WHERE jsonb_typeof(l.live->'prices') = 'object' ON CONFLICT DO NOTHING");
    return { noted };
  });
}

/** Chosen ones that were stopped are let go once a day. */
export async function sweepThings(ctx: AppContext): Promise<{ gone: number }> {
  const rows = await ctx.db.query("DELETE FROM keep_up_settings WHERE target_kind = ANY($1) AND setting->>'level' = 'nothing' AND setting->'where' = '[]'::jsonb AND updated_at < $2 RETURNING user_id", [CHOSEN, new Date(ctx.now().getTime() - 86_400_000).toISOString()]);
  return { gone: rows.length };
}

export function keepUpThingsModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    /** Everything besides people that this person keeps up with, for the one list in Settings. */
    app.get('/v1/me/keep-up-things', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const mine = (await kept(db, { user: me })).slice(0, push.things.most);
      const names = await thingNames(db, me, mine, ctx.now());
      return reply.send({ ok: true, things: mine.flatMap((k) => { const n = names.get(`${k.target}:${k.id}`); return n ? [{ ...n, setting: k.setting }] : []; }) });
    });
    /** YuhBlog's topics, to keep up with one. */
    app.get('/v1/me/keep-up-things/blog-topics', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      return me ? reply.send({ ok: true, topics: await db.query('SELECT id, name FROM blog_topics ORDER BY name') }) : reply;
    });
  };
}
