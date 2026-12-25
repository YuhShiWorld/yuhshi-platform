import register from '../../../registers/gift-pass.v1.json';

/** YuhAddon Gift Pass (registers/gift-pass.v1.json): a YuhPass for someone else. */
export const giftPass = register;
export type GiftTier = 'plus' | 'pro' | 'max';
export type GiftPeriod = 'monthly' | 'yearly';
export type GiftPassState = 'waiting' | 'used' | 'no' | 'back';

/** "plus:yearly:usr_…" as a plan, how long and for whom; null for anything that isn't sold. */
export function giftPassItem(id: string): { tier: GiftTier; period: GiftPeriod; to: string } | null {
  const [tier, period, to, more] = id.split(':');
  if (more !== undefined || !to || !(register.tiers as string[]).includes(tier ?? '') || !(register.periods as string[]).includes(period ?? '')) return null;
  return { tier: tier as GiftTier, period: period as GiftPeriod, to };
}
