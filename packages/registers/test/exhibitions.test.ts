/** The rules of an exhibition (registers/exhibitions.v1.json). */
import { describe, expect, it } from 'vitest';
import { isDay, lastClosing, lastOpening, showChecks, standing } from '../src/exhibitions';

const about = 'Three makers on the paths their grandmothers walked.';
const yes = { answer: 'yes' as const, label: '' };
const draft = { title: 'The way to the well', about, opens: '2027-01-10', closes: null, works: [yes, yes, yes] };
describe('exhibitions', () => {
  it('open and close by the day', () => {
    expect(standing({ opens: '2027-01-10', closes: '2027-01-12' }, '2027-01-09')).toBe('coming');
    expect(standing({ opens: '2027-01-10', closes: '2027-01-12' }, '2027-01-12')).toBe('open');
    expect(standing({ opens: '2027-01-10', closes: '2027-01-12' }, '2027-01-13')).toBe('over');
    expect(standing({ opens: '2027-01-10', closes: null }, '2030-01-01')).toBe('open');
    expect([lastOpening('2027-01-01'), lastClosing('2027-01-01')]).toEqual(['2027-06-30', '2028-01-02']);
    expect([isDay('2027-02-30'), isDay('2027-02-28'), isDay('x')]).toEqual([false, true, false]);
  });
  it('say what is missing, and only ask to look when someone has not answered', () => {
    expect(showChecks(draft, '2027-01-01')).toEqual([]);
    expect(showChecks({ ...draft, title: '', about: 'Short', works: [yes] }, '2027-01-01').map((c) => c.id)).toEqual(['title', 'about', 'works']);
    expect(showChecks({ ...draft, closes: '2027-01-09' }, '2027-01-01').map((c) => c.id)).toEqual(['closes']);
    expect(showChecks({ ...draft, works: [yes, yes, yes, { answer: 'waiting', label: '' }] }, '2027-01-01')).toMatchObject([{ id: 'waiting', level: 'attention' }]);
  });
});
