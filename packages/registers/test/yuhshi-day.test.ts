/** YuhShi Day's one rule (registers/yuhshi-day.v1.json, L37). */
import { describe, expect, it } from 'vitest';
import { dayCalendar, dayDate, dayFor, dayTimes, leftUntil, stampColours, worldTimes, yuhshiDay } from '../src/yuhshi-day';

describe('YuhShi Day', () => {
  it('is the second Saturday of October, on the dates the owner approved', () => {
    expect([2027, 2028, 2029, 2030].map(dayDate)).toEqual(['2027-10-09', '2028-10-14', '2029-10-13', '2030-10-12']);
    for (let y = 2027; y < 2080; y++) expect(new Date(`${dayDate(y)}T00:00:00Z`).getUTCDay()).toBe(6);
  });
  it('runs from midnight to midnight in each time zone, about 49 hours round the world', () => {
    expect(dayTimes(2027, 'Africa/Accra').startsAt.toISOString()).toBe('2027-10-09T00:00:00.000Z');
    const [first, last] = [dayTimes(2027, 'Pacific/Kiritimati'), dayTimes(2027, 'Pacific/Pago_Pago')];
    const world = worldTimes(2027);
    expect([first.startsAt, last.endsAt]).toEqual([world.from, world.to]);
    expect([world.from.toISOString(), world.to.toISOString()]).toEqual(['2027-10-08T10:00:00.000Z', '2027-10-10T11:00:00.000Z']);
    expect((world.to.getTime() - world.from.getTime()) / 3_600_000).toBe(yuhshiDay.world.hours);
    // Half-hour and quarter-hour zones too.
    expect(dayTimes(2027, 'Asia/Kathmandu').startsAt.toISOString()).toBe('2027-10-08T18:15:00.000Z');
  });
  it('counts down from 7 days before, is on for the day, looks back for 7 days, then turns to next year', () => {
    const at = (s: string) => dayFor(new Date(s), 'Africa/Accra');
    expect(at('2026-12-24T00:00:00Z')).toMatchObject({ year: 2027, phase: 'far' });
    expect(at('2027-10-01T23:59:59Z').phase).toBe('far');
    expect(at('2027-10-02T00:00:00Z').phase).toBe('soon');
    expect(at('2027-10-09T00:00:00Z').phase).toBe('on');
    expect(at('2027-10-09T23:59:59Z').phase).toBe('on');
    expect(at('2027-10-10T00:00:00Z')).toMatchObject({ phase: 'after', year: 2027, next: { date: '2028-10-14' } });
    expect(at('2027-10-17T00:00:00Z')).toMatchObject({ phase: 'far', year: 2028 });
    expect(at('2028-01-05T00:00:00Z').year).toBe(2028);
    expect(leftUntil(new Date('2027-10-09T00:00:00Z'), new Date('2027-10-02T12:18:00Z'))).toEqual({ days: 6, hours: 11, minutes: 42 });
  });
  it('gives each year’s stamp its own colour order, and a calendar file for the whole day', () => {
    expect(new Set([2027, 2028, 2029, 2030].map((y) => stampColours(y).join())).size).toBe(4);
    const f = dayCalendar(2027, { title: 'YuhShi Day', about: 'Meet anyone, anywhere' }, new Date('2027-10-01T00:00:00Z'));
    expect(f).toContain('DTSTART;VALUE=DATE:20271009\r\nDTEND;VALUE=DATE:20271010');
    expect(f).toContain('Meet anyone\\, anywhere');
  });
});
