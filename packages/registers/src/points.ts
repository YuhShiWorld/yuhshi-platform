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
