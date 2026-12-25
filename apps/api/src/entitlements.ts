/**
 * The money doors on the server (claude/build-split-m1-m5.md, "Doors between sessions"; registers/billing.v1.json).
 * Any module that sells something, or asks what a person has, goes through here and nowhere else:
 *
 *   const money = entitlements(ctx);
 *   await money.owns(userId, 'course', courseId)       has this person got it?
 *   await money.planOf(userId)                         their plan: free, plus, pro, max, fam or life, or team or business (a seat in a business)
 *   await money.creditSeller({ userId, kind, id, amount, currency })   the buyer received it: the seller's money is ready
 *
 *   onPrice('listing', async (ctx, id, buyerId) => …)  what a listing costs and who sells it (called by the checkout)
 *   onPaid('listing', async ({ tx, order }) => …)      what happens once it is paid, in the payment's own transaction
 *
 * `onPrice` and `onPaid` are called once, when a module's file loads. Prices are worked out on the server only.
 */
import { accountName, isBalanced, money, newId, type ErrorCode, type LedgerLine } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { isHeldPlan, planIncludes, type HeldPlan, type PayKind } from '@yuhshi/registers/billing';
import type { AppContext } from './server';

/** What the checkout needs to know to sell one thing. All amounts are whole US cents. */
export type Priced = {
  /** The thing's own name, as people know it ("YuhPass Plus", a listing's title). */
  title: string;
  /** The price of one. */
  amountMinor: number;
  /** Who sells it, and the part they keep (creatorShares); leave both out for what YuhShi itself sells. */
  sellerId?: string;
  sellerShare?: number;
  /** What they receive for one, where it isn't that part of the whole price (YuhCampaign: the business's fee comes on top). */
  sellerGets?: number;
  /** What kind it is, in the thing's own words: the licence, the ticket. Shown under the name. */
  option?: string;
  /** Where YuhShi's server shows its picture, a path of this API ("/v1/market/items/…"). */
  picture?: string;
  /** When it happens (an event), so a changed time is shown to whoever has it in YuhCart. */
  when?: Date;
  /** The tax inside the price of one, for the receipt. 0 until a tax partner works it out. */
  taxMinor?: number;
  /** How many one person may buy at once (tickets, up to the event's limit). 1 when left out. */
  maxQty?: number;
  /** It renews (a monthly pack, a subscription): bought on its own, never through YuhCart. */
  renews?: boolean;
  /** For what renews: how long one payment lasts. A month when left out. */
  period?: 'monthly' | 'yearly';
  /** Kept with the order and handed to `onPaid`. */
  details?: Record<string, unknown>;
};
/** Why something can't be bought by this person now, in plain words. */
export type NotSold = {
  refuse: string;
  code?: ErrorCode;
  /**
   * Lets the app say it in the person's language. `gone` is also for what moderation took down: never say why.
   */
  why?: 'gone' | 'soldOut' | 'country' | 'cancelled';
};
export type PriceSource = (ctx: AppContext, id: string, buyerId: string) => Promise<Priced | NotSold>;

export type PaidOrder = {
  /** The order's own id: pass it to `creditSeller` when the buyer has received what they bought. */
  orderId: string;
  userId: string;
  kind: PayKind;
  id: string;
  /** How many: 1 for everything but tickets. */
  qty: number;
  /** For all of them together. */
  amountMinor: number;
  currency: string;
  sellerId: string | null;
  /** The seller's part of this order. */
  sellerMinor: number;
  details: Record<string, unknown>;
  paidAt: Date;
  /** For what renews: paid until then, the time that was still left included. The same at every renewal. */
  until?: Date;
};
/** `tx` is the payment's transaction: everything written with it is kept together with the payment, or not at all. */
export type PaidHandler = (e: { ctx: AppContext; tx: Db; order: PaidOrder }) => Promise<void>;

/**
 * Thrown from an `onPaid` handler when the paid thing can't be given any more (sold out in the last second). Nothing of
 * that order is kept, its buyer gets the money for it back by itself and is told why (`message`, in plain words), and
 * anything else paid for in the same payment goes through.
 */
export class CantGive extends Error {
  /** `why`, where one fits, lets the app say it in the person's own language. */
  constructor(
    message: string,
    readonly why: 'gone' | 'soldOut' | 'country' | 'cancelled' | 'owned' | 'notGiven' | 'undone' | null = null,
  ) {
    super(message);
  }
}

const prices = new Map<PayKind, PriceSource>();
const paid = new Map<PayKind, PaidHandler[]>();

/** Says what a kind of thing costs. One source a kind. */
export function onPrice(kind: PayKind, source: PriceSource): void {
  if (prices.has(kind)) throw new Error(`"${kind}" already has a price source`);
  prices.set(kind, source);
}
/** Says what happens after a kind of thing is paid. Handlers run in the order they were added, each payment once. */
export function onPaid(kind: PayKind, handler: PaidHandler): void {
  paid.set(kind, [...(paid.get(kind) ?? []), handler]);
}
export const priceSource = (kind: PayKind): PriceSource | undefined => prices.get(kind);
export const paidHandlers = (kind: PayKind): readonly PaidHandler[] => paid.get(kind) ?? [];

/** Writes one balanced posting; a repeat of the same posting changes nothing. `orderId`: null for what isn't about one order (a payout). */
export async function post(db: Db, posting: string, orderId: string | null, lines: readonly LedgerLine[], at: Date): Promise<void> {
  if (!isBalanced(lines)) throw new Error(`The posting ${posting} does not balance`);
  for (const l of lines)
    await db.query('INSERT INTO pay_ledger (id, posting, account, amount_minor, currency, order_id, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (posting, account) DO NOTHING', [
      newId('ledgerEntry'),
      posting,
      l.account,
      l.amount.minor,
      l.amount.currency,
      orderId,
      at.toISOString(),
    ]);
}

export interface Entitlements {
  owns(userId: string, kind: PayKind, id: string): Promise<boolean>;
  planOf(userId: string): Promise<HeldPlan>;
  creditSeller(input: { userId: string; kind: PayKind; id: string; amount: number; currency: string }): Promise<{ credited: boolean }>;
}

/** The doors for one server. Inside a transaction, pass it as `db`. */
export function entitlements(ctx: Pick<AppContext, 'db' | 'now'>, db: Db = ctx.db): Entitlements {
  const planOf = async (userId: string): Promise<HeldPlan> => {
    const plan = (await db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [userId]))[0]?.plan ?? 'free';
    return isHeldPlan(plan) ? plan : 'free';
  };
  return {
    planOf,
    /**
     * A plan: whether theirs is that tier or includes it (id "plus", or "plus:yearly"). Anything else: whether they
     * have a paid, unrefunded order for it.
     */
    async owns(userId, kind, id) {
      if (kind === 'plan') return planIncludes(await planOf(userId), id.split(':')[0]!);
      return (await db.query('SELECT 1 FROM pay_owned WHERE user_id = $1 AND kind = $2 AND item_id = $3 AND removed_at IS NULL AND (until IS NULL OR until > $4) LIMIT 1', [userId, kind, id, ctx.now().toISOString()])).length > 0;
    },
    /**
     * The buyer has received what they bought (they tapped Received, or the review window ended without a problem:
     * registers/orders.v1.json receivedWhen), so the seller's part becomes ready to pay out. `id` is the ORDER's id
     * from `onPaid`, because one listing sells many times; `amount` is at most the seller's part, less only where a
     * part was refunded. Calling it again changes nothing.
     */
    async creditSeller({ userId, kind, id, amount, currency }) {
      const o = (await db.query<{ kind: string; seller_id: string | null; seller_minor: number; currency: string; status: string; asked: boolean }>('SELECT kind, seller_id, seller_minor, currency, status, bank_asked_at IS NOT NULL AS asked FROM pay_orders WHERE id = $1', [id]))[0];
      if (!o || o.kind !== kind) throw new Error('creditSeller: there is no such order');
      if (o.seller_id !== userId) throw new Error('creditSeller: this person did not sell this order');
      if (o.status !== 'paid') throw new Error('creditSeller: this order is not paid');
      if (o.currency !== currency) throw new Error('creditSeller: the currency is not the order’s');
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > o.seller_minor) throw new Error('creditSeller: the amount is more than the seller’s part of this order');
      const now = ctx.now();
      const write = async (tx: Db) => {
        const done = await tx.query('INSERT INTO pay_seller_credits (order_id, user_id, amount_minor, currency, at, status) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (order_id, user_id, part) DO NOTHING RETURNING order_id', [id, userId, amount, currency, now.toISOString(), o.asked ? 'asked-back' : 'ready']);
        if (!done.length) return { credited: false };
        await post(tx, `${id}:received`, id, [
          { account: accountName('user', 'held', userId), amount: money(amount, currency) },
          { account: accountName('user', 'ready', userId), amount: money(-amount, currency) },
        ], now);
        return { credited: true };
      };
      return db === ctx.db ? db.transaction(write) : write(db);
    },
  };
}
