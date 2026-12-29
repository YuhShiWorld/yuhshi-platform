/** The twice-yearly report on yuhshi.com/transparency (registers/transparency.v1.json). */
import { describe, expect, it } from 'vitest';
import safety from '../../../registers/safety.v1.json';
import { csvOf, halfBefore, halfFrom, halfName, halfOf, hideSmall, lineName, reportChecks, shownTables, showsBy, TABLES } from '../src/transparency';

const words = 'Most reports were about scams. We now hold back links in first messages from new accounts.';
describe('the transparency report', () => {
  it('covers January to June and July to December, and shows within 60 days', () => {
    expect(halfOf(new Date('2027-06-30T23:59:59Z'))).toEqual({ id: '2027-1', from: '2027-01-01', to: '2027-07-01' });
    expect(halfOf(new Date('2027-07-01T00:00:00Z')).id).toBe('2027-2');
    expect(halfBefore(new Date('2027-01-01T00:00:00Z')).id).toBe('2026-2');
    expect(halfName('2026-2')).toBe('July to December 2026');
    expect(showsBy(halfFrom('2026-2')!)).toBe('2027-03-02');
    expect(halfFrom('2026-3')).toBeNull();
  });
  it('never says a number from 1 to 4, nor lets the total give it', () => {
    expect(hideSmall({ a: 40, b: 9, c: 3, d: 0 })).toEqual({ a: 40, b: null, c: null, d: 0 });
    expect(hideSmall({ a: 40, b: 2, c: 3 })).toEqual({ a: 40, b: null, c: null });
    expect(hideSmall({ asked: 40, refused: 2 }, false)).toEqual({ asked: 40, refused: null });
    const t = shownTables({ reports: { scam: 40, hate: 9, threat: 3 }, videos: { 'no-spam': 6 } });
    expect(t.find((x) => x.id === 'reports')).toMatchObject({ total: undefined, lines: [{ n: 40 }, { n: null }, { n: null }] });
    expect(t.find((x) => x.id === 'videos')!.total).toBe(6);
    expect(csvOf('2027-1', t)).toContain('2027-1,What people reported,Hate or stereotypes,fewer than 5');
  });
  it('has a plain name for everything that can be counted', () => {
    const t = (id: string) => TABLES.find((x) => x.id === id)!;
    for (const r of safety.reasons) expect(lineName(t('reports'), r.id)).toBe(r.words.en);
    for (const r of safety.outcomes) expect(lineName(t('outcomes'), r.id)).not.toBe('Something else');
    for (const r of safety.guidelines) expect(lineName(t('rules'), r.id)).not.toBe('Something else');
  });
  it('asks for words, a reason for a change, and no names', () => {
    const f = { reports: { scam: 6 } };
    expect(reportChecks('', '', false, f).map((c) => c.id)).toEqual(['words']);
    expect(reportChecks(words, '', true, f).map((c) => c.id)).toEqual(['why']);
    expect(reportChecks(`${words} @kofi.b did it.`, '', false, f).map((c) => c.id)).toEqual(['person']);
    expect(reportChecks(words, '', false, {})).toMatchObject([{ id: 'empty', level: 'attention' }]);
  });
});
