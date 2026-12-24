/** YuhWork's rules (registers/work.v1.json): the approved categories, what a quote may say and what a seller keeps. */
import { describe, expect, it } from 'vitest';
import { changeDays, isWorkCategory, quoteProblem, work, workCategories, workFileTypes, workKept, type QuoteStage } from '../src/work';
import { orderKind } from '../src/index';

const stage = (over: Partial<QuoteStage> = {}): QuoteStage => ({ title: 'First ideas', what: '', amount: 5000, days: 5, revisions: 2, ...over });
describe('YuhWork', () => {
  it('starts with the six approved categories, in their order', () => {
    expect(workCategories.slice(0, 6)).toEqual(['translation', 'design', 'tutoring', 'writing', 'music', 'video']);
    expect(isWorkCategory('design')).toBe(true);
    expect(isWorkCategory('plumbing')).toBe(false);
  });
  it('a quote has 1 to 5 stages, each with a price, days and rounds of changes', () => {
    expect(quoteProblem([])).toMatchObject({ field: 'stages', why: 'none' });
    expect(quoteProblem(Array.from({ length: 6 }, () => stage()))).toMatchObject({ field: 'stages', why: 'many' });
    expect(quoteProblem([stage()])).toBeNull();
    expect(quoteProblem([stage({ title: '' })])).toBeNull();
    expect(quoteProblem([stage(), stage({ title: '' })])).toEqual({ stage: 1, field: 'title', why: 'missing' });
    expect(quoteProblem([stage({ amount: work.quote.minCents - 1 })])).toMatchObject({ field: 'amount', why: 'low' });
    expect(quoteProblem([stage({ amount: work.quote.maxCents + 1 })])).toMatchObject({ field: 'amount', why: 'high' });
    expect(quoteProblem([stage({ amount: 50.5 })])).toMatchObject({ field: 'amount' });
    expect(quoteProblem([stage({ days: 0 })])).toMatchObject({ field: 'days' });
    expect(quoteProblem([stage({ revisions: -1 })])).toMatchObject({ field: 'revisions' });
  });
  it('the seller keeps 87 to 90% by YuhPass, in whole cents, never more', () => {
    expect(['free', 'plus', 'pro', 'max', 'fam', 'life', 'team', 'business'].map((p) => workKept(10_000, p))).toEqual([8700, 8800, 8900, 9000, 9000, 9000, 9000, 9000]);
    expect(workKept(999, 'free')).toBe(869);
    expect(workKept(10_000, 'org')).toBe(8700);
  });
  it('gives a fair number of days for changes and the seven days of a service to look at the work', () => {
    expect([1, 5, 30].map(changeDays)).toEqual([2, 3, 7]);
    expect(orderKind('service')).toMatchObject({ delivery: 'in-order', reviewWindowDays: 7 });
    expect(workFileTypes).toContain('pdf');
    expect(new Set(workFileTypes).size).toBe(workFileTypes.length);
  });
});
