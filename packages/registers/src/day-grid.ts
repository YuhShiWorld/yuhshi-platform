/**
 * The calendar everyone chooses a date from (rule "day-pick"; owner, 2026-12-29): the weeks of a month, the twelve months of
 * a year and the years, twenty at a time. The app draws it in `@yuhshi/ui` DayPick, the Console in its DayBox.
 */
const pad = (n: number) => String(n).padStart(2, '0');
/** YYYY-MM-DD; the month counts from 0. */
export const dayKey = (y: number, m: number, d: number): string => `${String(y).padStart(4, '0')}-${pad(m + 1)}-${pad(d)}`;

/** The weeks of a month, from the reader's first day of the week (0 Sunday to 6 Saturday); null before the first and after the last day. */
export function monthWeeks(year: number, month: number, first: number): Array<Array<string | null>> {
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() - first + 7) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const all: Array<string | null> = [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, i) => dayKey(year, month, i + 1))];
  while (all.length % 7) all.push(null);
  return Array.from({ length: all.length / 7 }, (_, i) => all.slice(i * 7, i * 7 + 7));
}

/** The first day of the week where someone lives; Monday where the device can't say. */
export function weekStartOf(lang: string, country: string | null): number {
  try {
    const l = new Intl.Locale(lang, country ? { region: country } : {}) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7;
  } catch {
    return 1;
  }
}

export const YEARS_SHOWN = 20;
const yearOf = (day: string) => Number(day.slice(0, 4));
/** The years shown with this one (2000 to 2019, 2020 to 2039), only those in which a day can be chosen. */
export function yearsWith(year: number, min: string, max: string): number[] {
  const from = Math.floor(year / YEARS_SHOWN) * YEARS_SHOWN;
  return Array.from({ length: YEARS_SHOWN }, (_, i) => from + i).filter((y) => y >= yearOf(min) && y <= yearOf(max));
}
/** Whether any day of this month can be chosen. */
export const monthOpen = (y: number, m: number, min: string, max: string): boolean => dayKey(y, m, 31) >= min && dayKey(y, m, 1) <= max;
/** This month, or the nearest one in which a day can be chosen. */
export function nearestMonth(y: number, m: number, min: string, max: string): [number, number] {
  const [a, b] = [min, max].map((d) => [yearOf(d), Number(d.slice(5, 7)) - 1] as [number, number]) as [[number, number], [number, number]];
  if (dayKey(y, m, 31) < min) return a;
  return dayKey(y, m, 1) > max ? b : [y, m];
}
/** So many months on. */
export function monthsOn(y: number, m: number, by: number): [number, number] {
  const d = new Date(Date.UTC(y, m + by, 1));
  return [d.getUTCFullYear(), d.getUTCMonth()];
}
/** Whether the year is said before the month in this language (Japanese, Chinese, Korean, Hungarian). */
export function yearFirst(lang: string): boolean {
  const p = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(2026, 0, 15))).map((x) => x.type);
  return p.indexOf('year') < p.indexOf('month');
}
