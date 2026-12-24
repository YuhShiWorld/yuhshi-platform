import type { FastifyInstance } from 'fastify';
import { checkClaim } from '../bank-claims';
import { PAY_PARTNERS, payPartner } from '../pay-partners';
import { callbackPath } from '../partners';
import { fail, type AppContext } from '../server';
import { checkBundle, checkOrder } from './billing';

/**
 * The payment partners' signed notices (registers/connectors.v1.json webhook). A notice only says "look at this
 * payment": YuhShi then asks the partner itself, so a copied or invented notice can never make anything paid. Without
 * notices everything still works, only a little later: the clock asks about every open payment each minute.
 */
export function payNoticesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // The signature is over the notice's exact words, so they are kept as they came. Only for the addresses below.
    app.removeContentTypeParser(['application/json', 'text/plain']);
    app.addContentTypeParser('*', { parseAs: 'string', bodyLimit: 512 * 1024 }, (_req, body, done) => done(null, body));
    for (const id of PAY_PARTNERS)
      app.post<{ Body: string }>(callbackPath(id), async (req, reply) => {
        const partner = await payPartner({ db: ctx.db, vault: ctx.vault, environment: ctx.environment, fetch: ctx.fetch, siteOrigin: ctx.siteOrigin }, id);
        if (!partner) return fail(reply, 'notFound', 'Nothing is here.');
        const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
        const n = await partner.notice(typeof req.body === 'string' ? req.body : '', headers, ctx.now());
        if (!n.ok) return fail(reply, 'forbidden', 'Not allowed.');
        if (n.claim)
          try {
            await checkClaim(ctx, n.claim);
            return reply.send({ ok: true });
          } catch (err) {
            app.log.warn({ cause: String(err), partner: id }, 'bank claim not finished');
            return fail(reply, 'unavailable', 'Try again later.');
          }
        // Signed, but about something else, or not ours: thanked, so the partner doesn't keep sending it.
        if (!n.ref) return reply.send({ ok: true });
        const orders = await ctx.db.query<Parameters<typeof checkOrder>[1]>(
          "SELECT id, status, partner_ref, amount_minor, currency, charge_minor, charge_currency, created_at FROM pay_orders WHERE partner_ref = $1 OR (status = 'refunding' AND bundle_id IN (SELECT id FROM pay_bundles WHERE partner_ref = $1))",
          [n.ref],
        );
        const bundles = await ctx.db.query<Parameters<typeof checkBundle>[1]>('SELECT id, status, partner_ref, amount_minor, currency, charge_minor, charge_currency, created_at FROM pay_bundles WHERE partner_ref = $1', [n.ref]);
        try {
          for (const o of orders) await checkOrder(ctx, o);
          for (const b of bundles) await checkBundle(ctx, b);
        } catch (err) {
          // Not finished: the partner sends it again later, and the clock looks every minute anyway.
          app.log.warn({ cause: String(err), partner: id }, 'payment notice not finished');
          return fail(reply, 'unavailable', 'Try again later.');
        }
        return reply.send({ ok: true });
      });
  };
}
