import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { liveHoursFor, type PriceBand } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { placeByCode } from '@yuhshi/registers';
import { billing as B, planChoice, planPriceCents } from '@yuhshi/registers/billing';
import { requireUser } from '../auth';
import { bandOf, familyOf, familyOwner, leaveFamily, runningPlan } from '../billing-plans';
import { priceSource } from '../entitlements';
import { inLocal, localMoney } from '../rates';
import { settlePass } from '../pass';
import { fail, type AppContext } from '../server';
import { moneyOpen } from './billing';
import { mutualsOf } from './calls-shared';
import { notify } from './notifications';
import { people } from './posts';

/**
 * The Plans screen (registers/billing.v1.json): the plan someone has and until when, every plan with what it costs them
 * now, and YuhPass Fam's people. Nobody in a family sees who pays how much, and nobody is added without their own yes.
 */
const CHOICES = ['plus:monthly', 'plus:yearly', 'pro:monthly', 'pro:yearly', 'max:monthly', 'max:yearly', 'fam:monthly', 'fam:yearly', 'life'];
const OTHERS = B.plans.family.seats - 1;

export function plansModule(ctx: AppContext) {
  const { db } = ctx;
  const planOf = async (d: Db, id: string) => (await d.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [id]))[0]?.plan ?? 'free';
  /** Whether this person pays for a family: Fam is theirs and they are not in someone else's. */
  const pays = async (d: Db, id: string) => (await planOf(d, id)) === 'fam' && !(await familyOwner(d, id));

  return async (app: FastifyInstance) => {
    /**
     * For the price pages on yuhshi.com: the money of a country and what one US dollar is in it now, the same as the
     * checkout uses. Without a fresh rate it says dollars. The prices themselves are in the contracts; nobody signs in.
     */
    app.get<{ Params: { country: string } }>('/v1/public/money/:country', async (req, reply) => {
      const code = req.params.country.toUpperCase();
      if (!placeByCode(code)) return fail(reply, 'notFound', 'There is no such country.');
      return reply.header('cache-control', 'public, max-age=900').send({ ok: true, ...(await localMoney(db, ctx.now(), code)) });
    });
    app.get('/v1/pay/plans', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const u = (await db.query<{ plan: string; country: string | null }>('SELECT pass_plan AS plan, country FROM users WHERE id = $1', [userId]))[0]!;
      const running = await runningPlan(db, userId, now);
      const owner = await familyOwner(db, userId);
      const family = (await pays(db, userId)) ? await familyOf(db, userId) : null;
      const invites = await db.query<{ owner_id: string }>("SELECT owner_id FROM pay_family WHERE member_id = $1 AND state = 'invited' ORDER BY at DESC", [userId]);
      const who = await people(db, [...(owner ? [owner] : []), ...(family ?? []).map((f) => f.memberId), ...invites.map((i) => i.owner_id)], now);
      const band: PriceBand = bandOf(u.country);
      // Shown in the money they pay in, the same as in the checkout.
      const m = await localMoney(db, now, u.country);
      const items = [];
      for (const id of CHOICES) {
        const p = await priceSource('plan')!(ctx, id, userId);
        const [tier, period = 'once'] = id.split(':');
        items.push('refuse' in p ? { id, tier, period, note: p.refuse, fullMinor: inLocal(planPriceCents(planChoice(id)!, band), m) } : { id, tier, period, amountMinor: inLocal(p.amountMinor, m), fullMinor: inLocal(Number(p.details!.price), m), extend: p.details!.extend === true, founders: p.details!.founders === true });
      }
      return reply.send({
        ok: true,
        plan: u.plan,
        endsAt: running && running.plan === u.plan ? (running.endsAt?.toISOString() ?? null) : null,
        // Whether it goes on by itself, so Plans never says it ends when it renews.
        renews: running ? (await db.query("SELECT 1 FROM pay_renewals WHERE user_id = $1 AND kind = 'plan' AND item_id LIKE $2 AND is_on", [userId, `${running.plan}:%`])).length > 0 : false,
        // A seat in a business gives them this plan: which one.
        seatIn: u.plan === 'team' || u.plan === 'business' ? ((await db.query<{ name: string }>("SELECT o.name FROM org_people m JOIN orgs o ON o.id = m.org_id JOIN org_plans p ON p.org_id = o.id WHERE m.user_id = $1 AND m.state = 'in' AND p.tier = $2 AND p.ends_at > $3 ORDER BY m.at LIMIT 1", [userId, u.plan, now.toISOString()]))[0]?.name ?? null) : null,
        // Someone in a family sees whose it is, never what it costs or when it ends.
        familyOf: owner ? (who.get(owner) ?? null) : null,
        family: family ? { seats: B.plans.family.seats, people: family.map((f) => ({ ...(who.get(f.memberId) ?? { userId: f.memberId, username: null, displayName: null, country: null }), state: f.state })) } : null,
        invites: invites.map((i) => who.get(i.owner_id)).filter(Boolean),
        currency: m.currency,
        items,
        // YuhPub hours follow the country's price band, so they are said for this person's country.
        pubHours: Object.fromEntries((['plus', 'pro', 'max', 'fam', 'life'] as const).map((t) => [t, liveHoursFor(t, band)])),
        open: moneyOpen(ctx, u.country),
        test: ctx.environment === 'test',
      });
    });

    // Ask someone who keeps up with you too to join your YuhPass Fam.
    app.post<{ Body: { userId?: unknown } }>('/v1/me/family/invite', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const to = typeof req.body?.userId === 'string' ? req.body.userId : '';
      if (!(await pays(db, me))) return fail(reply, 'forbidden', 'This comes with your own YuhPass Fam.');
      if (!(await mutualsOf(db, me)).includes(to)) return fail(reply, 'forbidden', 'You can ask people who keep up with you too.', { field: 'userId' });
      const now = ctx.now();
      const done = await db.transaction(async (tx) => {
        await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [me]);
        const f = await familyOf(tx, me);
        if (f.some((x) => x.memberId === to)) return 'already';
        if (f.length >= OTHERS) return 'full';
        await tx.query("INSERT INTO pay_family (owner_id, member_id, state, at) VALUES ($1, $2, 'invited', $3)", [me, to, now.toISOString()]);
        return 'asked';
      });
      if (done === 'full') return fail(reply, 'conflict', `YuhPass Fam is for ${B.plans.family.seats} people, you included. Take someone out first.`);
      if (done === 'asked') await notify(db, { userId: to, kind: 'family-invite', subject: `family:${me}`, actorId: me, now });
      return reply.send({ ok: true });
    });

    // Say yes or no to a family. Yes gives the plan at once, if there is still a place.
    app.post<{ Body: { ownerId?: unknown; yes?: unknown } }>('/v1/me/family/answer', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const ownerId = typeof req.body?.ownerId === 'string' ? req.body.ownerId : '';
      const now = ctx.now();
      const done = await db.transaction(async (tx) => {
        const asked = await tx.query("SELECT 1 FROM pay_family WHERE owner_id = $1 AND member_id = $2 AND state = 'invited' FOR UPDATE", [ownerId, me]);
        if (!asked.length) return 'gone';
        if (req.body?.yes !== true) {
          await tx.query("DELETE FROM pay_family WHERE owner_id = $1 AND member_id = $2 AND state = 'invited'", [ownerId, me]);
          return 'no';
        }
        if (!(await pays(tx, ownerId))) return 'gone';
        const plan = await planOf(tx, me);
        if (plan === 'life') return 'life';
        if (plan === 'fam') return 'fam';
        await tx.query("UPDATE pay_family SET state = 'in', at = $3 WHERE owner_id = $1 AND member_id = $2", [ownerId, me, now.toISOString()]);
        await settlePass(tx, me, now);
        return 'in';
      });
      if (done === 'gone') return fail(reply, 'notFound', 'This invitation isn’t open any more.');
      if (done === 'life') return fail(reply, 'conflict', 'You have YuhPass Life, which already gives you everything.');
      if (done === 'fam') return fail(reply, 'conflict', 'You’re already in a YuhPass Fam. Leave it first.');
      return reply.send({ ok: true, joined: done === 'in' });
    });

    // Leave the family you are in, or take someone out of yours. Never a word to anyone else.
    const out = async (req: FastifyRequest<{ Params: { userId: string } }>, reply: FastifyReply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const id = req.params.userId === 'me' ? me : req.params.userId;
      const now = ctx.now();
      await db.transaction(async (tx) => {
        if (id === me) return leaveFamily(tx, me, now);
        const row = (await tx.query<{ state: string }>('SELECT state FROM pay_family WHERE owner_id = $1 AND member_id = $2', [me, id]))[0];
        if (row?.state === 'in') return leaveFamily(tx, id, now);
        if (row) await tx.query('DELETE FROM pay_family WHERE owner_id = $1 AND member_id = $2', [me, id]);
      });
      return reply.send({ ok: true });
    };
    app.delete<{ Params: { userId: string } }>('/v1/me/family/:userId', out);
  };
}
