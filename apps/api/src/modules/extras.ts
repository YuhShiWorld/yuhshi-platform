import type { FastifyInstance } from 'fastify';
import { giftPass as R, type GiftPeriod, type GiftTier } from '@yuhshi/registers/gift-pass';
import { keptFiles as K, storageItemId } from '@yuhshi/registers/kept-files';
import { requireUser } from '../auth';
import { giftPassCents, returnPass, usePass, whyNot, type GiftPassRow } from '../gift-pass';
import { keptOf, largestOf, storagePrice } from '../kept-files';
import { inLocal, localMoney } from '../rates';
import { fail, type AppContext } from '../server';
import { moneyOpen } from './billing';
import { mutualsOf } from './calls-shared';
import { people } from './posts';

/**
 * YuhAddon Storage and YuhAddon Gift Pass (registers/kept-files.v1.json, registers/gift-pass.v1.json): what someone's
 * files take and what more costs them; the YuhPasses they gave and were given. Buying goes through the one checkout.
 */
const iso = (d: string | Date) => new Date(d).toISOString();

export function extrasModule(ctx: AppContext) {
  const { db } = ctx;
  const countryOf = async (id: string) => (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [id]))[0]?.country ?? null;
  return async (app: FastifyInstance) => {
    app.get('/v1/me/storage', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now();
      const country = await countryOf(me);
      const m = await localMoney(db, now, country);
      const running = await db.query<{ item_id: string; until: string | Date; is_on: boolean | null }>("SELECT o.item_id, max(o.until) AS until, bool_or(r.is_on) AS is_on FROM pay_owned o LEFT JOIN pay_renewals r ON r.user_id = o.user_id AND r.kind = o.kind AND r.item_id = o.item_id WHERE o.user_id = $1 AND o.kind = 'storage' AND o.removed_at IS NULL AND o.until > $2 GROUP BY o.item_id", [me, now.toISOString()]);
      return reply.header('cache-control', 'private, no-store').send({
        ok: true,
        ...(await keptOf(db, me, now)),
        largest: await largestOf(db, me),
        currency: m.currency,
        open: moneyOpen(ctx, country),
        sizes: K.addon.sizesGb.map((gb) => {
          const has = running.find((r) => r.item_id === storageItemId(gb));
          return { id: storageItemId(gb), gb, amountMinor: inLocal(storagePrice(gb, country), m), until: has ? iso(has.until) : null, renews: has?.is_on === true };
        }),
      });
    });

    app.get('/v1/me/gift-passes', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const rows = await db.query<GiftPassRow & { status: string }>("SELECT g.*, o.status FROM gift_passes g JOIN pay_orders o ON o.id = g.order_id WHERE g.giver_id = $1 OR (g.receiver_id = $1 AND g.state = 'waiting') ORDER BY g.at DESC LIMIT 100", [me]);
      const who = await people(db, [...new Set(rows.flatMap((g) => [g.giver_id, g.receiver_id]))], ctx.now());
      const one = (g: GiftPassRow & { status: string }, other: string) => ({ id: g.order_id, person: who.get(other) ?? null, tier: g.tier, period: g.period, at: iso(g.at), openUntil: iso(g.open_until) });
      return reply.header('cache-control', 'private, no-store').send({
        ok: true,
        got: rows.filter((g) => g.receiver_id === me).map((g) => one(g, g.giver_id)),
        // Whether it was used is known to the giver; that they said no isn't told apart from taking too long.
        given: rows.filter((g) => g.giver_id === me).map((g) => ({ ...one(g, g.receiver_id), state: g.state === 'no' ? 'back' : g.state, moneyBack: g.status === 'refunded' })),
      });
    });
    // What can be given to one person, and what it costs the giver.
    app.get<{ Querystring: { to?: string } }>('/v1/me/gift-passes/choices', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const to = String(req.query.to ?? '');
      if (!(await mutualsOf(db, me)).includes(to)) return fail(reply, 'forbidden', 'You can give this to people who keep up with you too.', { field: 'to' });
      const country = await countryOf(me);
      const m = await localMoney(db, ctx.now(), country);
      const theirs = await countryOf(to);
      const items = [];
      for (const tier of R.tiers as GiftTier[]) {
        const no = await whyNot(db, me, to, tier);
        for (const period of R.periods as GiftPeriod[]) items.push({ id: `${tier}:${period}:${to}`, tier, period, amountMinor: inLocal(giftPassCents(tier, period, theirs), m), ...(no ? { note: no.refuse } : {}) });
      }
      return reply.header('cache-control', 'private, no-store').send({ ok: true, currency: m.currency, open: moneyOpen(ctx, country), items });
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown } }>('/v1/me/gift-passes/:id', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const did = req.body?.did;
      if (did === 'use') {
        const r = await usePass(ctx, me, req.params.id);
        if (r === 'covered') return fail(reply, 'conflict', 'Your plan already has everything in this one. Keep it until your plan ends, or say no thank you.');
        if (r === 'bank') return fail(reply, 'conflict', 'This can’t be used right now. Try again later.');
        if (r === 'gone') return fail(reply, 'notFound', 'This Gift Pass isn’t open any more.');
        return reply.send({ ok: true });
      }
      if (did !== 'no' && did !== 'back') return fail(reply, 'invalid', 'Choose what to do.', { field: 'did' });
      if (!(await returnPass(ctx, req.params.id, { by: did === 'no' ? 'receiver' : 'giver', id: me }))) return fail(reply, 'notFound', 'This Gift Pass isn’t open any more.');
      return reply.send({ ok: true });
    });
  };
}
