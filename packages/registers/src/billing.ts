import { currencyDigits } from './currency-digits';
import { creatorShares, planPrices, bandPriceUsd, type PriceBand } from '@yuhshi/contracts';
import billingRegister from '../../../registers/billing.v1.json';

/** Paying for things in YuhShi (registers/billing.v1.json). Prices come from @yuhshi/contracts, never from here. */
export const billing = billingRegister;

export type PayKind = 'plan' | 'listing' | 'course' | 'ticket' | 'hours' | 'gift' | 'app' | 'event-extras' | 'work' | 'org' | 'ads' | 'campaign' | 'survey' | 'trends' | 'dev' | 'storage' | 'gift-pass' | 'certificate';
export const isPayKind = (k: unknown): k is PayKind => (billingRegister.kinds as unknown[]).includes(k);

/** What may go into YuhCart: never anything that renews, gifts or YuhWork (`billing.cart`). */
export type CartKind = 'listing' | 'course' | 'ticket' | 'app';
export const isCartKind = (k: unknown): k is CartKind => (billingRegister.cart.kinds as unknown[]).includes(k);

/** What a person can buy for themselves. */
export type PlanTier = 'free' | 'plus' | 'pro' | 'max' | 'fam' | 'life';
/** What a person can have: a YuhPass, or a seat in a business (YuhOrg; registers/business.v1.json). */
export type HeldPlan = PlanTier | 'team' | 'business';
export type PlanPeriod = 'monthly' | 'yearly' | 'once';
export type PlanChoice = { tier: Exclude<PlanTier, 'free'>; period: PlanPeriod };

/** "plus:yearly" or "life" as a tier and period; null for anything that is not sold. */
export function planChoice(id: string): PlanChoice | null {
  if (id === 'life') return { tier: 'life', period: 'once' };
  const [tier, period, more] = id.split(':');
  if (more !== undefined || (period !== 'monthly' && period !== 'yearly')) return null;
  if (tier !== 'plus' && tier !== 'pro' && tier !== 'max' && tier !== 'fam') return null;
  return { tier, period };
}

/** A plan's price in a price band, in US cents. `founders`: YuhPass Life while the founders' places last. */
export function planPriceCents(c: PlanChoice, band: PriceBand, founders = false): number {
  const base = c.tier === 'life' ? (founders ? planPrices.pass.life.founders : planPrices.pass.life.once) : planPrices.pass[c.tier][c.period === 'yearly' ? 'yearly' : 'monthly'];
  return listPriceCents(base, band);
}

/** A locked price in a price band: Band A is the price exactly as approved, the others follow `bandPriceUsd`. */
export const listPriceCents = (baseCents: number, band: PriceBand): number => (band === 'A' ? baseCents : bandPriceUsd(baseCents, band).minor);

/** Where a plan stands: Max, Fam, Life and a seat in a business all carry Max's features. */
const LEVEL: Record<HeldPlan, number> = { free: 0, plus: 1, pro: 2, max: 3, fam: 3, life: 3, team: 3, business: 3 };
export const isHeldPlan = (p: string): p is HeldPlan => p in LEVEL;
/** Whether having `have` gives everything `want` gives. */
export function planIncludes(have: string, want: string): boolean {
  if (!(have in LEVEL) || !(want in LEVEL)) return false;
  return have === want || (LEVEL[have as HeldPlan] >= LEVEL[want as HeldPlan] && want !== 'fam' && want !== 'life');
}

/** The end of a period that starts now: the same day next month or year, or the month's last day where there is none. */
export function periodEnd(from: Date, period: 'monthly' | 'yearly'): Date {
  const months = period === 'yearly' ? 12 : 1;
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}

/**
 * What changing plan costs now: the unused part of what was paid comes off the new price, anything left over becomes
 * extra days, and an amount too small for any partner to charge is not charged.
 */
export function changeCost(price: number, running: { paidMinor: number; startedAt: Date; endsAt: Date } | null, now: Date, periodDays: number): { amount: number; unused: number; credit: number; extraDays: number } {
  if (!running || running.endsAt <= now) return { amount: price, unused: 0, credit: 0, extraDays: 0 };
  const whole = running.endsAt.getTime() - running.startedAt.getTime();
  const left = running.endsAt.getTime() - Math.max(now.getTime(), running.startedAt.getTime());
  const unused = Math.floor((running.paidMinor * left) / whole);
  const credit = Math.min(unused, price);
  const over = unused - credit;
  const amount = price - credit;
  return { amount: amount < billingRegister.plans.smallestChargeCents ? 0 : amount, unused, credit, extraDays: price > 0 ? Math.floor((over / price) * periodDays) : 0 };
}

/** A seller's part of a price, in whole cents, rounded down; never above the 90% ceiling (creatorShares). */
export function sellerPart(amount: number, share: number): number {
  if (!(share > 0 && share <= creatorShares.ceiling)) throw new RangeError(`A seller keeps more than 0 and at most ${creatorShares.ceiling * 100}%`);
  // Worked out in ten-thousandths so 0.9 of a price is never a cent short through floating point.
  return Math.floor((amount * Math.round(share * 10_000)) / 10_000);
}

/** The money someone pays in and what one US dollar buys in it (billing.rates). Without a fresh rate: US dollars. */
export type LocalMoney = { currency: string; rate: number };
export const DOLLARS: LocalMoney = { currency: 'USD', rate: 1 };
/**
 * US cents in that money's smallest unit: the one way a price is ever turned into another currency, on the server and in
 * the app alike. Where a dollar is `wholeFrom` or more of it, small change means nothing there, so the price is a whole
 * number. Free stays free; anything else is never rounded to free.
 */
export function inLocal(cents: number, m: LocalMoney): number {
  if (m.currency === 'USD' || cents <= 0) return Math.max(0, cents);
  const unit = 10 ** currencyDigits(m.currency);
  const major = (cents / 100) * m.rate;
  return m.rate >= billingRegister.rates.wholeFrom ? Math.max(1, Math.round(major)) * unit : Math.max(1, Math.round(major * unit));
}
