/**
 * A YuhSpace's own count (registers/violations.v1.json spaces; owner, 2026-12-30): what those who run it do in it, what
 * they leave up after a report, and members who break rules again and again. What follows comes from the count alone.
 * It never adds anything to a member, and members read only what is off now, never why.
 */
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { safety } from '@yuhshi/registers';
import { isSpaceLimit, spaceConsequence, violations as V, type SpaceConsequence, type SpaceLimit, type SpaceWhy } from '@yuhshi/registers/violations';
import { can, type SpaceAccess, type SpaceRole } from '@yuhshi/registers/spaces';
import { countedSince, DAY, iso } from './violations';
import { notify } from './modules/notifications';

const S = V.spaces;
const PLACE: Record<string, string> = { 'space-post': 'yuh_space_posts', 'space-discussion': 'yuh_space_discussions', 'space-reply': 'yuh_space_replies', 'space-message': 'yuh_space_messages', 'space-room': 'yuh_space_rooms' };
export async function spaceOf(db: Db, what: string, subjectId: string | null): Promise<string | null> {
  if (!subjectId) return null;
  if (what === 'space') return subjectId;
  return PLACE[what] ? ((await db.query<{ space_id: string }>(`SELECT space_id FROM ${PLACE[what]} WHERE id = $1`, [subjectId]))[0]?.space_id ?? null) : null;
}

/** The people who run it: moderators and above. */
export async function runnersOf(db: Db, spaceId: string): Promise<string[]> {
  const rows = await db.query<{ user_id: string; role: SpaceRole; access: SpaceAccess }>('SELECT m.user_id, m.role, s.access FROM yuh_space_members m JOIN yuh_spaces s ON s.id = m.space_id WHERE m.space_id = $1', [spaceId]);
  return rows.filter((r) => can(r.role, 'moderate', r.access)).map((r) => r.user_id);
}
const tellRunners = async (db: Db, spaceId: string, kind: 'space-violation' | 'space-appeal' | 'space-limit-over', subject: string, now: Date) => {
  for (const userId of await runnersOf(db, spaceId)) await notify(db, { userId, kind, subject, link: { spaceId }, now });
};

// ---- What is off ----

export type SpaceOff = { limit: SpaceLimit; until: string | null };
export async function spaceOff(db: Db, spaceId: string, now: Date): Promise<SpaceOff[]> {
  const rows = await db.query<{ limits: string[]; until: string | Date | null }>("SELECT limits, until FROM space_violations WHERE space_id = $1 AND reversed_at IS NULL AND outcome <> 'warning' AND (until IS NULL OR until > $2)", [spaceId, now.toISOString()]);
  const out = new Map<SpaceLimit, string | null>();
  for (const r of rows) for (const l of r.limits.filter(isSpaceLimit)) {
    const until = iso(r.until);
    const had = out.get(l);
    if (had === undefined || (had !== null && (until === null || until > had))) out.set(l, until);
  }
  return [...out].map(([limit, until]) => ({ limit, until })).sort((a, b) => a.limit.localeCompare(b.limit));
}
/** SQL: nothing keeps the YuhSpace in this column out of lists and search now; `now` is the parameter with the time. */
export const spaceFindable = (column: string, now: string): string => `NOT EXISTS (SELECT 1 FROM space_violations z WHERE z.space_id = ${column} AND z.reversed_at IS NULL AND 'find' = ANY(z.limits) AND (z.until IS NULL OR z.until > ${now}))`;

const WORDS: Record<SpaceLimit, string> = { approve: 'A moderator reads posts here first', find: 'This space isn’t shown in lists', join: 'Nobody new can join this space', live: 'New rooms and events are off in this space', write: 'Writing is off in this space' };
export const spaceLimitWords = (o: SpaceOff): string => `${WORDS[o.limit]}${o.until ? ` until ${o.until.slice(0, 10)}` : ' for now'}.`;
export const SPACE_STOPS = new Map<string, SpaceLimit[]>();
for (const [l, x] of Object.entries(S.limits)) for (const r of x.stops) SPACE_STOPS.set(r, [...(SPACE_STOPS.get(r) ?? []), l as SpaceLimit]);
/** The words of a refusal when this route is off in this YuhSpace now, or null. */
export async function spaceRefusal(db: Db, route: string, spaceId: string | undefined, now: Date): Promise<string | null> {
  const stops = SPACE_STOPS.get(route);
  if (!stops || !spaceId) return null;
  const off = (await spaceOff(db, spaceId, now)).find((o) => stops.includes(o.limit));
  return off ? spaceLimitWords(off) : null;
}

// ---- Counting ----

export async function spaceCount(db: Db, spaceId: string, now: Date): Promise<number> {
  return (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM space_violations WHERE space_id = $1 AND reversed_at IS NULL AND decided_at > $2', [spaceId, countedSince(now)]))[0]?.n ?? 0;
}
/** Members' violations here that are not yet part of a space's own, in the last `manyDays`. */
const memberCount = async (db: Db, spaceId: string, now: Date): Promise<number> =>
  (await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM decisions d WHERE d.space_id = $1 AND d.number IS NOT NULL AND d.reversed_at IS NULL AND d.decided_at > $2
        AND NOT EXISTS (SELECT 1 FROM space_violations v WHERE v.decision_id = d.id)
        AND d.decided_at > coalesce((SELECT max(v.decided_at) FROM space_violations v WHERE v.space_id = $1 AND v.why = 'many' AND v.reversed_at IS NULL), '-infinity')`,
    [spaceId, new Date(now.getTime() - S.manyDays * DAY).toISOString()],
  ))[0]?.n ?? 0;

type About = { spaceId: string; userId: string; what: string; subjectId: string | null; /** Everyone could still read it when YuhShi decided. */ there: boolean; /** This one is already among the members' violations. */ written: boolean };
/** Why a broken rule counts for the YuhSpace too; null when it is a member's alone. */
async function whyFor(db: Db, a: About, now: Date): Promise<SpaceWhy | null> {
  if (a.what === 'space') return 'itself';
  if (a.what === 'space-room' && (await db.query('SELECT 1 FROM yuh_space_rooms WHERE id = $1 AND opened_by = $2', [a.subjectId, a.userId])).length) return 'runner';
  if ((await runnersOf(db, a.spaceId)).includes(a.userId)) return 'runner';
  if (a.there && a.subjectId && (await db.query('SELECT 1 FROM reports WHERE subject_kind = $1 AND subject_id = $2 AND created_at <= $3 LIMIT 1', [a.what, a.subjectId, new Date(now.getTime() - S.leftHours * 3_600_000).toISOString()])).length) return 'left';
  return (await memberCount(db, a.spaceId, now)) + (a.written ? 0 : 1) >= S.manyTimes ? 'many' : null;
}

export type SpaceBrings = SpaceConsequence & { number: number; why: SpaceWhy; name: string };
/** What deciding this would bring the YuhSpace, for the reviewer to read before deciding. */
export async function previewSpace(db: Db, o: { userId: string; what: string; subjectId: string | null }, now: Date): Promise<((rule: string) => SpaceBrings) | null> {
  const spaceId = await spaceOf(db, o.what, o.subjectId);
  if (!spaceId) return null;
  const hides = PLACE[o.what] && o.what !== 'space-room';
  const there = hides ? (await db.query(`SELECT 1 FROM ${PLACE[o.what]} WHERE id = $1 AND hidden_at IS NULL`, [o.subjectId])).length > 0 : false;
  const why = await whyFor(db, { spaceId, userId: o.userId, what: o.what, subjectId: o.subjectId, there, written: false }, now);
  if (!why) return null;
  const number = (await spaceCount(db, spaceId, now)) + 1;
  const name = (await db.query<{ name: string }>('SELECT name FROM yuh_spaces WHERE id = $1', [spaceId]))[0]?.name ?? '';
  return (rule) => ({ ...spaceConsequence({ number, rule, why }), number, why, name });
}

/** Called by `violate` alone, in the same transaction: the YuhSpace's part of a decision. */
export async function countForSpace(tx: Db, o: { decisionId: string; userId: string; what: string; subjectId: string | null; rule: string; by: string; counts: boolean; there: boolean; close: boolean }, now: Date): Promise<void> {
  const spaceId = await spaceOf(tx, o.what, o.subjectId);
  if (!spaceId) return;
  await tx.query('UPDATE decisions SET space_id = $2 WHERE id = $1', [o.decisionId, spaceId]);
  if (!o.counts) return;
  // Two reviewers at once: one count at a time.
  const live = (await tx.query<{ deleted_at: unknown }>('SELECT deleted_at FROM yuh_spaces WHERE id = $1 FOR UPDATE', [spaceId]))[0];
  if (!live || live.deleted_at) return;
  const why = await whyFor(tx, { spaceId, userId: o.userId, what: o.what, subjectId: o.subjectId, there: o.there, written: true }, now);
  if (!why) return;
  const number = (await spaceCount(tx, spaceId, now)) + 1;
  const c = o.close ? { outcome: 'suspension' as const, days: V.closingAfterDays, limits: S.pausedLimits.filter(isSpaceLimit), closing: true } : spaceConsequence({ number, rule: o.rule, why });
  const asked = (await tx.query("SELECT 1 FROM space_violations WHERE space_id = $1 AND closing = 'asked' AND reversed_at IS NULL", [spaceId])).length > 0;
  const id = newId('spaceViolation', now.getTime());
  await tx.query(
    'INSERT INTO space_violations (id, space_id, decision_id, rule, what, subject_id, why, number, outcome, limits, until, decided_at, reviewer_id, closing) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)',
    [id, spaceId, o.decisionId, o.rule, o.what, o.subjectId, why, number, c.outcome, c.limits, c.days ? new Date(now.getTime() + c.days * DAY).toISOString() : null, now.toISOString(), o.by, c.closing && !asked ? 'asked' : null],
  );
  await tellRunners(tx, spaceId, 'space-violation', id, now);
}

/** Takes one back: it no longer counts and what it switched off is on; a YuhSpace it closed is there again. */
export async function undoSpaceViolation(tx: Db, id: string, now: Date): Promise<string | null> {
  const v = (await tx.query<{ space_id: string; closing: string | null; decided_at: string | Date }>('UPDATE space_violations SET reversed_at = $2, tell = NULL WHERE id = $1 AND reversed_at IS NULL RETURNING space_id, closing, decided_at', [id, now.toISOString()]))[0];
  if (!v) return null;
  const closed = await tx.query("SELECT 1 FROM space_violations WHERE space_id = $1 AND closing = 'agreed' AND reversed_at IS NULL", [v.space_id]);
  // Only what YuhShi closed comes back: one its owner deleted themselves stays deleted.
  if (v.closing === 'agreed' && !closed.length && (await tx.query('UPDATE yuh_spaces SET deleted_at = NULL WHERE id = $1 AND deleted_at = $2 RETURNING id', [v.space_id, iso(v.decided_at)])).length) await tx.query("UPDATE space_violations SET tell = 'open', tell_after = '' WHERE id = $1", [id]);
  return v.space_id;
}
/** A person's decision was wrong: what it brought the YuhSpace goes with it, also when it was one of the many. */
export async function undoSpaceFor(tx: Db, decisionId: string, now: Date): Promise<void> {
  const d = (await tx.query<{ space_id: string | null; decided_at: string | Date }>('SELECT space_id, decided_at FROM decisions WHERE id = $1', [decisionId]))[0];
  if (!d?.space_id) return;
  const own = await tx.query<{ id: string }>("SELECT id FROM space_violations WHERE decision_id = $1 AND why <> 'many' AND reversed_at IS NULL", [decisionId]);
  const back = own.map((v) => v.id);
  // The group of members' violations this one was in: still enough of them without it?
  const group = (await tx.query<{ id: string; decided_at: string | Date }>("SELECT id, decided_at FROM space_violations WHERE space_id = $1 AND why = 'many' AND reversed_at IS NULL AND decided_at >= $2 ORDER BY decided_at LIMIT 1", [d.space_id, iso(d.decided_at)]))[0];
  if (group && !own.length) {
    const at = new Date(group.decided_at);
    const left = (await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM decisions x WHERE x.space_id = $1 AND x.id <> $2 AND x.number IS NOT NULL AND x.reversed_at IS NULL AND x.decided_at <= $3 AND x.decided_at > $4
          AND NOT EXISTS (SELECT 1 FROM space_violations v WHERE v.decision_id = x.id AND v.why <> 'many')
          AND x.decided_at > coalesce((SELECT max(v.decided_at) FROM space_violations v WHERE v.space_id = $1 AND v.why = 'many' AND v.reversed_at IS NULL AND v.decided_at < $3), '-infinity')`,
      [d.space_id, decisionId, at.toISOString(), new Date(at.getTime() - S.manyDays * DAY).toISOString()],
    ))[0]?.n ?? 0;
    if (left < S.manyTimes) back.push(group.id);
  }
  for (const id of back) if (await undoSpaceViolation(tx, id, now)) await tellRunners(tx, d.space_id, 'space-appeal', id, now);
}

// ---- Closing and appeals ----

type Held = { space_id: string; reviewer_id: string; second_by: string | null; closing: string | null; reversed_at: unknown; appeal_at: unknown; appeal_outcome: string | null };
const lock = async (tx: Db, id: string) => (await tx.query<Held>('SELECT space_id, reviewer_id, second_by, closing, reversed_at, appeal_at, appeal_outcome FROM space_violations WHERE id = $1 FOR UPDATE', [id]))[0];
const inIt = async (db: Db, spaceId: string, userId: string) => (await db.query('SELECT 1 FROM yuh_space_members WHERE space_id = $1 AND user_id = $2', [spaceId, userId])).length > 0;

export async function answerSpaceClosing(tx: Db, id: string, by: string, yes: boolean, now: Date): Promise<'done' | 'gone' | 'own'> {
  const v = await lock(tx, id);
  if (!v || v.closing !== 'asked' || v.reversed_at) return 'gone';
  if (v.reviewer_id === by || (await inIt(tx, v.space_id, by))) return 'own';
  if (!yes) {
    await tx.query("UPDATE space_violations SET closing = 'kept', second_by = $2 WHERE id = $1", [id, by]);
    return 'done';
  }
  const t = now.toISOString();
  // Appeals are counted from the day it really closed.
  await tx.query("UPDATE space_violations SET closing = 'agreed', outcome = 'removal', until = NULL, second_by = $2, decided_at = $3 WHERE id = $1", [id, by, t]);
  // One its owner had already deleted is no news to its members.
  if ((await tx.query('UPDATE yuh_spaces SET deleted_at = $2 WHERE id = $1 AND deleted_at IS NULL RETURNING id', [v.space_id, t])).length) await tx.query("UPDATE space_violations SET tell = 'closed' WHERE id = $1", [id]);
  await tx.query('UPDATE yuh_space_rooms SET closed_at = $2 WHERE space_id = $1 AND closed_at IS NULL', [v.space_id, t]);
  await tx.query('UPDATE yuh_events SET cancelled_at = $2 WHERE space_id = $1 AND cancelled_at IS NULL AND ended_at IS NULL', [v.space_id, t]);
  await tellRunners(tx, v.space_id, 'space-violation', `${id}:closed`, now);
  return 'done';
}
export async function answerSpaceAppeal(tx: Db, id: string, by: string, outcome: 'upheld' | 'overturned', now: Date): Promise<'done' | 'gone' | 'own'> {
  const v = await lock(tx, id);
  if (!v || !v.appeal_at || v.appeal_outcome) return 'gone';
  if (v.reviewer_id === by || v.second_by === by || (await inIt(tx, v.space_id, by))) return 'own';
  await tx.query('UPDATE space_violations SET appeal_outcome = $2, appeal_reviewer = $3, appeal_decided_at = $4 WHERE id = $1', [id, outcome, by, now.toISOString()]);
  if (outcome === 'overturned') await undoSpaceViolation(tx, id, now);
  await tellRunners(tx, v.space_id, 'space-appeal', id, now);
  return 'done';
}
/** Someone whose YuhSpace was closed can't start again with a new one at once. */
export async function mayCreateSpace(db: Db, userId: string, now: Date): Promise<boolean> {
  return !(await db.query("SELECT 1 FROM space_violations v JOIN yuh_space_members m ON m.space_id = v.space_id AND m.user_id = $1 AND m.role IN ('founder', 'owner') WHERE v.closing = 'agreed' AND v.reversed_at IS NULL AND v.decided_at > $2", [userId, new Date(now.getTime() - S.newAfterDays * DAY).toISOString()])).length;
}

/**
 * By the clock, some at a time however many are in it: members hear once that their YuhSpace closed, and those who heard
 * that hear when it is open again. Only in YuhShi. Those who run it have their own notice, with the reason.
 */
export async function tellMembers(db: Db, now: Date): Promise<number> {
  const v = (await db.query<{ id: string; space_id: string; what: string; tell: 'closed' | 'open'; tell_after: string; name: string }>('SELECT v.id, v.space_id, v.what, v.tell, v.tell_after, s.name FROM space_violations v JOIN yuh_spaces s ON s.id = v.space_id WHERE v.tell IS NOT NULL ORDER BY v.id LIMIT 1'))[0];
  if (!v) return 0;
  const runners = await runnersOf(db, v.space_id);
  const people = v.tell === 'closed'
    ? await db.query<{ user_id: string }>('SELECT user_id FROM yuh_space_members WHERE space_id = $1 AND user_id > $2 ORDER BY user_id LIMIT $3', [v.space_id, v.tell_after, S.tellAtOnce])
    : await db.query<{ user_id: string }>("SELECT m.user_id FROM yuh_space_members m WHERE m.space_id = $1 AND m.user_id > $2 AND EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = m.user_id AND n.kind = 'space-closed' AND n.subject = $4) ORDER BY m.user_id LIMIT $3", [v.space_id, v.tell_after, S.tellAtOnce, `${v.id}:closed`]);
  let told = 0;
  for (const { user_id: userId } of people) {
    // A name that broke the rule itself isn't said again.
    const thing = { target: 'space', id: v.space_id, name: v.what === 'space' ? null : v.name };
    if (!runners.includes(userId) && (await notify(db, { userId, kind: v.tell === 'closed' ? 'space-closed' : 'space-open-again', subject: `${v.id}:${v.tell}`, link: { spaceId: v.space_id, thing }, where: ['app'], now }))) told += 1;
  }
  const last = people.at(-1)?.user_id;
  // Decided otherwise meanwhile: what waits now is another message, and it starts from the first person.
  await db.query('UPDATE space_violations SET tell = CASE WHEN $3 THEN tell ELSE NULL END, tell_after = coalesce($4, tell_after) WHERE id = $1 AND tell = $2', [v.id, v.tell, people.length === S.tellAtOnce, last ?? null]);
  return told;
}

/** By the clock: once nothing is off in a YuhSpace any more, those who run it are told, once. */
export async function sweepSpaceViolations(db: Db, now: Date): Promise<number> {
  const ended = await db.query<{ id: string; space_id: string }>("UPDATE space_violations SET over_told = true WHERE NOT over_told AND reversed_at IS NULL AND outcome IN ('limit', 'suspension') AND until <= $1 RETURNING id, space_id", [now.toISOString()]);
  let told = 0;
  for (const v of new Map(ended.map((x) => [x.space_id, x])).values()) if (!(await spaceOff(db, v.space_id, now)).length) {
    await tellRunners(db, v.space_id, 'space-limit-over', v.id, now);
    told += 1;
  }
  return told;
}
export const spaceAppealUntil = (decidedAt: string | Date): string => new Date(new Date(decidedAt).getTime() + safety.appeals.days * DAY).toISOString();
