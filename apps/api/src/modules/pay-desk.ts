import type { FastifyInstance } from 'fastify';
import { onOrderMoney } from '../market/orders';
import { entitlements } from '../entitlements';
import { chargeOf, giveBack, takeBack } from '../refunds';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { people } from './posts';

/**
 * Payments a person has to look at (Console, Connections, Payments): what arrived isn't what was asked for, something
 * paid can't be given as it stands, or giving money back didn't work. Staff can give the money back or say it already is
 * back; they can never charge anyone or change an amount. Every step is kept with who, when and why.
 */

// YuhMarket's orders (M3): received means the seller's part is ready to pay out; decided for the buyer, it goes back.
// Connected when the module starts, not when this file is read: the two files reach each other through the lanes, and
// connecting at once ran before YuhMarket's orders were ready ("Cannot access 'money' before initialization").
function connectOrderMoney(): void {
  onOrderMoney({
    release: async (ctx, o) => {
      await entitlements(ctx).creditSeller({ userId: o.seller_id, kind: o.kind as 'listing', id: o.payment_ref, amount: o.seller_gets, currency: o.currency });
      return true;
    },
    refund: async (ctx, o) => (await takeBack(ctx, o.payment_ref, { message: 'This order was cancelled.', why: 'undone' })) === 'back',
  });
}

type Row = {
  id: string; user_id: string; title: string | null; n: number | string; amount_minor: number; currency: string; charge_minor: number | string | null; charge_currency: string | null; status: string;
  partner_ref: string | null; at: string | Date; back_since: string | Date | null; back_asked_at: string | Date | null; back_ref: string | null; bundle_id: string | null; several: boolean;
};
/** Looked at once they need it, and also when money has been on its way back for a day. */
const LIST = `
  SELECT o.id, o.user_id, o.title, 1 AS n, o.amount_minor, o.currency, o.charge_minor, o.charge_currency, o.status, coalesce(o.partner_ref, b.partner_ref) AS partner_ref, coalesce(o.paid_at, o.created_at) AS at,
         o.back_since, o.back_asked_at, o.back_ref, o.bundle_id, false AS several
    FROM pay_orders o LEFT JOIN pay_bundles b ON b.id = o.bundle_id
   WHERE (o.status = 'needs-attention' AND (b.id IS NULL OR b.status <> 'needs-attention')) OR (o.status = 'refunding' AND o.back_since < $1)
  UNION ALL
  SELECT b.id, b.user_id, NULL, (SELECT count(*) FROM pay_orders o WHERE o.bundle_id = b.id), b.amount_minor, b.currency, b.charge_minor, b.charge_currency, b.status, b.partner_ref, coalesce(b.paid_at, b.created_at),
         NULL, NULL, NULL, NULL, true FROM pay_bundles b WHERE b.status = 'needs-attention'
   ORDER BY at LIMIT 200`;
const DAY = 86_400_000;
const iso = (d: string | Date) => new Date(d).toISOString();

export function payDeskModule(ctx: AppContext) {
  connectOrderMoney();
  return async (app: FastifyInstance) => {
    const list = () => ctx.db.query<Row>(LIST, [new Date(ctx.now().getTime() - DAY).toISOString()]);
    async function look() {
      const rows = await list();
      const who = await people(ctx.db, [...new Set(rows.map((r) => r.user_id))], ctx.now());
      const steps = await ctx.db.query<{ payment_id: string; did: string; name: string | null; note: string; at: string | Date }>('SELECT l.payment_id, l.did, u.display_name AS name, l.note, l.at FROM pay_looks l JOIN users u ON u.id = l.by_id ORDER BY l.id DESC LIMIT 50');
      return {
        ok: true,
        items: rows.map((r) => ({
          id: r.id,
          title: r.title,
          things: Number(r.n),
          buyer: who.get(r.user_id)?.username ?? null,
          amountMinor: chargeOf(r).minor,
          currency: chargeOf(r).currency,
          partnerRef: r.partner_ref,
          at: iso(r.at),
          why: r.several ? 'several' : r.back_since ? (r.status === 'refunding' ? 'slow' : 'back') : 'given',
          canGiveBack: mayAsk(r),
        })),
        steps: steps.map((s) => ({ id: s.payment_id, did: s.did, by: s.name, note: s.note, at: iso(s.at) })),
      };
    }
    /** Asked before at the partner, it is never asked again from here: it may have been done. */
    const mayAsk = (r: Row) => r.status === 'needs-attention' && !r.several && !r.bundle_id && !!r.partner_ref && !r.back_ref && !r.back_asked_at;

    app.get('/internal/v1/payments', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'connections');
      return staffId ? reply.send(await look()) : reply;
    });

    app.post<{ Params: { id: string }; Body: { did?: unknown; note?: unknown } }>('/internal/v1/payments/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'connections');
      if (!staffId) return reply;
      const did = req.body?.did;
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';
      if (did !== 'back' && did !== 'settled') return fail(reply, 'invalid', 'Choose what to do.');
      if (note.length < 5) return fail(reply, 'invalid', 'Say what you found and why. The other staff read this.', { field: 'note' });
      const r = (await list()).find((x) => x.id === req.params.id);
      if (!r) return fail(reply, 'notFound', 'This payment doesn’t need anyone any more.');
      if (r.user_id === staffId) return fail(reply, 'forbidden', 'This is your own payment. Someone else must look at it.');
      const keep = (tx: typeof ctx.db) => tx.query('INSERT INTO pay_looks (payment_id, did, by_id, note, at) VALUES ($1, $2, $3, $4, $5)', [r.id, did, staffId, note, ctx.now().toISOString()]);
      if (did === 'back') {
        if (!mayAsk(r)) return fail(reply, 'conflict', 'The partner was already asked to give this back. Look in the partner’s own dashboard first.');
        let arrived;
        try {
          arrived = await ctx.providers.payments.getIntent(r.partner_ref!);
        } catch {
          return fail(reply, 'unavailable', 'The partner isn’t answering right now. Nothing was changed. Try again in a moment.');
        }
        if (arrived.status !== 'succeeded' || arrived.amount.minor <= 0) return fail(reply, 'conflict', 'The partner says no money arrived for this, so there is nothing to give back.');
        // Exactly what arrived, which may not be what was asked for.
        await ctx.db.transaction(async (tx) => {
          const moved = await tx.query("UPDATE pay_orders SET status = 'refunding', back_since = $4, back_minor = $2, back_currency = $3 WHERE id = $1 AND status = 'needs-attention' AND back_asked_at IS NULL RETURNING id", [r.id, arrived.amount.minor, arrived.amount.currency, ctx.now().toISOString()]);
          if (moved.length) await keep(tx);
        });
        await giveBack(ctx, r.id).catch((err: unknown) => app.log.warn({ cause: String(err) }, 'refund not finished'));
        return reply.send(await look());
      }
      await ctx.db.transaction(async (tx) => {
        const closed = r.several
          ? await tx.query("UPDATE pay_bundles SET status = 'refunded' WHERE id = $1 AND status = 'needs-attention' RETURNING id", [r.id])
          : await tx.query("UPDATE pay_orders SET status = 'refunding', back_minor = 0, back_currency = coalesce(charge_currency, currency) WHERE id = $1 AND status IN ('needs-attention', 'refunding') RETURNING id", [r.id]);
        if (r.several) await tx.query("UPDATE pay_orders SET status = 'refunded' WHERE bundle_id = $1 AND status = 'needs-attention'", [r.id]);
        if (closed.length) await keep(tx);
      });
      // Nothing left to ask the partner for: this only closes it, in the ledger too.
      if (!r.several) await giveBack(ctx, r.id);
      return reply.send(await look());
    });
  };
}
