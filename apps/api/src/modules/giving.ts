import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { giving as gifts, gift as giftById } from '@yuhshi/registers/gifts';
import { giftMinimumPaymentUsd, giftOffer, giftPaymentMethodFor } from '@yuhshi/registers/partners';
import { placeByCode } from '@yuhshi/registers';
import { bandPriceUsd, type PriceBand } from '@yuhshi/contracts';
import { requireSession, requireUser } from '../auth';
import { requireBothContacts, requireConfirmed } from '../sign-in';
import { fail, type AppContext } from '../server';
import { activeLimit } from './safety';
import { isNewAccount, pauseEnd } from '../giving-rules';
import { giftPoints } from '@yuhshi/registers/points';
import { balances } from './points';

/**
 * Each member's own Giving controls (L25, Giving framework section 4, W4): receiving on or off (only
 * after the age check), a monthly spending limit, cooling-off and a self-pause. Nothing here is ever
 * shown to anyone else. Limits are in USD, the Giving base; screens show them in the member's currency.
 */
const S = gifts.safety;
const HOUR = 3_600_000;

interface Row {
  receiving: boolean;
  monthly_limit_minor: number | null;
  pending_limit_minor: number | null;
  pending_limit_from: string | Date | null;
  cooling_off: boolean;
  paused_until: string | Date | null;
  gift_choice: string;
}

const iso = (v: string | Date | null) => (v ? new Date(v).toISOString() : null);

/** The member's settings, with a raised limit applied once its waiting time has passed. */
export async function givingSettings(db: Db, userId: string, now: Date) {
  const r = (await db.query<Row>('SELECT * FROM giving_settings WHERE user_id = $1', [userId]))[0];
  if (!r) return { receiving: false, monthlyLimitMinor: null as number | null, pendingLimit: null as null | { minor: number | null; from: string }, coolingOff: false, pausedUntil: null as string | null, giftChoice: 'points' };
  let limit = r.monthly_limit_minor;
  let pending: { minor: number | null; from: string } | null = r.pending_limit_from ? { minor: r.pending_limit_minor, from: iso(r.pending_limit_from)! } : null;
  if (pending && new Date(pending.from) <= now) {
    limit = pending.minor;
    pending = null;
    await db.query('UPDATE giving_settings SET monthly_limit_minor = $2, pending_limit_minor = NULL, pending_limit_from = NULL WHERE user_id = $1', [userId, limit]);
  }
  const paused = r.paused_until && new Date(r.paused_until) > now ? iso(r.paused_until) : null;
  return { receiving: r.receiving, monthlyLimitMinor: limit, pendingLimit: pending, coolingOff: r.cooling_off, pausedUntil: paused, giftChoice: r.gift_choice ?? 'points' };
}

export function givingModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // What sending a gift charges this person now (owner, 2026-12-10): the gift value in their place's price band and,
    // below their payment method's minimum, the pack they buy (the first is sent, the rest kept to send later). Worked
    // out on the server from the partners' fees; never the receiver's share.
    app.get<{ Params: { id: string } }>('/v1/gifts/:id/offer', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      let g;
      try {
        g = giftById(req.params.id);
      } catch {
        return fail(reply, 'notFound', 'This gift isn’t available.');
      }
      const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
      const band = ((country && placeByCode(country)?.priceBand) || 'A') as PriceBand;
      const each = g.giftValueUsd === 0 ? 0 : bandPriceUsd(Math.round(g.giftValueUsd * 100), band).minor;
      const method = giftPaymentMethodFor(country);
      const offer = giftOffer(each, giftMinimumPaymentUsd(method, gifts.rules));
      // Send YuhGift with YuhPoints (owner, 2026-12-16): the same value at 1,000 YuhPoints = $1, no pack minimum, open
      // where the country's buy switch is on. The giver's own balance is shown; never what the receiver gets.
      const b = await balances(ctx.db, userId);
      const mine = await ctx.db.query<{ n: number | string }>('SELECT coalesce(sum(left_qty), 0) AS n FROM gift_lots WHERE user_id = $1 AND gift_id = $2', [userId, g.id]);
      const usd = each / 100;
      return reply.send({
        ok: true,
        gift: g.id,
        currency: 'USD',
        // Gifts already bought and not yet sent: these go first, before YuhPoints.
        owned: Number(mine[0]!.n),
        ...offer,
        points: giftPoints(each),
        balance: b.spending + b.cashable,
        pointsOpen: g.giftValueUsd === 0 || ctx.givingOpen(country, 'buy'),
        confirm: usd >= gifts.safety.confirmAtUsd,
      });
    });

    app.get('/v1/me/giving', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const s = await givingSettings(ctx.db, userId, now);
      const created = (await ctx.db.query<{ created_at: string | Date }>('SELECT created_at FROM users WHERE id = $1', [userId]))[0]!;
      const fresh = isNewAccount(new Date(created.created_at), now);
      return reply.send({
        ok: true,
        ...s,
        newAccount: fresh,
        // What applies when no limit is set: the gentle default for new accounts, none after.
        defaultMonthlyLimitMinor: fresh ? S.monthlyLimit.defaultNewAccountUsd * 100 : null,
        coolingOffHours: S.coolingOff.hours,
        pauseMonths: { min: S.selfPause.minMonths, max: S.selfPause.maxMonths },
      });
    });

    app.post<{ Body: { receiving?: unknown; monthlyLimitUsd?: unknown; coolingOff?: unknown; pauseMonths?: unknown } }>('/v1/me/giving', async (req, reply) => {
      const session = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!session) return reply;
      const userId = session.userId;
      const now = ctx.now();
      const b = req.body ?? {};
      const current = await givingSettings(ctx.db, userId, now);
      const next = { ...current };
      let pendingMinor: number | null = current.pendingLimit?.minor ?? null;
      let pendingFrom: string | null = current.pendingLimit?.from ?? null;

      if (b.receiving !== undefined) {
        if (typeof b.receiving !== 'boolean') return fail(reply, 'invalid', 'Choose on or off.', { field: 'receiving' });
        if (b.receiving) {
          const user = (await ctx.db.query<{ age_checked_at: string | null }>('SELECT age_checked_at FROM users WHERE id = $1', [userId]))[0];
          if (!user?.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Finish the age check before turning on gifts.');
          if (await activeLimit(ctx.db, userId, now, 'gifts')) return fail(reply, 'forbidden', 'Gifts are paused on your account for now. See Account status in Safety.');
          // Receiving gifts is money: it needs a confirmed email and phone number (owner, 2026-12-03).
          if (!(await requireBothContacts(ctx.db, userId, reply))) return reply;
          // Turning gifts on is money: "Confirm it's you" first. Turning them off never waits (owner, 2026-12-03).
          if (!current.receiving && !(await requireConfirmed(ctx.db, now, session.sessionId, reply))) return reply;
        }
        next.receiving = b.receiving;
      }
      if (b.monthlyLimitUsd !== undefined) {
        const v = b.monthlyLimitUsd;
        if (v !== null && (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > gifts.rules.maxBuyPerDayUsd * 31)) {
          return fail(reply, 'invalid', 'Choose a whole amount, or no limit.', { field: 'monthlyLimitUsd' });
        }
        const minor = v === null ? null : v * 100;
        const lowering = minor !== null && (current.monthlyLimitMinor === null || minor <= current.monthlyLimitMinor);
        if (lowering) {
          // A lower limit protects at once; any pending raise is dropped.
          next.monthlyLimitMinor = minor;
          pendingMinor = null;
          pendingFrom = null;
        } else {
          // Raising or removing a limit waits, so it is never a decision made in the moment.
          pendingMinor = minor;
          pendingFrom = new Date(now.getTime() + S.monthlyLimit.raiseTakesEffectHours * HOUR).toISOString();
        }
      }
      if (b.coolingOff !== undefined) {
        if (typeof b.coolingOff !== 'boolean') return fail(reply, 'invalid', 'Choose on or off.', { field: 'coolingOff' });
        next.coolingOff = b.coolingOff;
      }
      if (b.pauseMonths !== undefined) {
        const m = b.pauseMonths;
        if (typeof m !== 'number' || !Number.isInteger(m) || m < S.selfPause.minMonths || m > S.selfPause.maxMonths) {
          return fail(reply, 'invalid', `Choose ${S.selfPause.minMonths} to ${S.selfPause.maxMonths} months.`, { field: 'pauseMonths' });
        }
        next.pausedUntil = pauseEnd(now, m, current.pausedUntil ? new Date(current.pausedUntil) : null).toISOString();
      }
      // A removed limit is stored as a pending null; distinguish it from "no pending change".
      const pendingSet = pendingFrom !== null;
      await ctx.db.query(
        `INSERT INTO giving_settings (user_id, receiving, monthly_limit_minor, pending_limit_minor, pending_limit_from, cooling_off, paused_until, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id) DO UPDATE SET receiving = $2, monthly_limit_minor = $3, pending_limit_minor = $4, pending_limit_from = $5,
           cooling_off = $6, paused_until = $7, updated_at = $8`,
        [userId, next.receiving, next.monthlyLimitMinor, pendingSet ? pendingMinor : null, pendingFrom, next.coolingOff, next.pausedUntil, now.toISOString()],
      );
      return reply.send({ ok: true, ...(await givingSettings(ctx.db, userId, now)) });
    });
  };
}
