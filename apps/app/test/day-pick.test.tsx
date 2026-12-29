/** Choosing a day or a time (rule "day-pick"; owner, 2026-12-29): a calendar and the hours, never a list of days. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { nearestMonth, yearFirst, yearsWith } from '@yuhshi/registers/day-grid';
import { DayPick, monthWeeks, ThemeProvider, TimePick, YearPick, type DayWords } from '@yuhshi/ui';

afterEach(cleanup);
const words: DayWords = { choose: 'Choose a day', previous: 'Before', next: 'Next', weekStart: 1, weekday: (d) => ({ short: String(d), long: `day ${d}` }), previousYear: 'Year before', nextYear: 'Year after', previousYears: 'Earlier', nextYears: 'Later', chooseMonth: 'Choose a month', chooseYear: 'Choose a year', yearFirst: false, month: (y, m) => ({ short: `m${m + 1}`, long: `month ${m + 1}`, whole: `${m + 1}/${y}` }), year: String, short: (d) => d, long: (d) => `the ${d}`, number: String };

describe('the calendar', () => {
  it('lays out months by hand', () => {
    // 1 January 2027 is a Friday: from Monday 4 empty places, from Sunday 5, from Saturday 6.
    expect([1, 0, 6].map((f) => monthWeeks(2027, 0, f)[0]!.indexOf('2027-01-01'))).toEqual([4, 5, 6]);
    // February 2027 starts on a Monday and fills exactly 4 weeks; 2028 has a 29th.
    expect(monthWeeks(2027, 1, 1)).toHaveLength(4);
    expect(monthWeeks(2028, 1, 1).flat().filter(Boolean).at(-1)).toBe('2028-02-29');
  });
  it('opens on the chosen month, crosses the year, refuses days outside, and closes when one is chosen', () => {
    const got: string[] = [];
    let none = 0;
    render(<ThemeProvider><DayPick today="2026-12-29" words={words} fields={[
      { label: 'First day', value: '2026-12-29', onChange: (d) => got.push(d), min: '2026-12-29', max: '2027-03-29', testID: 'a' },
      { label: 'Last day', value: null, onChange: (d) => got.push(d), min: '2026-12-29', max: '2027-03-29', none: { label: 'No last day', onPress: () => (none += 1) }, testID: 'b' },
    ]} /></ThemeProvider>);
    fireEvent.click(screen.getByTestId('a-menu'));
    expect([screen.getByTestId('a-month').textContent, screen.getByTestId('a-year').textContent]).toEqual(['month 12', '2026']);
    // Monday the 28th is over but in this week; the weeks before it are gone.
    fireEvent.click(screen.getByTestId('a-2026-12-28'));
    expect(screen.queryByTestId('a-2026-12-27')).toBeNull();
    expect(screen.getByTestId('a-previous').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByTestId('a-next'));
    fireEvent.click(screen.getByTestId('a-2027-01-05'));
    expect(got).toEqual(['2027-01-05']);
    expect(screen.queryByTestId('a')).toBeNull();
    // One calendar for both: opening the other moves it.
    fireEvent.click(screen.getByTestId('b-menu'));
    fireEvent.click(screen.getByTestId('b-none'));
    expect(none).toBe(1);
  });
  it('goes straight to any month and any year, and still a step at a time', () => {
    const got: string[] = [];
    render(<ThemeProvider><DayPick today="2026-12-29" words={words} fields={[{ label: 'Day', value: '2026-12-29', onChange: (d) => got.push(d), min: '2024-03-10', max: '2031-05-20', testID: 'a' }]} /></ThemeProvider>);
    const tap = (id: string) => fireEvent.click(screen.getByTestId(id));
    tap('a-menu');
    tap('a-month');
    expect(screen.getByTestId('a-m-12').getAttribute('aria-pressed')).toBe('true');
    tap('a-m-3');
    expect([screen.getByTestId('a-month').textContent, screen.getByTestId('a-year').textContent]).toEqual(['month 3', '2026']);
    // The years: 2020 to 2031, only those with a day to choose; the month is kept where it can be.
    tap('a-year');
    expect(screen.queryByTestId('a-y-2023')).toBeNull();
    expect(screen.queryByTestId('a-y-2032')).toBeNull();
    tap('a-y-2031');
    expect([screen.getByTestId('a-month').textContent, screen.getByTestId('a-year').textContent]).toEqual(['month 3', '2031']);
    tap('a-month');
    // After the last day nothing can be chosen, and forward stops.
    expect(screen.getByTestId('a-m-6').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('a-next').getAttribute('aria-disabled')).toBe('true');
    tap('a-previous');
    tap('a-m-6');
    tap('a-next');
    tap('a-2030-07-04');
    expect(got).toEqual(['2030-07-04']);
  });
  it('a birth date starts with the years, then the month, then the day', () => {
    const got: string[] = [];
    render(<ThemeProvider><DayPick today="2026-12-29" words={words} fields={[{ label: 'Birth date', value: null, onChange: (d) => got.push(d), min: '1906-01-01', max: '2026-12-29', yearsFrom: 1980, testID: 'b' }]} /></ThemeProvider>);
    const tap = (id: string) => fireEvent.click(screen.getByTestId(id));
    tap('b-menu');
    for (let i = 0; i < 3; i += 1) tap('b-previous');
    expect(screen.getByTestId('b-y-1939')).toBeTruthy();
    tap('b-previous');
    expect(screen.getByTestId('b-previous').getAttribute('aria-disabled')).toBe('true');
    tap('b-y-1906');
    tap('b-m-2');
    tap('b-1906-02-28');
    expect(got).toEqual(['1906-02-28']);
  });
  it('a year alone, and the sums behind them', () => {
    const got: number[] = [];
    render(<ThemeProvider><YearPick label="Year" value={null} onChange={(y) => got.push(y)} min={1950} max={2026} words={words} testID="y" /></ThemeProvider>);
    fireEvent.click(screen.getByTestId('y-menu'));
    fireEvent.click(screen.getByTestId('y-previous'));
    fireEvent.click(screen.getByTestId('y-y-2004'));
    expect(got).toEqual([2004]);
    expect(yearsWith(1955, '1950-01-01', '2026-12-31')).toHaveLength(10);
    expect(nearestMonth(2024, 0, '2024-03-10', '2031-05-20')).toEqual([2024, 2]);
    expect(nearestMonth(2031, 11, '2024-03-10', '2031-05-20')).toEqual([2031, 4]);
    expect([yearFirst('en'), yearFirst('ar'), yearFirst('ja')]).toEqual([false, false, true]);
  });
  it('a time is its hour, then its minutes; only what is free is offered', () => {
    const got: string[] = [];
    const t = { choose: 'Choose a time', time: (x: string) => x, hour: (x: string) => x.slice(0, 2), number: String };
    const { rerender } = render(<ThemeProvider><TimePick label="Time" value={null} times={['09:00', '19:00', '19:30']} onChange={(x) => got.push(x)} words={t} testID="t" /></ThemeProvider>);
    fireEvent.click(screen.getByTestId('t-menu'));
    expect(screen.queryByTestId('t-h-10')).toBeNull();
    fireEvent.click(screen.getByTestId('t-h-19'));
    rerender(<ThemeProvider><TimePick label="Time" value="19:00" times={['09:00', '19:00', '19:30']} onChange={(x) => got.push(x)} words={t} testID="t" /></ThemeProvider>);
    fireEvent.click(screen.getByTestId('t-19:30'));
    expect(got).toEqual(['19:00', '19:30']);
    expect(screen.queryByTestId('t')).toBeNull();
  });
});

describe('everywhere in YuhShi', () => {
  it('no screen lists days or times in a menu', () => {
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith('.tsx') ? [join(d, f)] : []));
    // Your own things and ways to pay, newest first, are not days.
    const things = ['Checkout.tsx', 'SupportAbout.tsx', 'Paying.tsx'];
    for (const f of files(join(__dirname, '../src'))) if (!things.some((t) => f.endsWith(t))) expect(readFileSync(f, 'utf8').includes("fixed: 'dates'"), f).toBe(false);
  });
  it('no page uses the browser’s own date box or asks for a day, month or year to be typed', () => {
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (f === 'node_modules' || f.startsWith('.next') || f === 'dist' ? [] : statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith('.tsx') ? [join(d, f)] : []));
    const all = ['../src', '../../console/app', '../../console/components', '../../site/app', '../../site/components', '../../../packages/ui/src'].flatMap((d) => files(join(__dirname, d)));
    expect(all.length).toBeGreaterThan(300);
    for (const f of all) {
      const s = readFileSync(f, 'utf8');
      expect(/type="(date|datetime-local|month|week)"|birthdate-|testID="[a-z-]*-(year|month)"[^>]*keyboardType|keyboardType[^>]*testID="[a-z-]*-(year|month)"/.exec(s)?.[0] ?? null, f).toBe(null);
    }
  });
});
