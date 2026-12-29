/**
 * A receipt shown to someone else (registers/billing.v1.json receipts.link; Address Framework section 6):
 * pay.yuhshi.com/r/{code}. The buyer makes the address and can end it at any time; it ends by itself after `days`. The page
 * says what was paid for, to whom, how much and when: never who bought it, and never anything else of theirs.
 */
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { billing } from '@yuhshi/registers/billing';
import { isCode, newCode, receiptLink } from '@yuhshi/registers/links';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { receiptsOf } from './billing';

const R = billing.receipts.link;
type Row = { code: string; user_id: string; receipt_id: string; until: string | Date };
const shown = (r: Pick<Row, 'code' | 'until'>) => ({ link: receiptLink(r.code), until: new Date(r.until).toISOString() });

/** The addresses that still open, by receipt. */
export async function sharedReceipts(ctx: AppContext, userId: string) {
  const rows = await ctx.db.query<Row>('SELECT code, user_id, receipt_id, until FROM pay_receipt_links WHERE user_id = $1 AND until > $2', [userId, ctx.now().toISOString()]);
  return new Map(rows.map((r) => [r.receipt_id, shown(r)]));
}
/** Every hour: addresses that have ended are forgotten. */
export async function sweepReceiptLinks(ctx: AppContext): Promise<void> {
  await ctx.db.query('DELETE FROM pay_receipt_links WHERE until <= $1', [ctx.now().toISOString()]);
}

export function receiptLinksModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    // Asked again while one still opens: the same address, so what was already sent goes on working.
    app.post<{ Params: { id: string } }>('/v1/me/receipts/:id/link', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const id = req.params.id;
      if (!(await receiptsOf(ctx, me)).some((r) => r.id === id)) return fail(reply, 'notFound', 'This receipt isn’t here.');
      const have = (await sharedReceipts(ctx, me)).get(id);
      if (have) return reply.send({ ok: true, shared: have });
      const until = new Date(ctx.now().getTime() + R.days * 86_400_000).toISOString();
      const row = (await db.query<Row>(
        'INSERT INTO pay_receipt_links (code, user_id, receipt_id, until) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, receipt_id) DO UPDATE SET code = $1, until = $4 RETURNING code, until',
        [newCode((n) => new Uint8Array(randomBytes(n)), R.codeLength), me, id, until]))[0]!;
      return reply.send({ ok: true, shared: shown(row) });
    });
    app.delete<{ Params: { id: string } }>('/v1/me/receipts/:id/link', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      await db.query('DELETE FROM pay_receipt_links WHERE user_id = $1 AND receipt_id = $2', [me, req.params.id]);
      return reply.send({ ok: true });
    });
    // Wrong, ended and taken back read the same, so an address never tells that there was one.
    app.get<{ Params: { code: string } }>('/v1/public/receipts/:code', async (req, reply) => {
      reply.header('cache-control', 'no-store');
      const code = req.params.code.toLowerCase();
      const row = isCode(code) ? (await db.query<Row>('SELECT code, user_id, receipt_id, until FROM pay_receipt_links WHERE code = $1 AND until > $2', [code, ctx.now().toISOString()]))[0] : undefined;
      const r = row && (await receiptsOf(ctx, row.user_id)).find((x) => x.id === row.receipt_id);
      if (!row || !r) return fail(reply, 'notFound', 'No receipt shows here.');
      return reply.send({
        ok: true,
        receipt: {
          at: r.at, currency: r.currency, test: r.test, amountMinor: r.amountMinor, backMinor: r.backMinor, until: new Date(row.until).toISOString(),
          items: r.items.filter((i) => i.status !== 'released').map((i) => ({ orderId: i.orderId, title: i.title, qty: i.qty, option: i.option, amountMinor: i.amountMinor, taxMinor: i.taxMinor, back: i.status === 'refunded' || i.status === 'refunding', seller: i.seller })),
        },
      });
    });
  };
}
