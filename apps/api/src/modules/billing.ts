import type { FastifyInstance } from 'fastify';
import { accountName, money, newId, type ErrorCode } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestPaymentsProvider, type PaymentIntent } from '@yuhshi/providers';
import { countryPack } from '@yuhshi/registers';
import { billing as B, isPayKind, sellerPart, type PayKind } from '@yuhshi/registers/billing';
import { appOrigin, requireSession, requireUser } from '../auth';
import { endPlans, NeedsAPerson } from '../billing-plans';
import { entitlements, paidHandlers, post, priceSource, type PaidOrder, type Priced } from '../entitlements';
import { contactsMissing, requireBothContacts, requireNotRestricted } from '../sign-in';
import { fail, type AppContext } from '../server';

/**
 * The one checkout (registers/billing.v1.json): what something costs this person, starting an order, and finding out
 * from the payment partner whether it was paid. YuhShi never sees a card or bank detail: paying happens on the
 * partner's own page. Nothing the app sends is ever taken as a price or as proof of payment.
 */
const HOUR = 3_600_000;
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

type OrderRow = {
  id: string; user_id: string; kind: PayKind; item_id: string; title: string; amount_minor: number; currency: string; country: string | null;
  seller_id: string | null; seller_minor: number; details: Record<string, unknown> | string; status: string; environment: string;
  partner: string | null; partner_ref: string | null; next_url: string | null; created_at: string | Date; paid_at: string | Date | null;
};
const COLUMNS = 'id, user_id, kind, item_id, title, amount_minor, currency, country, seller_id, seller_minor, details, status, environment, partner, partner_ref, next_url, created_at, paid_at';

/** Whether payments are taken here: in test mode always (no money moves), live only where the country is open to money. */
export function moneyOpen(ctx: Pick<AppContext, 'environment'>, country: string | null): boolean {
  if (ctx.environment === 'test') return true;
  if (!country) return false;
  const pack = countryPack(country);
  return pack.status === 'open' && pack.moneyAllowed === true;
}

const view = (o: OrderRow) => ({
  orderId: o.id,
  kind: o.kind,
  id: o.item_id,
  title: o.title,
  amountMinor: o.amount_minor,
  currency: o.currency,
  status: o.status,
  next: o.status === 'waiting' ? o.next_url : null,
  test: o.environment === 'test',
  at: iso(o.created_at),
  paidAt: iso(o.paid_at),
});

async function price(ctx: AppContext, kind: PayKind, id: string, buyerId: string): Promise<{ ok: true; priced: Priced; sellerMinor: number } | { ok: false; code: ErrorCode; message: string }> {
  const source = priceSource(kind);
  if (!source) return { ok: false, code: 'notOpenYet', message: 'This can’t be bought yet.' };
  const p = await source(ctx, id, buyerId);
  if ('refuse' in p) return { ok: false, code: p.code ?? 'forbidden', message: p.refuse };
  if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor < 0) throw new Error(`${kind} ${id}: the price must be whole cents`);
  if (p.sellerId === buyerId) return { ok: false, code: 'forbidden', message: 'This is yours, so there’s nothing to buy.' };
  if ((p.sellerId === undefined) !== (p.sellerShare === undefined)) throw new Error(`${kind} ${id}: a seller and their share go together`);
  return { ok: true, priced: p, sellerMinor: p.sellerShare === undefined ? 0 : sellerPart(p.amountMinor, p.sellerShare) };
}

/** Marks an order paid, writes the money, gives the thing and tells whoever sells it: all together, once. */
async function settle(ctx: AppContext, orderId: string): Promise<void> {
  const now = ctx.now();
  try {
    await ctx.db.transaction(async (tx) => {
      const o = (await tx.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE id = $1 FOR UPDATE`, [orderId]))[0]!;
      if (!['waiting', 'expired', 'failed'].includes(o.status)) return;
      // One person's payments are settled one after the other, so two plans can't cross.
      await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [o.user_id]);
      await tx.query("UPDATE pay_orders SET status = 'paid', paid_at = $2 WHERE id = $1", [o.id, now.toISOString()]);
      if (o.amount_minor > 0) {
        const at = (account: string, minor: number) => ({ account, amount: money(minor, o.currency) });
        const fee = o.amount_minor - o.seller_minor;
        await post(tx, `${o.id}:paid`, o.id, [
          at(accountName('provider', o.seller_id ? 'holding' : 'receivable'), o.amount_minor),
          ...(o.seller_id && o.seller_minor > 0 ? [at(accountName('user', 'held', o.seller_id), -o.seller_minor)] : []),
          ...(fee > 0 ? [at(accountName('yuhshi', o.seller_id ? 'fees' : `sales-${o.kind}`), -fee)] : []),
        ], now);
      }
      await tx.query('INSERT INTO pay_owned (order_id, user_id, kind, item_id, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (order_id) DO NOTHING', [o.id, o.user_id, o.kind, o.item_id, now.toISOString()]);
      const order: PaidOrder = {
        orderId: o.id, userId: o.user_id, kind: o.kind, id: o.item_id, amountMinor: o.amount_minor, currency: o.currency, sellerId: o.seller_id, sellerMinor: o.seller_minor,
        details: typeof o.details === 'string' ? (JSON.parse(o.details) as Record<string, unknown>) : o.details, paidAt: now,
      };
      for (const handler of paidHandlers(o.kind)) await handler({ ctx, tx, order });
    });
  } catch (err) {
    // Paid, but it can't be given as it stands: a person looks at it. Any other fault is tried again by the clock.
    if (!(err instanceof NeedsAPerson)) throw err;
    await ctx.db.query("UPDATE pay_orders SET status = 'needs-attention', paid_at = $2 WHERE id = $1 AND status IN ('waiting', 'expired', 'failed')", [orderId, now.toISOString()]);
  }
}

/** Asks the partner how a payment stands and acts on it. Only the partner's answer ever makes an order paid. */
export async function checkOrder(ctx: AppContext, o: Pick<OrderRow, 'id' | 'status' | 'partner_ref' | 'amount_minor' | 'currency' | 'created_at'>): Promise<void> {
  if (!o.partner_ref || !['waiting', 'expired', 'failed'].includes(o.status)) return;
  const p: PaymentIntent = await ctx.providers.payments.getIntent(o.partner_ref);
  if (p.status === 'succeeded') {
    if (p.amount.minor !== o.amount_minor || p.amount.currency !== o.currency) {
      await ctx.db.query("UPDATE pay_orders SET status = 'needs-attention', paid_at = $2 WHERE id = $1 AND status IN ('waiting', 'expired', 'failed')", [o.id, ctx.now().toISOString()]);
      return;
    }
    return settle(ctx, o.id);
  }
  if (o.status !== 'waiting') return;
  if (p.status === 'failed') await ctx.db.query("UPDATE pay_orders SET status = 'failed' WHERE id = $1 AND status = 'waiting'", [o.id]);
  else if (p.status === 'requires-action' && ctx.now().getTime() - new Date(o.created_at).getTime() > B.orders.waitsHours * HOUR)
    await ctx.db.query("UPDATE pay_orders SET status = 'expired' WHERE id = $1 AND status = 'waiting'", [o.id]);
}

/** Orders still being paid, asked about by the clock, so closing the app never loses a payment. */
export async function sweepOrders(ctx: AppContext): Promise<{ checked: number; problems: number }> {
  const rows = await ctx.db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE status = 'waiting' AND partner_ref IS NOT NULL ORDER BY created_at LIMIT 200`);
  let problems = 0;
  for (const o of rows)
    try {
      await checkOrder(ctx, o);
    } catch {
      // The partner didn't answer, or giving it failed: this one waits for the next round, the others go on.
      problems += 1;
    }
  return { checked: rows.length, problems };
}
export const sweepPlans = (ctx: AppContext) => endPlans(ctx.db, ctx.now());

export function billingModule(ctx: AppContext) {
  const doors = entitlements(ctx);
  const mine = async (db: Db, userId: string, orderId: string) => (await db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE id = $1 AND user_id = $2`, [orderId, userId]))[0] ?? null;
  const countryOf = async (userId: string) => (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;

  return async (app: FastifyInstance) => {
    // What something costs this person now, whether they have it, and what is missing before they can pay.
    app.get<{ Querystring: { kind?: string; id?: string } }>('/v1/pay/price', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const { kind, id } = req.query;
      if (!isPayKind(kind) || !id) return fail(reply, 'invalid', 'Say what you would like to buy.');
      // A plan counts as theirs only when it is the very one they have; other things when they hold a paid order.
      // Having it already doesn't stop a plan from being bought again: that adds time after the running period.
      const owned = kind === 'plan' ? (await doors.planOf(userId)) === id.split(':')[0] : kind === 'hours' || kind === 'gift' ? false : await doors.owns(userId, kind, id);
      const p = await price(ctx, kind, id, userId);
      if (!p.ok) return owned ? reply.send({ ok: true, owned: true, kind, id, note: p.message }) : fail(reply, p.code, p.message);
      const d = p.priced.details ?? {};
      return reply.send({
        ok: true,
        owned,
        kind,
        id,
        title: p.priced.title,
        amountMinor: p.priced.amountMinor,
        currency: 'USD',
        // What came off for the plan they are on, so the smaller price explains itself.
        ...(kind === 'plan' ? { period: d.period, fullMinor: d.price, creditMinor: d.credit, extraDays: d.extraDays, founders: d.founders === true, startsAt: d.startsAt ?? null } : {}),
        open: moneyOpen(ctx, await countryOf(userId)),
        test: ctx.environment === 'test',
        missing: await contactsMissing(ctx.db, userId),
      });
    });

    /**
     * Start paying. Body: kind, id, key (made on the device, the same for every try of one purchase) and seenMinor, the
     * price that was on the button: if it has changed since, nothing starts and the new price is shown instead.
     */
    app.post<{ Body: { kind?: unknown; id?: unknown; key?: unknown; seenMinor?: unknown } }>('/v1/pay/orders', async (req, reply) => {
      const session = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!session) return reply;
      const userId = session.userId;
      const now = ctx.now();
      const { kind, id, key, seenMinor } = req.body ?? {};
      if (!isPayKind(kind) || typeof id !== 'string' || !id || id.length > 200) return fail(reply, 'invalid', 'Say what you would like to buy.');
      if (typeof key !== 'string' || !/^[\w-]{8,64}$/.test(key)) return fail(reply, 'invalid', 'Something in the request is not right. Try again.', { field: 'key' });
      const before = (await ctx.db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE user_id = $1 AND client_key = $2`, [userId, key]))[0];
      if (before && (before.kind !== kind || before.item_id !== id)) return fail(reply, 'conflict', 'This payment was for something else. Try again.');
      if (before && (before.next_url || before.status !== 'waiting')) return reply.send({ ok: true, ...view(before) });

      const country = await countryOf(userId);
      if (!moneyOpen(ctx, country)) return fail(reply, 'notOpenYet', 'Payments aren’t open in your country yet. Nothing was charged.');
      if (!(await requireNotRestricted(ctx.db, now, userId, reply))) return reply;
      if (!(await requireBothContacts(ctx.db, userId, reply))) return reply;
      if ((kind === 'listing' || kind === 'course' || kind === 'ticket') && (await doors.owns(userId, kind, id))) return fail(reply, 'conflict', 'You already have this.');
      const p = await price(ctx, kind, id, userId);
      if (!p.ok) return fail(reply, p.code, p.message);
      if (seenMinor !== p.priced.amountMinor) return fail(reply, 'conflict', 'The price has changed. Look at the new price, then decide.', { field: 'price' });
      const started = Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM pay_orders WHERE user_id = $1 AND created_at > $2', [userId, new Date(now.getTime() - HOUR).toISOString()]))[0]?.n ?? 0);
      if (!before && started >= B.orders.startsPerHour) return fail(reply, 'rateLimited', 'That’s a lot of payments in one hour. Try again later.', { retryAfter: 3600 });

      // A payment that never reached the partner keeps its price: at another price it is another purchase.
      if (before && before.amount_minor !== p.priced.amountMinor) return fail(reply, 'conflict', 'The price has changed. Look at the new price, then decide.', { field: 'price' });
      // A second tap with the same key finds the first one's order instead of making another.
      const made = before
        ? before
        : (await ctx.db.query<OrderRow>(
            `INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, country, seller_id, seller_minor, details, status, environment, partner, client_key, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, 'USD', $7, $8, $9, $10::jsonb, 'waiting', $11, $12, $13, $14) ON CONFLICT (user_id, client_key) DO NOTHING RETURNING ${COLUMNS}`,
            [newId('order', now.getTime()), userId, kind, id, p.priced.title, p.priced.amountMinor, country, p.priced.sellerId ?? null, p.sellerMinor, JSON.stringify(p.priced.details ?? {}), ctx.environment, p.priced.amountMinor > 0 ? ctx.providers.payments.name : null, key, now.toISOString()],
          ))[0];
      if (!made) return fail(reply, 'conflict', 'This payment is already starting. Wait a moment.');
      if (made.amount_minor === 0) {
        await settle(ctx, made.id);
        return reply.send({ ok: true, ...view((await mine(ctx.db, userId, made.id))!) });
      }
      let intent: PaymentIntent;
      try {
        intent = await ctx.providers.payments.createIntent({ idempotencyKey: made.id, amount: money(made.amount_minor, made.currency), description: made.title, country: country ?? '', returnUrl: `${appOrigin(ctx.siteOrigin)}/profile/wallet?order=${made.id}` });
      } catch (err) {
        // Nothing was charged; the order stays, so trying again with the same key carries on with it.
        app.log.warn({ cause: String(err) }, 'payment not started');
        return fail(reply, 'unavailable', 'The payment partner isn’t answering right now. Nothing was charged. Try again in a moment.');
      }
      await ctx.db.query('UPDATE pay_orders SET partner_ref = $2, next_url = $3 WHERE id = $1', [made.id, intent.ref, intent.next?.kind === 'redirect' ? intent.next.url : null]);
      return reply.send({ ok: true, ...view((await mine(ctx.db, userId, made.id))!), prompt: intent.next?.kind === 'prompt-sent' });
    });

    // How a payment stands: asked of the partner each time while it is still being paid.
    app.get<{ Params: { orderId: string } }>('/v1/pay/orders/:orderId', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const o = await mine(ctx.db, userId, req.params.orderId);
      if (!o) return fail(reply, 'notFound', 'We couldn’t find that payment.');
      let asked = true;
      try {
        await checkOrder(ctx, o);
      } catch (err) {
        app.log.warn({ cause: String(err) }, 'payment not checked');
        asked = false;
      }
      return reply.send({ ok: true, ...view((await mine(ctx.db, userId, o.id))!), asked });
    });

    // Everything this person bought, newest first. Unpaid tries are left out.
    app.get('/v1/me/orders', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await ctx.db.query<OrderRow>(`SELECT ${COLUMNS} FROM pay_orders WHERE user_id = $1 AND status IN ('paid', 'needs-attention', 'refunded') ORDER BY paid_at DESC, id DESC LIMIT 100`, [userId]);
      return reply.send({ ok: true, items: rows.map(view) });
    });

    // Test mode only, with the built-in test partner: finishes a payment as the partner's page would. No money exists here.
    if (ctx.environment === 'test' && ctx.providers.payments instanceof TestPaymentsProvider && process.env.NODE_ENV !== 'production') {
      const partner = ctx.providers.payments;
      app.post<{ Params: { orderId: string } }>('/v1/pay/orders/:orderId/test-pay', async (req, reply) => {
        const userId = await requireUser(ctx.db, ctx.now(), req, reply);
        if (!userId) return reply;
        const o = await mine(ctx.db, userId, req.params.orderId);
        if (!o?.partner_ref) return fail(reply, 'notFound', 'We couldn’t find that payment.');
        partner.succeed(o.partner_ref);
        await checkOrder(ctx, o);
        return reply.send({ ok: true, ...view((await mine(ctx.db, userId, o.id))!) });
      });
    }
  };
}
