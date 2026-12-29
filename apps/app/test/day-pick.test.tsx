/** Choosing a day or a time (rule "day-pick"; owner, 2026-12-29): a calendar and the hours, never a list of days. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DayPick, monthWeeks, ThemeProvider, TimePick, type DayWords } from '@yuhshi/ui';

afterEach(cleanup);
const words: DayWords = { previous: 'Before', next: 'Next', weekStart: 1, weekday: (d) => ({ short: String(d), long: `day ${d}` }), month: (y, m) => `${m + 1}/${y}`, short: (d) => d, long: (d) => `the ${d}`, number: String };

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
    expect(screen.getByText('12/2026')).toBeTruthy();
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
  it('a time is its hour, then its minutes; only what is free is offered', () => {
    const got: string[] = [];
    const t = { time: (x: string) => x, hour: (x: string) => x.slice(0, 2), number: String };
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

describe('everywhere in the app', () => {
  it('no screen lists days or times in a menu', () => {
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith('.tsx') ? [join(d, f)] : []));
    // Your own things and ways to pay, newest first, are not days.
    const things = ['Checkout.tsx', 'SupportAbout.tsx', 'Paying.tsx'];
    for (const f of files(join(__dirname, '../src'))) if (!things.some((t) => f.endsWith(t))) expect(readFileSync(f, 'utf8').includes("fixed: 'dates'"), f).toBe(false);
  });
});
