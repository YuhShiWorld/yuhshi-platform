import { describe, expect, it } from 'vitest';
import universal from '../../../registers/universal.v1.json';
import { notUnderstood, welcomeCircle, welcomeNeeds } from '../src/welcome-circle';

describe('rule "welcome-circle"', () => {
  it('is in the shared rules', () => {
    expect(universal.rules.map((r) => r.id)).toContain('welcome-circle');
  });
  it('says what is still needed, and nothing once it is met', () => {
    expect(welcomeNeeds({ finished: 0, days: 0, reportedDaysAgo: 3 })).toEqual(['finished', 'days', 'reported']);
    expect(welcomeNeeds({ finished: 10, days: 30, reportedDaysAgo: null })).toEqual([]);
    expect(welcomeNeeds({ finished: 10, days: 30, reportedDaysAgo: 180 })).toEqual([]);
  });
  it('takes the questions as understood only when every one is answered as the rules say', () => {
    const right = Object.fromEntries(welcomeCircle.questions.map((q) => [q.id, q.ok]));
    expect(notUnderstood(right)).toEqual([]);
    expect(notUnderstood({})).toHaveLength(welcomeCircle.questions.length);
    expect(notUnderstood({ ...right, money: true })).toEqual(['money']);
  });
});
