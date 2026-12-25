import register from '../../../registers/gift-circles.v1.json';
import { giving, type Gift } from './gifts';

/** Gift Circles, thank-you notes and the album of thanks (registers/gift-circles.v1.json). */
export const giftCircles = register;
export type CircleReason = 'birthday' | 'course' | 'live' | 'made' | 'step' | 'thanks';
export type CircleProgress = 'none' | 'some' | 'half' | 'most' | 'full';
export const isCircleReason = (r: unknown): r is CircleReason => (register.circle.reasons as unknown[]).includes(r);

const circleGift = (id: string) => giving.gifts.find((g) => g.id === id && g.giftValueUsd >= register.circle.fromUsd);
/** The gifts big enough to give together, the smallest first. */
export const giftsTogether = (): Gift[] => giving.gifts.filter((g) => g.giftValueUsd >= register.circle.fromUsd).sort((a, b) => a.giftValueUsd - b.giftValueUsd) as Gift[];
/** Into how many parts a gift can be shared. Empty when it can't be given together. */
export function partsFor(giftId: string): number[] {
  const g = circleGift(giftId);
  return g ? register.circle.parts.filter((n) => g.giftValueUsd / n >= register.circle.partUsdMin) : [];
}
/** One part in cents, from the whole gift's price where the giver lives. */
export const partCents = (wholeCents: number, parts: number): number => Math.max(1, Math.round(wholeCents / parts));
export const progressOf = (partsIn: number, parts: number): CircleProgress => register.progress.find((p) => partsIn / parts < p.below)!.id as CircleProgress;
/** How many parts someone can put in at once now: what still fits, and never all of it alone. */
export const putChoices = (left: number, mine: number, parts: number): number[] => register.circle.putSteps.filter((n) => n <= left && mine + n < parts);

/** "circle:gsd_…:3": three parts of a circle, for the checkout. */
export function circleSale(id: string): { circle: string; n: number } | null {
  const m = /^circle:([a-z]{3}_[0-9A-HJKMNP-TV-Z]{26}):(\d{1,2})$/.exec(id);
  return m && register.circle.putSteps.includes(Number(m[2])) ? { circle: m[1]!, n: Number(m[2]) } : null;
}
export const circleSaleId = (circle: string, n: number): string => `circle:${circle}:${n}`;
