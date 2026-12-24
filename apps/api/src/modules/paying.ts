import type { FastifyInstance } from 'fastify';
import { isPayKind } from '@yuhshi/registers/billing';
import { billing as B } from '@yuhshi/registers/billing';
import { requireSession, requireUser } from '../auth';
import { inLocal, localMoney } from '../rates';
import { isOver, removeWay, renewalsOf, setRenewal, waysOf } from '../renewals';
import { fail, type AppContext } from '../server';
import { requireBothContacts, requireConfirmed, requireNotRestricted } from '../sign-in';
import { inDollars, renewalPrice } from './billing';

/**
 * YuhWallet, Paying: the ways to pay someone kept, and what renews by itself. Only they see it. Switching something on
 * asks them to confirm it's them; switching off and removing never ask and work at once.
 */
const DAY = 86_400_000;

export function payingModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    async function look(userId: string) {
      const now = ctx.now();
      const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
      const m = await localMoney(ctx.db, now, country);
      const price = renewalPrice(ctx);
      const renewals = [];
      for (const r of await renewalsOf(ctx.db, userId, now)) {
        const p = r.told_at && r.charge_minor != null ? null : await price(r, country);
        const day = r.charge_from ?? new Date(Math.max(new Date(r.ends_at).getTime() - B.renewals.chargeDaysBefore[0]! * DAY, now.getTime()));
        renewals.push({
          kind: r.kind, id: r.item_id, title: r.title, period: r.period, endsAt: new Date(r.ends_at).toISOString(), on: r.is_on, wayId: r.way_id, problem: r.problem,
          // What it will cost: what they were told, once they were told.
          ...(r.charge_minor != null ? { amountMinor: Number(r.charge_minor), currency: r.charge_currency } : p ? { amountMinor: inLocal(p.amountMinor, m), currency: m.currency, ...inDollars(m, p.amountMinor) } : {}),
          ...(r.is_on ? { chargeAt: new Date(day).toISOString() } : {}),
          // Charged already and still on its way: too late to stop this one.
          going: r.tries > 0 && !!r.order_id && !r.problem && (await ctx.db.query("SELECT 1 FROM pay_orders WHERE id = $1 AND status = 'waiting'", [r.order_id])).length > 0,
        });
      }
      return { ok: true, ways: (await waysOf(ctx.db, userId)).map((w) => ({ id: w.id, brand: w.brand, last4: w.last4, expires: w.expires, over: isOver(w.expires, now) })), renewals };
    }

    app.get('/v1/me/paying', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      return userId ? reply.send(await look(userId)) : reply;
    });

    app.put<{ Body: { kind?: unknown; id?: unknown; on?: unknown; wayId?: unknown; lang?: unknown } }>('/v1/me/paying/renewals', async (req, reply) => {
      const session = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!session) return reply;
      const { kind, id, on, wayId, lang } = req.body ?? {};
      if (!isPayKind(kind) || typeof id !== 'string') return fail(reply, 'invalid', 'Choose what renews.');
      if (on === true) {
        if (typeof wayId !== 'string') return fail(reply, 'invalid', 'Choose a way to pay.', { field: 'way' });
        if (!(await requireNotRestricted(ctx.db, ctx.now(), session.userId, reply)) || !(await requireBothContacts(ctx.db, session.userId, reply))) return reply;
        if (!(await requireConfirmed(ctx.db, ctx.now(), session.sessionId, reply))) return reply;
      }
      const done = await setRenewal(ctx, renewalPrice(ctx), session.userId, kind, id, on === true ? { wayId: wayId as string, ...(typeof lang === 'string' && /^[a-z]{2,3}$/.test(lang) ? { lang } : {}) } : null);
      if (done === 'way') return fail(reply, 'conflict', 'This way to pay can’t be used any more. Choose another.', { field: 'way' });
      if (done !== 'ok') return fail(reply, 'conflict', 'This can’t renew any more. Nothing is charged.', { field: 'gone' });
      return reply.send(await look(session.userId));
    });

    app.delete<{ Params: { id: string } }>('/v1/me/paying/ways/:id', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      await removeWay(ctx, userId, req.params.id);
      return reply.send(await look(userId));
    });
  };
}
