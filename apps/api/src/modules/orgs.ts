import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { isCountryCode } from '@yuhshi/geo';
import { business as R, isOrgKind, orgPlanId, seatPriceCents, seatRange, type OrgRole } from '@yuhshi/registers/business';
import { requireSession } from '../auth';
import { bandOf } from '../billing-plans';
import { priceSource } from '../entitlements';
import { closeOrg, handOver, leaveOrg, orgById, orgPeople, orgPlan, roleIn, type Org } from '../orgs';
import { settlePass } from '../pass';
import { inLocal, localMoney } from '../rates';
import { fail, type AppContext } from '../server';
import { requireConfirmed } from '../sign-in';
import { moneyOpen } from './billing';
import { sendPicture } from '../live-pictures';
import { mutualsOf } from './calls-shared';
import { notify } from './notifications';
import { removePhoto, uploadPicture } from './photos';
import { offPlatform, people } from './posts';
import { cleanText } from './spaces';

/**
 * YuhBusiness (registers/business.v1.json): making a business, who is in it, its seats, and what needs its owner. A
 * member sees who else is in the team; only the owner sees the plan's price, and their own orders.
 */
const L = R.limits;
const CHOICES = (['team', 'business'] as const).flatMap((tier) => (['monthly', 'yearly'] as const).map((period) => ({ tier, period })));

export function orgsModule(ctx: AppContext) {
  const { db } = ctx;
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  const logos = (orgId: string) => db.query<{ id: string; user_id: string; status: string; file_key: string | null; sizes: string | null }>("SELECT id, user_id, status, file_key, sizes FROM profile_photos WHERE live_id = $1 AND kind = 'logo' ORDER BY created_at DESC, id DESC", [orgId]);
  return async (app: FastifyInstance) => {
    const me = async (req: FastifyRequest, reply: FastifyReply) => requireSession(db, ctx.now(), req, reply);
    /** The business, when this person may do this in it. Someone who isn't in it hears only that nothing is here. */
    async function mayIn(req: FastifyRequest, reply: FastifyReply, least: OrgRole): Promise<{ org: Org; role: OrgRole; userId: string; sessionId: string } | null> {
      const s = await me(req, reply);
      if (!s) return null;
      const id = (req.params as { id: string }).id;
      const org = await orgById(db, id);
      const role = org ? await roleIn(db, id, s.userId) : null;
      if (!org || !role) return fail(reply, 'notFound', 'There is nothing here.'), null;
      if ((least === 'owner' && role !== 'owner') || (least === 'admin' && role === 'member')) return fail(reply, 'forbidden', 'Your role in this business can’t do this.'), null;
      return { org, role, userId: s.userId, sessionId: s.sessionId };
    }

    async function listOf(userId: string) {
      const rows = await db.query<{ id: string; name: string; owner_id: string; role: OrgRole; state: string; ads: string | null }>('SELECT o.id, o.name, o.owner_id, m.role, m.state, (SELECT p.role FROM ad_people p WHERE p.org_id = o.id AND p.user_id = m.user_id) AS ads FROM org_people m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = $1 ORDER BY m.at, o.id', [userId]);
      const who = await people(db, rows.map((r) => r.owner_id), ctx.now());
      return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, /** What a member does with the business's ads, if anything. */ ads: r.ads, asked: r.state === 'invited', owner: who.get(r.owner_id) ?? null }));
    }

    /** What the owner has to do: orders with a problem, work to deliver and people asking. Their own, seen by nobody else. */
    async function forOwner(userId: string) {
      const orders = await db.query<{ id: string; title: string; buyer_id: string; step: string; at: string | Date; job_id: string | null }>(
        `SELECT o.id, o.title, o.buyer_id, o.step, o.updated_at AS at, s.job_id FROM market_orders o LEFT JOIN work_stages s ON s.order_id = o.id
          WHERE o.seller_id = $1 AND (o.step IN ('accepted', 'in-progress') OR (o.step = 'in-dispute' AND o.decision IS NULL AND o.seller_answer IS NULL)) ORDER BY (o.step = 'in-dispute') DESC, o.updated_at LIMIT 50`, [userId]);
      const asks = await db.query<{ id: string; title: string; buyer_id: string; at: string | Date }>("SELECT id, title, buyer_id, moved_at AS at FROM work_jobs WHERE seller_id = $1 AND state = 'asked' ORDER BY moved_at LIMIT 50", [userId]);
      const live = Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM market_listings WHERE owner_id = $1 AND live IS NOT NULL AND paused_at IS NULL AND taken_down_at IS NULL AND state <> 'removed'", [userId]))[0]?.n ?? 0);
      const all = [
        ...orders.map((o) => ({ kind: o.step === 'in-dispute' ? ('problem' as const) : ('send' as const), id: o.job_id ?? o.id, work: o.job_id !== null, title: o.title, buyer: o.buyer_id, at: o.at })),
        ...asks.map((a) => ({ kind: 'ask' as const, id: a.id, work: true, title: a.title, buyer: a.buyer_id, at: a.at })),
      ];
      const who = await people(db, all.map((x) => x.buyer), ctx.now());
      return { listings: live, toSend: orders.filter((o) => o.step !== 'in-dispute').length, needs: all.slice(0, 10).map((x) => ({ ...x, buyer: who.get(x.buyer) ?? null, at: new Date(x.at).toISOString() })), more: Math.max(0, all.length - 10) };
    }

    async function view(org: Org, role: OrgRole, userId: string) {
      const now = ctx.now();
      const plan = await orgPlan(db, org.id, now);
      const team = await orgPeople(db, org.id);
      const who = await people(db, team.map((p) => p.user_id), now);
      // Who has been asked and hasn't answered is for those who ask.
      const seen = role === 'member' ? team.filter((p) => p.state === 'in') : team;
      return {
        ok: true,
        id: org.id, name: org.name, logo: (await logos(org.id)).find((p) => p.status === 'shown')?.id ?? null, kind: org.kind, country: org.country, about: org.about, role, ads: (await db.query<{ role: string }>('SELECT role FROM ad_people WHERE org_id = $1 AND user_id = $2', [org.id, userId]))[0]?.role ?? null,
        people: seen.map((p) => ({ ...(who.get(p.user_id) ?? { userId: p.user_id, username: null, displayName: null, country: null }), role: p.role, state: p.state })),
        plan: plan ? { tier: plan.tier, period: plan.period, seats: plan.seats, ...(role === 'owner' ? { endsAt: plan.endsAt.toISOString(), laterSeats: plan.laterSeats, laterFrom: plan.laterFrom?.toISOString() ?? null } : {}) } : null,
        used: team.length,
        seatsNext: org.seats_next,
        ...(role === 'owner' ? { selling: await forOwner(userId) } : {}),
      };
    }

    type Fields = { name: string; kind: string; country: string | null; about: string | null };
    function fields(b: Record<string, unknown>, reply: FastifyReply): Fields | null {
      const bad = (message: string, field: string) => (fail(reply, 'invalid', message, { field }), null);
      const name = cleanText(b.name, L.nameMax).replace(/\s+/g, ' ');
      if (name.length < L.nameMin || name.length > L.nameMax) return bad(`Give the business a name of ${L.nameMin} to ${L.nameMax} characters.`, 'name');
      if (/yuh\s*shi|cruxomni/i.test(name) || offPlatform(name)) return bad('This name can’t be used. It may not look like YuhShi or hold contact details.', 'name');
      const about = cleanText(b.about, L.aboutMax);
      if (about.length > L.aboutMax) return bad(`Keep the description under ${L.aboutMax} characters.`, 'about');
      if (offPlatform(about)) return bad('The description can’t hold phone numbers, addresses, links or payment details.', 'about');
      if (!isOrgKind(b.kind)) return bad('Choose what kind of business it is.', 'kind');
      if (b.country !== null && b.country !== undefined && !(typeof b.country === 'string' && isCountryCode(b.country))) return bad('Choose a country from the list.', 'country');
      return { name, kind: b.kind, about: about || null, country: (b.country as string | undefined) ?? null };
    }

    app.get('/v1/orgs', async (req, reply) => {
      const s = await me(req, reply);
      return s ? reply.send({ ok: true, orgs: await listOf(s.userId) }) : reply;
    });

    app.post<{ Body: Record<string, unknown> }>('/v1/orgs', async (req, reply) => {
      const s = await me(req, reply);
      if (!s) return reply;
      const f = fields(req.body ?? {}, reply);
      if (!f) return reply;
      const now = ctx.now();
      const id = newId('org', now.getTime());
      const made = await db.transaction(async (tx) => {
        const u = (await tx.query<{ age: unknown }>('SELECT age_checked_at AS age FROM users WHERE id = $1 FOR UPDATE', [s.userId]))[0];
        if (!u?.age) return 'age';
        if ((await tx.query('SELECT 1 FROM orgs WHERE owner_id = $1', [s.userId])).length >= L.ownedMax) return 'many';
        await tx.query('INSERT INTO orgs (id, owner_id, name, kind, country, about, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, s.userId, f.name, f.kind, f.country, f.about, now.toISOString()]);
        await tx.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ($1, $2, 'owner', 'in', $3)", [id, s.userId, now.toISOString()]);
        return 'made';
      });
      if (made === 'age') return fail(reply, 'forbidden', 'Check your age first. A business is made by an adult.', { field: 'age' });
      if (made === 'many') return fail(reply, 'conflict', `You can have up to ${L.ownedMax} businesses.`);
      return reply.send(await view((await orgById(db, id))!, 'owner', s.userId));
    });

    app.get<{ Params: { id: string } }>('/v1/orgs/:id', async (req, reply) => {
      const m = await mayIn(req, reply, 'member');
      return m ? reply.send(await view(m.org, m.role, m.userId)) : reply;
    });

    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/orgs/:id', async (req, reply) => {
      const m = await mayIn(req, reply, 'admin');
      if (!m) return reply;
      const f = fields(req.body ?? {}, reply);
      if (!f) return reply;
      await db.query('UPDATE orgs SET name = $2, kind = $3, country = $4, about = $5 WHERE id = $1', [m.org.id, f.name, f.kind, f.country, f.about]);
      return reply.send(await view({ ...m.org, ...f, kind: f.kind as Org['kind'] }, m.role, m.userId));
    });

    // Its logo: checked like every picture; until there is one, its initials show. Seen by its team and beside its ads.
    app.put<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/orgs/:id/logo', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const m = await mayIn(req, reply, 'admin');
      if (!m) return reply;
      const old = await logos(m.org.id);
      const sent = await uploadPicture(ctx, scanner, reply, m.userId, 'logo', req.body?.data, null, null, m.org.id);
      if (reply.statusCode < 300) for (const p of old) if (p.status !== 'escalated') await removePhoto(ctx, p);
      return sent;
    });
    app.delete<{ Params: { id: string } }>('/v1/orgs/:id/logo', async (req, reply) => {
      const m = await mayIn(req, reply, 'admin');
      if (!m) return reply;
      for (const p of await logos(m.org.id)) if (p.status !== 'escalated') await removePhoto(ctx, p);
      return reply.send(await view(m.org, m.role, m.userId));
    });
    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/orgs/:id/logo', async (req, reply) => {
      const s = await me(req, reply);
      if (!s) return reply;
      const p = (await logos(req.params.id)).find((x) => x.status === 'shown');
      const seen = p && ((await roleIn(db, req.params.id, s.userId)) || (await db.query("SELECT 1 FROM ads WHERE org_id = $1 AND state = 'running' UNION ALL SELECT 1 FROM campaigns WHERE org_id = $1 AND state IN ('open', 'closed') LIMIT 1", [req.params.id])).length);
      return (seen ? await sendPicture(ctx, reply, p, Number(req.query.w)) : null) ?? fail(reply, 'notFound', 'There is nothing here.');
    });

    // The business ends for everyone in it, with what is left of its plan.
    app.delete<{ Params: { id: string } }>('/v1/orgs/:id', async (req, reply) => {
      const m = await mayIn(req, reply, 'owner');
      if (!m || !(await requireConfirmed(db, ctx.now(), m.sessionId, reply))) return reply;
      await db.transaction((tx) => closeOrg(tx, m.org.id, ctx.now()));
      return reply.send({ ok: true });
    });

    // What each plan costs its owner now, for the seats they chose.
    app.get<{ Params: { id: string } }>('/v1/orgs/:id/plans', async (req, reply) => {
      const m = await mayIn(req, reply, 'owner');
      if (!m) return reply;
      const now = ctx.now();
      const country = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [m.userId]))[0]?.country ?? null;
      const money = await localMoney(db, now, country);
      const items = [];
      for (const { tier, period } of CHOICES) {
        const id = orgPlanId(m.org.id, tier, period);
        const p = await priceSource('org')!(ctx, id, m.userId);
        const seatMinor = inLocal(seatPriceCents(tier, period, bandOf(country)), money);
        items.push({ id, tier, period, seatMinor, ...seatRange(tier), ...('refuse' in p ? { note: p.refuse } : { amountMinor: inLocal(p.amountMinor, money), fullMinor: inLocal(Number(p.details!.price), money) }) });
      }
      return reply.send({ ok: true, items, currency: money.currency, open: moneyOpen(ctx, country), test: ctx.environment === 'test' });
    });

    // How many seats from the next payment on. While a plan runs, more seats are bought at once instead (org_…|seats|n).
    app.put<{ Params: { id: string }; Body: { seats?: unknown } }>('/v1/orgs/:id/seats', async (req, reply) => {
      const m = await mayIn(req, reply, 'owner');
      if (!m) return reply;
      const n = req.body?.seats;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > R.plans.seatsMax) return fail(reply, 'invalid', `Choose 1 to ${R.plans.seatsMax} seats.`, { field: 'seats' });
      const done = await db.transaction(async (tx) => {
        await tx.query('SELECT id FROM orgs WHERE id = $1 FOR UPDATE', [m.org.id]);
        if (n < (await orgPeople(tx, m.org.id)).length) return 'people';
        const plan = await orgPlan(tx, m.org.id, ctx.now());
        if (plan && n > plan.seats) return 'add';
        if (plan && n < seatRange(plan.tier).min) return 'min';
        await tx.query('UPDATE orgs SET seats_next = $2 WHERE id = $1', [m.org.id, n]);
        return 'ok';
      });
      if (done === 'people') return fail(reply, 'conflict', 'Each person in the team needs a seat. Take someone out first.', { field: 'seats' });
      if (done === 'add') return fail(reply, 'conflict', 'Add these seats to the plan that runs now.', { field: 'add' });
      if (done === 'min') return fail(reply, 'conflict', 'YuhOrg Team is for at least 2 seats.', { field: 'seats' });
      return reply.send(await view((await orgById(db, m.org.id))!, m.role, m.userId));
    });

    // Ask someone who keeps up with you too. They keep a seat until they answer.
    app.post<{ Params: { id: string }; Body: { userId?: unknown } }>('/v1/orgs/:id/people', async (req, reply) => {
      const m = await mayIn(req, reply, 'admin');
      if (!m) return reply;
      const to = typeof req.body?.userId === 'string' ? req.body.userId : '';
      if (!isId(to, 'user') || !(await mutualsOf(db, m.userId)).includes(to)) return fail(reply, 'forbidden', 'You can ask people who keep up with you too.', { field: 'userId' });
      const now = ctx.now();
      const done = await db.transaction(async (tx) => {
        const org = (await tx.query<Org>('SELECT * FROM orgs WHERE id = $1 FOR UPDATE', [m.org.id]))[0]!;
        const plan = await orgPlan(tx, org.id, now);
        if (!plan) return 'plan';
        const team = await orgPeople(tx, org.id);
        if (team.some((p) => p.user_id === to)) return 'already';
        if (team.length >= Math.min(plan.seats, org.seats_next)) return 'full';
        if (team.filter((p) => p.state === 'invited').length >= L.waitsMax) return 'waits';
        await tx.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ($1, $2, 'member', 'invited', $3)", [org.id, to, now.toISOString()]);
        return 'asked';
      });
      if (done === 'plan') return fail(reply, 'conflict', 'Seats come with a YuhOrg plan. Choose one first.', { field: 'plan' });
      if (done === 'full') return fail(reply, 'conflict', 'Every seat is taken. Add seats first.', { field: 'seats' });
      if (done === 'waits') return fail(reply, 'conflict', 'Many people still have to answer. Wait for some of them first.');
      if (done === 'asked') await notify(db, { userId: to, kind: 'org-invite', subject: `org:${m.org.id}`, actorId: m.userId, now });
      return reply.send(await view((await orgById(db, m.org.id))!, m.role, m.userId));
    });

    app.post<{ Params: { id: string }; Body: { yes?: unknown } }>('/v1/orgs/:id/answer', async (req, reply) => {
      const s = await me(req, reply);
      if (!s) return reply;
      const now = ctx.now();
      const yes = req.body?.yes === true;
      const done = await db.transaction(async (tx: Db) => {
        const asked = await tx.query("SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2 AND state = 'invited' FOR UPDATE", [req.params.id, s.userId]);
        if (!asked.length) return 'gone';
        if (!yes) return await leaveOrg(tx, req.params.id, s.userId, now), 'no';
        if ((await tx.query("SELECT 1 FROM org_people WHERE user_id = $1 AND state = 'in'", [s.userId])).length >= L.inMax) return 'many';
        await tx.query("UPDATE org_people SET state = 'in', at = $3 WHERE org_id = $1 AND user_id = $2", [req.params.id, s.userId, now.toISOString()]);
        await settlePass(tx, s.userId, now, true);
        return 'in';
      });
      if (done === 'gone') return fail(reply, 'notFound', 'This invitation isn’t open any more.');
      if (done === 'many') return fail(reply, 'conflict', `You can be in up to ${L.inMax} businesses. Leave one first.`);
      return reply.send({ ok: true, joined: done === 'in' });
    });

    // An admin or a member; or the owner, which hands the business over.
    app.put<{ Params: { id: string; userId: string }; Body: { role?: unknown } }>('/v1/orgs/:id/people/:userId', async (req, reply) => {
      const m = await mayIn(req, reply, 'owner');
      if (!m) return reply;
      const role = req.body?.role;
      const to = req.params.userId;
      if (role !== 'admin' && role !== 'member' && role !== 'owner') return fail(reply, 'invalid', 'Choose what they do in the business.', { field: 'role' });
      if (to === m.userId || !(await roleIn(db, m.org.id, to))) return fail(reply, 'conflict', 'They have to be in the team first.');
      if (role === 'owner') {
        if (!(await requireConfirmed(db, ctx.now(), m.sessionId, reply))) return reply;
        if ((await db.query('SELECT 1 FROM orgs WHERE owner_id = $1', [to])).length >= L.ownedMax) return fail(reply, 'conflict', 'They already have as many businesses as one person can.');
        await db.transaction((tx) => handOver(tx, m.org, to, ctx.now()));
        await notify(db, { userId: to, kind: 'org-owner', subject: `org:${m.org.id}:owner:${ctx.now().getTime()}`, actorId: m.userId, now: ctx.now() });
      } else await db.query("UPDATE org_people SET role = $3 WHERE org_id = $1 AND user_id = $2 AND role <> 'owner'", [m.org.id, to, role]);
      return reply.send(await view((await orgById(db, m.org.id))!, (await roleIn(db, m.org.id, m.userId))!, m.userId));
    });

    // Leave ("me"), take someone out, or take back a question. An admin can't take out another admin. Nobody is told.
    app.delete<{ Params: { id: string; userId: string } }>('/v1/orgs/:id/people/:userId', async (req, reply) => {
      const m = await mayIn(req, reply, 'member');
      if (!m) return reply;
      const id = req.params.userId === 'me' ? m.userId : req.params.userId;
      if (id === m.userId && m.role === 'owner') return fail(reply, 'conflict', 'Hand the business over or close it first.');
      if (id !== m.userId) {
        const their = (await orgPeople(db, m.org.id)).find((p) => p.user_id === id);
        if (m.role === 'member' || (m.role === 'admin' && their && their.role !== 'member')) return fail(reply, 'forbidden', 'Your role in this business can’t do this.');
      }
      await db.transaction((tx) => leaveOrg(tx, m.org.id, id, ctx.now()));
      return reply.send(id === m.userId ? { ok: true } : await view(m.org, m.role, m.userId));
    });
  };
}
