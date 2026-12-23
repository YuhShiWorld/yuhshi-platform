// YuhExplore (registers/explore.v1.json): live small group experiences. When a room opens and ends, and the reminders,
// follow YuhEvents (registers/events.v1.json), so the two never differ.
import exploreRegister from '../../../registers/explore.v1.json';

export { canOpen, endsBy, remindersDue } from './events';
export const explore = exploreRegister;
export type ExploreAudience = 'keep-ups' | 'public';

const MIN = 60_000;

/** Whether a session may start at this time: at least half an hour ahead and at most 90 days. */
export function timeAllowed(startsAt: Date, now: Date): boolean {
  const t = startsAt.getTime();
  return t >= now.getTime() + exploreRegister.times.aheadMinutes * MIN && t <= now.getTime() + exploreRegister.times.aheadDays * 1440 * MIN;
}

/** Whether two sessions of one host overlap: nobody can host two at once. */
export function overlaps(a: { startsAt: Date; minutes: number }, b: { startsAt: Date; minutes: number }): boolean {
  return a.startsAt.getTime() < b.startsAt.getTime() + b.minutes * MIN && b.startsAt.getTime() < a.startsAt.getTime() + a.minutes * MIN;
}
