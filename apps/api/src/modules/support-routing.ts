import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from '@yuhshi/db';
import { words as wordsIn } from '@yuhshi/i18n';
import { aboutKey, aboutOf, areasOf, isAbout, itemKind, mayBackUp, routeOf, support as S, supportServices, type About, type SupportItemKind } from '@yuhshi/registers/support';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { assignSupport, say, SUPPORT_ROLE } from './support-live';

/**
 * Where a ticket goes (registers/support.v1.json routing; owner, 2026-12-25): its service and area, the person's own
 * thing it is about, the team for it, and what leads see and change. Who then gets it is decided in support-live.ts.
 */
type Q = Pick<Db, 'query'>;
const R = S.routing;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export type Item = { kind: SupportItemKind; id: string; title: string; number: string | null; state: string; at: string };

/** The team, backup and speed of a ticket, with what a lead set for its area. */
export async function routeFor(db: Q, a: About, urgent: boolean) {
  const set = (await db.query<{ team: string; backup: string | null }>('SELECT team, backup FROM support_routes WHERE service = $1 AND area = $2', [a.service, a.area]))[0];
  return routeOf(a, urgent, set);
}

const iso = (d: string | Date) => new Date(d).toISOString();
/** The person's own things of one kind, newest first; with `id`, only that one. Nobody else's is ever found. */
export async function itemsOf(db: Q, me: string, kind: SupportItemKind, now: Date, id: string | null = null): Promise<Item[]> {
  const since = new Date(now.getTime() - R.items.days * DAY).toISOString();
  const sql: Record<SupportItemKind, string> = {
    order: `SELECT id, title, number, step AS state, created_at AS at FROM market_orders WHERE (buyer_id = $1 OR seller_id = $1) AND created_at > $2 AND ($3::text IS NULL OR id = $3) ORDER BY created_at DESC LIMIT $4`,
    payment: `SELECT id, title, id AS number, status AS state, created_at AS at FROM pay_orders WHERE user_id = $1 AND amount_minor > 0 AND status NOT IN ('waiting', 'expired') AND created_at > $2 AND ($3::text IS NULL OR id = $3) ORDER BY created_at DESC LIMIT $4`,
    event: `SELECT e.id, e.title, NULL AS number, CASE WHEN e.cancelled_at IS NOT NULL THEN 'cancelled' ELSE 'planned' END AS state, e.starts_at AS at FROM yuh_events e WHERE (e.host_id = $1 OR EXISTS (SELECT 1 FROM yuh_event_people p WHERE p.event_id = e.id AND p.user_id = $1 AND p.going_at IS NOT NULL)) AND e.starts_at > $2 AND ($3::text IS NULL OR e.id = $3) ORDER BY e.starts_at DESC LIMIT $4`,
    session: `SELECT * FROM (SELECT s.id, x.title, NULL AS number, CASE WHEN s.cancelled_at IS NOT NULL THEN 'cancelled' ELSE 'planned' END AS state, s.starts_at AS at FROM explore_sessions s JOIN explore_experiences x ON x.id = s.experience_id WHERE (x.host_id = $1 OR EXISTS (SELECT 1 FROM explore_people p WHERE p.session_id = s.id AND p.user_id = $1 AND p.booked_at IS NOT NULL)) UNION ALL SELECT l.id, o.title, NULL, CASE WHEN l.cancelled_at IS NOT NULL THEN 'cancelled' ELSE 'planned' END, l.starts_at FROM tutor_lessons l JOIN tutor_offers o ON o.id = l.offer_id WHERE (l.tutor_id = $1 OR l.learner_id = $1) AND l.booked_at IS NOT NULL) s WHERE s.at > $2 AND ($3::text IS NULL OR s.id = $3) ORDER BY s.at DESC LIMIT $4`,
  };
  return (await db.query<{ id: string; title: string; number: string | null; state: string; at: string | Date }>(sql[kind], [me, since, id, R.items.show])).map((r) => ({ kind, id: r.id, title: r.title, number: r.number, state: r.state, at: iso(r.at) }));
}
/** An event of theirs that starts within the hours of the register, or has only just begun, can't wait behind the rest. */
export const soon = (item: Item | null, now: Date) => {
  if (!item || !['event', 'session'].includes(item.kind) || item.state === 'cancelled') return false;
  const until = new Date(item.at).getTime() - now.getTime();
  return until < R.fast.soonHours * HOUR && until > -R.fast.soonHours * HOUR;
};

/** What a new ticket says it is about, checked: `service` and `area`, or a topic alone as apps before 2026-12-25 send it. */
export async function readAbout(db: Q, now: Date, me: string | null, b: { service?: unknown; area?: unknown; item?: unknown }): Promise<{ about: About; item: Item | null } | { problem: string; field: string } | null> {
  if (b.service === undefined && b.area === undefined) return null;
  if (!supportServices.some((s) => s.id === b.service)) return { problem: 'Choose the service.', field: 'service' };
  if (!isAbout(b.service, b.area)) return { problem: 'Choose what it is about.', field: 'area' };
  const about = { service: b.service as string, area: b.area as string };
  const kind = itemKind(about);
  if (!me || !kind || b.item === undefined || b.item === null) return { about, item: null };
  const item = typeof b.item === 'string' ? (await itemsOf(db, me, kind, now, b.item))[0] : undefined;
  return item ? { about, item } : { problem: 'Choose it again from your list.', field: 'item' };
}
/** Writes what a case is about, with the team that follows; the topic stays in step for everything built on it. */
export async function setAbout(db: Q, now: Date, c: { id: string; urgent: boolean }, about: About, item: Item | null): Promise<{ topic: string; team: string }> {
  const r = await routeFor(db, about, c.urgent);
  await db.query('UPDATE support_cases SET service = $2, area = $3, topic = $4, team = $5, fast = $6, item = $7 WHERE id = $1', [c.id, about.service, about.area, r.topic, r.team, r.fast || soon(item, now), item ? JSON.stringify(item) : null]);
  return r;
}
/** The waiting ticket moves to its new team; whoever it rings for now keeps it until they answer. */
const moveWant = (db: Q, caseId: string, team: string) => db.query("UPDATE support_wants SET team = $2, skipped = '{}' WHERE case_id = $1 AND purpose = 'helper' AND from_staff IS NULL AND offered_to IS NULL", [caseId, team]);

/** What YuhShi knows about already, said as it is about: a topic, or a service and an area. */
export const knownNow = async (db: Q) => (await db.query<{ topic: string }>('SELECT topic FROM support_known ORDER BY topic')).map((k) => k.topic);
export const isKnown = (known: string[], c: { topic: string; service: string | null; area: string | null }) => known.includes(c.topic) || Boolean(c.service && c.area && known.includes(aboutKey({ service: c.service, area: c.area })));

export type RoutedCase = { id: string; user_id: string | null; state: string; urgent: boolean; live: boolean; merged_into: string | null; service: string | null; area: string | null; topic: string; team: string | null; item: Item | null };

/** For leads: areas that suddenly grow, and areas whose tickets keep being passed on to the same other team. */
export async function insights(db: Q, now: Date) {
  const day = new Date(now.getTime() - DAY).toISOString();
  const grows = (await db.query<{ service: string; area: string; n: number; usual: number }>(
    `SELECT service, area, count(*) FILTER (WHERE created_at > $1)::int AS n, count(*) FILTER (WHERE created_at <= $1)::float / $3 AS usual
       FROM support_cases WHERE service IS NOT NULL AND merged_into IS NULL AND created_at > $2 GROUP BY service, area`, [day, new Date(now.getTime() - (R.grows.days + 1) * DAY).toISOString(), R.grows.days]))
    .filter((r) => r.n >= R.grows.from && r.n >= r.usual * R.grows.times)
    .sort((a, b) => b.n - a.n)
    .map((r) => ({ service: r.service, area: r.area, n: r.n, usual: Math.round(r.usual) }));
  const since = new Date(now.getTime() - R.learns.days * DAY).toISOString();
  const moved = await db.query<{ service: string; area: string; team: string; n: number; all: number }>(
    `SELECT c.service, c.area, e.team, count(DISTINCT c.id)::int AS n, (SELECT count(*)::int FROM support_cases a WHERE a.service = c.service AND a.area = c.area AND a.created_at > $1 AND a.merged_into IS NULL) AS "all"
       FROM support_events e JOIN support_cases c ON c.id = e.case_id WHERE e.kind = 'moved' AND e.team IS NOT NULL AND c.service IS NOT NULL AND c.merged_into IS NULL AND c.created_at > $1 GROUP BY c.service, c.area, e.team`, [since]);
  const learns = [];
  for (const m of moved) {
    const now_ = (await routeFor(db, m, false)).team;
    if (m.team !== now_ && m.n >= R.learns.from && m.n >= m.all * R.learns.share && S.assigning.teams.includes(m.team)) learns.push({ service: m.service, area: m.area, from: now_, to: m.team, n: m.n });
  }
  return { grows, learns: learns.sort((a, b) => b.n - a.n) };
}

export function supportRoutingModule(ctx: AppContext) {
  const db = ctx.db;
  const lead = async (staff: string) => (await db.query('SELECT 1 FROM support_helpers WHERE staff_id = $1 AND lead', [staff])).length > 0;
  const missing = (reply: FastifyReply) => fail(reply, 'notFound', 'This case isn’t available.');
  const caseOf = async (id: string) => (await db.query<RoutedCase>('SELECT * FROM support_cases WHERE id = $1 AND merged_into IS NULL', [id]))[0];

  return async (app: FastifyInstance) => {
    // The person's own orders, payments or events, to add the one a ticket is about.
    app.get<{ Querystring: { service?: string; area?: string; item?: string } }>('/v1/me/support/items', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const a = aboutOf(`${req.query.service}/${req.query.area}`);
      const kind = a && itemKind(a);
      const items = kind ? await itemsOf(db, me, kind, ctx.now()) : [];
      // The one they came from (an order's page, a receipt) stands in the list even when it isn't among the newest.
      if (kind && req.query.item && !items.some((i) => i.id === req.query.item)) items.unshift(...(await itemsOf(db, me, kind, ctx.now(), req.query.item)));
      return reply.send({ ok: true, kind, items });
    });
    // "Change what it's about", while nobody is with them yet.
    app.post<{ Params: { id: string }; Body: { service?: unknown; area?: unknown; item?: unknown } }>('/v1/me/support/:id/about', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const c = await caseOf(req.params.id);
      if (!c || c.user_id !== me) return missing(reply);
      if (c.state !== 'open' || c.live) return fail(reply, 'conflict', 'A helper has this now. Tell them what it is about.');
      const a = await readAbout(db, ctx.now(), me, { service: req.body?.service ?? null, area: req.body?.area ?? null, item: req.body?.item });
      if (!a || 'problem' in a) return fail(reply, 'invalid', a ? a.problem : 'Choose what it is about.', { field: a ? a.field : 'service' });
      const r = await setAbout(db, ctx.now(), c, a.about, a.item);
      await moveWant(db, c.id, r.team);
      await say(db, ctx.now(), c.id, 'sortedYou', { team: aboutKey(a.about) });
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });

    // ---------- Staff ----------
    // A ticket sorted wrongly gets its right service and area. Waiting, it goes to that team at once; in a chat only what
    // it is about changes, and the helper passes it on if another team should have it.
    app.post<{ Params: { id: string }; Body: { service?: unknown; area?: unknown } }>('/internal/v1/support/:id/about', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, SUPPORT_ROLE);
      if (!staff) return reply;
      const c = await caseOf(req.params.id);
      if (!c) return missing(reply);
      if (c.state === 'closed') return fail(reply, 'conflict', 'This conversation is closed.');
      if (!isAbout(req.body?.service, req.body?.area)) return fail(reply, 'invalid', 'Choose the service and the area.', { field: 'area' });
      const about = { service: req.body!.service as string, area: req.body!.area as string };
      const held = c.team;
      const r = await setAbout(db, ctx.now(), c, about, c.item && itemKind(about) === c.item.kind ? c.item : null);
      if (c.live && held) await db.query('UPDATE support_cases SET team = $2 WHERE id = $1', [c.id, held]);
      else await moveWant(db, c.id, r.team);
      await say(db, ctx.now(), c.id, 'sorted', { team: aboutKey(about), staff });
      await assignSupport(ctx);
      return reply.send({ ok: true, team: r.team });
    });
    app.get('/internal/v1/support/routes', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, SUPPORT_ROLE);
      if (!staff) return reply;
      const set = new Map((await db.query<{ service: string; area: string; team: string; backup: string | null }>('SELECT service, area, team, backup FROM support_routes')).map((r) => [`${r.service}/${r.area}`, r]));
      const routes = supportServices.flatMap((s) => areasOf(s.id).map((a) => {
        const about = { service: s.id, area: a.id };
        const r = routeOf(about, false, set.get(aboutKey(about)));
        return { ...about, team: r.team, backup: r.backup, fast: r.fast, changed: set.has(aboutKey(about)) };
      }));
      // The names in English, from the same words as the app: the desk has no word packs of its own.
      const { t } = wordsIn('en');
      const names = { services: Object.fromEntries(supportServices.map((s) => [s.id, t(`support.serviceName.${s.id}` as never)])), areas: Object.fromEntries(supportServices.flatMap((s) => areasOf(s.id)).map((a) => [a.id, t(`support.areaName.${a.id}` as never)])) };
      return reply.send({ ok: true, lead: await lead(staff), names, routes, ...(await insights(db, ctx.now())) });
    });
    // A lead sends an area to another team or sets its backup; with nothing chosen it goes back to where it started.
    app.post<{ Body: { service?: unknown; area?: unknown; team?: unknown; backup?: unknown } }>('/internal/v1/support/routes', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, SUPPORT_ROLE);
      if (!staff) return reply;
      if (!(await lead(staff))) return fail(reply, 'forbidden', 'Only a lead changes where tickets go.');
      const b = req.body ?? {};
      if (!isAbout(b.service, b.area)) return fail(reply, 'invalid', 'Choose the service and the area.', { field: 'area' });
      const about = { service: b.service as string, area: b.area as string };
      if (b.team === undefined || b.team === null) await db.query('DELETE FROM support_routes WHERE service = $1 AND area = $2', [about.service, about.area]);
      else {
        const teams = [...S.assigning.teams, 'any'];
        if (typeof b.team !== 'string' || !teams.includes(b.team)) return fail(reply, 'invalid', 'Choose the team.', { field: 'team' });
        const backup = b.backup === undefined || b.backup === null || b.backup === '' ? null : b.backup;
        if (backup !== null && (typeof backup !== 'string' || !S.assigning.teams.includes(backup) || backup === 'safety' || backup === b.team)) return fail(reply, 'invalid', 'Choose another team as the backup.', { field: 'backup' });
        if (backup && !mayBackUp(b.team)) return fail(reply, 'invalid', 'Account, payments, privacy and safety have no backup: their leads are.', { field: 'backup' });
        await db.query('INSERT INTO support_routes (service, area, team, backup, staff_id, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (service, area) DO UPDATE SET team = EXCLUDED.team, backup = EXCLUDED.backup, staff_id = EXCLUDED.staff_id, at = EXCLUDED.at', [about.service, about.area, b.team, backup, staff, ctx.now().toISOString()]);
      }
      // Tickets of this area that still wait go to its team now.
      for (const c of await db.query<RoutedCase>("SELECT c.* FROM support_cases c JOIN support_wants w ON w.case_id = c.id AND w.purpose = 'helper' AND w.from_staff IS NULL WHERE c.service = $1 AND c.area = $2 AND c.state = 'open' AND NOT c.live", [about.service, about.area])) {
        const r = await setAbout(db, ctx.now(), c, about, c.item);
        await moveWant(db, c.id, r.team);
      }
      await assignSupport(ctx);
      return reply.send({ ok: true });
    });
  };
}
