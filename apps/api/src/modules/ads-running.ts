import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ads as R } from '@yuhshi/registers/ads';
import { thingOf } from '../ads';
import { allowAgain, holdOf, stopsFor, takeOut, touchedBy, type Stop } from '../ads-running';
import { orgPeople, roleIn } from '../orgs';
import { fail, type AppContext } from '../server';
import { requireConfirmed } from '../sign-in';
import { requireStaffRole } from '../staff';
import { adRunner } from './ads-bring';
import { people } from './posts';
import { cleanText } from './spaces';

/**
 * Looking after running ads (registers/ads.v1.json running): who does what with a business's ads, a word or a product
 * taken out of every ad at once, and spending that a new sign-in raised. YuhShi's own stop, for every business, is here too.
 */
const S = R.running.stops;
const KINDS = ['listing', 'event', 'lesson', 'course', 'experience', 'app', 'service', 'video'];

export function adsRunningModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const none = (reply: FastifyReply) => fail(reply, 'notFound', 'There is nothing here.');

    // ---- Team ----

    const team = async (orgId: string) => {
      const all = (await orgPeople(db, orgId)).filter((p) => p.state === 'in');
      const who = await people(db, all.map((p) => p.user_id), ctx.now());
      const roles = new Map((await db.query<{ user_id: string; role: string }>('SELECT user_id, role FROM ad_people WHERE org_id = $1', [orgId])).map((r) => [r.user_id, r.role]));
      return all.map((p) => ({ ...(who.get(p.user_id) ?? { userId: p.user_id, username: null, displayName: null, country: null }), role: p.role === 'member' ? (roles.get(p.user_id) ?? null) : p.role }));
    };
    app.get<{ Querystring: { org?: string } }>('/v1/ads/team', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.query.org);
      return m ? reply.send({ ok: true, team: await team(m.orgId) }) : reply;
    });
    app.put<{ Body: { org?: unknown; userId?: unknown; role?: unknown } }>('/v1/ads/team', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.body?.org);
      if (!m) return reply;
      const { userId, role } = req.body ?? {};
      if (role !== null && !(R.running.roles.member as unknown[]).includes(role)) return fail(reply, 'invalid', 'Choose what they do with the ads.', { field: 'role' });
      if (typeof userId !== 'string' || (await roleIn(db, m.orgId, userId)) !== 'member') return fail(reply, 'conflict', 'Owners and managers already do everything. Others have to be in your team first.');
      if (role === null) await db.query('DELETE FROM ad_people WHERE org_id = $1 AND user_id = $2', [m.orgId, userId]);
      else await db.query('INSERT INTO ad_people (org_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (org_id, user_id) DO UPDATE SET role = $3', [m.orgId, userId, role]);
      return reply.send({ ok: true, team: await team(m.orgId) });
    });

    // ---- Taken out of every ad ----

    type Asked = { word?: unknown; thing?: { kind?: unknown; id?: unknown }; sure?: unknown };
    const said = async (s: Stop) => ({ id: s.id, word: s.word, thing: s.thing_id ? { kind: s.thing_kind, title: (await thingOf(db, s.thing_kind!, s.thing_id, ctx.now()))?.title ?? null } : null, at: new Date(s.at).toISOString() });
    /** What was asked for, or what is wrong with it. */
    const read = async (b: Asked, orgId: string | null): Promise<Pick<Stop, 'org_id' | 'word' | 'thing_kind' | 'thing_id'> | string> => {
      if (b.thing) {
        const { kind, id } = b.thing;
        if (typeof kind !== 'string' || typeof id !== 'string' || !KINDS.includes(kind)) return 'Choose a product.';
        return { org_id: orgId, word: null, thing_kind: kind as Stop['thing_kind'], thing_id: id };
      }
      const word = cleanText(b.word, S.wordMax + 1).replace(/\s+/g, ' ').trim();
      if ([...word].length < S.wordMin || [...word].length > S.wordMax) return `Write a word or a few, ${S.wordMin} to ${S.wordMax} characters.`;
      return { org_id: orgId, word, thing_kind: null, thing_id: null };
    };
    const same = (a: Pick<Stop, 'word' | 'thing_id'>, b: Pick<Stop, 'word' | 'thing_id'>) => (a.word ?? '').toLowerCase() === (b.word ?? '').toLowerCase() && a.thing_id === b.thing_id;
    const mine = async (orgId: string | null) => (await stopsFor(db, orgId)).filter((s) => s.org_id === orgId);
    async function stop(req: FastifyRequest, reply: FastifyReply, orgId: string | null, by: string, list: () => Promise<object>) {
      const b = (req.body ?? {}) as Asked;
      const s = await read(b, orgId);
      if (typeof s === 'string') return fail(reply, 'invalid', s, { field: b.thing ? 'thing' : 'word' });
      const now = await mine(orgId);
      if (now.some((x) => same(x, s))) return fail(reply, 'conflict', 'This is already taken out of every ad.', { field: b.thing ? 'thing' : 'word' });
      if (now.length >= S.most) return fail(reply, 'conflict', `Up to ${S.most} at a time. Allow one again first.`);
      // Which ads would stop is said before anything does.
      if (b.sure !== true) {
        const hit = await touchedBy(ctx, s);
        return reply.send({ ok: true, count: hit.length, touches: orgId ? hit.slice(0, 50).map((a) => ({ id: a.id, name: a.name })) : [] });
      }
      const done = await takeOut(ctx, s, by);
      return reply.send({ ok: true, stopped: done.stopped, ...(await list()) });
    }
    const orgStops = async (orgId: string) => ({ stops: await Promise.all((await mine(orgId)).map(said)) });
    app.get<{ Querystring: { org?: string } }>('/v1/ads/stops', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.query.org);
      return m ? reply.send({ ok: true, ...(await orgStops(m.orgId)) }) : reply;
    });
    app.post<{ Body: Asked & { org?: unknown } }>('/v1/ads/stops', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.body?.org);
      return m ? stop(req, reply, m.orgId, m.userId, () => orgStops(m.orgId)) : reply;
    });
    app.delete<{ Params: { id: string } }>('/v1/ads/stops/:id', async (req, reply) => {
      const s = (await db.query<Stop>('SELECT * FROM ad_stops WHERE id = $1 AND ended_at IS NULL', [req.params.id]))[0];
      const m = await adRunner(ctx, req, reply, s?.org_id ?? 'none');
      if (!m || !s) return reply;
      const back = await allowAgain(ctx, s, m.userId);
      return reply.send({ ok: true, back, ...(await orgStops(m.orgId)) });
    });

    // ---- Spending stopped after a new sign-in ----

    app.post<{ Body: { org?: unknown } }>('/v1/ads/hold/release', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.body?.org);
      if (!m) return reply;
      if (!(await holdOf(db, m.orgId))) return reply.send({ ok: true });
      if (!(await requireConfirmed(db, ctx.now(), m.sessionId, reply))) return reply;
      await db.query('DELETE FROM ad_holds WHERE org_id = $1', [m.orgId]);
      return reply.send({ ok: true });
    });

    // ---- YuhShi: the same stop, for every business ----

    async function staffStops(staff: string) {
      const all = await mine(null);
      const who = await people(db, all.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return { stops: await Promise.all(all.map(async (s) => ({ ...(await said(s)), by: s.by_id ? (who.get(s.by_id)?.username ?? null) : null, mayEnd: s.by_id !== staff }))) };
    }
    app.get('/internal/v1/ads/stops', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'content');
      return staff ? reply.header('cache-control', 'no-store').send({ ok: true, ...(await staffStops(staff)) }) : reply;
    });
    app.post<{ Body: Asked }>('/internal/v1/ads/stops', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'content');
      return staff ? stop(req, reply, null, staff, () => staffStops(staff)) : reply;
    });
    app.delete<{ Params: { id: string } }>('/internal/v1/ads/stops/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'content');
      if (!staff) return reply;
      const s = (await db.query<Stop>('SELECT * FROM ad_stops WHERE id = $1 AND org_id IS NULL AND ended_at IS NULL', [req.params.id]))[0];
      if (!s) return none(reply);
      if (s.by_id === staff) return fail(reply, 'forbidden', 'Someone else has to allow it again.');
      const back = await allowAgain(ctx, s, staff);
      return reply.send({ ok: true, back, ...(await staffStops(staff)) });
    });
  };
}
