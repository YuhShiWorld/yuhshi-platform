/** The one switch that closes YuhShi for maintenance (registers/maintenance.v1.json). Whether it is closed goes by the clock, so nothing has to run at the start. */
import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { closeChecks, isReason, isScope, maintenance as R, staysOpen, stops, type Ask, type Maintenance, type MaintenanceReason, type MaintenanceScope, type Running } from '@yuhshi/registers/maintenance';
import { hashToken, requestToken } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

type Row = { id: string; scope: MaintenanceScope; reason: MaintenanceReason; words: string | null; starts_at: string | Date; back_at: string | Date | null; door: string };
const iso = (v: string | Date) => new Date(v).toISOString();
const kept = new WeakMap<object, { at: number; row: Row | null }>();

/** The open one, asked at most every few seconds. When the database is silent, what was last known stays true. */
async function row(ctx: AppContext, fresh = false): Promise<Row | null> {
  const now = Date.now();
  const have = kept.get(ctx.db);
  if (!fresh && have && now - have.at < R.asked.cacheSeconds * 1000) return have.row;
  try {
    const r = (await ctx.db.query<Row>('SELECT id, scope, reason, words, starts_at, back_at, door FROM maintenance WHERE ended_at IS NULL'))[0] ?? null;
    kept.set(ctx.db, { at: now, row: r });
    return r;
  } catch {
    return have?.row ?? null;
  }
}
const seen = (ctx: AppContext, r: Row): Maintenance => ({ on: new Date(r.starts_at) <= ctx.now(), scope: r.scope, reason: r.reason, words: r.words, startsAt: iso(r.starts_at), backAt: r.back_at ? iso(r.back_at) : null });

export async function maintenanceNow(ctx: AppContext, fresh = false): Promise<Maintenance | null> {
  const r = await row(ctx, fresh);
  return r ? seen(ctx, r) : null;
}
/** Timed work that would write, send or charge waits while YuhShi is closed; safety and checking go on. */
export async function mayRun(ctx: AppContext, job: string): Promise<boolean> {
  return R.stays.jobs.includes(job) || !(await maintenanceNow(ctx))?.on;
}

async function isStaff(ctx: AppContext, req: FastifyRequest): Promise<boolean> {
  const { token } = requestToken(req);
  if (!token) return false;
  const s = (await ctx.db.query<{ user_id: string; staff: boolean }>("SELECT s.user_id, EXISTS (SELECT 1 FROM staff f WHERE f.user_id = s.user_id AND cardinality(f.roles) > 0) AS staff FROM sessions s WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2 AND s.method = 'passkey'", [hashToken(token), ctx.now().toISOString()]))[0];
  return !!s && (s.staff || ctx.ownerUserIds.includes(s.user_id));
}

/** On every request: while the app is closed only what never closes answers, and staff. */
export function guardMaintenance(ctx: AppContext, app: FastifyInstance): void {
  app.addHook('onRequest', async (req, reply) => {
    if (staysOpen(req.url.split('?')[0]!)) return;
    const m = await maintenanceNow(ctx);
    if (!m?.on || !R.scopes[m.scope].app) return;
    if (await isStaff(ctx, req).catch(() => false)) return;
    return reply.header('retry-after', String(R.asked.retryAfterSeconds)).status(503).send({ ok: false, code: 'maintenance', message: `${R.reasons[m.reason].words} What you wrote is safe. Try again in a little while.`, maintenance: m });
  });
}

/** Whether something is going on that closing would cut short. */
async function running(ctx: AppContext): Promise<Running> {
  const since = new Date(ctx.now().getTime() - 6 * 3_600_000).toISOString();
  const soon = new Date(ctx.now().getTime() - 15 * 60_000).toISOString();
  const n = async (sql: string, p: unknown[]) => Number((await ctx.db.query<{ n: number | string }>(sql, p))[0]?.n ?? 0);
  const [a, b, c, paying] = await Promise.all([
    n('SELECT count(*) AS n FROM now_calls WHERE ended_at IS NULL AND started_at > $1', [since]),
    n('SELECT count(*) AS n FROM go_rooms WHERE ended_at IS NULL AND started_at > $1', [since]),
    n('SELECT count(*) AS n FROM pub_streams WHERE ended_at IS NULL AND started_at > $1', [since]),
    n("SELECT count(*) AS n FROM pay_orders WHERE status = 'waiting' AND created_at > $1", [soon]),
  ]);
  return { calls: a + b + c, paying };
}

export function maintenanceModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get<{ Querystring: { door?: string } }>('/v1/public/maintenance', async (req, reply) => {
      const r = await row(ctx);
      // Staff see past it in the app; the app only learns that whoever asks may.
      const inside = r && new Date(r.starts_at) <= ctx.now() && (await isStaff(ctx, req).catch(() => false));
      return reply.send({ ok: true, maintenance: r ? seen(ctx, r) : null, ...(inside ? { staff: true } : {}), ...(req.query.door ? { inside: !!r && req.query.door === r.door } : {}) });
    });

    const staff = (req: Parameters<typeof requireStaffRole>[1], reply: Parameters<typeof requireStaffRole>[2]) => requireStaffRole(ctx, req, reply, R.role);
    const desk = async () => {
      const r = await row(ctx, true);
      const log = await ctx.db.query<{ did: string; at: string | Date; by: string | null; note: string | null }>("SELECT s.did, s.at, s.note, n.name AS by FROM maintenance_steps s LEFT JOIN usernames n ON n.owner_id = s.by_id AND n.status = 'current' ORDER BY s.at DESC, s.id DESC LIMIT $1", [R.limits.logShown]);
      const looks = await ctx.db.query<{ part: string }>("SELECT part FROM status_now WHERE state = 'trouble'");
      return { ok: true, now: r ? { ...seen(ctx, r), id: r.id, door: r.door } : null, running: await running(ctx), trouble: looks.map((x) => x.part), log: log.map((l) => ({ ...l, at: iso(l.at) })) };
    };
    const step = (id: string, by: string, did: string, note: string | null = null) => ctx.db.query('INSERT INTO maintenance_steps (id, maintenance_id, by_id, did, note, at) VALUES ($1, $2, $3, $4, $5, $6)', [randomUUID(), id, by, did, note, ctx.now().toISOString()]);
    const at = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);

    app.get('/internal/v1/maintenance', async (req, reply) => ((await staff(req, reply)) ? reply.send(await desk()) : reply));

    app.post<{ Body: Partial<Record<keyof Ask, unknown>> }>('/internal/v1/maintenance', async (req, reply) => {
      const by = await staff(req, reply);
      if (!by) return reply;
      const b = req.body ?? {};
      const ask: Ask = {
        scope: b.scope, reason: b.reason, words: typeof b.words === 'string' ? b.words.trim() : '', when: b.when === 'later' ? 'later' : 'now', startsAt: at(b.startsAt), backAt: at(b.backAt),
        typed: typeof b.typed === 'string' ? b.typed : '', seen: Array.isArray(b.seen) ? b.seen.filter((x): x is string => typeof x === 'string') : [],
      };
      const now = ctx.now();
      const stop = stops(closeChecks(ask, now, await running(ctx)), ask.seen)[0];
      if (stop) return fail(reply, 'invalid', `${stop.words} ${stop.todo}`, { field: stop.field ?? stop.id });
      if (!isScope(ask.scope) || !isReason(ask.reason)) return fail(reply, 'invalid', 'Choose what to close, and why.');
      const id = randomUUID();
      const starts = ask.when === 'now' ? now.toISOString() : ask.startsAt!;
      const made = await ctx.db.query('INSERT INTO maintenance (id, scope, reason, words, starts_at, back_at, door, by_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING id', [id, ask.scope, ask.reason, ask.words || null, starts, ask.backAt, randomBytes(18).toString('base64url'), by]);
      if (!made.length) return fail(reply, 'conflict', 'Someone at YuhShi has already closed or planned it. Look at what is there first.');
      await step(id, by, ask.when === 'now' ? 'closed' : 'planned', ask.words || null);
      return reply.send(await desk());
    });

    app.post<{ Params: { id: string }; Body: { did?: unknown; backAt?: unknown; words?: unknown; seen?: unknown } }>('/internal/v1/maintenance/:id', async (req, reply) => {
      const by = await staff(req, reply);
      if (!by) return reply;
      const r = await row(ctx, true);
      if (!r || r.id !== req.params.id) return fail(reply, 'conflict', 'This has changed since you opened it. Look at it again.');
      const now = ctx.now();
      const on = new Date(r.starts_at) <= now;
      const b = req.body ?? {};
      if (b.did === 'open') {
        // Opening onto something that doesn't work would send everyone into a fault: said first, and then their choice.
        const trouble = (await ctx.db.query("SELECT 1 FROM status_now WHERE state = 'trouble'")).length > 0;
        if (on && trouble && !(Array.isArray(b.seen) && b.seen.includes('trouble'))) return fail(reply, 'invalid', 'Part of YuhShi isn’t working yet. Look at the status page first, or say yes to opening it like this.', { field: 'trouble' });
        await ctx.db.query('UPDATE maintenance SET ended_at = $2, ended_by = $3 WHERE id = $1 AND ended_at IS NULL', [r.id, now.toISOString(), by]);
        await step(r.id, by, on ? 'opened' : 'called off');
        return reply.send(await desk());
      }
      if (b.did === 'change') {
        const back = b.backAt === null ? null : at(b.backAt);
        const words = typeof b.words === 'string' ? b.words.trim() : (r.words ?? '');
        const least = Math.max(now.getTime(), new Date(r.starts_at).getTime()) + R.limits.backMinMinutes * 60_000;
        if (b.backAt !== null && (!back || Date.parse(back) < least)) return fail(reply, 'invalid', `Choose a time at least ${R.limits.backMinMinutes} minutes ${on ? 'from now' : 'after the start'}, or leave it empty.`, { field: 'backAt' });
        if ([...words].length > R.limits.wordsMax) return fail(reply, 'invalid', `Use at most ${R.limits.wordsMax} letters.`, { field: 'words' });
        await ctx.db.query('UPDATE maintenance SET back_at = $2, words = $3 WHERE id = $1 AND ended_at IS NULL', [r.id, back, words || null]);
        await step(r.id, by, 'changed', words || null);
        return reply.send(await desk());
      }
      return fail(reply, 'invalid', 'Choose what to do.');
    });
  };
}
