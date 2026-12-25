/**
 * Paying for something, from any screen (claude/build-split-m1-m5.md, "Doors between sessions"; registers/billing.v1.json).
 *
 *   const how = await buy({ kind: 'course', id: course.id });   // 'paid', 'waiting' or 'closed'
 *   const price = await priceFor('course', course.id);          // null offline, or when it can't be bought
 *
 *   const how = await buy({ items: [{ kind, id, qty? }] });     // several things, one payment (YuhCart)
 *
 * `buy` opens the one checkout (`CheckoutHost`). No screen draws its own checkout, types a price or works one out: every
 * price comes from the server, and what the button says is what is charged. The kinds are the register's.
 */
import type { CartKind, PayKind } from '@yuhshi/registers/billing';
import type { Api } from './api';

export type BuyWhat = { kind: PayKind; id: string };
/** Only what may go into YuhCart (`billing.cart.kinds`); `qty` for tickets. */
export type BuyItem = { kind: CartKind; id: string; qty?: number };
export type BuySeveral = { items: BuyItem[] };
/** `waiting`: the payment was started and is still being confirmed; it is given by itself once the partner says so. */
export type BuyResult = 'paid' | 'waiting' | 'closed';

export type Price = {
  owned: boolean;
  kind: PayKind;
  id: string;
  /** Left out, with a `note` saying why, when they have it already and there is nothing more to buy. */
  title?: string;
  /** What kind it is, in the thing's own words (a Gift Pass: which plan, for whom). */
  option?: string;
  amountMinor?: number;
  /** The money of the country on their account; every amount here is in it. */
  currency?: string;
  /** The same price in US dollars, left out when that is what they pay in. */
  usdMinor?: number;
  /** Their own money has no fresh exchange rate, so it is charged in US dollars. */
  dollarsOnly?: boolean;
  /** The least a payment partner takes. */
  smallestMinor?: number;
  period?: 'monthly' | 'yearly' | 'once';
  fullMinor?: number;
  creditMinor?: number;
  extraDays?: number;
  founders?: boolean;
  /** The plan they already have: the new period starts when the running one ends. */
  startsAt?: string | null;
  /** Payments are open in this person's country. */
  open?: boolean;
  /** Test mode: no money moves. */
  test?: boolean;
  missing?: Missing[];
  /** Too small for any payment partner on its own: paid together with something else in YuhCart. */
  small?: boolean;
  /** Ways to pay they kept, newest first; whether this one could be kept; and for what can renew, how often and for how much. */
  ways?: PayWay[];
  canKeep?: boolean;
  renews?: 'monthly' | 'yearly';
  eachMinor?: number;
  note?: string;
};
/** A kept way to pay, as its owner knows it. */
export type PayWay = { id: string; brand: string | null; last4: string | null; expires: string | null };
/** What someone still has to do before they can pay. */
export type Missing = 'age' | 'email' | 'phone';
/** Several things with today's prices; one with a `problem` can't be bought now and isn't in the total. */
export type PricedItem = {
  kind: CartKind;
  id: string;
  qty: number;
  title: string | null;
  option?: string | null;
  picture?: string | null;
  seller?: { username: string | null; displayName: string | null } | null;
  unitMinor?: number;
  amountMinor?: number;
  maxQty?: number;
  /** An event's time. */
  when?: string;
  /** The price of one and the time when they last looked, if either has changed since: shown once. */
  wasMinor?: number;
  wasWhen?: string;
  problem?: { why: 'notYet' | 'owned' | 'yours' | 'blocked' | 'renews' | 'tooMany' | 'refused' | 'gone' | 'soldOut' | 'country' | 'cancelled'; message: string };
};
export type SeveralPrice = { items: PricedItem[]; totalMinor: number; currency: string; usdMinor?: number; dollarsOnly?: boolean; smallestMinor?: number; open: boolean; test: boolean; missing: Missing[]; small?: boolean; together?: boolean; ways?: PayWay[]; canKeep?: boolean };
export type PayOrder = {
  orderId: string;
  kind: PayKind;
  id: string;
  qty?: number;
  /** Null for a payment of several things: each has its own in `items`. */
  title: string | null;
  amountMinor: number;
  currency: string;
  status: 'waiting' | 'paid' | 'failed' | 'expired' | 'needs-attention' | 'refunding' | 'refunded' | 'released';
  next: string | null;
  test: boolean;
  /** Why it was given back or never charged: `why` in the app's own words, else `note` in the server's. */
  note?: string;
  why?: 'gone' | 'soldOut' | 'country' | 'cancelled' | 'owned' | 'notGiven' | 'undone' | 'bank';
  /** The buyer's own bank is deciding about this payment. */
  bankLooks?: boolean;
  paidAt?: string | null;
  items?: PayOrder[];
  /** false: the partner didn't answer this time. */
  asked?: boolean;
};

export type Ask = { what: BuyWhat | BuySeveral; done: (r: BuyResult) => void };
/** Hosts in the order they were mounted: only the first draws the checkout, so it is never on screen twice. */
type Host = { ask: (a: Ask) => void; api: Api };
const hosts: Host[] = [];
let held: Ask | null = null;

/** Opens the checkout for one thing, or for several paid together. Resolves when it closes. */
export function buy(what: BuyWhat | BuySeveral): Promise<BuyResult> {
  return new Promise((done) => {
    const a = { what, done };
    if (hosts[0]) hosts[0].ask(a);
    else {
      // The app is still opening: kept for the host, and only the newest one.
      held?.done('closed');
      held = a;
    }
  });
}

/** What something costs this person now. Null offline, before the app is ready, or when it can't be bought. */
export async function priceFor(kind: PayKind, id: string): Promise<Price | null> {
  const api = hosts[0]?.api;
  if (!api) return null;
  const r = await api.get<Price>(pricePath({ kind, id }));
  return r.ok ? r.data : null;
}
export const pricePath = (what: BuyWhat) => `/v1/pay/price?kind=${what.kind}&id=${encodeURIComponent(what.id)}`;

/** Mounted by `CheckoutHost` only. */
export function onBuy(host: Host): () => void {
  hosts.push(host);
  if (hosts[0] === host && held) {
    const a = held;
    held = null;
    host.ask(a);
  }
  return () => {
    const at = hosts.indexOf(host);
    if (at >= 0) hosts.splice(at, 1);
  };
}
export const isFirstHost = (host: Host) => hosts[0] === host;
