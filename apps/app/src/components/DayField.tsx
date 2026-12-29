/** The app's day and time fields (`DayPick`, `TimePick` in `@yuhshi/ui`) in the reader's words, numbers and week. */
import { useMemo } from 'react';
import { PixelRatio, useWindowDimensions } from 'react-native';
import { DayPick, TimePick, type DayPickField, type DayWords } from '@yuhshi/ui';
import { useApp } from '../context';

const noon = (day: string) => `${day}T12:00:00.000Z`;
const UTC = { timeZone: 'UTC' } as const;
const pad = (n: number) => String(n).padStart(2, '0');
/** A day on this device's own clock, YYYY-MM-DD, so many days from now. */
export function dayHere(ahead = 0, from = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + ahead);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** The first day of the week where the reader lives; Monday where the device can't say. */
export function weekStartOf(lang: string, country: string | null): number {
  try {
    const l = new Intl.Locale(lang, country ? { region: country } : {}) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7;
  } catch {
    return 1;
  }
}

/** Very large text or a very narrow screen: one under the other, and short names. */
export function useNarrow(): boolean {
  const { width } = useWindowDimensions();
  return PixelRatio.getFontScale() > 1.4 || width < 300;
}

/** One day, or a first and a last day side by side. `today` is given where days are counted in UTC. */
export function DayField({ fields, today = dayHere() }: { fields: readonly DayPickField[]; today?: string }) {
  const { w, country } = useApp();
  const narrow = useNarrow();
  const words = useMemo<DayWords>(() => ({
    previous: w.t('dayPick.previous'),
    next: w.t('dayPick.next'),
    weekStart: weekStartOf(w.lang, country),
    // 4 January 2026 is a Sunday.
    weekday: (d) => ({ short: w.date(noon(`2026-01-${pad(4 + d)}`), { weekday: 'narrow', ...UTC }), long: w.date(noon(`2026-01-${pad(4 + d)}`), { weekday: 'long', ...UTC }) }),
    month: (y, m) => w.date(noon(`${y}-${pad(m + 1)}-15`), { month: narrow ? 'short' : 'long', year: 'numeric', ...UTC }),
    short: (d) => (d === today ? w.t('events.today') : w.date(noon(d), { day: 'numeric', month: 'short', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }), ...UTC })),
    long: (d) => w.date(noon(d), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', ...UTC }),
    number: (n) => w.number(n),
  }), [w, country, today, narrow]);
  return <DayPick fields={fields} words={words} today={today} stacked={narrow} />;
}

/** Every so many minutes of a day, "HH:MM". */
export const timesEvery = (minutes: number): string[] => Array.from({ length: (24 * 60) / minutes }, (_, i) => `${pad(Math.floor((i * minutes) / 60))}:${pad((i * minutes) % 60)}`);

export function TimeField({ label, value, times, onChange, testID }: { label: string; value: string | null; times: readonly string[]; onChange: (t: string) => void; testID?: string }) {
  const { w } = useApp();
  const narrow = useNarrow();
  const at = (t: string) => new Date(2026, 0, 1, Number(t.slice(0, 2)) % 24, Number(t.slice(3)));
  return <TimePick label={label} value={value} times={times} onChange={onChange} testID={testID} wide={narrow} words={{ time: (t) => w.date(at(t), { hour: 'numeric', minute: '2-digit' }), hour: (t) => w.date(at(t), { hour: 'numeric' }), number: (n) => w.number(n) }} />;
}
