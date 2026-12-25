/**
 * What each YuhPass adds, in the words the reader has (registers/billing.v1.json plans): one list for Plans in the app and
 * the price pages on yuhshi.com, read from the contracts and registers the features themselves use, so neither can
 * promise something YuhShi doesn't do.
 */
import { planAllowances, planNames } from '@yuhshi/contracts';
import type { PlanTier } from './billing';
import { points as POINTS } from './points';

export type PaidTier = Exclude<PlanTier, 'free'>;
/** The part of `@yuhshi/i18n` words this needs. */
export interface PlanWords {
  t(key: never, vars?: Record<string, string>): string;
  tn(key: never, count: number, vars?: Record<string, string>): string;
  number(n: number, options?: Intl.NumberFormatOptions): string;
}

/** "200 GB" in the reader's language and digits. */
export const GIGABYTES: Intl.NumberFormatOptions = { style: 'unit', unit: 'gigabyte', unitDisplay: 'short', maximumFractionDigits: 1 };

export function planPoints(w: PlanWords, tier: PaidTier, hours: number, seats: number): string[] {
  const t = (key: string, vars?: Record<string, string>) => w.t(`plans.${key}` as never, vars);
  const n = (x: number) => w.number(x);
  const a = planAllowances[tier];
  const share = (x: PaidTier) => t('f.gifts', { share: w.number(POINTS.gifts.receiverShare[x], { style: 'percent' }) });
  const all = (x: 'plus' | 'pro' | 'max') => t('includes', { plan: planNames.pass[x] });
  const pub = w.tn('plans.f.pub' as never, hours, { count: n(hours) });
  const bonus = t('f.points', { points: n(a.bonusPoints) });
  const room = t('f.storage', { size: w.number(a.storageGb, GIGABYTES) });
  switch (tier) {
    case 'plus':
      return [t('f.hopHd'), t('f.goVideo'), pub, bonus, room];
    case 'pro':
      // 80% on Pro, which can turn gifts into cash; 85% on Free and Plus, as points to spend (owner, 2026-12-08 and
      // 2026-12-17). It is said before anyone pays.
      return [all('plus'), t('f.cash'), share('pro'), pub, bonus, room];
    case 'max':
      return [all('pro'), share('max'), pub, bonus, room];
    case 'fam':
      return [t('f.seats', { n: n(seats), others: n(seats - 1) }), all('max'), t('f.pubShared', { hours: n(hours) }), t('f.pointsShared', { points: n(a.bonusPoints) }), t('f.storageShared', { size: w.number(a.storageGb, GIGABYTES) })];
    case 'life':
      return [t('f.life'), all('pro'), share('life'), pub, t('f.welcome', { points: n(POINTS.lifeWelcome) }), room];
  }
}
