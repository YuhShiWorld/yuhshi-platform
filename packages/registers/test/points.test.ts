// YuhPoints rules (registers/points.v1.json; owner 2026-12-16).
import { describe, expect, it } from 'vitest';
import { cashableSource, cashOutCents, cashOutMinimumPoints, earnRule, giftChoiceAllowed, giftPoints, isoWeek, minutesPoints, points, receiverPoints, roomSplit, spendFrom } from '../src/points';

describe('YuhPoints', () => {
  it('only points from someone else\'s real payment can be cashed out', () => {
    expect(points.pointsPerUsd).toBe(1000);
    expect(Object.entries(points.sources).filter(([, s]) => s.cashable).map(([id]) => id)).toEqual(['gift-paid', 'spent-cashable', 'cashed-out']);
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

describe('Send YuhGift with YuhPoints and cash-out', () => {
  it('prices a gift at 1,000 YuhPoints = $1 and gives the receiver their plan\'s share', () => {
    expect(giftPoints(35)).toBe(350);
    expect(giftPoints(0)).toBe(0);
    expect(() => giftPoints(1.5)).toThrow();
    expect(receiverPoints(1000, 'free')).toBe(850);
    expect(receiverPoints(1000, 'plus')).toBe(850);
    expect(receiverPoints(1000, 'pro')).toBe(800);
    expect(receiverPoints(1000, 'max')).toBe(900);
    expect(receiverPoints(1000, 'life')).toBe(900);
    expect(receiverPoints(1000, 'unknown')).toBe(850);
    expect(receiverPoints(333, 'free')).toBe(283);
  });

  it('spends spending-only points first, then cashable ones', () => {
    expect(spendFrom({ spending: 300, cashable: 500 }, 200)).toEqual({ spending: 200, cashable: 0 });
    expect(spendFrom({ spending: 300, cashable: 500 }, 700)).toEqual({ spending: 300, cashable: 400 });
    expect(spendFrom({ spending: 300, cashable: 500 }, 801)).toBeNull();
  });

  it('splits a room gift 50/50 between host and speaker, all to the host when nobody else speaks', () => {
    expect(roomSplit(1000, true)).toEqual({ host: 500, speaker: 500 });
    expect(roomSplit(1001, true)).toEqual({ host: 501, speaker: 500 });
    expect(roomSplit(1000, false)).toEqual({ host: 1000, speaker: 0 });
  });

  it('lets only Pro and above choose cash, and cashes out from $10 at the plan\'s rate', () => {
    expect(giftChoiceAllowed('free', 'points')).toBe(true);
    expect(giftChoiceAllowed('plus', 'cash')).toBe(false);
    expect(giftChoiceAllowed('pro', 'cash')).toBe(true);
    expect(giftChoiceAllowed('max', 'gold')).toBe(false);
    expect(cashOutCents('pro', 12000)).toBe(1000);
    expect(cashOutCents('pro', 11999)).toBeNull();
    expect(cashOutCents('max', 10000)).toBe(1000);
    expect(cashOutCents('fam', 25000)).toBe(2500);
    expect(cashOutCents('plus', 50000)).toBeNull();
    expect(cashOutMinimumPoints('pro')).toBe(12000);
    expect(cashOutMinimumPoints('life')).toBe(10000);
    expect(cashOutMinimumPoints('free')).toBeNull();
  });
});
