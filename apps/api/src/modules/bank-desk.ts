import type { FastifyInstance } from 'fastify';
import { currencyDigits } from '@yuhshi/registers';
import type { Db } from '@yuhshi/db';
import { claimsStop, endByHand, keepClaim, ordersOf, type Claim, type ClaimedOrder } from '../bank-claims';
import { chargeOf } from '../refunds';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { people } from './posts';

/**
 * Payments a buyer's bank asked back (Console, Connections, Bank claims; registers/billing.v1.json claims): a person
 * reads what happened and sends the bank the facts, or lets the buyer keep the money. The facts are written by the
 * server from the order and nothing else, and are shown before they are sent. Every step is kept with who, when and why.
 */
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const day = (d: string | Date) => new Date(d).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
const DID = ['answer', 'accept', 'won', 'lost'] as const;
type Did = (typeof DID)[number] | 'open';
/** "20.00 USD": the currency's own name, never only a sign several countries share. */
const sumOf = (m: { minor: number; currency: string }) => `${(m.minor / 10 ** currencyDigits(m.currency)).toLocaleString('en-US', { minimumFractionDigits: currencyDigits(m.currency), maximumFractionDigits: currencyDigits(m.currency) })} ${m.currency}`;
/** What it was, in words a bank understands. */
const KIND: Record<string, string> = {
  plan: 'a YuhShi membership', hours: 'extra broadcasting time', org: 'a YuhShi membership for a team', listing: 'a digital item from another member', app: 'an app from another member', course: 'an online course from another member',
  ticket: 'a place at a live online event', work: 'a piece of work by another member', campaign: 'a video made by another member', gift: 'virtual gifts to send to others', ads: 'advertising on YuhShi', survey: 'a survey among YuhShi members', trends: 'a monthly report', dev: 'access to YuhShi for software developers', 'event-extras': 'a larger room for an online event', storage: 'more storage space for a month', 'gift-pass': 'a YuhShi membership for another person', certificate: 'a certificate of a finished online course or of hours learned',
};

/** The facts YuhShi tells the bank, in English: from the order only. Never messages, calls, or where someone was. */
export async function factsFor(db: Db, orders: readonly ClaimedOrder[], now: Date): Promise<{ what: string; lines: string[] }> {
  if (!orders.length) return { what: '', lines: [] };
  const u = (await db.query<{ created_at: string | Date; email_confirmed_at: unknown; phone_confirmed_at: unknown }>('SELECT created_at, email_confirmed_at, phone_confirmed_at FROM users WHERE id = $1', [orders[0]!.user_id]))[0]!;
  const before = Number((await db.query<{ n: number | string }>("SELECT count(*) AS n FROM pay_orders o WHERE user_id = $1 AND status = 'paid' AND amount_minor > 0 AND bank_asked_at IS NULL AND paid_at < $2 AND NOT EXISTS (SELECT 1 FROM pay_claims c WHERE c.payment_ref = o.partner_ref)", [orders[0]!.user_id, new Date(orders[0]!.paid_at ?? now).toISOString()]))[0]!.n);
  const both = u.email_confirmed_at && u.phone_confirmed_at;
  const lines = ['YuhShi (yuhshi.com) is an online service of CruxOmni Group. Everything sold on it is digital or happens online.', `The buyer has had this YuhShi account since ${day(u.created_at)}${both ? ', and confirmed its email address and phone number' : ''}.`];
  if (before) lines.push(before === 1 ? 'They made one earlier payment to YuhShi, which their bank has not asked back.' : `They made ${before} earlier payments to YuhShi, which their bank has not asked back.`);
  for (const o of orders) {
    const c = chargeOf(o);
    lines.push(`Order ${o.id}: ${KIND[o.kind] ?? 'something bought on YuhShi'}, "${o.title}"${o.qty > 1 ? `, ${o.qty} of them` : ''}, ${sumOf(c)}${o.paid_at ? `, paid on ${day(o.paid_at)}` : ''}. The full price was shown before paying.`);
    if (o.receipt_at) lines.push(`A receipt for it was sent to the account's email address on ${day(o.receipt_at)}.`);
    if (o.status === 'refunded') lines.push('YuhShi has given the money for this order back to the buyer already.');
    const steps = await db.query<{ step: string; by_who: string; at: string | Date }>('SELECT s.step, s.by_who, s.at FROM market_order_steps s JOIN market_orders m ON m.id = s.order_id WHERE m.payment_ref = $1 ORDER BY s.at', [o.id]);
    const given = steps.find((s) => s.step === 'delivered');
    if (given) lines.push(`It was handed over to the buyer in their account on ${day(given.at)}.`);
    else if (['plan', 'hours', 'org', 'gift', 'ads', 'trends', 'dev', 'storage', 'certificate'].includes(o.kind) && o.paid_at && o.status === 'paid') lines.push('It was in the account as soon as it was paid.');
    const got = steps.find((s) => s.step === 'received');
    if (got) lines.push(got.by_who === 'buyer' ? `The buyer confirmed on ${day(got.at)} that they had received it.` : `The buyer had days to report a problem with it and reported none by ${day(got.at)}.`);
    const wrong = steps.find((s) => s.step === 'in-dispute');
    if (wrong) lines.push(`The buyer reported a problem with it to YuhShi on ${day(wrong.at)}.`);
  }
  lines.push('A buyer can ask YuhShi for help with any order at yuhshi.com/help.');
  return { what: orders.map((o) => `${KIND[o.kind] ?? 'something bought on YuhShi'}: ${o.title}`).join('; '), lines };
}

export function bankDeskModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    async function look() {
      const now = ctx.now();
      const rows = await ctx.db.query<Claim>("SELECT * FROM pay_claims ORDER BY (ended IS NULL) DESC, (state <> 'waiting') DESC, answer_by NULLS LAST, opened_at DESC LIMIT 100");
      const open = rows.filter((r) => !r.ended);
      const who = await people(ctx.db, [...new Set(rows.flatMap((r) => (r.user_id ? [r.user_id] : [])))], now);
      const view = async (r: Claim) => {
        const orders = r.payment_ref ? await ordersOf(ctx.db, r.payment_ref) : [];
        const sellers = await people(ctx.db, [...new Set(orders.flatMap((o) => (o.seller_id ? [o.seller_id] : [])))], now);
        return {
          id: r.id, partner: r.ref.split(':')[0], partnerRef: r.ref, buyer: r.user_id ? (who.get(r.user_id)?.username ?? null) : null, amountMinor: r.amount_minor === null ? null : Number(r.amount_minor), currency: r.currency,
          state: r.state, reason: r.reason, asking: r.asking, part: r.part, answerBy: iso(r.answer_by), openedAt: iso(r.opened_at),
          things: orders.map((o) => ({ title: o.title, seller: o.seller_id ? (sellers.get(o.seller_id)?.username ?? null) : null })),
          facts: r.state === 'answer' ? (await factsFor(ctx.db, orders, now)).lines : [],
          canAccept: !r.ref.startsWith('dlocal:'),
        };
      };
      const steps = await ctx.db.query<{ claim_id: string; did: Did; name: string | null; note: string; at: string | Date }>('SELECT l.claim_id, l.did, u.display_name AS name, l.note, l.at FROM pay_claim_looks l JOIN users u ON u.id = l.by_id ORDER BY l.id DESC LIMIT 50');
      const off: Array<{ id: string; username: string | null }> = [];
      for (const [id, p] of who) if ((await claimsStop(ctx.db, id, now)) === 'often') off.push({ id, username: p.username });
      return {
        ok: true,
        items: await Promise.all(open.map(view)),
        ended: rows.filter((r) => r.ended).slice(0, 20).map((r) => ({ id: r.id, how: r.ended, buyer: r.user_id ? (who.get(r.user_id)?.username ?? null) : null, amountMinor: r.amount_minor === null ? null : Number(r.amount_minor), currency: r.currency, at: iso(r.ended_at) })),
        off,
        steps: steps.map((s) => ({ id: s.claim_id, did: s.did, by: s.name, note: s.note, at: iso(s.at) })),
      };
    }

    app.get('/internal/v1/claims', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'connections');
      return staffId ? reply.send(await look()) : reply;
    });

    // Paying is off after several payments a bank gave back: a person who looked opens it again.
    app.post<{ Params: { userId: string }; Body: { note?: unknown } }>('/internal/v1/claims/people/:userId/open', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'connections');
      if (!staffId) return reply;
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';
      if (note.length < 5) return fail(reply, 'invalid', 'Say why. The other staff read this.', { field: 'note' });
      if (req.params.userId === staffId) return fail(reply, 'forbidden', 'This is your own account. Someone else must look at it.');
      const at = ctx.now().toISOString();
      await ctx.db.transaction(async (tx) => {
        const rows = await tx.query<{ id: string }>("UPDATE pay_claims SET cleared_at = $2 WHERE user_id = $1 AND ended = 'lost' AND cleared_at IS NULL RETURNING id", [req.params.userId, at]);
        if (rows[0]) await tx.query("INSERT INTO pay_claim_looks (claim_id, did, by_id, note, at) VALUES ($1, 'open', $2, $3, $4)", [rows[0].id, staffId, note, at]);
      });
      return reply.send(await look());
    });

    app.post<{ Params: { id: string }; Body: { did?: unknown; note?: unknown; more?: unknown } }>('/internal/v1/claims/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'connections');
      if (!staffId) return reply;
      const did = DID.find((d) => d === req.body?.did);
      const words = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
      const note = words(req.body?.note, 300);
      if (!did) return fail(reply, 'invalid', 'Choose what to do.');
      if (note.length < 5) return fail(reply, 'invalid', 'Say why. The other staff read this.', { field: 'note' });
      const now = ctx.now();
      const c = (await ctx.db.query<Claim>('SELECT * FROM pay_claims WHERE id = $1', [req.params.id]))[0];
      const right = did === 'won' || did === 'lost' ? 'look' : 'answer';
      if (!c || c.ended || c.state !== right || c.answered_at) return fail(reply, 'conflict', 'This changed in the meantime. Look at it again.');
      const orders = c.payment_ref ? await ordersOf(ctx.db, c.payment_ref) : [];
      if (c.user_id === staffId || orders.some((o) => o.seller_id === staffId)) return fail(reply, 'forbidden', 'This is your own payment or sale. Someone else must look at it.');
      const keep = (db: Db) => db.query('INSERT INTO pay_claim_looks (claim_id, did, by_id, note, at) VALUES ($1, $2, $3, $4, $5)', [c.id, did, staffId, note, now.toISOString()]);
      if (did === 'won' || did === 'lost') {
        if (!(await endByHand(ctx, c.id, did, keep))) return fail(reply, 'conflict', 'This changed in the meantime. Look at it again.');
        return reply.send(await look());
      }
      if (did === 'accept' && c.ref.startsWith('dlocal:')) return fail(reply, 'conflict', 'dLocal is told by not answering: after its last day the buyer keeps the money.');
      if (did === 'answer' && !orders.length) return fail(reply, 'conflict', 'YuhShi can’t find what this payment was for, so there is nothing to tell the bank. Look in the partner’s own dashboard.');
      // One answer, even from two people at once: whoever writes this down first sends it.
      if (!(await ctx.db.query("UPDATE pay_claims SET answered_at = $2, accepted = $3 WHERE id = $1 AND state = 'answer' AND answered_at IS NULL RETURNING id", [c.id, now.toISOString(), did === 'accept'])).length) return fail(reply, 'conflict', 'This changed in the meantime. Look at it again.');
      const claims = ctx.providers.payments.claims;
      let problem: unknown = null;
      try {
        if (did === 'accept') await claims.accept(c.ref);
        else {
          const f = await factsFor(ctx.db, orders, now);
          const more = words(req.body?.more, 1000);
          await claims.answer({ ref: c.ref, key: `${c.id}-${new Date(c.opened_at).getTime()}`, what: f.what, lines: more ? [...f.lines, more] : f.lines });
        }
      } catch (err) {
        problem = err;
      }
      // Whatever happened, only what the partner says now counts: a lost answer may have arrived.
      const stands = await claims.get(c.ref).catch(() => null);
      if (problem && (!stands || stands.state === 'answer')) {
        app.log.warn({ cause: String(problem) }, 'bank claim not answered');
        await ctx.db.query('UPDATE pay_claims SET answered_at = NULL, accepted = false WHERE id = $1', [c.id]);
        return fail(reply, 'unavailable', 'The partner didn’t take this. Nothing was changed. Try again, or do it in the partner’s own dashboard.');
      }
      await keep(ctx.db);
      if (stands) await keepClaim(ctx, stands).catch((err: unknown) => app.log.warn({ cause: String(err) }, 'bank claim not finished'));
      return reply.send(await look());
    });
  };
}
