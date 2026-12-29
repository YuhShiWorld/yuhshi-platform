/** Other calendars beside whole dates (registers/calendars.v1.json). */
import { describe, expect, it } from 'vitest';
import { calendars, calendarOfPlace, calendarShown } from '@yuhshi/registers/calendars';
import { words } from '../src/all';

const DAY = '2026-12-29T12:00:00Z';
const LONG = { dateStyle: 'long', timeZone: 'UTC' } as const;

describe('another calendar', () => {
  it('stands in brackets after the usual date, which always comes first', () => {
    const plain = words('en').date(DAY, LONG);
    expect(words('en', 'islamic-umalqura').date(DAY, LONG)).toBe(`${plain} (Rajab 20, 1448 AH)`);
    expect(words('en', 'ethiopic').date(DAY, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })).toMatch(/^Tuesday.*\(Tahsas 20, 2019/);
  });
  it('never on a short date, a time or a month alone', () => {
    const w = words('en', 'persian');
    for (const o of [undefined, { timeStyle: 'short' }, { month: 'long', year: 'numeric' }, { month: 'short', day: 'numeric' }] as const) expect(w.date(DAY, o as Intl.DateTimeFormatOptions | undefined)).not.toContain('(');
  });
  it('uses the day where the date is read, not another zone\'s', () => {
    expect(words('en', 'hebrew').date('2026-12-29T23:30:00Z', { dateStyle: 'long', timeZone: 'Asia/Jerusalem' })).toMatch(/30.*\(20 Tevet 5787\)/);
  });
  it('a calendar this device does not know shows the usual date alone', () => {
    expect(words('en', 'no-such-calendar').date(DAY, LONG)).toBe(words('en').date(DAY, LONG));
  });
  it('follows the place until the person chooses, and every calendar works in every device\'s Intl name', () => {
    expect(calendarOfPlace('ET')).toBe('ethiopic');
    expect(calendarShown(undefined, 'SA')).toBe('islamic-umalqura');
    expect(calendarShown('none', 'SA')).toBeNull();
    expect(calendarShown('place', 'GH')).toBeNull();
    expect(calendarShown('hijri', 'GH')).toBe('islamic-umalqura');
    for (const c of calendars.calendars) expect(new Intl.DateTimeFormat('en', { calendar: c.intl }).resolvedOptions().calendar).toBe(c.intl);
  });
});
