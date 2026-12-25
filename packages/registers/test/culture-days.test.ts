import { describe, expect, it } from 'vitest';
import { addDays, cultureDay, cultureDayNews, cultureDays, cultureDaysAhead, cultureDaysBetween, dateIn, type CultureDay } from '../src/culture-days';
import { places } from '../src/index';

const days = cultureDays.days as CultureDay[];
describe('culture days', () => {
  it('every day has known places, one kind of date and unique ids; moving ones have a date in each year', () => {
    const codes = new Set(places.map((p) => p.code));
    expect(new Set(days.map((d) => d.id)).size).toBe(days.length);
    for (const d of days) {
      expect(d.places.length, d.id).toBeGreaterThan(0);
      for (const c of d.places) expect(codes.has(c), `${d.id} ${c}`).toBe(true);
      expect(Boolean(d.on) !== Boolean(d.dates), d.id).toBe(true);
      if (d.on) expect(d.on).toMatch(/^\d\d-\d\d$/);
      else {
        const [from, to] = cultureDays.years as [number, number];
        for (let y = from; y <= to; y++) expect(d.dates!.some((x) => x.startsWith(`${y}-`)), `${d.id} ${y}`).toBe(true);
      }
    }
  });
  it('the dates reach at least a year and a half ahead: after that scripts/culture-days.py is run again', () => {
    expect(Date.UTC(cultureDays.years[1]!, 11, 31) - Date.now()).toBeGreaterThan(548 * 86_400_000);
  });
  it('national days of places whose status people disagree on, and the ones left out, stay out', () => {
    const national = days.filter((d) => /^(independence|national|republic)-/.test(d.id) && d.id !== 'republic-in');
    const out = new Set([...cultureDays.nationalDayWaits, ...Object.keys(cultureDays.leftOut)]);
    for (const p of places) if (p.sensitive) expect(cultureDays.nationalDayWaits).toContain(p.code);
    for (const d of national) for (const c of d.places) expect(out.has(c), d.id).toBe(false);
    // One each.
    const all = national.flatMap((d) => d.places);
    expect(new Set(all).size).toBe(all.length);
  });
  it('every founding country has more than its national day', () => {
    for (const c of ['NG', 'ZA', 'IN', 'PH', 'US', 'BR']) expect(cultureDaysAhead(c, '2027-01-01').length, c).toBeGreaterThan(1);
  });
  it('shows what is ahead in a place, today first and each day once', () => {
    expect(cultureDaysAhead('GH', '2027-03-06').map((x) => [x.day.id, x.date])).toEqual([['independence-gh', '2027-03-06'], ['eid-fitr', '2027-03-09'], ['eid-adha', '2027-05-16'], ['farmers', '2027-12-03']]);
    expect(cultureDaysAhead('GH', '2027-03-07').at(-1)!.date).toBe('2028-03-06');
    expect(cultureDaysBetween('2027-12-30', '2028-01-05').map((x) => x.day.id)).toContain('independence-ht');
  });
  it('a day is the place’s own date', () => {
    const now = new Date('2027-02-05T18:00:00Z');
    expect(dateIn('Asia/Ho_Chi_Minh', now)).toBe('2027-02-06');
    expect(dateIn('America/New_York', now)).toBe('2027-02-05');
    expect(dateIn('Nowhere/None', now)).toMatch(/^2027-02-0[56]$/);
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
  it('is told once, three days before, and never twice across two looks', () => {
    const at = (s: string) => new Date(s);
    const one = cultureDayNews(at('2027-03-03T05:00:00Z'), at('2027-03-03T07:00:00Z'));
    expect(one).toEqual([{ place: 'GH', id: 'independence-gh:2027-03-06', at: '2027-03-03T06:00:00.000Z' }]);
    const a = cultureDayNews(at('2027-01-01T00:00:00Z'), at('2027-07-01T06:00:00Z'));
    const b = cultureDayNews(at('2027-07-01T06:00:00Z'), at('2027-12-31T23:00:00Z'));
    const whole = cultureDayNews(at('2027-01-01T00:00:00Z'), at('2027-12-31T23:00:00Z'));
    expect(a.length + b.length).toBe(whole.length);
    // Across a new year too.
    expect(cultureDayNews(at('2026-12-29T00:00:00Z'), at('2026-12-29T12:00:00Z')).map((n) => n.id)).toContain('independence-ht:2027-01-01');
  });
  it('says what is said that day only with its language', () => {
    for (const d of days) if (d.say) expect(d.say.lang.length).toBeGreaterThan(1);
    expect(cultureDay('tet')!.say!.words).toBe('Chúc mừng năm mới');
  });
});
