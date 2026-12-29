// YuhPoints (MVP2 section 9 with the owner's decisions of 2026-12-16; registers/points.v1.json).
import pointsRegister from '../../../registers/points.v1.json';

export const points = pointsRegister;
export type PointsSourceId = keyof typeof pointsRegister.sources;
export type EarnRule = (typeof pointsRegister.schedule)[number] & { dayMax?: number; monthMax?: number; daysNeeded?: number; source?: string; waitsFor?: string };

export function earnRule(id: string): EarnRule {
  const r = pointsRegister.schedule.find((x) => x.id === id);
  if (!r) throw new Error(`No earning rule ${id}`);
  return r as EarnRule;
}

/** Whether points from this source can ever be cashed out: only a real payment someone else made. */
export function cashableSource(source: string): boolean {
  return (pointsRegister.sources as Record<string, { cashable: boolean }>)[source]?.cashable === true;
}

/** The ISO week a moment falls in (Monday to Sunday, UTC), as "2026-W51". */
export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const start = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - start.getTime()) / 86_400_000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** How many points this many minutes of a call earn under a rule, given what the day has already earned. */
export function minutesPoints(rule: EarnRule, minutes: number, earnedToday: number): number {
  const blocks = Math.floor(minutes / 10);
  const room = rule.dayMax === undefined ? Infinity : Math.max(0, rule.dayMax - earnedToday);
  return Math.min(blocks * rule.points, room);
}

type Plan = keyof typeof pointsRegister.gifts.receiverShare;
const planOf = (plan: string): Plan => (plan in pointsRegister.gifts.receiverShare ? (plan as Plan) : 'free');

/** "wingspark:10": which gift, and how many are bought together. Null for anything else. */
export function giftSale(id: string): { gift: string; n: number } | null {
  const m = /^([a-z]+|lns_[0-9A-Z]{26}):([1-9]\d{0,3})$/.exec(id);
  return m ? { gift: m[1]!, n: Number(m[2]) } : null;
}

/** What a gift costs in YuhPoints: its value in the giver's price band (US cents) at 1,000 YuhPoints = $1. */
export function giftPoints(bandCents: number): number {
  if (!Number.isSafeInteger(bandCents) || bandCents < 0) throw new RangeError('gift value must be whole cents');
  return bandCents * pointsRegister.gifts.pointsPerUsdCent;
}

/** The receiver's share of a gift's points by their plan, rounded down to whole points. */
export function receiverPoints(points: number, plan: string): number {
  return Math.floor(points * pointsRegister.gifts.receiverShare[planOf(plan)]);
}

/**
 * How spending a number of points takes them from a balance: spending-only first, then cashable.
 * Null when the balance is not enough.
 */
export function spendFrom(balance: { spending: number; cashable: number }, cost: number): { spending: number; cashable: number } | null {
  if (cost > balance.spending + balance.cashable) return null;
  const spending = Math.min(cost, balance.spending);
  return { spending, cashable: cost - spending };
}

/** A gift to a G-YuhGo room: half to the host, half to the person speaking (the host keeps the odd point); all to the host when nobody else speaks. */
export function roomSplit(points: number, speaking: boolean): { host: number; speaker: number } {
  if (!speaking) return { host: points, speaker: 0 };
  const speaker = Math.floor(points * pointsRegister.gifts.room.speaker);
  return { host: points - speaker, speaker };
}

/** The receiver's choice of how gifts paid with money arrive; Free and Plus keep points (cash-out is Pro and above). */
export function giftChoiceAllowed(plan: string, choice: string): boolean {
  if (!(pointsRegister.gifts.choice.values as string[]).includes(choice)) return false;
  return choice === 'points' || plan in pointsRegister.cashOut.pointsPer10Usd;
}

/**
 * What cashing out points pays, in US cents, on a plan: Pro 12,000 = $10, Max, Fam and Life 10,000 = $10.
 * Null on plans without cash-out or below the $10 minimum.
 */
export function cashOutCents(plan: string, pts: number): number | null {
  const per10 = (pointsRegister.cashOut.pointsPer10Usd as Record<string, number>)[plan];
  if (!per10 || !Number.isSafeInteger(pts) || pts <= 0) return null;
  const cents = Math.floor((pts * 1000) / per10);
  return cents >= pointsRegister.cashOut.minimumUsd * 100 ? cents : null;
}

/** The fewest points that reach the cash-out minimum on a plan (null without cash-out). */
export function cashOutMinimumPoints(plan: string): number | null {
  const per10 = (pointsRegister.cashOut.pointsPer10Usd as Record<string, number>)[plan];
  return per10 ? (per10 * pointsRegister.cashOut.minimumUsd) / 10 : null;
}
