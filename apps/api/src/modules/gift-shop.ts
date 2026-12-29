import type { FastifyInstance } from 'fastify';
import { cultureGiftOf, giving as G } from '@yuhshi/registers/gifts';
import { giftSale } from '@yuhshi/registers/points';
import { requireUser } from '../auth';
import { openCultureGifts, theirCultureGifts } from '../culture-art';
import { forSale, refundUnused, roomToBuy, shopPrice, unusedGifts, waitOver } from '../gift-shop';
import { fail, type AppContext } from '../server';
import { givingSettings } from './giving';
import { people } from './posts';

/**
 * YuhGifts, the Gift Shop: what each gift costs here, what someone has bought and not sent, what waits for a day, and
 * gifts on their way to them. Paying is the one checkout's. Only its owner sees any of it.
 */
export function giftShopModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    async function look(userId: string) {
      const now = ctx.now();
      const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
      const room = await roomToBuy(ctx, userId);
      const s = await givingSettings(ctx.db, userId, now);
      const waits = await ctx.db.query<{ item_id: string; ready_at: string | Date }>('SELECT item_id, ready_at FROM gift_waits WHERE user_id = $1 ORDER BY ready_at', [userId]);
      const coming = await ctx.db.query<{ id: string; gift_id: string; giver_id: string; ready_at: string | Date; received: number; arrives: string; cash_minor: number; status: string; circle: boolean }>(
        // What several people gave together comes as one, so nobody can see who gave how much.
        `SELECT id, gift_id, giver_id, ready_at, received, arrives, cash_minor, status, false AS circle FROM gifts_given WHERE recipient_id = $1 AND circle_id IS NULL AND paid_with = 'money' AND released_at IS NULL AND status IN ('given', 'held')
         UNION ALL SELECT circle_id, max(gift_id), '', max(ready_at), sum(received)::int, max(arrives), sum(cash_minor)::int, max(status), true FROM gifts_given WHERE recipient_id = $1 AND circle_id IS NOT NULL AND paid_with = 'money' AND released_at IS NULL AND status IN ('given', 'held') GROUP BY circle_id
         ORDER BY ready_at, id LIMIT 100`,
        [userId],
      );
      const who = await people(ctx.db, [...new Set(coming.filter((c) => !c.circle).map((c) => c.giver_id))], now);
      return {
        ok: true,
        test: ctx.environment === 'test',
        stop: room.stop,
        // The most they may still buy now, by every limit.
        roomMinor: room.cents,
        prices: Object.fromEntries([...G.gifts.filter((g) => g.giftValueUsd > 0), ...(await openCultureGifts(ctx.db)).map(cultureGiftOf)].map((g) => [g.id, shopPrice(g, country)])),
        mine: await unusedGifts(ctx.db, userId, now),
        thinkFirst: s.coolingOff,
        waits: waits.filter((x) => new Date(x.ready_at) > now || waitOver(x.ready_at, now)).map((x) => ({ id: x.item_id, readyAt: new Date(x.ready_at).toISOString(), ready: new Date(x.ready_at) <= now })),
        // While someone looks at it, only that it is being checked.
        coming: coming.map((c) => ({ id: c.id, gift: c.gift_id, from: who.get(c.giver_id)?.username ?? null, ...(c.circle ? { together: true } : {}), ...(c.status === 'held' ? { checked: true } : { readyAt: new Date(c.ready_at).toISOString(), ...(c.arrives === 'cash' ? { cashMinor: c.cash_minor } : { points: c.received }) }) })),
      };
    }
    /** The culture gifts everyone can choose now, and the names of those this person has that aren't offered any more. */
    app.get('/v1/gifts/culture', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      return userId ? reply.send({ ok: true, gifts: await openCultureGifts(ctx.db), had: await theirCultureGifts(ctx.db, userId) }) : reply;
    });
    app.get('/v1/gifts/shop', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      return userId ? reply.send(await look(userId)) : reply;
    });

    /** For someone who asked for a day before paying: this one waits. Asking again doesn't start the day again. */
    app.post<{ Body: { id?: unknown } }>('/v1/gifts/waits', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const id = typeof req.body?.id === 'string' ? req.body.id : '';
      const sale = giftSale(id);
      if (!sale || !(await forSale(ctx.db, sale.gift))) return fail(reply, 'notFound', 'This gift isn’t available.');
      const now = ctx.now();
      const was = (await ctx.db.query<{ ready_at: string | Date }>('SELECT ready_at FROM gift_waits WHERE user_id = $1 AND item_id = $2', [userId, id]))[0];
      const running = was && (new Date(was.ready_at) > now || waitOver(was.ready_at, now));
      if (!running) {
        if (Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM gift_waits WHERE user_id = $1', [userId]))[0]!.n) >= 20) return fail(reply, 'conflict', 'Many are waiting already. Take some away first.');
        await ctx.db.query('INSERT INTO gift_waits (user_id, item_id, ready_at) VALUES ($1, $2, $3) ON CONFLICT (user_id, item_id) DO UPDATE SET ready_at = $3', [userId, id, new Date(now.getTime() + G.safety.coolingOff.hours * 3_600_000).toISOString()]);
      }
      return reply.send(await look(userId));
    });
    app.delete<{ Params: { id: string } }>('/v1/gifts/waits/:id', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      await ctx.db.query('DELETE FROM gift_waits WHERE user_id = $1 AND item_id = $2', [userId, req.params.id]);
      return reply.send(await look(userId));
    });

    app.post<{ Body: { gift?: unknown } }>('/v1/gifts/refunds', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const n = await refundUnused(ctx, userId, typeof req.body?.gift === 'string' ? req.body.gift : '');
      if (!n) return fail(reply, 'conflict', 'There is nothing to give back here any more.');
      return reply.send(await look(userId));
    });
  };
}
