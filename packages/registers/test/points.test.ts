// YuhPoints rules (registers/points.v1.json; owner 2026-12-16).
import { describe, expect, it } from 'vitest';
import { cashableSource, earnRule, isoWeek, minutesPoints, points } from '../src/points';

describe('YuhPoints', () => {
  it('only points from someone else\'s real payment can be cashed out', () => {
    expect(points.pointsPerUsd).toBe(1000);
    expect(Object.entries(points.sources).filter(([, s]) => s.cashable).map(([id]) => id)).toEqual(['gift-paid']);
    expect(cashableSource('earned')).toBe(false);
    expect(cashableSource('gift-paid')).toBe(true);
    expect(cashableSource('nonsense')).toBe(false);
  });

  it('pays nothing for watching or streaks; the weekly bonus needs 3 days; the age check earns 200 once', () => {
    const ids = points.schedule.map((r) => r.id);
    expect(ids.some((i) => /watch|streak/.test(i))).toBe(false);
    expect(earnRule('weekly-bonus')).toMatchObject({ points: 50, daysNeeded: 3 });
    expect(earnRule('age-check')).toMatchObject({ points: 200, per: 'once' });
    expect(earnRule('report-confirmed')).toMatchObject({ points: 50, monthMax: 5, source: 'report' });
    expect(points.lifeWelcome).toBe(5000);
    expect(() => earnRule('watch-glint')).toThrow();
  });

  it('counts call minutes in 10-minute blocks within the day\'s cap', () => {
    const go = earnRule('yuhgo-10-minutes');
    expect(minutesPoints(go, 9, 0)).toBe(0);
    expect(minutesPoints(go, 35, 0)).toBe(60);
    expect(minutesPoints(go, 120, 180)).toBe(20);
    expect(minutesPoints(go, 120, 200)).toBe(0);
  });

  it('weeks run Monday to Sunday', () => {
    expect(isoWeek(new Date('2026-12-14T00:00:00Z'))).toBe('2026-W51');
    expect(isoWeek(new Date('2026-12-20T23:59:00Z'))).toBe('2026-W51');
    expect(isoWeek(new Date('2026-12-21T00:00:00Z'))).toBe('2026-W52');
    expect(isoWeek(new Date('2027-01-01T12:00:00Z'))).toBe('2026-W53');
  });
});
