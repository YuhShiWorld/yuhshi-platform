/**
 * One system for every broken rule in YuhShi (registers/violations.v1.json; owner, 2026-12-29: "same facebook style").
 * A person confirms a violation; what follows comes from the count. `violate` is the only way in: YuhSafe, the video
 * review, covered words, copyright, YuhMarket, YuhWork, YuhStore and YuhAds all call it, so the person is told in one
 * way, sees it in one place and appeals in one way.
 */
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { safety } from '@yuhshi/registers';
import { consequence, isFeature, ruleHow, trackFor, violations as V, type Consequence, type Feature, type Track } from '@yuhshi/registers/violations';
import { hashToken, requestToken } from './auth';
import { countForSpace, spaceRefusal, sweepSpaceViolations, tellMembers, undoSpaceFor } from './space-violations';
import { notify } from './modules/notifications';
import type { AppContext } from './server';

export const DAY = 86_400_000;
const at = (now: Date, days: number) => new Date(now.getTime() + days * DAY).toISOString();
export const iso = (v: string | Date | null | undefined): string | null => (v ? new Date(v).toISOString() : null);
export const countedSince = (now: Date): string => {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - V.months);
  return d.toISOString();
};

/** The Community Guideline a reviewer chose, from the list alone; null: taken away without counting. */
export const ruleIn = (v: unknown): string | null => (typeof v === 'string' && safety.guidelines.some((g) => g.id === v) ? v : null);

// ---- What is switched off ----

export type Limit = { id: string; outcome: string; until: string | null; limits: Feature[] | null };
type LimitRow = { id: string; outcome: string; until: string | Date | null; limits: string[] | null; more_limits: string[] | null; more_until: string | Date | null };

const running = (r: LimitRow, now: Date): Limit[] => {
  const live = (u: string | Date | null) => !u || new Date(u) > now;
  const out: Limit[] = [];
  if (live(r.until)) out.push({ id: r.id, outcome: r.outcome, until: iso(r.until), limits: r.limits ? r.limits.filter(isFeature) : null });
  if (r.more_limits?.length && r.more_until && live(r.more_until)) out.push({ id: r.id, outcome: r.outcome, until: iso(r.more_until), limits: r.more_limits.filter(isFeature) });
  return out;
};
const RUNNING = "outcome IN ('limit', 'suspension', 'removal') AND reversed_at IS NULL AND (until IS NULL OR until > $2 OR more_until > $2)";

/** Everything switched off for a person now (never what belongs to a business). */
export async function limitsOf(db: Db, userId: string, now: Date): Promise<Limit[]> {
  return (await db.query<LimitRow>(`SELECT id, outcome, until, limits, more_limits, more_until FROM decisions WHERE target_id = $1 AND org_id IS NULL AND ${RUNNING}`, [userId, now.toISOString()])).flatMap((r) => running(r, now));
}
const longest = (list: Limit[]): Limit | null => [...list].sort((a, b) => (a.until === null ? -1 : b.until === null ? 1 : b.until.localeCompare(a.until)))[0] ?? null;

/**
 * What stops a person now, or null (never after an overturned appeal). With `feature`, also a limit on that part alone;
 * without it only what stops contact as a whole.
 */
export async function activeLimit(db: Db, userId: string, now: Date, feature?: Feature): Promise<Limit | null> {
  return longest((await limitsOf(db, userId, now)).filter((l) => l.limits === null || (feature !== undefined && l.limits.includes(feature))));
}
/** SQL: the business of ad `a` may advertise now; `at` is the parameter holding the time. */
export const notStopped = (now: string): string => `NOT EXISTS (SELECT 1 FROM decisions z WHERE (z.org_id = a.org_id OR (z.org_id IS NULL AND z.target_id = (SELECT owner_id FROM orgs WHERE id = a.org_id))) AND z.reversed_at IS NULL AND z.outcome IN ('limit', 'suspension', 'removal')
          AND ((z.limits IS NULL AND (z.until IS NULL OR z.until > ${now})) OR ('ads' = ANY(z.limits) AND (z.until IS NULL OR z.until > ${now})) OR ('ads' = ANY(z.more_limits) AND z.more_until > ${now})))`;
/** Ads of a business: its own count, or its owner's scams. */
export async function adLimit(db: Db, orgId: string, now: Date): Promise<Limit | null> {
  const rows = await db.query<LimitRow>(`SELECT d.id, d.outcome, d.until, d.limits, d.more_limits, d.more_until FROM decisions d WHERE (d.org_id = $1 OR (d.org_id IS NULL AND d.target_id = (SELECT owner_id FROM orgs WHERE id = $1))) AND ${RUNNING}`, [orgId, now.toISOString()]);
  return longest(rows.flatMap((r) => running(r, now)).filter((l) => l.limits === null || l.limits.includes('ads')));
}

const PARTS: Record<Feature, string> = { ads: 'Advertising', comments: 'Commenting', gifts: 'Sending gifts', groups: 'Posting in YuhKin and YuhSpace', live: 'Going live', meet: 'Meeting new people', messages: 'Messaging', posts: 'Posting', selling: 'Selling' };
export const limitWords = (l: Limit, feature: Feature): string =>
  `${PARTS[feature]} is off for ${feature === 'ads' && l.limits?.includes('ads') ? 'this business' : 'you'}${l.until ? ` until ${l.until.slice(0, 10)}` : ''}. Settings › Safety › Account status says why and how to appeal.`;

const STOPS = new Map<string, Feature>((Object.entries(V.features) as [Feature, { stops: string[] }][]).flatMap(([f, x]) => x.stops.map((s) => [s, f] as const)));
const OPS = new Map<string, Feature>((Object.entries(V.features) as [Feature, { ops: string[] }][]).flatMap(([f, x]) => x.ops.map((s) => [s, f] as const)));
export const featureOfOp = (type: string): Feature | undefined => OPS.get(type);

/** One place refuses what is switched off for someone, whatever screen or app asks. */
export function guardLimits(ctx: AppContext, app: FastifyInstance): void {
  app.addHook('preHandler', async (req, reply) => {
    const route = `${req.method} ${req.routeOptions.url ?? ''}`;
    const why = await spaceRefusal(ctx.db, route, (req.params as { id?: string }).id, ctx.now());
    if (why) return reply.status(403).send({ ok: false, code: 'forbidden', message: why, field: 'space-limited' });
    const feature = STOPS.get(route);
    if (!feature) return;
    const token = requestToken(req).token;
    if (!token) return;
    const now = ctx.now();
    const user = (await ctx.db.query<{ user_id: string }>('SELECT user_id FROM sessions WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > $2', [hashToken(token), now.toISOString()]))[0]?.user_id;
    if (!user) return;
    let limit = await activeLimit(ctx.db, user, now, feature);
    if (!limit && feature === 'ads') {
      const id = (req.params as { id?: string }).id;
      const asked = (req.body as { org?: unknown } | undefined)?.org;
      const org = typeof asked === 'string' ? asked : id ? (await ctx.db.query<{ org_id: string | null }>('SELECT org_id FROM ads WHERE id = $1 OR bring_id = $1 UNION ALL SELECT org_id FROM campaigns WHERE id = $1 LIMIT 1', [id]))[0]?.org_id : null;
      if (org) limit = await adLimit(ctx.db, org, now);
    }
    if (limit) return reply.status(403).send({ ok: false, code: 'forbidden', message: limitWords(limit, feature), field: `limited:${feature}` });
  });
}

// ---- Taking away and putting back ----

type Taken = Record<string, unknown>;
const HIDDEN: Record<string, string> = { 'kin-post': 'kin_posts', 'kin-reply': 'kin_replies', 'space-post': 'yuh_space_posts', 'space-discussion': 'yuh_space_discussions', 'space-reply': 'yuh_space_replies', 'space-message': 'yuh_space_messages' };
const DOWN: Record<string, string> = { 'market-item': 'market_listings', listing: 'market_listings', 'work-service': 'work_services' };

/** Takes the thing away for everyone and says what is needed to put it back; null when there is nothing (any more) to take. */
async function takeAway(tx: Db, what: string, id: string, rule: string, by: string, now: Date): Promise<Taken | null> {
  const t = now.toISOString();
  if (what === 'comment') {
    const c = (await tx.query<Taken>("SELECT words, status, attachment_kind, attachment_id FROM video_comments WHERE id = $1 AND status <> 'removed' FOR UPDATE", [id]))[0];
    if (c) await tx.query("UPDATE video_comments SET status = 'removed', words = '', attachment_kind = NULL, attachment_id = NULL WHERE id = $1", [id]);
    return c ?? null;
  }
  if (what === 'message') {
    const m = (await tx.query<Taken>('SELECT words, attachment_kind, attachment_id FROM chat_messages WHERE id = $1 AND removed_at IS NULL FOR UPDATE', [id]))[0];
    if (m) await tx.query("UPDATE chat_messages SET removed_at = $2, words = '', attachment_kind = NULL, attachment_id = NULL WHERE id = $1", [id, t]);
    return m ?? null;
  }
  const hidden = HIDDEN[what];
  if (hidden) return (await tx.query(`UPDATE ${hidden} SET hidden_at = $2, hidden_by = $3 WHERE id = $1 AND hidden_at IS NULL RETURNING id`, [id, t, by])).length ? {} : null;
  const down = DOWN[what];
  if (down) {
    const l = (await tx.query<Taken>(`SELECT state, decline_reason FROM ${down} WHERE id = $1 AND taken_down_at IS NULL FOR UPDATE`, [id]))[0];
    // The seller reads the rule in their own language beside the item; the reason stays as staff wrote it, if they did.
    if (l) await tx.query(`UPDATE ${down} SET taken_down_at = $2, state = 'declined', decline_reason = $3, updated_at = $2 WHERE id = $1`, [id, t, safety.guidelines.find((g) => g.id === rule)?.words.en ?? '']);
    return l ?? null;
  }
  if (what === 'post') {
    const v = (await tx.query<Taken>("SELECT status, rule, reason FROM video_posts WHERE id = $1 AND status NOT IN ('removed', 'deleted') FOR UPDATE", [id]))[0];
    if (v) await tx.query("UPDATE video_posts SET status = 'removed', rule = $2, reason = NULL, removed_at = $3 WHERE id = $1", [id, rule, t]);
    return v ?? null;
  }
  if (what === 'photo') return (await tx.query("UPDATE profile_photos SET status = 'withheld' WHERE id = $1 AND status = 'shown' RETURNING id", [id])).length ? {} : null;
  if (what === 'app-review') return (await tx.query('UPDATE store_reviews SET removed_at = $2 WHERE id = $1 AND removed_at IS NULL RETURNING id', [id, t])).length ? {} : null;
  if (what === 'pub' || what === 'pub-line') return (await tx.query('UPDATE pub_chat SET removed_at = $2 WHERE id = $1 AND removed_at IS NULL RETURNING id', [id, t])).length ? {} : null;
  if (what === 'ad') return (await tx.query("UPDATE ads SET state = 'declined', reason = 'subject', decided_at = $2 WHERE id = $1 AND state IN ('running', 'team', 'checking') RETURNING id", [id, t])).length ? {} : null;
  return null;
}

/** An appeal was right: the thing is back exactly as it was. What its own person deleted since stays deleted. */
async function putBack(tx: Db, what: string, id: string, taken: Taken, by: string, now: Date): Promise<void> {
  const t = now.toISOString();
  if (what === 'comment') await tx.query("UPDATE video_comments SET status = $2, words = $3, attachment_kind = $4, attachment_id = $5 WHERE id = $1 AND status = 'removed'", [id, taken.status, taken.words, taken.attachment_kind ?? null, taken.attachment_id ?? null]);
  else if (what === 'message') await tx.query('UPDATE chat_messages SET removed_at = NULL, words = $2, attachment_kind = $3, attachment_id = $4 WHERE id = $1', [id, taken.words, taken.attachment_kind ?? null, taken.attachment_id ?? null]);
  else if (HIDDEN[what]) await tx.query(`UPDATE ${HIDDEN[what]} SET hidden_at = NULL, hidden_by = NULL WHERE id = $1`, [id]);
  else if (DOWN[what]) await tx.query(`UPDATE ${DOWN[what]} SET taken_down_at = NULL, state = $2, decline_reason = $3, updated_at = $4 WHERE id = $1 AND state = 'declined'`, [id, taken.state, taken.decline_reason ?? null, t]);
  else if (what === 'post') await tx.query("UPDATE video_posts SET status = $2, rule = $3, reason = $4, removed_at = NULL WHERE id = $1 AND status = 'removed'", [id, taken.status, taken.rule ?? null, taken.reason ?? null]);
  else if (what === 'photo') await tx.query("UPDATE profile_photos SET status = 'shown' WHERE id = $1 AND status = 'withheld'", [id]);
  else if (what === 'app-review') await tx.query('UPDATE store_reviews SET removed_at = NULL WHERE id = $1', [id]);
  // An ad starts again only through its own review, so its money never runs unseen; a line of a chat that is over stays away.
  else if (what === 'ad') await tx.query("UPDATE ads SET state = 'team', reason = NULL, sent_at = $2 WHERE id = $1 AND state = 'declined'", [id, t]);
  await tx.query("UPDATE public_words SET state = 'clear', decided_by = $3, decided_at = $4 WHERE kind = $1 AND id = $2", [what, id, by, t]);
}

/** When the thing was made, for what was shared before the person was told and what is old. */
const MADE: Record<string, string> = {
  comment: 'SELECT at FROM video_comments WHERE id = $1', message: 'SELECT at FROM chat_messages WHERE id = $1', post: 'SELECT posted_at AS at FROM video_posts WHERE id = $1', photo: 'SELECT created_at AS at FROM profile_photos WHERE id = $1',
  ...Object.fromEntries(Object.entries(HIDDEN).map(([k, t]) => [k, `SELECT created_at AS at FROM ${t} WHERE id = $1`])),
};
const madeAt = async (db: Db, what: string, id: string): Promise<Date | null> => {
  const r = MADE[what] ? (await db.query<{ at: string | Date | null }>(MADE[what]!, [id]))[0]?.at : null;
  return r ? new Date(r) : null;
};

// ---- A violation ----

/** The number of violations that count now, on one count. A business's ads are counted for the business. */
export async function countOf(db: Db, o: { userId: string; orgId?: string | null; track: Track }, now: Date): Promise<number> {
  const r = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM decisions WHERE track = $1 AND number IS NOT NULL AND reversed_at IS NULL AND learned_at IS NULL AND decided_at > $2 AND ${o.orgId ? 'org_id = $3' : 'org_id IS NULL AND target_id = $3'}`,
    [o.track, countedSince(now), o.orgId ?? o.userId],
  );
  return r[0]?.n ?? 0;
}

export type Violation = {
  userId: string; orgId?: string | null; rule: string; what: string; subjectId: string | null; by: string;
  reportId?: string | null; caseId?: string | null;
  /** Taken away, but not counted: the reviewer saw something that explains it. */
  uncounted?: boolean;
  /** The reviewer asks to close the account, whatever the count. */
  close?: boolean;
  /** Its own service already took it away (a video, an ad, an item): only the count is kept here. */
  already?: boolean;
};
export type Done = { id: string; outcome: string; number: number | null; until: string | null; limits: Feature[] | null; closing: boolean };

/** What this violation would bring, before anyone decides: the reviewer sees exactly what the person will get. */
export async function preview(db: Db, v: Pick<Violation, 'userId' | 'orgId' | 'rule' | 'what'>, now: Date): Promise<Consequence & { number: number; track: Track }> {
  const track = trackFor(v.what, v.rule);
  const number = (await countOf(db, { userId: v.userId, orgId: v.orgId ?? null, track }, now)) + 1;
  return { ...consequence({ track, number, rule: v.rule, what: v.what }), number, track };
}

export async function violate(tx: Db, v: Violation, now: Date): Promise<Done> {
  // Two reviewers at once: the count is read by one of them at a time.
  await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [v.userId]);
  const id = newId('decision', now.getTime());
  const how = ruleHow(v.rule);
  const track = trackFor(v.what, v.rule);
  const made = v.subjectId ? await madeAt(tx, v.what, v.subjectId) : null;
  let taken = v.subjectId && !v.already ? await takeAway(tx, v.what, v.subjectId, v.rule, v.by, now) : null;
  const there = taken !== null;
  // Decided again after the person who reported appealed: it is away already, and what puts it back moves along.
  if (!taken && v.subjectId) taken = (await tx.query<{ taken: Taken }>('SELECT taken FROM decisions WHERE what = $1 AND subject_id = $2 AND target_id = $3 AND taken IS NOT NULL ORDER BY decided_at DESC LIMIT 1', [v.what, v.subjectId, v.userId]))[0]?.taken ?? null;

  // A YuhSpace's own name or words are the YuhSpace's: its count, never its founder's.
  const itself = v.what === 'space';
  let counts = !v.uncounted && how.how !== 'care' && !itself;
  if (counts && how.how === 'counts' && !v.close) {
    if (made && now.getTime() - made.getTime() > V.oldDays * DAY) counts = false;
    else if (made) {
      const last = (await tx.query<{ decided_at: string | Date }>('SELECT decided_at FROM decisions WHERE target_id = $1 AND track = $2 AND rule = $3 AND number IS NOT NULL AND reversed_at IS NULL ORDER BY decided_at DESC LIMIT 1', [v.userId, track, v.rule]))[0];
      if (last && made <= new Date(last.decided_at)) counts = false;
    }
  }
  const number = counts ? (await countOf(tx, { userId: v.userId, orgId: v.orgId ?? null, track }, now)) + 1 : null;
  const c: Consequence | null = v.close && !itself
    ? { outcome: 'suspension', days: V.closingAfterDays, limits: null, more: null, closing: true }
    : number === null ? null : consequence({ track, number, rule: v.rule, what: v.what });
  // Not counted: only what was taken away is told, or the rule as a reminder where nothing was.
  const outcome = c ? c.outcome : taken || v.already ? 'content-removed' : 'reminder';
  const until = c?.days ? at(now, c.days) : null;
  await tx.query(
    `INSERT INTO decisions (id, report_id, case_id, reviewer_id, target_id, outcome, rule, decided_at, until, track, number, limits, more_limits, more_until, what, subject_id, org_id, taken, closing)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
    [id, v.reportId ?? null, v.caseId ?? null, v.by, v.userId, outcome, v.rule, now.toISOString(), until, track, number, c && c.outcome === 'limit' ? c.limits : null, c?.more?.limits ?? null, c?.more ? at(now, c.more.days) : null, v.what, v.subjectId, v.orgId ?? null, taken ? JSON.stringify(taken) : null, c?.closing ? 'asked' : null],
  );
  if (v.subjectId) await tx.query("UPDATE public_words SET state = 'breaks', decided_by = $3, decided_at = $4 WHERE kind = $1 AND id = $2", [v.what, v.subjectId, v.by, now.toISOString()]);
  await countForSpace(tx, { decisionId: id, userId: v.userId, what: v.what, subjectId: v.subjectId, rule: v.rule, by: v.by, counts: itself ? !v.uncounted && how.how !== 'care' : counts, there, close: itself && v.close === true }, now);
  if (itself) await tx.query('UPDATE decisions SET seen_at = decided_at WHERE id = $1', [id]);
  else await notify(tx, { userId: v.userId, kind: 'violation', subject: id, now });
  return { id, outcome, number, until, limits: c?.outcome === 'limit' ? c.limits : null, closing: c?.closing ?? false };
}

/** A decision that was wrong: it no longer counts, everything it switched off is back, and so is what it took away. */
export async function undo(tx: Db, decisionId: string, by: string, now: Date): Promise<void> {
  const d = (await tx.query<{ what: string | null; subject_id: string | null; taken: Taken | null }>('UPDATE decisions SET reversed_at = $2 WHERE id = $1 AND reversed_at IS NULL RETURNING what, subject_id, taken', [decisionId, now.toISOString()]))[0];
  if (d) await undoSpaceFor(tx, decisionId, now);
  if (d?.taken && d.what && d.subject_id) await putBack(tx, d.what, d.subject_id, d.taken, by, now);
}
/** The same thing was allowed after all in its own service (a video looked at again): the violation goes with it. */
export async function undoFor(tx: Db, what: string, subjectId: string, now: Date): Promise<void> {
  const back = await tx.query<{ id: string }>('UPDATE decisions SET reversed_at = $3 WHERE what = $1 AND subject_id = $2 AND reversed_at IS NULL RETURNING id', [what, subjectId, now.toISOString()]);
  for (const d of back) await undoSpaceFor(tx, d.id, now);
}

/** The second person's answer about closing an account. */
export async function answerClosing(tx: Db, id: string, by: string, yes: boolean, now: Date): Promise<'done' | 'gone' | 'own'> {
  const d = (await tx.query<{ reviewer_id: string; target_id: string; closing: string | null; reversed_at: unknown }>('SELECT reviewer_id, target_id, closing, reversed_at FROM decisions WHERE id = $1 FOR UPDATE', [id]))[0];
  if (!d || d.closing !== 'asked' || d.reversed_at) return 'gone';
  if (d.reviewer_id === by || d.target_id === by) return 'own';
  if (yes) await tx.query("UPDATE decisions SET outcome = 'removal', until = NULL, closing = 'agreed', second_by = $2, seen_at = NULL, decided_at = $3 WHERE id = $1", [id, by, now.toISOString()]);
  else await tx.query("UPDATE decisions SET closing = 'kept', second_by = $2 WHERE id = $1", [id, by]);
  if (yes) await notify(tx, { userId: d.target_id, kind: 'violation', subject: `${id}:closed`, now });
  await appendToStream(tx, id, { id: newId('event', now.getTime()), type: 'moderation.decided', occurredAt: now.toISOString(), actor: { kind: 'server', id: 'yuhsafe' }, subject: id, payload: { decisionId: id, outcome: yes ? 'removal' : 'suspension', rule: 'second' } });
  return 'done';
}

/** By the clock: a limit that ended is told once; what was taken away is really deleted once nobody can appeal any more. */
export async function sweepViolations(ctx: AppContext): Promise<{ told: number; emptied: number }> {
  const now = ctx.now();
  const ended = await ctx.db.query<{ id: string; target_id: string }>(
    `UPDATE decisions SET over_told = true WHERE NOT over_told AND number IS NOT NULL AND reversed_at IS NULL AND outcome IN ('limit', 'suspension') AND until <= $1 AND (more_until IS NULL OR more_until <= $1) AND target_id IS NOT NULL RETURNING id, target_id`,
    [now.toISOString()],
  );
  let told = (await sweepSpaceViolations(ctx.db, now)) + (await tellMembers(ctx.db, now));
  for (const d of ended) {
    // Something else still switched off: nothing is over yet.
    if ((await limitsOf(ctx.db, d.target_id, now)).length) continue;
    if (await notify(ctx.db, { userId: d.target_id, kind: 'limit-over', subject: d.id, now })) told += 1;
  }
  const emptied = await ctx.db.query(
    `UPDATE decisions d SET taken = NULL WHERE taken IS NOT NULL AND decided_at < $1 AND NOT EXISTS (SELECT 1 FROM appeals a WHERE a.decision_id = d.id AND a.status = 'open') RETURNING id`,
    [new Date(now.getTime() - safety.appeals.days * DAY).toISOString()],
  );
  await ctx.db.query('DELETE FROM public_words WHERE at < $1', [new Date(now.getTime() - V.covered.keepDays * DAY).toISOString()]);
  return { told, emptied: emptied.length };
}
