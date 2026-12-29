/**
 * A person's profile and how they can be reached (registers/profile-modes.v1.json; owner, 2026-12-29): private or
 * public, away or hidden, who asked to keep up, and first messages. Every service that shows a person, writes to them or
 * rings them asks here, so one answer holds everywhere.
 */
import type { Db } from '@yuhshi/db';
import { levelOf, notice as N } from '@yuhshi/registers/notice';
import { lookOf, modeStart, partShown, profileModes as R, stateNow, type Look, type ProfileMode, type ProfilePart, type ProfileState, type Writing } from '@yuhshi/registers/profile-modes';
import { clockIn } from '@yuhshi/registers/push';
import { STILL } from './kindly';

type Q = Pick<Db, 'query'>;
type Row = { user_id: string; private: boolean; state: ProfileState; until: string | Date | null; reason: ProfileMode['reason']; week: ProfileMode['week']; reach: string[]; parts: Partial<ProfileMode['parts']>; push_zone: string | null };

/** For a query: `who` is not hidden. The minute job ends a mode whose time is over, so the row alone says it. */
export const notHidden = (who: string) => `NOT EXISTS (SELECT 1 FROM profile_modes pm WHERE pm.user_id = ${who} AND pm.state = 'hidden')`;
/** For a query that brings people up by itself: `who` is neither hidden nor away. */
export const isHere = (who: string) => `NOT EXISTS (SELECT 1 FROM profile_modes pm WHERE pm.user_id = ${who} AND pm.state <> 'here')`;

export async function modesOf(db: Q, ids: readonly string[], now: Date): Promise<Map<string, ProfileMode & { now: ProfileState }>> {
  const out = new Map<string, ProfileMode & { now: ProfileState }>(ids.map((id) => [id, { ...modeStart(), now: 'here' }]));
  if (!ids.length) return out;
  for (const r of await db.query<Row>('SELECT m.*, u.push_zone FROM profile_modes m JOIN users u ON u.id = m.user_id WHERE m.user_id = ANY($1)', [[...new Set(ids)]])) {
    const m: ProfileMode = { private: r.private, state: r.state, until: r.until ? new Date(r.until).toISOString() : null, reason: r.reason, week: r.week, reach: r.reach, parts: { ...modeStart().parts, ...r.parts } };
    out.set(r.user_id, { ...m, now: stateNow(m, now, clockIn(r.push_zone, now)) });
  }
  return out;
}
export const modeOf = async (db: Q, id: string, now: Date) => (await modesOf(db, [id], now)).get(id)!;

const keepsUp = async (db: Q, who: string, person: string) => (await db.query('SELECT 1 FROM keep_up WHERE user_id = $1 AND creator_id = $2', [who, person])).length > 0;
const blocked = async (db: Q, a: string, b: string) => (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [a, b])).length > 0;

/** What of this person's profile someone sees. */
export async function lookAt(db: Q, viewer: string, person: string, now: Date): Promise<Look> {
  if (viewer === person) return 'self';
  const m = await modeOf(db, person, now);
  return lookOf({ self: false, blocked: await blocked(db, viewer, person), state: m.now, private: m.private, keepsUp: await keepsUp(db, viewer, person) });
}

/** The answered first messages: these two write and call like people who keep up both ways, while the one written to still keeps up. */
const ANSWERED = `SELECT f.from_id, f.to_id FROM first_messages f JOIN keep_up k ON k.user_id = f.to_id AND k.creator_id = f.from_id WHERE f.answered_at IS NOT NULL`;
export async function answeredWith(db: Q, me: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `SELECT DISTINCT CASE WHEN p.from_id = $1 THEN p.to_id ELSE p.from_id END AS id FROM (${ANSWERED} AND $1 IN (f.from_id, f.to_id)) p
      WHERE NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id IN (p.from_id, p.to_id) AND b.blocked_id IN (p.from_id, p.to_id))`,
    [me],
  );
  return rows.map((r) => r.id);
}

/** Whether `me` may write to `other` now, and what stands between them. Never says that a no was given. */
export async function writing(db: Q, me: string, other: string): Promise<Writing> {
  if (me === other || (await blocked(db, me, other))) return 'no';
  if ((await db.query("SELECT 1 FROM profile_modes WHERE user_id IN ($1, $2) AND state = 'hidden'", [me, other])).length) return 'no';
  const [mine, theirs] = [await keepsUp(db, me, other), await keepsUp(db, other, me)];
  if (mine && theirs) return 'yes';
  for (const f of await db.query<{ from_id: string; answered_at: unknown; no_at: unknown }>('SELECT from_id, answered_at, no_at FROM first_messages WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)', [me, other])) {
    const sent = f.from_id === me;
    // The one who was written to must still keep up with the one who wrote.
    if (!(sent ? theirs : mine)) continue;
    if (f.answered_at) return 'yes';
    if (sent) return 'waiting';
    if (!f.no_at) return 'answer';
  }
  return theirs ? 'first' : 'no';
}

/** Away or hidden for this person now, and until when; null while they can be reached. */
export async function awayNow(db: Q, person: string, from: string, now: Date): Promise<{ until: string | null; reason: ProfileMode['reason'] } | null> {
  const m = await modeOf(db, person, now);
  if (m.now === 'here' || (m.now === 'away' && m.reach.includes(from))) return null;
  const chosen = m.state === m.now;
  return { until: m.now === 'away' && chosen ? m.until : null, reason: m.now === 'away' && chosen ? m.reason : null };
}

/** What still comes as an alert while someone is away: safety, sign-ins, money, orders and what only they can answer. */
const ALWAYS = new Set<string>([...STILL.filter((k) => k !== 'missed-call'), ...['orders', 'support', 'safety'].flatMap((g) => (N.groups as Record<string, { kinds: string[] }>)[g]!.kinds)]);
export const stillAlerts = (kind: string): boolean => ALWAYS.has(kind) || (levelOf(kind as never) === 'urgent' && kind !== 'missed-call' && kind !== 'call-back');
export const waitsWhileAway = (m: { now: ProfileState; reach: string[] }, kind: string, actor: string | null): boolean => m.now !== 'here' && !stillAlerts(kind) && !(actor && m.reach.includes(actor));

/**
 * Who can watch this person's videos while the profile is private or hidden. What they chose for each video is kept in
 * `mode_videos` and comes back; asked again after a post or a change, for that video alone. Lessons in a YuhCourse
 * stay as they are: people paid for them.
 */
export async function settleVideos(db: Q, owner: string, video: string | null = null): Promise<void> {
  const one = 'v.owner_id = $1 AND ($2::text IS NULL OR v.id = $2)';
  const m = (await db.query<{ private: boolean; state: ProfileState }>('SELECT private, state FROM profile_modes WHERE user_id = $1', [owner]))[0];
  await db.query(`UPDATE video_posts v SET visibility = s.was FROM mode_videos s WHERE s.video_id = v.id AND ${one}`, [owner, video]);
  await db.query(`DELETE FROM mode_videos s USING video_posts v WHERE s.video_id = v.id AND ${one}`, [owner, video]);
  if (!m || (m.state !== 'hidden' && !m.private)) return;
  const from = m.state === 'hidden' ? "v.visibility <> 'only-me'" : "v.visibility = 'everyone'";
  await db.query(
    `WITH kept AS (INSERT INTO mode_videos (video_id, was) SELECT v.id, v.visibility FROM video_posts v
        WHERE ${one} AND ${from} AND v.status <> 'deleted' AND NOT EXISTS (SELECT 1 FROM learn_course_lessons l WHERE l.lesson_id = v.id) RETURNING video_id)
     UPDATE video_posts v SET visibility = $3 FROM kept WHERE kept.video_id = v.id`,
    [owner, video, m.state === 'hidden' ? 'only-me' : 'connected'],
  );
}
/** A video for everyone, on a profile that is private now: whoever keeps up with its maker may watch it. */
export const keptForKeepUps = async (db: Q, viewer: string, video: string, owner: string): Promise<boolean> =>
  (await db.query("SELECT 1 FROM mode_videos WHERE video_id = $1 AND was = 'everyone'", [video])).length > 0 && keepsUp(db, viewer, owner);
/** Meant for everyone, whatever the profile's mode makes of it now (a new account's first public videos are looked at). */
export const meantForEveryone = async (db: Q, v: { id: string; visibility: string }): Promise<boolean> =>
  v.visibility === 'everyone' || (await db.query("SELECT 1 FROM mode_videos WHERE video_id = $1 AND was = 'everyone'", [v.id])).length > 0;

/** Someone wants to keep up. A private profile is asked first; true when it was only asked. */
export async function askToKeepUp(db: Q, me: string, person: string, now: Date): Promise<'keeps' | 'asked' | 'new-ask' | 'many'> {
  if (await keepsUp(db, me, person)) return 'keeps';
  if (!(await db.query('SELECT 1 FROM profile_modes WHERE user_id = $1 AND private', [person])).length) return 'keeps';
  const day = new Date(now.getTime() - 86_400_000).toISOString();
  const forget = new Date(now.getTime() - R.asks.forgetDays * 86_400_000).toISOString();
  const was = (await db.query<{ no_at: string | Date | null }>('SELECT no_at FROM keep_asks WHERE asker_id = $1 AND person_id = $2', [me, person]))[0];
  if (was && (!was.no_at || new Date(was.no_at).toISOString() > forget)) return 'asked';
  if ((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM keep_asks WHERE asker_id = $1 AND at > $2', [me, day]))[0]!.n >= R.asks.perDay) return 'many';
  await db.query('INSERT INTO keep_asks (asker_id, person_id, at) VALUES ($1, $2, $3) ON CONFLICT (asker_id, person_id) DO UPDATE SET at = $3, no_at = NULL', [me, person, now.toISOString()]);
  return 'new-ask';
}

/** Every minute: a chosen time that is over. The person is back, and their videos are as they were. Never for an account that is leaving. */
export async function endModes(ctx: { db: Db; now: () => Date }): Promise<{ ended: number }> {
  const over = await ctx.db.query<{ user_id: string }>("SELECT user_id FROM profile_modes m WHERE state <> 'here' AND until IS NOT NULL AND until <= $1 AND NOT EXISTS (SELECT 1 FROM account_leaving l WHERE l.user_id = m.user_id) LIMIT 200", [ctx.now().toISOString()]);
  for (const { user_id } of over) await ctx.db.transaction(async (tx) => {
    await tx.query("UPDATE profile_modes SET state = 'here', until = NULL, reason = NULL, at = $2 WHERE user_id = $1", [user_id, ctx.now().toISOString()]);
    await settleVideos(tx, user_id);
  });
  return { ended: over.length };
}

/** Whether someone sees this part of the profile. Null viewer: someone on yuhshi.com, who sees only an open, public profile. */
export async function partOpen(db: Q, viewer: string | null, owner: string, part: ProfilePart, now: Date): Promise<boolean> {
  if (viewer === owner) return true;
  const m = await modeOf(db, owner, now);
  if (viewer === null) return m.now !== 'hidden' && !m.private && m.parts[part] === 'everyone';
  const look = await lookAt(db, viewer, owner, now);
  return look === 'open' && partShown(m.parts[part], { self: false, keepsUp: await keepsUp(db, viewer, owner) });
}

/** What goes on while this person is hidden, soonest first: named before they hide, and never ended by it. */
export type GoesOn = { kind: 'work' | 'order' | 'lesson' | 'event' | 'explore' | 'class'; id: string; title: string | null; other: string | null; at: string | null };
export const GOES_ON_MOST = 10;
export async function goesOn(db: Q, me: string, now: Date): Promise<{ items: GoesOn[]; more: boolean }> {
  const rows = await db.query<Omit<GoesOn, 'at'> & { at: string | Date | null }>(
    `SELECT * FROM (
       SELECT 'work' AS kind, id, title, CASE WHEN buyer_id = $1 THEN seller_id ELSE buyer_id END AS other, NULL::timestamptz AS at FROM work_jobs WHERE $1 IN (buyer_id, seller_id) AND state = 'agreed'
       UNION ALL SELECT 'order', id, title, CASE WHEN buyer_id = $1 THEN seller_id ELSE buyer_id END, NULL FROM market_orders WHERE $1 IN (buyer_id, seller_id) AND kind <> 'work' AND money = 'held'
       UNION ALL SELECT 'lesson', id, NULL, CASE WHEN tutor_id = $1 THEN learner_id ELSE tutor_id END, starts_at FROM tutor_lessons WHERE $1 IN (tutor_id, learner_id) AND booked_at IS NOT NULL AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2
       UNION ALL SELECT 'event', id, title, NULL, starts_at FROM yuh_events WHERE host_id = $1 AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2
       UNION ALL SELECT 'explore', s.id, x.title, NULL, s.starts_at FROM explore_sessions s JOIN explore_experiences x ON x.id = s.experience_id WHERE x.host_id = $1 AND s.cancelled_at IS NULL AND s.ended_at IS NULL AND s.starts_at > $2
       UNION ALL SELECT 'class', k.id, k.title, NULL, k.starts_at FROM learn_classes k JOIN learn_courses c ON c.id = k.course_id AND c.deleted_at IS NULL WHERE c.teacher_id = $1 AND k.cancelled_at IS NULL AND k.ended_at IS NULL AND k.starts_at > $2
     ) q ORDER BY at NULLS FIRST, kind, id LIMIT ${GOES_ON_MOST + 1}`,
    [me, now.toISOString()],
  );
  return { items: rows.slice(0, GOES_ON_MOST).map((r) => ({ ...r, at: r.at ? new Date(r.at).toISOString() : null })), more: rows.length > GOES_ON_MOST };
}
