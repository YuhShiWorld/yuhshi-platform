import { ecosystemPrices } from '@yuhshi/contracts';
import register from '../../../registers/yuhpartners.v1.json';

/** The rules of YuhPartners (registers/yuhpartners.v1.json). The shares themselves are in @yuhshi/contracts. */
export const yuhpartners = register;
export type Programme = 'affiliate' | 'reseller' | 'integration';
export const PROGRAMMES = Object.keys(register.programmes) as Programme[];
export type PartnerState = 'waiting' | 'in' | 'declined' | 'paused' | 'ended';
export type PartnerReason = 'rules' | 'misleading' | 'spam' | 'unclear' | 'not-now';
/** What a share can come from: a YuhPass plan, a YuhOrg plan, or what ads really used. */
export type ShareOf = 'plan' | 'org' | 'ads';

export const isProgramme = (v: unknown): v is Programme => PROGRAMMES.includes(v as Programme);
export const paysFor = (p: Programme, of: ShareOf): boolean => (register.programmes[p].pays as string[]).includes(of);
export const sharePercent = (p: Programme): number => (p === 'affiliate' ? ecosystemPrices.partners.affiliate.firstYearPercent : p === 'reseller' ? ecosystemPrices.partners.reseller.recurringPercent : 0);
export const linkDays = ecosystemPrices.partners.affiliate.linkWindowDays;

/** A partner's part of what a customer paid without tax, in whole cents, never rounded up. */
export const shareOf = (p: Programme, cents: number): number => Math.max(0, Math.floor((cents * sharePercent(p)) / 100));
/** Until when a customer's payments count, from their first one; null: as long as they stay. */
export function countsUntil(p: Programme, first: Date): Date | null {
  const years = register.programmes[p].years;
  if (years === null) return null;
  const d = new Date(first);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d;
}
/** The first moment of this month: what was ready before it is added now, all together. */
export const monthStart = (now: Date): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
