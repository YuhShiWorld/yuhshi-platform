import { planPrices, type PriceBand } from '@yuhshi/contracts';
import register from '../../../registers/business.v1.json';
import { listPriceCents } from './billing';

/** YuhBusiness (registers/business.v1.json): a business, its people and its YuhOrg plan. */
export const business = register;

export type OrgTier = 'team' | 'business';
export type OrgPeriod = 'monthly' | 'yearly';
export type OrgRole = 'owner' | 'admin' | 'member';
export type OrgKind = 'agency' | 'company' | 'culture' | 'education' | 'media' | 'nonprofit' | 'startup' | 'other';
export const isOrgKind = (k: unknown): k is OrgKind => (register.kinds as unknown[]).includes(k);

/** How many seats a tier can have. */
export const seatRange = (tier: OrgTier): { min: number; max: number } => (tier === 'team' ? { min: planPrices.org.team.minSeats, max: planPrices.org.team.maxSeats } : { min: 1, max: register.plans.seatsMax });
/** One seat for one period in a price band, in US cents. */
export const seatPriceCents = (tier: OrgTier, period: OrgPeriod, band: PriceBand): number => listPriceCents(planPrices.org[tier][period === 'yearly' ? 'perSeatYearly' : 'perSeatMonthly'], band);

/** What the checkout is asked for: a plan ("org_…|team|monthly") or more seats now ("org_…|seats|3"). */
export type OrgItem = { orgId: string; what: 'plan'; tier: OrgTier; period: OrgPeriod } | { orgId: string; what: 'seats'; n: number };
export function orgItem(id: string): OrgItem | null {
  const [orgId, a, b, more] = id.split('|');
  if (!orgId || !b || more !== undefined) return null;
  if (a === 'seats') return /^[1-9]\d{0,3}$/.test(b) ? { orgId, what: 'seats', n: Number(b) } : null;
  if ((a !== 'team' && a !== 'business') || (b !== 'monthly' && b !== 'yearly')) return null;
  return { orgId, what: 'plan', tier: a, period: b };
}
export const orgPlanId = (orgId: string, tier: OrgTier, period: OrgPeriod): string => `${orgId}|${tier}|${period}`;
export const orgSeatsId = (orgId: string, n: number): string => `${orgId}|seats|${n}`;
