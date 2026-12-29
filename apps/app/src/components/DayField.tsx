/** The app's day and time fields (`DayPick`, `TimePick` in `@yuhshi/ui`) in the reader's words, numbers and week. */
import { useMemo } from 'react';
import { PixelRatio, useWindowDimensions } from 'react-native';
import { weekStartOf, yearFirst } from '@yuhshi/registers/day-grid';
import { DayPick, TimePick, YearPick, type DayPickField, type DayWords } from '@yuhshi/ui';
import type { Words } from '@yuhshi/i18n';
import { useApp } from '../context';

export { weekStartOf };

const noon = (day: string) => `${day}T12:00:00.000Z`;
const UTC = { timeZone: 'UTC' } as const;
const pad = (n: number) => String(n).padStart(2, '0');
/** A day on this device's own clock, YYYY-MM-DD, so many days from now. */
export function dayHere(ahead = 0, from = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + ahead);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Very large text or a very narrow screen: one under the other, and short names. */
export function useNarrow(): boolean {
  const { width } = useWindowDimensions();
  return PixelRatio.getFontScale() > 1.4 || width < 300;
}

const yearWords = (w: Words, y: number) => w.date(noon(`${y}-06-15`), { year: 'numeric', ...UTC });
/** One day, or a first and a last day side by side. `today` is given where days are counted in UTC. */
export function DayField({ fields, today = dayHere() }: { fields: readonly DayPickField[]; today?: string }) {
  const { w, country } = useApp();
  const narrow = useNarrow();
  const words = useMemo<DayWords>(() => ({
    choose: w.t('dayPick.choose'),
    previous: w.t('dayPick.previous'),
    next: w.t('dayPick.next'),
    previousYear: w.t('dayPick.previousYear'),
    nextYear: w.t('dayPick.nextYear'),
    previousYears: w.t('dayPick.previousYears'),
    nextYears: w.t('dayPick.nextYears'),
    chooseMonth: w.t('dayPick.chooseMonth'),
    chooseYear: w.t('dayPick.chooseYear'),
    yearFirst: yearFirst(w.lang),
    weekStart: weekStartOf(w.lang, country),
    // 4 January 2026 is a Sunday.
    weekday: (d) => ({ short: w.date(noon(`2026-01-${pad(4 + d)}`), { weekday: 'narrow', ...UTC }), long: w.date(noon(`2026-01-${pad(4 + d)}`), { weekday: 'long', ...UTC }) }),
    month: (y, m) => {
      const said = (o: Intl.DateTimeFormatOptions) => w.date(noon(`${y}-${pad(m + 1)}-15`), { ...o, ...UTC });
      return { short: said({ month: 'short' }), long: said({ month: 'long' }), whole: said({ month: 'long', year: 'numeric' }) };
    },
    year: (y) => yearWords(w, y),
    short: (d) => (d === today ? w.t('events.today') : w.date(noon(d), { day: 'numeric', month: 'short', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }), ...UTC })),
    long: (d) => w.date(noon(d), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', ...UTC }),
    number: (n) => w.number(n),
  }), [w, country, today]);
  return <DayPick fields={fields} words={words} today={today} stacked={narrow} />;
}

/** Every so many minutes of a day, "HH:MM". */
export const timesEvery = (minutes: number): string[] => Array.from({ length: (24 * 60) / minutes }, (_, i) => `${pad(Math.floor((i * minutes) / 60))}:${pad((i * minutes) % 60)}`);

export function TimeField({ label, value, times, onChange, testID }: { label: string; value: string | null; times: readonly string[]; onChange: (t: string) => void; testID?: string }) {
  const { w } = useApp();
  const narrow = useNarrow();
  const at = (t: string) => new Date(2026, 0, 1, Number(t.slice(0, 2)) % 24, Number(t.slice(3)));
  return <TimePick label={label} value={value} times={times} onChange={onChange} testID={testID} wide={narrow} words={{ choose: w.t('dayPick.chooseTime'), time: (t) => w.date(at(t), { hour: 'numeric', minute: '2-digit' }), hour: (t) => w.date(at(t), { hour: 'numeric' }), number: (n) => w.number(n) }} />;
}

/** A year alone: the years, twenty at a time. */
export function YearField({ label, value, onChange, min, max, none, error, testID }: { label: string; value: number | null; onChange: (year: number) => void; min: number; max: number; none?: { label: string; onPress: () => void }; error?: string | undefined; testID?: string }) {
  const { w } = useApp();
  const narrow = useNarrow();
  return <YearPick label={label} value={value} onChange={onChange} min={min} max={max} wide={narrow} error={error} words={{ year: (y) => yearWords(w, y), chooseYear: w.t('dayPick.chooseYear'), previousYears: w.t('dayPick.previousYears'), nextYears: w.t('dayPick.nextYears') }} {...(none ? { none } : {})} {...(testID ? { testID } : {})} />;
}
