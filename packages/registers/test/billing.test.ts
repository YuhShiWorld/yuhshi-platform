/** Paying in YuhShi (registers/billing.v1.json): plan prices, moving between plans and a seller's part. */
import { describe, expect, it } from 'vitest';
import { creatorShares, planPrices } from '@yuhshi/contracts';
import { billing, changeCost, listPriceCents, periodEnd, planChoice, planIncludes, planPriceCents, sellerPart } from '../src/billing';

describe('billing', () => {
  it('Band A pays the approved prices to the cent', () => {
    expect(planPriceCents({ tier: 'plus', period: 'monthly' }, 'A')).toBe(planPrices.pass.plus.monthly);
    expect(planPriceCents({ tier: 'life', period: 'once' }, 'A')).toBe(99900);
    expect(planPriceCents({ tier: 'life', period: 'once' }, 'A', true)).toBe(49900);
    for (const b of ['B', 'C', 'D'] as const) expect(listPriceCents(999, b)).toBeLessThan(999);
  });
  it('reads only plans that are sold', () => {
    expect(planChoice('max:yearly')).toEqual({ tier: 'max', period: 'yearly' });
    expect(planChoice('life')).toEqual({ tier: 'life', period: 'once' });
    for (const bad of ['free', 'free:monthly', 'plus', 'plus:weekly', 'plus:monthly:x', 'life:yearly', '']) expect(planChoice(bad), bad).toBeNull();
  });
  it('knows what a plan includes', () => {
    expect(planIncludes('max', 'plus')).toBe(true);
    expect(planIncludes('life', 'max')).toBe(true);
    expect(planIncludes('max', 'fam')).toBe(false);
    expect(planIncludes('free', 'plus')).toBe(false);
    expect(planIncludes('free', 'free')).toBe(true);
  });
  it('a month from the 31st ends on the last day there is', () => {
    expect(periodEnd(new Date('2027-01-31T08:00:00Z'), 'monthly').toISOString()).toBe('2027-02-28T08:00:00.000Z');
    expect(periodEnd(new Date('2028-02-29T08:00:00Z'), 'yearly').toISOString()).toBe('2029-02-28T08:00:00.000Z');
    expect(periodEnd(new Date('2026-12-15T08:00:00Z'), 'monthly').toISOString()).toBe('2027-01-15T08:00:00.000Z');
  });
  it('moving up never charges more than the price, nor a sum no partner takes', () => {
    const running = { paidMinor: 1000, startedAt: new Date('2027-01-01'), endsAt: new Date('2027-01-31') };
    expect(changeCost(2000, running, new Date('2027-01-16'), 30)).toEqual({ amount: 1500, unused: 500, credit: 500, extraDays: 0 });
    expect(changeCost(520, running, new Date('2027-01-16'), 30).amount).toBe(0);
    expect(changeCost(250, running, new Date('2027-01-16'), 30)).toEqual({ amount: 0, unused: 500, credit: 250, extraDays: 30 });
    expect(changeCost(2000, running, new Date('2027-02-01'), 30)).toEqual({ amount: 2000, unused: 0, credit: 0, extraDays: 0 });
  });
  it('a seller’s part is exact and never above the ceiling', () => {
    expect(sellerPart(1000, 0.9)).toBe(900);
    expect(sellerPart(1999, 0.85)).toBe(1699);
    expect(() => sellerPart(1000, creatorShares.ceiling + 0.01)).toThrow();
    expect(() => sellerPart(1000, 0)).toThrow();
  });
  it('sells the kinds the doors promise', () => {
    expect(billing.kinds).toEqual(['plan', 'listing', 'course', 'ticket', 'hours', 'gift', 'app', 'event-extras', 'work', 'org', 'ads', 'campaign', 'survey', 'trends', 'dev', 'storage', 'gift-pass', 'certificate']);
  });
});
