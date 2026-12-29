import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { stops } from '@yuhshi/registers/checks';
import { halfBefore, halfFrom, halfOf, reportChecks, showsBy, shownTables, transparency as R, type Figures, type TableId } from '@yuhshi/registers/transparency';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

/**
 * The report on what YuhShi removed, twice a year (registers/transparency.v1.json). The clock counts each day once it is
 * over, because reports, cases and videos are deleted after their time and people leave; only the totals stay. A second
 * person approves the words; nobody can change a figure.
 */
type Row = { half: string; figures: Figures; words: string; why: string; state: 'draft' | 'review' | 'approved'; writers: string[]; sent_by: string | null; live: { words: string; why: string } | null; shown_at: string | Date | null; changed_at: string | Date | null; updated_at: string | Date };
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const DAY = 86_400_000;
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const MOVED = 'This changed since you opened it. Load it again and read it once more.';

/** Where each table's lines come from: one moment, one line for each. */
const COUNTS: Record<TableId, string> = {
  reports: 'SELECT reason AS line, created_at AS at FROM reports',
  outcomes: 'SELECT outcome AS line, decided_at AS at FROM decisions WHERE report_id IS NOT NULL',
  rules: "SELECT rule AS line, decided_at AS at FROM decisions WHERE outcome <> 'no-breach'",
  speed: "SELECT CASE WHEN d.decided_at - r.created_at <= interval '1 hour' THEN '1h' WHEN d.decided_at - r.created_at <= interval '24 hours' THEN '24h' WHEN d.decided_at - r.created_at <= interval '72 hours' THEN '72h' ELSE 'later' END AS line, d.decided_at AS at FROM decisions d JOIN reports r ON r.id = d.report_id",
  appeals: "SELECT 'asked' AS line, created_at AS at FROM appeals UNION ALL SELECT outcome, decided_at FROM appeals WHERE outcome IS NOT NULL",
  videos: "SELECT rule AS line, removed_at AS at FROM video_posts WHERE removed_at IS NOT NULL AND rule IS NOT NULL UNION ALL SELECT rule, checked_at FROM media_items WHERE kind = 'video' AND status = 'refused' AND rule IS NOT NULL",
  pictures: "SELECT rule AS line, checked_at AS at FROM profile_photos WHERE status = 'refused' AND rule IS NOT NULL",
  authorities: "SELECT 'asked' AS line, created_at AS at FROM cases WHERE kind = 'law-enforcement' UNION ALL SELECT outcome, decided_at FROM cases WHERE kind = 'law-enforcement' AND outcome IS NOT NULL",
  copyright: "SELECT 'asked' AS line, created_at AS at FROM cases WHERE kind IN ('copyright-notice', 'trademark-claim') UNION ALL SELECT CASE outcome WHEN 'name-held-for-owner' THEN 'removed' ELSE outcome END, decided_at FROM cases WHERE kind IN ('copyright-notice', 'trademark-claim') AND outcome IS NOT NULL",
};

async function countDay(db: Db, day: string): Promise<void> {
  const next = dayOf(Date.parse(`${day}T00:00:00Z`) + DAY);
  await db.transaction(async (tx) => {
    // Two servers at once: the first one counts, the other finds the day done.
    if (!(await tx.query('INSERT INTO safety_days_done (day) VALUES ($1) ON CONFLICT DO NOTHING RETURNING day', [day])).length) return;
    for (const [what, from] of Object.entries(COUNTS)) {
      await tx.query(`INSERT INTO safety_days (day, what, line, n) SELECT $1::date, $2, x.line, count(*)::int FROM (${from}) x WHERE x.line IS NOT NULL AND x.at >= $3 AND x.at < $4 GROUP BY x.line`, [day, what, `${day}T00:00:00Z`, `${next}T00:00:00Z`]);
    }
  });
}

/** Counts every day that is over and not counted yet, then makes the report of the half-year that has ended. */
export async function countSafetyDays(ctx: AppContext): Promise<void> {
  const { db } = ctx;
  const now = ctx.now();
  const today = Date.parse(`${dayOf(now.getTime())}T00:00:00Z`);
  const last = (await db.query<{ day: string | null }>('SELECT max(day)::text AS day FROM safety_days_done'))[0]?.day;
  let from = last ? Date.parse(`${last}T00:00:00Z`) + DAY : NaN;
  if (!last) {
    const first = (await db.query<{ at: string | Date | null }>(`SELECT min(x.at) AS at FROM (${Object.values(COUNTS).join(' UNION ALL ')}) x`))[0]?.at;
    from = Math.max(first ? Date.parse(`${dayOf(new Date(first).getTime())}T00:00:00Z`) : today - DAY, today - R.count.lookBackDays * DAY);
  }
  for (let t = from, n = 0; t < today && n < R.count.daysAtOnce; t += DAY, n++) await countDay(db, dayOf(t));
  const counted = (await db.query<{ day: string | null }>('SELECT max(day)::text AS day FROM safety_days_done'))[0]?.day;
  const h = halfBefore(now);
  if (!counted || counted < dayOf(Date.parse(`${h.to}T00:00:00Z`) - DAY)) return;
  const rows = await db.query<{ what: TableId; line: string; n: number }>('SELECT what, line, sum(n)::int AS n FROM safety_days WHERE day >= $1 AND day < $2 GROUP BY what, line', [h.from, h.to]);
  if (!rows.length) return;
  const figures: Figures = {};
  for (const r of rows) (figures[r.what] ??= {})[r.line] = r.n;
  await db.query('INSERT INTO transparency_reports (half, figures, updated_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [h.id, JSON.stringify(figures), now.toISOString()]);
}

export function transparencyModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const one = async (half: string) => (await db.query<Row>('SELECT * FROM transparency_reports WHERE half = $1', [half]))[0] ?? null;
    const desk = async (me: string) => ({
      ok: true,
      now: { half: halfOf(ctx.now()).id, by: showsBy(halfOf(ctx.now())) },
      items: (await db.query<Row>('SELECT * FROM transparency_reports ORDER BY half DESC')).map((r) => ({
        half: r.half, by: showsBy(halfFrom(r.half)!), words: r.words, why: r.why, state: r.state, at: iso(r.updated_at), shownAt: iso(r.shown_at), changedAt: iso(r.changed_at),
        figures: r.figures, tables: shownTables(r.figures), checks: reportChecks(r.words, r.why, Boolean(r.live), r.figures), mine: r.writers.includes(me) || r.sent_by === me,
      })),
      steps: (await db.query<{ half: string; did: string; note: string | null; by: string | null; at: string | Date }>("SELECT s.half, s.did, s.note, n.name AS by, s.at FROM transparency_steps s LEFT JOIN usernames n ON n.owner_id = s.by_id AND n.status = 'current' ORDER BY s.n DESC LIMIT 30")).map((s) => ({ ...s, at: iso(s.at) })),
    });

    app.get('/internal/v1/transparency', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, R.role);
      return me ? reply.header('cache-control', 'no-store').send(await desk(me)) : reply;
    });
    app.post<{ Params: { half: string }; Body: { did?: unknown; words?: unknown; why?: unknown; note?: unknown; at?: unknown; seen?: unknown } }>('/internal/v1/transparency/:half', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, R.role);
      if (!me) return reply;
      const r = await one(req.params.half);
      if (!r) return fail(reply, 'notFound', 'This report isn’t here.');
      const b = req.body ?? {};
      if (b.at !== iso(r.updated_at)) return fail(reply, 'conflict', MOVED);
      const now = ctx.now();
      const at = now.toISOString();
      const stamp = new Date(Math.max(now.getTime(), new Date(r.updated_at).getTime() + 1)).toISOString();
      const words = typeof b.words === 'string' ? b.words.slice(0, R.words.max) : r.words;
      const why = typeof b.why === 'string' ? b.why.replace(/\s+/g, ' ').slice(0, R.words.why.max) : r.why;
      const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) || null : null;
      const seen = Array.isArray(b.seen) ? b.seen.filter((x): x is string => typeof x === 'string') : [];
      let sql: string;
      let more: unknown[];
      if (b.did === 'save' || b.did === 'send') {
        if (b.did === 'send') {
          const stop = stops(reportChecks(words, why, Boolean(r.live), r.figures), seen)[0];
          if (stop) return fail(reply, 'invalid', `${stop.words} ${stop.fix}`, { field: stop.field ?? stop.id });
        }
        // Words changed after an approval start again: new writers, and readers keep the approved ones until the next yes.
        const writers = [...new Set([...(r.state === 'approved' ? [] : r.writers), me])];
        sql = 'words = $4, why = $5, state = $6, writers = $7, sent_by = $8';
        more = [words, why, b.did === 'send' ? 'review' : 'draft', writers, b.did === 'send' ? me : null];
      } else if (b.did === 'approve' || b.did === 'return') {
        if (r.state !== 'review') return fail(reply, 'conflict', 'It isn’t waiting for anyone.');
        if (r.writers.includes(me) || r.sent_by === me) return fail(reply, 'forbidden', 'Someone else has to read what you wrote or sent.');
        if (b.did === 'return') {
          if (!note) return fail(reply, 'invalid', 'Say what to change.', { field: 'note' });
          sql = "state = 'draft', sent_by = NULL";
          more = [];
        } else {
          sql = "state = 'approved', live = $4, shown_at = COALESCE(shown_at, $5), changed_at = CASE WHEN shown_at IS NULL THEN NULL ELSE $5::timestamptz END, why = ''";
          more = [JSON.stringify({ words: r.words.trim(), why: r.live ? r.why.trim() : '' }), at];
        }
      } else return fail(reply, 'invalid', 'Choose what to do.');
      const done = await db.transaction(async (tx) => {
        if (!(await tx.query(`UPDATE transparency_reports SET ${sql}, updated_at = $3 WHERE half = $1 AND updated_at = $2 RETURNING half`, [r.half, iso(r.updated_at), stamp, ...more])).length) return false;
        await tx.query('INSERT INTO transparency_steps (half, did, note, by_id, at) VALUES ($1, $2, $3, $4, $5)', [r.half, b.did, note, me, at]);
        return true;
      });
      return done ? reply.send(await desk(me)) : fail(reply, 'conflict', MOVED);
    });

    // ---- yuhshi.com ----

    const cache = `public, max-age=${R.cacheSeconds}`;
    app.get('/v1/public/transparency', async (_req, reply) => {
      const rows = await db.query<Row>('SELECT * FROM transparency_reports WHERE live IS NOT NULL ORDER BY half DESC');
      const next = halfOf(ctx.now());
      return reply.header('cache-control', cache).send({ ok: true, items: rows.map((r) => ({ half: r.half, shownAt: iso(r.shown_at), changedAt: iso(r.changed_at) })), next: { half: next.id, by: showsBy(next) } });
    });
    app.get<{ Params: { half: string } }>('/v1/public/transparency/:half', async (req, reply) => {
      const { half } = req.params;
      const r = halfFrom(half) ? await one(half) : null;
      if (!r?.live) return fail(reply, 'notFound', 'This report isn’t here.');
      return reply.header('cache-control', cache).send({ ok: true, report: { half, words: r.live.words, why: r.live.why || null, shownAt: iso(r.shown_at), changedAt: iso(r.changed_at), tables: shownTables(r.figures) } });
    });
  };
}
