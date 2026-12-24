import type { FastifyInstance } from 'fastify';
import { billing as B } from '@yuhshi/registers/billing';
import { carryOn, endPayout, type Payout } from '../payouts';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { people } from './posts';

/**
 * Money going out that a person has to look at (Console, Connections, Payouts): someone's first, large ones, and those
 * the partner didn't do. Staff let it go or stop it, and the money is then ready again for its owner. They can never
 * change an amount or where it goes, and never see an account number. Every step is kept with who, when and why.
 */
type Row = Payout & { real_name: string | null; name_checked: boolean | null; set_at: string | Date | null };
const LIST = `SELECT p.*, u.real_name, y.name_checked, y.set_at FROM pay_payouts p JOIN users u ON u.id = p.user_id LEFT JOIN pay_payees y ON y.user_id = p.user_id
  WHERE p.status = 'looking' OR (p.status = 'sending' AND (p.next_at IS NULL OR p.why = 'keys' OR p.created_at < $1)) ORDER BY p.created_at LIMIT 200`;
const iso = (d: string | Date) => new Date(d).toISOString();

export function payoutDeskModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const list = () => ctx.db.query<Row>(LIST, [new Date(ctx.now().getTime() - B.payouts.slowDays * 86_400_000).toISOString()]);
    const why = (r: Row) => (r.status === 'looking' ? (r.usd_minor > B.payouts.lookAboveUsd * 100 ? 'large' : 'first') : r.next_at === null ? (r.why === 'funds' ? 'funds' : 'refused') : r.why === 'keys' ? 'keys' : 'slow');
    /** Only what surely has not been sent: not yet asked for, or clearly refused. */
    const mayAct = (r: Row) => r.status === 'looking' || r.next_at === null;
    async function look() {
      const rows = await list();
      const who = await people(ctx.db, [...new Set(rows.map((r) => r.user_id))], ctx.now());
      const items = [];
      for (const r of rows) {
        // What it was earned with: many buyers or one, and since when. A stolen card used to buy from oneself shows here.
        const [s] = await ctx.db.query<{ sales: number | string; buyers: number | string; first: string | Date | null }>('SELECT count(*) AS sales, count(DISTINCT o.user_id) AS buyers, min(o.paid_at) AS first FROM pay_seller_credits c JOIN pay_orders o ON o.id = c.order_id WHERE c.payout_id = $1', [r.id]);
        const [g] = await ctx.db.query<{ n: number | string; givers: number | string; cash: number | string }>('SELECT count(*) AS n, count(DISTINCT giver_id) AS givers, coalesce(sum(cash_minor), 0) AS cash FROM gifts_given WHERE payout_id = $1', [r.id]);
        items.push({
          id: r.id, person: who.get(r.user_id)?.username ?? null, realName: r.real_name, nameChecked: r.name_checked === true, country: r.country, partner: r.partner, usdMinor: r.usd_minor, pointsMinor: r.usd_minor - r.sales_minor,
          sendMinor: Number(r.send_minor), sendCurrency: r.send_currency, place: r.place, last4: r.last4, at: iso(r.created_at), detailsAt: r.set_at ? iso(r.set_at) : null, why: why(r), partnerRef: r.partner_ref,
          sales: Number(s!.sales), buyers: Number(s!.buyers), gifts: Number(g!.n), givers: Number(g!.givers), giftsMinor: Number(g!.cash), firstSale: s!.first ? iso(s!.first) : null, canAct: mayAct(r),
        });
      }
      const steps = await ctx.db.query<{ payout_id: string; did: string; name: string | null; note: string; at: string | Date }>('SELECT l.payout_id, l.did, u.display_name AS name, l.note, l.at FROM pay_payout_looks l JOIN users u ON u.id = l.by_id ORDER BY l.id DESC LIMIT 50');
      return { ok: true, items, steps: steps.map((s) => ({ id: s.payout_id, did: s.did, by: s.name, note: s.note, at: iso(s.at) })) };
    }

    app.get('/internal/v1/payouts', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'connections');
      return staffId ? reply.send(await look()) : reply;
    });

    app.post<{ Params: { id: string }; Body: { did?: unknown; note?: unknown } }>('/internal/v1/payouts/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'connections');
      if (!staffId) return reply;
      const did = req.body?.did;
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';
      if (did !== 'send' && did !== 'stop') return fail(reply, 'invalid', 'Choose what to do.');
      if (note.length < 5) return fail(reply, 'invalid', 'Say what you found and why. The other staff read this.', { field: 'note' });
      const r = (await list()).find((x) => x.id === req.params.id);
      if (!r) return fail(reply, 'notFound', 'This payout doesn’t need anyone any more.');
      if (r.user_id === staffId) return fail(reply, 'forbidden', 'This is your own money. Someone else must look at it.');
      if (!mayAct(r)) return fail(reply, 'conflict', 'The partner may already have sent this. Look in the partner’s own dashboard; YuhShi keeps asking by itself.');
      const now = ctx.now().toISOString();
      const keep = (tx: typeof ctx.db) => tx.query('INSERT INTO pay_payout_looks (payout_id, did, by_id, note, at) VALUES ($1, $2, $3, $4, $5)', [r.id, did, staffId, note, now]);
      if (did === 'stop') await endPayout(ctx, r, 'stopped', 'staff', keep);
      else {
        await ctx.db.transaction(async (tx) => {
          const moved = await tx.query("UPDATE pay_payouts SET status = 'sending', looked = true, next_at = $2 WHERE id = $1 AND (status = 'looking' OR (status = 'sending' AND next_at IS NULL)) RETURNING id", [r.id, now]);
          if (moved.length) await keep(tx);
        });
        await carryOn(ctx, r.id).catch((err: unknown) => app.log.warn({ cause: err instanceof Error ? err.message : 'unknown' }, 'payout not finished'));
      }
      return reply.send(await look());
    });
  };
}
