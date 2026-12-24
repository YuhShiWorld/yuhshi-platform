/**
 * Apps for the people in a business (registers/store.v1.json team; YuhBusiness, ../orgs.ts). An owner or admin allows an
 * app or marks it as not for work; the owner pays for places through the one checkout as kind "app"; each person takes a
 * place themselves. Nothing here touches or tells what someone has on their own account.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '@yuhshi/db';
import { requireSession } from '../auth';
import { askRefund, orderById, placePaidOrder, stillPaid, type Order } from '../market/orders';
import { addInstall, appOf, appSalePrice, isRunning, SHOWN, teamPlaces, type App } from '../modules/store';
import { orgById, orgPlan, roleIn, type Org } from '../orgs';
import { fail, type AppContext } from '../server';
import { teamItem, type TeamItem } from '@yuhshi/registers/store';

const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
type State = 'allowed' | 'not-for-work';
type Line = { id: string; app_id: string; places: number; order_id: string; until: string | Date | null };

const stateOf = async (db: Db, orgId: string, appId: string): Promise<State | null> => (await db.query<{ state: State }>('SELECT state FROM org_apps WHERE org_id = $1 AND app_id = $2', [orgId, appId]))[0]?.state ?? null;
const orgsOf = (db: Db, userId: string) => db.query<{ id: string; name: string; role: 'owner' | 'admin' | 'member' }>("SELECT o.id, o.name, p.role FROM org_people p JOIN orgs o ON o.id = p.org_id WHERE p.user_id = $1 AND p.state = 'in' ORDER BY p.at, o.id", [userId]);
/** Whether someone in the team can take this app now: free, or with a place left. */
const open = async (db: Db, orgId: string, a: App, now: Date) => {
  if (a.live!.price.free) return true;
  const p = await teamPlaces(db, orgId, a.id, now);
  return p.used < p.places;
};

/** For one app's page: which of their businesses has it for them, which say it is not for work, and which they can choose for. */
export async function teamsFor(db: Db, userId: string, a: App, now: Date): Promise<{ teamHas: { id: string; name: string } | null; notForWork: string[]; teams: { id: string; name: string }[] }> {
  const out = { teamHas: null as { id: string; name: string } | null, notForWork: [] as string[], teams: [] as { id: string; name: string }[] };
  for (const o of await orgsOf(db, userId)) {
    const state = await stateOf(db, o.id, a.id);
    if (state === 'not-for-work') out.notForWork.push(o.name);
    if (state === 'allowed' && !out.teamHas && !a.live!.price.free && a.owner_id !== userId && (await open(db, o.id, a, now))) out.teamHas = { id: o.id, name: o.name };
    if (o.role !== 'member') out.teams.push({ id: o.id, name: o.name });
  }
  return out;
}
/** What each of their businesses offers them now. */
export async function teamOffers(db: Db, userId: string, now: Date): Promise<Array<{ id: string; name: string; apps: App[] }>> {
  const out = [];
  for (const o of await orgsOf(db, userId)) {
    const apps: App[] = [];
    for (const a of await db.query<App>(`SELECT a.* FROM store_apps a JOIN org_apps t ON t.app_id = a.id AND t.org_id = $1 AND t.state = 'allowed' WHERE ${SHOWN} ORDER BY t.at DESC LIMIT 100`, [o.id])) if (await open(db, o.id, a, now)) apps.push(a);
    if (apps.length) out.push({ id: o.id, name: o.name, apps });
  }
  return out;
}

/** What the checkout is told: the price of one place where the owner lives, times the places. */
export async function placesPrice(ctx: Pick<AppContext, 'db' | 'now'>, item: TeamItem, buyerId: string): Promise<{ org: Org } | { refuse: string }> {
  const org = await orgById(ctx.db, item.orgId);
  if (!org || org.owner_id !== buyerId) return { refuse: 'Only the owner of a business can pay for its places.' };
  if ((await stateOf(ctx.db, org.id, item.appId)) !== 'allowed') return { refuse: 'Allow this app for your team first.' };
  // New places need the plan; ones that renew were bought with it and go on.
  const known = (await ctx.db.query('SELECT 1 FROM org_app_places WHERE id = $1', [item.id])).length > 0;
  if (!known && !(await orgPlan(ctx.db, org.id, ctx.now()))) return { refuse: 'Your business needs a YuhOrg plan first.' };
  return { org };
}
/** Paid places: one order for all of them; a renewal gives the same line its new time. */
export async function givePlaces(tx: Db, now: Date, a: App, item: TeamItem, s: { userId: string; amount: number; currency: string; paymentRef: string; sellerGets: number; until: Date | null }): Promise<Order> {
  const { order } = await placePaidOrder(tx, now, { kind: 'app', subjectId: a.id, buyerId: s.userId, sellerId: a.owner_id, title: a.live!.name, way: a.live!.price.way ?? 'once', terms: null, amount: s.amount, currency: s.currency, sellerGets: s.sellerGets, paymentRef: s.paymentRef });
  await tx.query('INSERT INTO org_app_places (id, org_id, app_id, places, order_id, until, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO UPDATE SET order_id = EXCLUDED.order_id, until = EXCLUDED.until', [item.id, item.orgId, a.id, item.n, order.id, iso(s.until), now.toISOString()]);
  return order;
}

export function storeTeamModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    async function mayIn(req: FastifyRequest, reply: FastifyReply, least: 'admin' | 'owner' | 'member'): Promise<{ org: Org; role: 'owner' | 'admin' | 'member'; userId: string } | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return null;
      const org = await orgById(db, (req.params as { org: string }).org);
      const role = org ? await roleIn(db, org.id, s.userId) : null;
      if (!org || !role) return fail(reply, 'notFound', 'There is nothing here.'), null;
      if ((least === 'owner' && role !== 'owner') || (least === 'admin' && role === 'member')) return fail(reply, 'forbidden', 'Your role in this business can’t do this.'), null;
      return { org, role, userId: s.userId };
    }
    /** One app in one business, for who may choose for it. What was paid is the owner's alone. */
    async function view(org: Org, role: string, a: App) {
      const now = ctx.now();
      const cost = role === 'owner' ? await appSalePrice(db, a.id, org.owner_id) : null;
      const p = await teamPlaces(db, org.id, a.id, now);
      const lines = role === 'owner' ? (await db.query<Line>('SELECT * FROM org_app_places WHERE org_id = $1 AND app_id = $2 ORDER BY at, id', [org.id, a.id])) : [];
      const orders = new Map((await db.query<Order>('SELECT * FROM market_orders WHERE id = ANY($1)', [lines.map((l) => l.order_id)])).map((o) => [o.id, o]));
      const n = Number((await db.query<{ n: string | number }>("SELECT coalesce(max(split_part(id, '|', 4)::int), 0) AS n FROM org_app_places WHERE org_id = $1 AND app_id = $2", [org.id, a.id]))[0]!.n);
      return {
        id: a.id, name: a.live!.name, line: a.live!.line, category: a.live!.category, icon: a.live!.icon, free: a.live!.price.free === true, state: await stateOf(db, org.id, a.id), places: p.places, used: p.used, running: await isRunning(db, a.id),
        ...(role === 'owner' ? { next: n + 1, price: cost && { amount: cost.amount, currency: cost.currency, monthly: cost.renews }, lines: lines.map((l) => {
          const o = orders.get(l.order_id);
          return { id: l.id, places: l.places, until: iso(l.until), ended: Boolean(l.until && new Date(l.until) <= now), orderId: l.order_id, refundUntil: o?.money === 'held' && o.step === 'delivered' ? iso(o.review_until) : null };
        }) } : {}),
      };
    }

    app.get<{ Params: { org: string } }>('/v1/store/teams/:org', async (req, reply) => {
      const m = await mayIn(req, reply, 'admin');
      if (!m) return reply;
      const rows = await db.query<App>('SELECT a.* FROM store_apps a JOIN org_apps t ON t.app_id = a.id WHERE t.org_id = $1 AND a.live IS NOT NULL ORDER BY t.at DESC', [m.org.id]);
      return reply.send({ ok: true, id: m.org.id, name: m.org.name, role: m.role, plan: Boolean(await orgPlan(db, m.org.id, ctx.now())), items: await Promise.all(rows.map((a) => view(m.org, m.role, a))) });
    });
    app.get<{ Params: { org: string; id: string } }>('/v1/store/teams/:org/apps/:id', async (req, reply) => {
      const m = await mayIn(req, reply, 'admin');
      if (!m) return reply;
      const a = await appOf(db, req.params.id);
      if (!a?.live) return fail(reply, 'notFound', 'This app isn’t available.');
      return reply.send({ ok: true, role: m.role, plan: Boolean(await orgPlan(db, m.org.id, ctx.now())), item: await view(m.org, m.role, a) });
    });
    // Allowed for the team, not for work, or neither. Taking it off never touches anyone's own account.
    app.put<{ Params: { org: string; id: string }; Body: { state?: unknown } }>('/v1/store/teams/:org/apps/:id', async (req, reply) => {
      const m = await mayIn(req, reply, 'admin');
      if (!m) return reply;
      const a = await appOf(db, req.params.id);
      if (!a?.live) return fail(reply, 'notFound', 'This app isn’t available.');
      const state = req.body?.state ?? null;
      if (state !== null && state !== 'allowed' && state !== 'not-for-work') return fail(reply, 'invalid', 'Choose from the list.', { field: 'state' });
      if (state === 'allowed') {
        if (!(await orgPlan(db, m.org.id, ctx.now())) && !(await stateOf(db, m.org.id, a.id))) return fail(reply, 'conflict', 'Your business needs a YuhOrg plan first.', { field: 'plan' });
        if (!(await isRunning(db, a.id))) return fail(reply, 'conflict', 'This app isn’t in YuhStore now.');
      }
      if (state === null) await db.query('DELETE FROM org_apps WHERE org_id = $1 AND app_id = $2', [m.org.id, a.id]);
      else await db.query('INSERT INTO org_apps (org_id, app_id, state, at) VALUES ($1, $2, $3, $4) ON CONFLICT (org_id, app_id) DO UPDATE SET state = EXCLUDED.state', [m.org.id, a.id, state, ctx.now().toISOString()]);
      return reply.send({ ok: true, role: m.role, plan: Boolean(await orgPlan(db, m.org.id, ctx.now())), item: await view(m.org, m.role, a) });
    });
    // Someone in the team takes a place. The business learns that one more is taken, not whose.
    app.post<{ Params: { org: string; id: string } }>('/v1/store/teams/:org/apps/:id/take', async (req, reply) => {
      const m = await mayIn(req, reply, 'member');
      if (!m) return reply;
      if (!(await db.query('SELECT 1 FROM users WHERE id = $1 AND age_checked_at IS NOT NULL', [m.userId])).length) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhStore is for adults.');
      const now = ctx.now();
      const said = await db.transaction(async (tx) => {
        // One at a time for each app of a business, so the last place goes to one person.
        const t = (await tx.query<{ state: State }>('SELECT state FROM org_apps WHERE org_id = $1 AND app_id = $2 FOR UPDATE', [m.org.id, req.params.id]))[0];
        const a = await appOf(tx, req.params.id);
        if (t?.state !== 'allowed' || !a?.live || !(await isRunning(tx, a.id))) return 'gone' as const;
        if (!(await open(tx, m.org.id, a, now))) return 'full' as const;
        await addInstall(tx, now, m.userId, a.id);
        if (!a.live.price.free) await tx.query('UPDATE store_installs SET org_id = $3, place_at = $4 WHERE user_id = $1 AND app_id = $2 AND order_id IS NULL', [m.userId, a.id, m.org.id, now.toISOString()]);
        return 'ok' as const;
      });
      if (said === 'gone') return fail(reply, 'notFound', 'This app isn’t available.');
      if (said === 'full') return fail(reply, 'conflict', 'All the places are taken. Ask who runs the business for more.');
      return reply.send({ ok: true });
    });
    app.post<{ Params: { org: string }; Body: { line?: unknown } }>('/v1/store/teams/:org/refund', async (req, reply) => {
      const m = await mayIn(req, reply, 'owner');
      if (!m) return reply;
      const item = teamItem(String(req.body?.line ?? ''));
      const now = ctx.now();
      const done = item?.orgId === m.org.id && (await db.transaction(async (tx) => {
        const l = (await tx.query<Line>('SELECT * FROM org_app_places WHERE id = $1 FOR UPDATE', [item.id]))[0];
        if (!l || !(await askRefund(tx, now, l.order_id, m.userId))) return false;
        // A renewed month goes back alone: the time paid before it stays.
        const before = await stillPaid(tx, now, (await orderById(tx, l.order_id))!);
        if (before) await tx.query('UPDATE org_app_places SET order_id = $2, until = $3 WHERE id = $1', [l.id, before.orderId, iso(before.until)]);
        else await tx.query('DELETE FROM org_app_places WHERE id = $1', [l.id]);
        return true;
      }));
      return done ? reply.send({ ok: true }) : fail(reply, 'conflict', 'Money back is possible for 14 days after buying.');
    });
  };
}
