import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { calls as CALLS } from '@yuhshi/registers/calls';
import { knownTimeZone } from '@yuhshi/registers/letter';
import { meet } from '@yuhshi/registers/meet';
import { beganOn, dayDate, dayFor, dayTimes, momentIn, worldTimes, yuhshiDay as D, type DayPart, type DayTimes } from '@yuhshi/registers/yuhshi-day';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';
import { people } from './posts';

/**
 * YuhShi Day on the server (registers/yuhshi-day.v1.json, L37). The date comes from the register alone: nothing here
 * can move or start it. A person's stamp and recap are theirs only; the world recap names countries, never people.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (d: string | Date) => new Date(d).toISOString();
type Person = { user_id: string; year: number; time_zone: string; remind: boolean; reminded_at: string | Date | null; started_at: string | Date | null };
type Met = { other: string; began: Date; ended: Date; kind: 'exchange' | 'call' };

/**
 * People this person really exchanged with, newest first: a completed YuhShi, or a call long enough for a passport
 * stamp that didn't end in a Report or a Block. `from`/`to` bound when it ended.
 */
async function met(db: Db, userId: string, from: Date, to: Date): Promise<Met[]> {
  const x = await db.query<{ other: string; began: string | Date; ended: string | Date }>(
    "SELECT CASE WHEN asker_id = $1 THEN partner_id ELSE asker_id END AS other, coalesce(matched_at, created_at) AS began, completed_at AS ended FROM exchanges WHERE (asker_id = $1 OR partner_id = $1) AND status = 'completed' AND partner_id IS NOT NULL AND completed_at >= $2 AND completed_at < $3",
    [userId, from.toISOString(), to.toISOString()],
  );
  const c = await db.query<{ other: string; began: string | Date; ended: string | Date }>(
    `SELECT CASE WHEN a_id = $1 THEN b_id ELSE a_id END AS other, on_at AS began, ended_at AS ended FROM now_calls
      WHERE (a_id = $1 OR b_id = $1) AND on_at IS NOT NULL AND ended_at >= $2 AND ended_at < $3 AND ended_at - on_at >= make_interval(mins => $4) AND NOT (coalesce(end_reason, '') = ANY($5))`,
    [userId, from.toISOString(), to.toISOString(), CALLS.stamps.minMinutes, CALLS.stamps.noStampWhen],
  );
  return [...x.map((r) => ({ ...r, kind: 'exchange' as const })), ...c.map((r) => ({ ...r, kind: 'call' as const }))].map((r) => ({ other: r.other, kind: r.kind, began: new Date(r.began), ended: new Date(r.ended) })).sort((a, b) => a.ended.getTime() - b.ended.getTime());
}

/** Someone's row for a year. Their time zone follows them until the Day begins anywhere; then it stays, so the Day can't be stretched. */
async function rowFor(db: Db, userId: string, year: number, timeZone: string | null, now: Date): Promise<Person | null> {
  if (timeZone) await db.query(`INSERT INTO day_people (user_id, year, time_zone) VALUES ($1, $2, $3) ON CONFLICT (user_id, year) DO UPDATE SET time_zone = $3 WHERE $4`, [userId, year, timeZone, now < worldTimes(year).from]);
  return (await db.query<Person>('SELECT * FROM day_people WHERE user_id = $1 AND year = $2', [userId, year]))[0] ?? null;
}
const pausedParts = async (db: Db) => (await db.query<{ part: DayPart }>('SELECT part FROM day_pauses WHERE resumed_at IS NULL')).map((p) => p.part);

/** Whether it is YuhShi Day for this person now, and whether this part is on (nobody paused it). */
export async function dayIsOn(db: Db, userId: string, now: Date, part: DayPart): Promise<boolean> {
  const year = now.getUTCFullYear();
  const w = worldTimes(year);
  if (year < D.when.firstYear || now < w.from || now >= w.to) return false;
  const p = await rowFor(db, userId, year, null, now);
  return Boolean(p && beganOn(now, dayTimes(year, p.time_zone)) && !(await pausedParts(db)).includes(part));
}

/** Gives the year's stamp for the first exchange with someone new that began on this person's Day. Once, whoever asks. */
export async function giveDayStamp(db: Db, userId: string, year: number, now: Date): Promise<boolean> {
  const p = (await db.query<Person>('SELECT * FROM day_people WHERE user_id = $1 AND year = $2', [userId, year]))[0];
  if (!p || (await pausedParts(db)).includes('stamp') || (await db.query('SELECT 1 FROM day_stamps WHERE user_id = $1 AND year = $2', [userId, year])).length) return false;
  if (!(await db.query('SELECT 1 FROM users WHERE id = $1 AND age_checked_at IS NOT NULL', [userId])).length) return false;
  const d = dayTimes(year, p.time_zone);
  const onDay = (await met(db, userId, d.startsAt, new Date(Math.min(now.getTime() + 1, d.endsAt.getTime() + D.after.inProgressHours * HOUR)))).filter((m) => beganOn(m.began, d));
  if (!onDay.length) return false;
  const before = new Set((await met(db, userId, new Date(0), d.startsAt)).map((m) => m.other));
  const country = new Map((await db.query<{ id: string; country: string | null }>('SELECT id, country FROM users WHERE id = ANY($1)', [[userId, ...onDay.map((m) => m.other)]])).map((u) => [u.id, u.country]));
  const yours = country.get(userId);
  const first = onDay.find((m) => !before.has(m.other) && country.get(m.other) && country.get(m.other) !== yours);
  if (!first || !yours) return false;
  return (await db.query('INSERT INTO day_stamps (user_id, year, with_id, yours, theirs, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING year', [userId, year, first.other, yours, country.get(first.other), first.ended.toISOString()])).length > 0;
}

/** Every minute: the one reminder for who asked, "It is YuhShi Day" in the morning, and stamps for exchanges that just ended. */
export async function sweepYuhshiDay(ctx: AppContext): Promise<{ reminded: number; started: number; stamped: number }> {
  const now = ctx.now();
  const out = { reminded: 0, started: 0, stamped: 0 };
  const year = now.getUTCFullYear();
  const w = worldTimes(year);
  if (year < D.when.firstYear || now.getTime() < w.from.getTime() - 2 * DAY || now.getTime() > w.to.getTime() + D.after.inProgressHours * HOUR) return out;
  const date = dayDate(year);
  const dayBefore = new Date(new Date(`${date}T00:00:00Z`).getTime() - D.before.reminder.daysBefore * DAY).toISOString().slice(0, 10);
  const zones = (await ctx.db.query<{ z: string }>('SELECT DISTINCT time_zone AS z FROM day_people WHERE year = $1', [year])).map((r) => r.z);
  for (const z of zones) {
    const d = dayTimes(year, z);
    // Late by a restart: still sent, but never once it no longer says something true.
    if (now >= momentIn(dayBefore, D.before.reminder.hour, z) && now < d.startsAt)
      for (const p of await ctx.db.query<{ user_id: string }>('UPDATE day_people SET reminded_at = $3 WHERE year = $1 AND time_zone = $2 AND remind AND reminded_at IS NULL RETURNING user_id', [year, z, now.toISOString()])) if (await notify(ctx.db, { userId: p.user_id, kind: 'day-reminder', subject: String(year), now })) out.reminded++;
    if (now >= momentIn(date, D.started.hour, z) && now < d.endsAt)
      for (const p of await ctx.db.query<{ user_id: string }>("UPDATE day_people p SET started_at = $3 FROM users u WHERE u.id = p.user_id AND u.age_checked_at IS NOT NULL AND p.year = $1 AND p.time_zone = $2 AND p.started_at IS NULL RETURNING p.user_id", [year, z, now.toISOString()])) if (await notify(ctx.db, { userId: p.user_id, kind: 'day-started', subject: String(year), now })) out.started++;
  }
  const since = new Date(now.getTime() - 10 * 60_000).toISOString();
  const who = await ctx.db.query<{ id: string }>(
    `SELECT DISTINCT t.id FROM (SELECT unnest(ARRAY[asker_id, partner_id]) AS id FROM exchanges WHERE status = 'completed' AND completed_at > $1 UNION SELECT unnest(ARRAY[a_id, b_id]) FROM now_calls WHERE ended_at > $1) t
       JOIN day_people p ON p.user_id = t.id AND p.year = $2 WHERE NOT EXISTS (SELECT 1 FROM day_stamps s WHERE s.user_id = t.id AND s.year = $2)`,
    [since, year],
  );
  for (const u of who) if (await giveDayStamp(ctx.db, u.id, year, now)) out.stamped++;
  return out;
}

const MISSION_TOPICS = meet.missions.list.map((m) => m.topic.toLowerCase());

export function yuhshiDayModule(ctx: AppContext) {
  const db = ctx.db;
  async function stampOf(userId: string, year: number) {
    const s = (await db.query<{ year: number; with_id: string; yours: string; theirs: string; at: string | Date }>('SELECT * FROM day_stamps WHERE user_id = $1 AND year = $2', [userId, year]))[0];
    if (!s) return null;
    const blocked = (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [userId, s.with_id])).length > 0;
    // Someone blocked since is no longer named; the stamp stays.
    return { year: s.year, yours: s.yours, theirs: s.theirs, at: iso(s.at), with: blocked ? null : ((await people(db, [s.with_id], ctx.now())).get(s.with_id)?.displayName ?? null) };
  }
  const phrasesOn = async (userId: string, d: DayTimes) => Number((await db.query<{ n: number | string }>('SELECT count(*) AS n FROM saved_phrases WHERE user_id = $1 AND at >= $2 AND at < $3', [userId, d.startsAt.toISOString(), d.endsAt.toISOString()]))[0]!.n);
  async function missionOn(userId: string, d: DayTimes): Promise<boolean> {
    return (await db.query("SELECT 1 FROM video_posts WHERE owner_id = $1 AND status <> 'deleted' AND lower(topic) = ANY($2) AND created_at >= $3 AND created_at < $4 LIMIT 1", [userId, MISSION_TOPICS, d.startsAt.toISOString(), d.endsAt.toISOString()])).length > 0;
  }

  return async (app: FastifyInstance) => {
    /** Where this person is with YuhShi Day. `tz` is the phone's own time zone. */
    app.get<{ Querystring: { tz?: string } }>('/v1/day', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const asked = knownTimeZone(req.query.tz) ? req.query.tz : 'UTC';
      const p = (await rowFor(db, userId, dayFor(now, asked).year, asked, now))!;
      const d = dayFor(now, p.time_zone);
      // An exchange that has just ended counts now, not at the next minute.
      if (d.phase === 'on' || d.phase === 'after') await giveDayStamp(db, userId, d.year, now);
      const stamp = await stampOf(userId, d.year);
      const on = d.phase === 'on';
      return reply.send({
        ok: true, year: d.year, date: d.date, timeZone: p.time_zone, startsAt: iso(d.startsAt), endsAt: iso(d.endsAt), phase: d.phase, remind: p.remind, paused: await pausedParts(db), stamp,
        todo: on ? { exchange: Boolean(stamp), phrase: (await phrasesOn(userId, d)) > 0, mission: await missionOn(userId, d) } : null,
      });
    });
    app.post<{ Body: { on?: unknown } }>('/v1/day/remind', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const row = (await db.query<Person>('SELECT * FROM day_people WHERE user_id = $1 ORDER BY year DESC LIMIT 1', [userId]))[0];
      if (!row) return fail(reply, 'conflict', 'Open YuhShi Day first, so we know your time zone.');
      await db.query('UPDATE day_people SET remind = $3 WHERE user_id = $1 AND year = $2', [userId, row.year, req.body?.on !== false]);
      return reply.send({ ok: true, remind: req.body?.on !== false });
    });

    /** The morning after: what this person did on their Day. Only they can ever read it. */
    app.get('/v1/day/recap', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const row = (await db.query<Person>('SELECT * FROM day_people WHERE user_id = $1 AND year = $2', [userId, now.getUTCFullYear()]))[0];
      const d = row ? dayTimes(row.year, row.time_zone) : null;
      if (!d || now < d.endsAt) return fail(reply, 'notFound', 'Your recap comes the morning after YuhShi Day.');
      const all = (await met(db, userId, d.startsAt, new Date(d.endsAt.getTime() + D.after.inProgressHours * HOUR))).filter((m) => beganOn(m.began, d));
      const blocked = new Set((await db.query<{ id: string }>('SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS id FROM blocks WHERE blocker_id = $1 OR blocked_id = $1 UNION SELECT person_id FROM kind_pauses WHERE user_id = $1', [userId])).map((b) => b.id));
      const who = await people(db, [...new Set(all.map((m) => m.other))], now);
      const keeping = new Set((await db.query<{ id: string }>('SELECT creator_id AS id FROM keep_up WHERE user_id = $1', [userId])).map((k) => k.id));
      const seen = new Map<string, number | null>();
      for (const m of all) seen.set(m.other, m.kind === 'call' ? (seen.get(m.other) ?? 0) + Math.round((m.ended.getTime() - m.began.getTime()) / 60_000) : (seen.get(m.other) ?? null));
      return reply.send({
        ok: true, year: d.year, date: d.date, exchanges: all.length, countries: [...new Set(all.map((m) => who.get(m.other)?.country).filter(Boolean))], phrases: await phrasesOn(userId, d), stamp: await stampOf(userId, d.year),
        people: [...seen].filter(([id]) => !blocked.has(id) && who.get(id)).map(([id, minutes]) => ({ userId: id, name: who.get(id)!.displayName, username: who.get(id)!.username, country: who.get(id)!.country, minutes, keepingUp: keeping.has(id) })),
        next: dayDate(d.year + 1),
      });
    });

    /** Made around the world (the newest YuhMarket item from each country, one a country) and the taster YuhLessons teachers chose. */
    app.get('/v1/day/shelf', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const tasters = (await dayIsOn(db, userId, now, 'learn')) ? await db.query<{ id: string }>(
        `SELECT c.taster_id AS id FROM learn_courses c WHERE c.taster_id IS NOT NULL AND c.status = 'open' AND c.deleted_at IS NULL AND c.audience = 'everyone' AND c.teacher_id <> $1
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = c.teacher_id) OR (b.blocker_id = c.teacher_id AND b.blocked_id = $1)) ORDER BY c.opened_at DESC LIMIT ${D.taster.max}`,
        [userId],
      ) : [];
      const lessons = [...new Set(tasters.map((r) => r.id))];
      if (!(await dayIsOn(db, userId, now, 'market'))) return reply.send({ ok: true, items: [], lessons });
      const rows = await db.query<{ id: string }>(
        `SELECT id FROM (SELECT DISTINCT ON (u.country) l.id, l.listed_at FROM market_listings l JOIN users u ON u.id = l.owner_id
           WHERE l.live IS NOT NULL AND l.paused_at IS NULL AND l.taken_down_at IS NULL AND l.state <> 'removed' AND u.country IS NOT NULL AND l.owner_id <> $1
             AND NOT EXISTS (SELECT 1 FROM market_sellers ms WHERE ms.user_id = l.owner_id AND ms.paused_at IS NOT NULL)
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = l.owner_id) OR (b.blocker_id = l.owner_id AND b.blocked_id = $1))
           ORDER BY u.country, l.listed_at DESC) t ORDER BY listed_at DESC LIMIT ${D.shelf.max}`,
        [userId],
      );
      return reply.send({ ok: true, items: rows.map((r) => r.id), lessons });
    });

    /** For yuhshi.com: which countries took part, from a week after, and only where enough people did. */
    app.get('/v1/public/day', async (_req, reply) => {
      const now = ctx.now();
      let year = now.getUTCFullYear();
      if (now.getTime() < worldTimes(year).to.getTime() + D.after.worldRecapDays * DAY) year -= 1;
      const rows = year < D.when.firstYear ? [] : await db.query<{ country: string }>('SELECT yours AS country FROM day_stamps WHERE year = $1 GROUP BY yours HAVING count(*) >= $2 ORDER BY yours', [year, D.after.worldRecapFrom]);
      reply.header('cache-control', 'public, max-age=3600');
      return reply.send({ ok: true, recap: rows.length ? { year, countries: rows.map((r) => r.country) } : null });
    });

    // ---- Staff: pause a part for safety, or bring it back. Nothing else. ----
    const board = async () => ({
      ok: true,
      now: ctx.now().toISOString(),
      parts: D.parts,
      log: (await db.query<{ id: string; part: string; reason: string; name: string | null; at: string | Date; back: string | null; resumed_at: string | Date | null }>('SELECT p.id, p.part, p.reason, u.display_name AS name, p.at, r.display_name AS back, p.resumed_at FROM day_pauses p JOIN users u ON u.id = p.by_id LEFT JOIN users r ON r.id = p.resumed_by ORDER BY p.at DESC LIMIT 50')).map((p) => ({ id: p.id, part: p.part, reason: p.reason, by: p.name, at: iso(p.at), backBy: p.back, backAt: p.resumed_at ? iso(p.resumed_at) : null })),
    });
    app.get('/internal/v1/day', async (req, reply) => ((await requireStaffRole(ctx, req, reply, 'safety')) ? reply.send(await board()) : reply));
    app.post<{ Params: { part: string }; Body: { pause?: unknown; reason?: unknown } }>('/internal/v1/day/:part', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      if (!D.parts.includes(req.params.part)) return fail(reply, 'invalid', 'Choose a part of YuhShi Day.');
      const now = ctx.now().toISOString();
      if (req.body?.pause === false) await db.query('UPDATE day_pauses SET resumed_by = $2, resumed_at = $3 WHERE part = $1 AND resumed_at IS NULL', [req.params.part, staffId, now]);
      else {
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
        if (reason.length < 5) return fail(reply, 'invalid', 'Say why. The other staff read this.', { field: 'reason' });
        await db.query('INSERT INTO day_pauses (id, part, reason, by_id, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [newId('event'), req.params.part, reason, staffId, now]);
      }
      return reply.send(await board());
    });
  };
}
