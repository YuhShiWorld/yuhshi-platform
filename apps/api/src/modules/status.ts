/** yuhshi.com/status (registers/status.v1.json): the clock's own look each minute, and the notes a person at YuhShi writes. */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { isStatusPart, status, STATUS_PARTS, worse, type StatusNote, type StatusNow, type StatusPart, type StatusState } from '@yuhshi/registers/status';
import { connectionTesters, testConnection } from '@yuhshi/providers';
import { connectors } from '@yuhshi/registers/partners';
import { creds } from '../partners';
import { PAY_PARTNERS } from '../pay-partners';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { maintenanceNow } from './maintenance';
import { roomServer } from './rooms';

const S = status;
const MIN = 60_000;
const PROBE = 'status/probe';
const iso = (v: string | Date) => new Date(v).toISOString();

/** True: works. False: doesn't. Null: not switched on yet. */
const LOOKS: Record<'database' | 'files' | 'rooms' | 'partners', (ctx: AppContext) => Promise<boolean | null>> = {
  database: async (ctx) => (await ctx.db.query('SELECT 1')).length === 1,
  files: async (ctx) => {
    if (await ctx.files.has(PROBE)) return true;
    await ctx.files.put(PROBE, new TextEncoder().encode('ok'), 'text/plain');
    return ctx.files.has(PROBE);
  },
  rooms: async (ctx) => {
    const at = await roomServer(ctx);
    if (!at?.api) return null;
    // A server that says nothing for 5 seconds isn't working.
    let wait: NodeJS.Timeout | undefined;
    const late = new Promise<{ status: number }>((done) => (wait = setTimeout(() => done({ status: 504 }), 5000)));
    return (await Promise.race([ctx.fetch(at.api), late]).finally(() => clearTimeout(wait))).status < 500;
  },
  // Paying: the same free, harmless question as the partners' own test in the Console, to each one switched on somewhere.
  // Not working only when none of them answers well; one that has no such test says nothing about it.
  partners: async (ctx) => {
    const on = (await ctx.db.query<{ connector_id: string }>('SELECT connector_id FROM connections WHERE environment = $1 AND last_test_ok = true AND cardinality(countries) > 0', [ctx.environment])).map((r) => r.connector_id).filter((id) => (PAY_PARTNERS as readonly string[]).includes(id));
    if (!on.length) return null;
    const answers = await Promise.all(on.map(async (id) => {
      const test = connectors.connectors.find((c) => c.id === id)?.test ?? '';
      const keys = await creds(ctx, id);
      if (!connectionTesters[test] || !keys) return null;
      let wait: NodeJS.Timeout | undefined;
      const late = new Promise<{ ok: boolean }>((done) => (wait = setTimeout(() => done({ ok: false }), 5000)));
      return (await Promise.race([testConnection(test, keys, ctx.fetch).catch(() => ({ ok: false })), late]).finally(() => clearTimeout(wait))).ok;
    }));
    return answers.some((x) => x !== false);
  },
};

/** Each minute. A part is not working after 3 looks in a row, and works again after 2, so one lost answer says nothing. */
export async function lookAtStatus(ctx: AppContext): Promise<void> {
  const now = ctx.now();
  for (const p of STATUS_PARTS) {
    if (!p.looks) continue;
    const ok = await LOOKS[p.looks](ctx).catch(() => false);
    // The database itself is down: nothing can be written, and the page says so by getting no answer.
    const old = (await ctx.db.query<{ state: StatusState; since: string | Date; fails: number; passes: number }>('SELECT state, since, fails, passes FROM status_now WHERE part = $1', [p.id]))[0];
    const fails = ok === false ? (old?.fails ?? 0) + 1 : 0;
    const passes = ok === true ? (old?.passes ?? 0) + 1 : 0;
    const was = old?.state ?? 'works';
    const state: StatusState = ok === null ? 'not-open' : was === 'trouble' ? (passes >= S.looks.goodAfter ? 'works' : 'trouble') : fails >= S.looks.badAfter ? 'trouble' : 'works';
    const since = old && was === state ? new Date(old.since) : now;
    await ctx.db.query('INSERT INTO status_now (part, state, since, fails, passes, seen_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (part) DO UPDATE SET state = $2, since = $3, fails = $4, passes = $5, seen_at = $6', [p.id, state, since.toISOString(), fails, passes, now.toISOString()]);
    if (old && was === 'trouble' && state === 'works' && now.getTime() - new Date(old.since).getTime() >= S.looks.keptFromMinutes * MIN)
      await ctx.db.query('INSERT INTO status_past (part, from_at, to_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [p.id, iso(old.since), now.toISOString()]);
  }
  const old = new Date(now.getTime() - S.history.days * 24 * 60 * MIN).toISOString();
  await ctx.db.query('DELETE FROM status_past WHERE to_at < $1', [old]);
  await ctx.db.query('DELETE FROM status_notes WHERE ended_at < $1', [old]);
}

type Row = { id: string; parts: StatusPart[]; state: StatusState; words: StatusNote['words']; opened_at: string | Date; ended_at: string | Date | null };
const noteOf = (r: Row): StatusNote => ({ id: r.id, parts: r.parts, state: r.state, opened: iso(r.opened_at), ended: r.ended_at ? iso(r.ended_at) : null, words: r.words });

export async function statusNow(ctx: AppContext): Promise<StatusNow> {
  const now = ctx.now();
  // Closed for maintenance: every part of the app is planned work until it opens again.
  const closed = await maintenanceNow(ctx);
  const shut = !!closed?.on && closed.scope !== 'site';
  const seen = new Map((await ctx.db.query<{ part: string; state: StatusState; since: string | Date; seen_at: string | Date }>('SELECT part, state, since, seen_at FROM status_now')).map((r) => [r.part, r]));
  const notes = (await ctx.db.query<Row>('SELECT id, parts, state, words, opened_at, ended_at FROM status_notes ORDER BY ended_at IS NULL DESC, opened_at DESC LIMIT $1', [S.history.shown])).map(noteOf);
  const past = await ctx.db.query<{ part: StatusPart; from_at: string | Date; to_at: string | Date }>('SELECT part, from_at, to_at FROM status_past ORDER BY from_at DESC LIMIT $1', [S.history.shown]);
  return {
    at: now.toISOString(),
    parts: STATUS_PARTS.map((p) => {
      const r = seen.get(p.id);
      const own: StatusState = r?.state ?? 'works';
      const open = notes.filter((n) => !n.ended && n.parts.includes(p.id));
      const state = open.reduce((s, n) => worse(s, n.state), shut && own !== 'not-open' ? worse('planned', own) : own);
      return { id: p.id, state, since: state === 'works' || state === 'not-open' ? null : state === own && r ? iso(r.since) : (open.at(-1)?.opened ?? (shut ? closed!.startsAt : null)) };
    }),
    notes,
    maintenance: closed,
    past: past.map((x) => ({ part: x.part, from: iso(x.from_at), to: iso(x.to_at) })),
  };
}

export function statusModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get('/v1/public/status', async (_req, reply) => reply.header('cache-control', 'public, max-age=30').send({ ok: true, status: await statusNow(ctx) }));

    const staffOnly = (req: Parameters<typeof requireStaffRole>[1], reply: Parameters<typeof requireStaffRole>[2]) => requireStaffRole(ctx, req, reply, S.notes.role);
    const wordsOf = (v: unknown): string | null => {
      const w = typeof v === 'string' ? v.trim() : '';
      return w.length >= S.notes.wordsMin && w.length <= S.notes.wordsMax ? w : null;
    };
    const SAY = `Say in ${S.notes.wordsMin} to ${S.notes.wordsMax} letters what people notice.`;
    app.get('/internal/v1/status', async (req, reply) => {
      if (!(await staffOnly(req, reply))) return reply;
      return reply.send({ ok: true, status: await statusNow(ctx) });
    });
    app.post<{ Body: { parts?: unknown; state?: unknown; words?: unknown } }>('/internal/v1/status/notes', async (req, reply) => {
      const by = await staffOnly(req, reply);
      if (!by) return reply;
      const parts = Array.isArray(req.body?.parts) ? [...new Set(req.body.parts.filter(isStatusPart))] : [];
      if (!parts.length) return fail(reply, 'invalid', 'Choose what it is about.', { field: 'parts' });
      const state = S.notes.states.find((s) => s === req.body?.state);
      if (!state) return fail(reply, 'invalid', 'Choose how it is.', { field: 'state' });
      const words = wordsOf(req.body?.words);
      if (!words) return fail(reply, 'invalid', SAY, { field: 'words' });
      const at = ctx.now().toISOString();
      await ctx.db.query('INSERT INTO status_notes (id, parts, state, words, opened_at, by_id) VALUES ($1, $2, $3, $4, $5, $6)', [randomUUID(), parts, state, JSON.stringify([{ at, words }]), at, by]);
      return reply.send({ ok: true, status: await statusNow(ctx) });
    });
    // One more line, a new state, or the end of it. What people have already read is never changed.
    app.post<{ Params: { id: string }; Body: { words?: unknown; state?: unknown; end?: unknown } }>('/internal/v1/status/notes/:id', async (req, reply) => {
      if (!(await staffOnly(req, reply))) return reply;
      const words = wordsOf(req.body?.words);
      if (!words) return fail(reply, 'invalid', SAY, { field: 'words' });
      const at = ctx.now().toISOString();
      const state = S.notes.states.find((s) => s === req.body?.state) ?? null;
      const done = await ctx.db.query('UPDATE status_notes SET words = words || $2::jsonb, state = coalesce($3, state), ended_at = CASE WHEN $4 THEN $5::timestamptz END WHERE id = $1 AND ended_at IS NULL RETURNING id', [req.params.id, JSON.stringify([{ at, words }]), state, req.body?.end === true, at]);
      if (!done.length) return fail(reply, 'notFound', 'This note has already ended.');
      return reply.send({ ok: true, status: await statusNow(ctx) });
    });
  };
}
