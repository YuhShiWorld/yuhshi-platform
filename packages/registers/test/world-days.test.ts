import { describe, expect, it } from 'vitest';
import countries from '../../../registers/countries.v1.json';
import universal from '../../../registers/universal.v1.json';
import { cityName, isTodaySomewhere, openingsNow, worldDays } from '../src/world-days';

describe('rule "world-days"', () => {
  it('is in the shared rules', () => expect(universal.rules.map((r) => r.id)).toContain('world-days'));
  it('has the day of every open country, and of no other', () => {
    const open = Object.entries(countries.countries as Record<string, { status?: string }>).filter(([, c]) => c.status === 'open').map(([k]) => k);
    expect(Object.keys(worldDays.opening.opened).sort()).toEqual(open.sort());
  });
  it('celebrates an opening for a week from its day', () => {
    const o = { GH: '2027-03-06', BR: '2027-03-10', JP: '2027-04-01' };
    expect(openingsNow(o, '2027-03-05')).toEqual([]);
    expect(openingsNow(o, '2027-03-12').map((x) => x.country)).toEqual(['BR', 'GH']);
    expect(openingsNow(o, '2027-03-13').map((x) => x.country)).toEqual(['BR']);
  });
  it('knows when a date is today somewhere, and what a city is called', () => {
    expect(isTodaySomewhere('2027-03-06', new Date('2027-03-05T09:59:00Z'))).toBe(false);
    expect(isTodaySomewhere('2027-03-06', new Date('2027-03-05T10:00:00Z'))).toBe(true);
    expect(isTodaySomewhere('2027-03-06', new Date('2027-03-07T12:00:00Z'))).toBe(false);
    expect(['Douala', 'São Paulo', "N'Djamena", '大阪', 'St. John’s'].map(cityName)).toEqual(['Douala', 'São Paulo', "N'Djamena", '大阪', 'St. John’s']);
    expect(['x', 'www.city.com/1', 'Call 0244', '', 5].map(cityName)).toEqual([null, null, null, null, null]);
  });
});
