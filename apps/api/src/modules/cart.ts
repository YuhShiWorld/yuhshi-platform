import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { billing as B, isCartKind, type CartKind } from '@yuhshi/registers/billing';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { inLocal, localMoney } from '../rates';
import { featureOn } from '../switches';
import { isOver, waysOf } from '../renewals';
import { cartItems, inDollars, missingFor, moneyOpen, quote, type NotFor } from './billing';
import { people } from './posts';

/**
 * YuhCart (owner, 2026-12-23; registers/billing.v1.json cart): what someone is about to buy, the same on every device of
 * theirs. The server keeps only what and how many; each look works every price out again and says what can't be bought
 * and why. Nobody else ever sees it: not sellers, not ads, insights or recommendations. No notices about it.
 */
const DAY = 86_400_000;
type Row = { kind: CartKind; item_id: string; qty: number; state: 'in' | 'later'; title: string | null; seen_minor: number | null; seen_when: string | Date | null; added_at: string | Date; changed_at: string | Date };
type Change = { kind: CartKind; id: string; qty: number; state: 'in' | 'later' | 'gone'; at: number };

/** Changes made on a device, some of them offline; null when one can't be right. */
function changesOf(raw: unknown, now: number): Change[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 200) return null;
  const out: Change[] = [];
  for (const x of raw as Array<Record<string, unknown> | null>) {
    const at = typeof x?.at === 'string' ? Date.parse(x.at) : NaN;
    const qty = x?.qty ?? 1;
    if (!x || !isCartKind(x.kind) || typeof x.id !== 'string' || !x.id || x.id.length > 200 || (x.state !== 'in' && x.state !== 'later' && x.state !== 'gone')) return null;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 100 || !Number.isFinite(at)) return null;
    // A phone whose clock is ahead must not win over every later change.
    out.push({ kind: x.kind, id: x.id, qty, state: x.state, at: Math.min(at, now) });
  }
  return out;
}

export function cartModule(ctx: AppContext) {
  /** Each thing with today's price for this person, or why they can't buy it, and one total of what they can. */
  async function priced(userId: string, rows: ReadonlyArray<Pick<Row, 'kind' | 'item_id' | 'qty' | 'state' | 'title'> & Partial<Pick<Row, 'seen_minor' | 'seen_when'>> & { at: string | null }>) {
    const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
    const m = await localMoney(ctx.db, ctx.now(), country);
    // What they last saw is kept in US cents, so only a changed price is ever shown as a change, never a changed rate.
    const usdOf = new Map<string, { unit: number; amount: number }>();
    const items = [];
    for (const r of rows) {
      const q = await quote(ctx, r.kind, r.item_id, userId, { qty: r.qty, cart: true });
      const base = { kind: r.kind, id: r.item_id, qty: r.qty, state: r.state, at: r.at };
      if (!q.ok) {
        items.push({ ...base, title: r.title, problem: { why: q.why as NotFor, message: q.message } });
        continue;
      }
      const p = q.priced;
      usdOf.set(`${r.kind}|${r.item_id}`, { unit: q.unitMinor, amount: q.amountMinor });
      const unitMinor = inLocal(q.unitMinor, m);
      const seller = p.sellerId ? (await people(ctx.db, [p.sellerId], ctx.now())).get(p.sellerId) : null;
      items.push({ ...base, title: p.title, option: p.option ?? null, picture: p.picture ?? null, seller: seller ? { username: seller.username, displayName: seller.displayName } : null, unitMinor, amountMinor: unitMinor * r.qty, maxQty: q.maxQty,
        ...(p.when ? { when: p.when.toISOString() } : {}),
        // What changed since they last saw it, so old and new can stand side by side.
        ...(r.seen_minor != null && r.seen_minor !== q.unitMinor ? { wasMinor: inLocal(r.seen_minor, m) } : {}),
        ...(r.seen_when && p.when && new Date(r.seen_when).getTime() !== p.when.getTime() ? { wasWhen: new Date(r.seen_when).toISOString() } : {}) });
    }
    const paying = items.filter((i) => i.state === 'in' && 'amountMinor' in i) as Array<{ kind: CartKind; id: string; amountMinor: number }>;
    const usdMinor = paying.reduce((n, i) => n + usdOf.get(`${i.kind}|${i.id}`)!.amount, 0);
    const totalMinor = paying.reduce((n, i) => n + i.amountMinor, 0);
    const answer = { ok: true, items, totalMinor, ...inDollars(m, usdMinor, country), small: usdMinor > 0 && usdMinor < B.orders.smallestChargeCents, smallestMinor: inLocal(B.orders.smallestChargeCents, m), together: await featureOn(ctx.db, 'yuhcart', country), currency: m.currency, ways: (await waysOf(ctx.db, userId)).filter((w) => !isOver(w.expires, ctx.now())).map((w) => ({ id: w.id, brand: w.brand, last4: w.last4, expires: w.expires })), canKeep: totalMinor > 0 && !!country && (await ctx.providers.payments.canSave(country)), open: moneyOpen(ctx, country), test: ctx.environment === 'test', missing: await missingFor(ctx.db, userId, paying.map((i) => i.kind)) };
    return { answer, usdOf };
  }
  /** `opened`: the person is looking at it now, so what changed has been shown and isn't shown again. */
  async function look(userId: string, opened = false) {
    const rows = await ctx.db.query<Row>("SELECT kind, item_id, qty, state, title, seen_minor, seen_when, added_at, changed_at FROM pay_cart_items WHERE user_id = $1 AND state <> 'gone' ORDER BY added_at, kind, item_id", [userId]);
    const { answer: seen, usdOf } = await priced(userId, rows.map((r) => ({ ...r, at: new Date(r.changed_at).toISOString() })));
    // Its name is kept, so a thing that is gone one day can still be named; and the price they saw.
    for (const [n, i] of seen.items.entries()) {
      const r = rows[n]!;
      const p = i as { when?: string };
      const unit = usdOf.get(`${i.kind}|${i.id}`)?.unit;
      const minor = unit !== undefined && (opened || r.seen_minor === null) ? unit : r.seen_minor;
      const when = p.when && (opened || r.seen_when === null) ? p.when : r.seen_when ? new Date(r.seen_when).toISOString() : null;
      if (i.title !== r.title || minor !== r.seen_minor || when !== (r.seen_when ? new Date(r.seen_when).toISOString() : null))
        await ctx.db.query('UPDATE pay_cart_items SET title = $4, seen_minor = $5, seen_when = $6 WHERE user_id = $1 AND kind = $2 AND item_id = $3', [userId, i.kind, i.id, i.title, minor, when]);
    }
    return seen;
  }

  return async (app: FastifyInstance) => {
    app.get<{ Querystring: { opened?: string } }>('/v1/me/cart', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      return userId ? reply.send(await look(userId, req.query.opened === '1')) : reply;
    });

    // What several things cost together, for the checkout: the same as `GET /v1/pay/price`, for `items`.
    app.post<{ Body: { items?: unknown } }>('/v1/pay/price', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const items = cartItems(req.body?.items);
      if (!items) return fail(reply, 'invalid', 'Say what you would like to buy.');
      return reply.send((await priced(userId, items.map((i) => ({ kind: i.kind, item_id: i.id, qty: i.qty, state: 'in' as const, title: null, at: null })))).answer);
    });

    // Changes from one device: the newest change to each thing wins, whichever phone sent it. Sending them again is safe.
    app.post<{ Body: { changes?: unknown } }>('/v1/me/cart/changes', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const changes = changesOf(req.body?.changes, now.getTime());
      if (!changes) return fail(reply, 'invalid', 'Something in the request is not right. Try again.', { field: 'changes' });
      const refused: Array<{ kind: CartKind; id: string }> = [];
      await ctx.db.transaction(async (tx) => {
        // One change at a time per person, so two phones can't both add the last one that fits.
        await tx.query('INSERT INTO pay_carts (user_id, changed_at) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET changed_at = excluded.changed_at', [userId, now.toISOString()]);
        for (const c of changes.sort((a, b) => a.at - b.at)) {
          const was = (await tx.query<{ state: string; changed_at: string | Date }>('SELECT state, changed_at FROM pay_cart_items WHERE user_id = $1 AND kind = $2 AND item_id = $3', [userId, c.kind, c.id]))[0];
          if (was && new Date(was.changed_at).getTime() > c.at) continue;
          if (c.state !== 'gone' && was?.state !== c.state) {
            const n = Number((await tx.query<{ n: string | number }>('SELECT count(*) AS n FROM pay_cart_items WHERE user_id = $1 AND state = $2', [userId, c.state]))[0]!.n);
            if (n >= (c.state === 'in' ? B.cart.max : B.cart.laterMax)) {
              refused.push({ kind: c.kind, id: c.id });
              continue;
            }
          }
          const at = new Date(c.at).toISOString();
          await tx.query(
            `INSERT INTO pay_cart_items (user_id, kind, item_id, qty, state, added_at, changed_at) VALUES ($1, $2, $3, $4, $5, $6, $6)
             ON CONFLICT (user_id, kind, item_id) DO UPDATE SET qty = excluded.qty, state = excluded.state, changed_at = excluded.changed_at,
               added_at = CASE WHEN pay_cart_items.state = 'gone' THEN excluded.added_at ELSE pay_cart_items.added_at END,
               seen_minor = CASE WHEN pay_cart_items.state = 'gone' THEN NULL ELSE pay_cart_items.seen_minor END,
               seen_when = CASE WHEN pay_cart_items.state = 'gone' THEN NULL ELSE pay_cart_items.seen_when END`,
            [userId, c.kind, c.id, c.qty, c.state, at],
          );
        }
      });
      return reply.send({ ...(await look(userId)), refused });
    });
  };
}

/** For Download your data: what is in someone's YuhCart, and nothing they didn't put there. */
export async function cartData(db: Db, userId: string): Promise<Array<{ kind: string; id: string; title: string | null; howMany: number; savedForLater: boolean; addedAt: string }>> {
  const rows = await db.query<Row>("SELECT kind, item_id, qty, state, title, added_at FROM pay_cart_items WHERE user_id = $1 AND state <> 'gone' ORDER BY added_at", [userId]);
  return rows.map((r) => ({ kind: r.kind, id: r.item_id, title: r.title, howMany: r.qty, savedForLater: r.state === 'later', addedAt: new Date(r.added_at).toISOString() }));
}
/** For Delete account: nothing of it stays. */
export async function clearCart(db: Db, userId: string): Promise<void> {
  await db.query('DELETE FROM pay_carts WHERE user_id = $1', [userId]);
}

/** Clears carts nobody changed for `keepDays`, without a word, and forgets removed things just as long after. */
export async function sweepCarts(ctx: AppContext): Promise<{ cleared: number }> {
  const before = new Date(ctx.now().getTime() - B.cart.keepDays * DAY).toISOString();
  const gone = await ctx.db.query('DELETE FROM pay_carts WHERE changed_at < $1 RETURNING user_id', [before]);
  await ctx.db.query("DELETE FROM pay_cart_items WHERE state = 'gone' AND changed_at < $1", [before]);
  return { cleared: gone.length };
}
