// Leaving YuhShi (registers/leave.v1.json; owner approved, 2026-12-23): the waiting time and what is kept, for how long.
import register from '../../../registers/leave.v1.json';

export const leave = register;
const DAY = 86_400_000;
/** When an account asked to be deleted now really is. */
export const deletedOn = (asked: Date): Date => new Date(asked.getTime() + leave.waitDays * DAY);
/** Payment records made before this may go: the law counts whole years from the 1 January after. */
export const moneyBefore = (now: Date): Date => new Date(Date.UTC(now.getUTCFullYear() - leave.keeps.moneyYears, 0, 1));
export function safetyBefore(now: Date): Date {
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() - leave.keeps.safetyYears);
  return d;
}
