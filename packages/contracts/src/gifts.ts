/**
 * Giving contract (Master Blueprint L25). Gift values, splits and limits are read from
 * registers/gifts.v1.json by the server; amounts are always integer minor units and are
 * worked out on the server only. Devices show what the server sends.
 */
import { money, type Money } from './money';

/**
 * Where a gift may be given. Never in exchanges, YuhChat, messages or games, and never in two-person YuhGo or YuhHop
 * (owner, 2026-12-08 and 2026-12-16). 'group-call' is G-YuhGo: one person in the call, or the room.
 */
export const giftPlaces = ['post', 'live', 'event', 'lesson', 'experience', 'culture-contribution', 'group-call'] as const;
export type GiftPlace = (typeof giftPlaces)[number];
export const giftNeverIn = ['exchange', 'chat', 'message', 'game', 'yuhgo', 'yuhhop'] as const;

export function isGiftPlace(place: string): place is GiftPlace {
  return (giftPlaces as readonly string[]).includes(place);
}

/**
 * Splits a gift value: the recipient's 85% rounded to the nearest minor unit, YuhShi's 15%
 * is the rest, so the two always add up to the gift value exactly. The store fee is added on
 * top of in-app prices and never comes out of either share (G2).
 */
export function splitGiftValue(value: Money, recipientShare = 0.85): { recipient: Money; yuhshi: Money } {
  if (value.minor < 0) throw new RangeError('gift value cannot be negative');
  const recipient = Math.round(value.minor * recipientShare);
  return { recipient: money(recipient, value.currency), yuhshi: money(value.minor - recipient, value.currency) };
}

/** In-app price: the gift value grossed up by the store fee, so the recipient's share is unchanged. */
export function inAppGiftPrice(value: Money, storeFee: number): Money {
  if (storeFee < 0 || storeFee >= 1) throw new RangeError('store fee must be between 0 and 1');
  return money(Math.ceil(value.minor / (1 - storeFee)), value.currency);
}

/** Payloads. No public totals: these are read only by the people involved and by staff with a reason. */
export interface GiftPurchased {
  purchaseId: string;
  giftId: string;
  quantity: number;
  method: string;
  paid: Money;
  giftValue: Money;
  tax: Money;
  storeFee?: Money;
}
export interface GiftGiven {
  givenId: string;
  purchaseId: string;
  giftId: string;
  from: string;
  to: string;
  place: GiftPlace;
  placeId: string;
}
export interface GiftReturned { givenId: string; reason: 'declined' | 'blocked' | 'reported' | 'receiving-off' }
export interface GiftHeld { givenId: string; until: string; reason: 'safety-hold' | 'review' }
export interface GiftReady { givenId: string; recipientShare: Money }
export interface GiftConverted { conversionId: string; givenIds: string[]; recipientShare: Money; fee: Money }
export interface GiftReversed { purchaseId?: string; givenId?: string; reason: 'refund' | 'dispute' | 'fraud' }
export interface PayoutRequested { payoutId: string; amount: Money; fee: Money; freeThisMonth: boolean }
export interface PayoutPaid { payoutId: string; partner: string }
export interface PayoutFailed { payoutId: string; partner: string; fix: 'details' | 'identity' | 'partner' | 'country' }
