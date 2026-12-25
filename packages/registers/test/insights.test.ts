import { describe, expect, it } from 'vitest';
import { answerFor, answerSigns, insights, minutesFor, surveyCost, surveyFeePercent, surveyFlags, surveyPay, totalsOf, trendLevel, type Question } from '../src/insights';

const Q: Question[] = [
  { ask: 'Which do you cook with?', kind: 'one', options: ['Gas', 'Wood', 'Electric'], skip: false },
  { ask: 'When?', kind: 'several', options: ['Morning', 'Noon', 'Night'], skip: false },
  { ask: 'How easy is it?', kind: 'scale', options: [], skip: false },
  { ask: 'What would help?', kind: 'words', options: [], skip: true },
];

describe('YuhInsights', () => {
  it('pays people by the time it takes, with the fee on top', () => {
    expect(minutesFor(Q)).toBe(2);
    expect(surveyPay(1200, 5)).toBe(100);
    expect(surveyCost(100, surveyFeePercent(false))).toBe(135);
    expect(surveyCost(100, surveyFeePercent(true))).toBe(125);
    expect(surveyPay(800, 1)).toBe(14);
  });
  it('takes only answers that fit their question', () => {
    expect([answerFor(Q[0]!, 2), answerFor(Q[0]!, 3), answerFor(Q[0]!, null), answerFor(Q[0]!, '1')]).toEqual([2, undefined, undefined, undefined]);
    expect([answerFor(Q[1]!, [2, 0, 2]), answerFor(Q[1]!, []), answerFor(Q[1]!, [5])]).toEqual([[0, 2], undefined, undefined]);
    expect([answerFor(Q[2]!, 0), answerFor(Q[2]!, 5), answerFor(Q[2]!, 6)]).toEqual([undefined, 5, undefined]);
    expect([answerFor(Q[3]!, '  '), answerFor(Q[3]!, ' A lid '), answerFor(Q[3]!, 'x'.repeat(501))]).toEqual([undefined, 'A lid', undefined]);
    expect(answerFor(Q[3]!, '')).toBeNull();
  });
  it('counts each question, and says nothing about whose words they are', () => {
    const t = totalsOf(Q, [[0, [0, 2], 5, 'Zinc lid'], [0, [2], 4, null], [1, [2], 5, 'A lid']]);
    expect(t[0]!.counts).toEqual([2, 1, 0]);
    expect(t[1]!.counts).toEqual([1, 0, 3]);
    expect(t[2]!.counts).toEqual([0, 0, 0, 1, 2]);
    expect(t[3]).toMatchObject({ answered: 2, words: ['A lid', 'Zinc lid'] });
  });
  it('asks a person to look at answers nobody could have read for', () => {
    const six = Array.from({ length: 6 }, () => Q[2]!);
    expect(answerSigns(six, [3, 3, 3, 3, 3, 3], 200, 2)).toEqual(['same']);
    expect(answerSigns(six, [3, 3, 3, 2, 3, 3], 20, 2)).toEqual(['fast']);
    expect(answerSigns(six, [3, 3, 3, 2, 3, 3], 60, 2)).toEqual([]);
  });
  it('shows a trend only when enough people are behind it, as a direction', () => {
    expect([trendLevel(4, 0), trendLevel(5, 4), trendLevel(15, 10), trendLevel(11, 10), trendLevel(10, 10), trendLevel(5, 10)]).toEqual([null, 'new', 'fast', 'growing', 'steady', 'slowing']);
  });
  it('points staff at questions about who someone is and at sensitive subjects', () => {
    expect(surveyFlags('What is your phone number?')).toEqual(['identity']);
    expect(surveyFlags('Who did you vote for?')).toEqual(['sensitive']);
    expect(surveyFlags('How often do you cook at home, and what does your family like?')).toEqual([]);
  });
  it('keeps the locked prices and the rule of five', () => {
    expect([surveyFeePercent(false), surveyFeePercent(true), insights.few, insights.results.steps]).toEqual([35, 25, 5, 5]);
  });
});
