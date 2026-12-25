// Culture days (registers/culture-days.v1.json): the days a place keeps as its own, on its YuhAtlas page, in YuhRoots
// and for people who keep up with it. Everything is on the device, so it works with no connection. Days are calendar
// days ("2027-03-06") where the place is, never a moment.
import register from '../../../registers/culture-days.v1.json';

export const cultureDays = register;
export interface CultureDay { id: string; /** Its words in the packs: cultureDays.<words> and cultureDays.<words>.about. */ words: string; places: string[]; on?: string; dates?: string[]; mayMove?: boolean; say?: { lang: string; words: string }; source?: string }
export interface CultureDayAt { day: CultureDay; date: string }
const DAYS = register.days as CultureDay[];
const DAY = 86_400_000;

export const cultureDay = (id: string): CultureDay | undefined => DAYS.find((d) => d.id === id);
export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Today's date somewhere: the place's own, or this device's where the zone isn't known. */
export function dateIn(zone: string | null | undefined, now: Date): string {
  const parts = (z?: string) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...(z ? { timeZone: z } : {}) }).formatToParts(now);
  const said = (z?: string) => ['year', 'month', 'day'].map((t) => parts(z).find((p) => p.type === t)!.value).join('-');
  try {
    return said(zone ?? undefined);
  } catch {
    return said();
  }
}

/** The dates of one day between two dates, both counted. */
export function datesOf(d: CultureDay, from: string, to: string): string[] {
  const all = d.dates ?? Array.from({ length: Number(to.slice(0, 4)) - Number(from.slice(0, 4)) + 1 }, (_, i) => `${Number(from.slice(0, 4)) + i}-${d.on!}`);
  return all.filter((x) => x >= from && x <= to);
}

/** Every culture day between two dates, soonest first; of one place, or everywhere. */
export function cultureDaysBetween(from: string, to: string, place?: string): CultureDayAt[] {
  return DAYS.filter((d) => !place || d.places.includes(place)).flatMap((day) => datesOf(day, from, to).map((date) => ({ day, date }))).sort((a, b) => a.date.localeCompare(b.date) || a.day.id.localeCompare(b.day.id));
}

/** What is ahead in a place, today first: each day once, over the next year. */
export function cultureDaysAhead(place: string, today: string): CultureDayAt[] {
  const seen = new Set<string>();
  return cultureDaysBetween(today, addDays(today, register.aheadDays), place).filter((x) => !seen.has(x.day.id) && seen.add(x.day.id));
}

/**
 * The moment people who keep up with a place hear of a day: some days before, at 6 in the morning UTC, so it is in that
 * day's round-up. Those between two moments (the first not counted), for each place it is kept in.
 */
export function cultureDayNews(from: Date, to: Date): { place: string; id: string; at: string }[] {
  const before = register.tellDaysBefore;
  const first = addDays(from.toISOString().slice(0, 10), before - 1);
  return cultureDaysBetween(first, addDays(to.toISOString().slice(0, 10), before + 1))
    .map((x) => ({ x, at: `${addDays(x.date, -before)}T06:00:00.000Z` }))
    .filter(({ at }) => Date.parse(at) > from.getTime() && Date.parse(at) <= to.getTime())
    .flatMap(({ x, at }) => x.day.places.map((place) => ({ place, id: `${x.day.id}:${x.date}`, at })));
}
