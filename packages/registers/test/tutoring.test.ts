import { describe, expect, it } from 'vitest';
import { momentAt, openTimes, tutoring, weekProblem, zoneOk } from '../src/tutoring';

const iso = (d: Date[]) => d.map((x) => x.toISOString());
const now = new Date('2026-12-28T06:00:00.000Z'); // a Monday

describe('tutoring', () => {
  it('turns a tutor’s own hours into real moments, only where a whole lesson fits', () => {
    const t = openTimes({ week: [{ day: 2, from: '09:00', to: '10:30' }], zone: 'Africa/Lagos', minutes: 60, now, taken: [] });
    expect(iso(t).slice(0, 2)).toEqual(['2026-12-29T08:00:00.000Z', '2026-12-29T08:30:00.000Z']);
    expect(t).toHaveLength(8);
  });
  it('leaves out what is taken, what is too soon and what is too far', () => {
    const week = [{ day: 1, from: '00:00', to: '24:00' }];
    const t = openTimes({ week, zone: 'UTC', minutes: 60, now, taken: [{ startsAt: new Date('2026-12-28T20:00:00Z'), minutes: 60 }] });
    expect(iso(t)[0]).toBe('2026-12-28T18:00:00.000Z');
    expect(iso(t).filter((x) => x < '2026-12-29')).toEqual(['2026-12-28T18:00:00.000Z', '2026-12-28T18:30:00.000Z', '2026-12-28T19:00:00.000Z', '2026-12-28T21:00:00.000Z', '2026-12-28T21:30:00.000Z', '2026-12-28T22:00:00.000Z', '2026-12-28T22:30:00.000Z', '2026-12-28T23:00:00.000Z']);
    expect(t.every((x) => x.getTime() <= now.getTime() + tutoring.times.aheadDays * 86_400_000)).toBe(true);
  });
  it('keeps the tutor’s clock time when the clocks change, and never offers an hour that night leaves out', () => {
    const berlin = openTimes({ week: [{ day: 0, from: '10:00', to: '10:30' }], zone: 'Europe/Berlin', minutes: 30, now: new Date('2026-03-20T00:00:00Z'), taken: [] });
    expect(iso(berlin).slice(0, 2)).toEqual(['2026-03-22T09:00:00.000Z', '2026-03-29T08:00:00.000Z']);
    expect(momentAt('Europe/Berlin', Date.UTC(2026, 2, 29, 2, 30))).toBeNull();
    expect(momentAt('Asia/Kolkata', Date.UTC(2026, 0, 1, 5, 30))).toBe(Date.UTC(2026, 0, 1, 0, 0));
  });
  it('says what is wrong with the hours', () => {
    expect(weekProblem([{ day: 1, from: '09:00', to: '12:00' }, { day: 1, from: '12:00', to: '13:00' }])).toBeNull();
    expect(weekProblem([{ day: 1, from: '09:00', to: '12:00' }, { day: 1, from: '11:30', to: '13:00' }])).toBe('overlap');
    expect(weekProblem([{ day: 1, from: '12:00', to: '09:00' }])).toBe('range');
    expect(weekProblem([{ day: 1, from: '09:10', to: '12:00' }])).toBe('range');
    expect(weekProblem([1, 2, 3, 4].map((n) => ({ day: 1, from: `0${n}:00`, to: `0${n}:30` })))).toBe('many');
    expect([zoneOk('Africa/Douala'), zoneOk('Nowhere/Town'), zoneOk('')]).toEqual([true, false, false]);
  });
});
