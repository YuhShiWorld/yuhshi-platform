import { describe, expect, it } from 'vitest';
import { planPoints, type PlanWords } from '../src/plan-points';
import { points as P } from '../src/points';

const w: PlanWords = { t: (k, v) => `${String(k)} ${Object.values(v ?? {}).join(' ')}`, tn: (k, n) => `${String(k)} ${n}`, number: (n, o) => (o?.style === 'percent' ? `${Math.round(n * 100)}%` : String(n)) };
describe('what a plan adds', () => {
  it('says the part of a gift people keep wherever it differs from the plan before it', () => {
    const share = { ...P.gifts.receiverShare } as Record<string, number>;
    expect(share.plus).toBe(share.free);
    for (const t of ['pro', 'max', 'life'] as const) expect(planPoints(w, t, 10, 5).join('\n')).toContain(`plans.f.gifts ${Math.round(share[t]! * 100)}%`);
  });
  it('says the hours it was given and the seats of a family', () => {
    expect(planPoints(w, 'plus', 6, 5)).toContain('plans.f.pub 6');
    expect(planPoints(w, 'fam', 24, 5)[0]).toBe('plans.f.seats 5 4');
  });
});
