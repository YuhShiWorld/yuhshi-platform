// YuhLetter (registers/letter.v1.json; build session M1): who gets which posts and when. The server and its tests read
// the same rules here.
import letterRegister from '../../../registers/letter.v1.json';

export const letter = letterRegister;
export type LetterDay = (typeof letterRegister.choices.days)[number];

/** The weekday and hour where the person is; null for a time zone nobody knows. */
export function localMoment(now: Date, timeZone: string): { day: string; hour: number } | null {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const of = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    return { day: of('weekday').toLowerCase(), hour: Number(of('hour')) };
  } catch {
    return null;
  }
}
export const knownTimeZone = (tz: unknown): tz is string => typeof tz === 'string' && tz.length <= 60 && localMoment(new Date(0), tz) !== null;

/** Whether an issue goes to this person now: their day, from their hour, and never in quiet hours. */
export function isDue(s: { day: string; hour: number; timeZone: string }, now: Date): boolean {
  const at = localMoment(now, s.timeZone);
  const c = letter.choices;
  return !!at && at.day === s.day && at.hour >= s.hour && at.hour >= c.quietUntil && at.hour < c.quietFrom;
}

/** The posts of an issue that are for this person: their topics, and Safety always. */
export function postsFor<T extends { topics: readonly string[] }>(topics: readonly string[], posts: readonly T[]): T[] {
  const want = new Set([...topics, ...letter.choices.importantTopics]);
  return posts.filter((p) => p.topics.some((t) => want.has(t)));
}

/** An address that could be real, folded so one person is not added twice. */
export function cleanEmail(v: unknown): string | null {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return e.length <= 254 && /^[^\s@<>"(),:;]+@[^\s@<>"(),:;]+\.[^\s@.<>"(),:;]{2,}$/.test(e) ? e : null;
}
