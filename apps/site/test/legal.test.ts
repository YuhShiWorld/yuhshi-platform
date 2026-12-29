/** Rule "legal-pages" (registers/legal.v1.json): nothing unapproved is shown, no version is lost, and YuhShi can't open without them. */
import { describe, expect, it } from 'vitest';
import { company } from '@yuhshi/registers';
import { blocksOf } from '@yuhshi/registers/blog';
import { inShort, legal, nowAndNext, versionsOf, wordsOf, type LegalId } from '../lib/legal';
import { stepFor } from '../lib/addresses';

const ids = legal.documents.map((d) => d.id as LegalId);
describe('legal pages', () => {
  it('every version in force was approved by someone and has its words', () => {
    for (const id of ids)
      for (const v of versionsOf(id)) {
        expect(v.from, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(v.approvedBy && v.approvedOn && v.approvedOn <= v.from, `${id} ${v.from}`).toBeTruthy();
        expect(blocksOf(wordsOf(id, v.from) ?? '').length, `${id} ${v.from}`).toBeGreaterThan(5);
      }
  });
  it('YuhShi is never open without them', () => {
    if (company.status !== 'prelaunch') for (const id of ids) expect(versionsOf(id).length, id).toBeGreaterThan(0);
  });
  it('a new version starts on its own day', () => {
    const v = (from: string) => ({ from, approvedBy: 'Counsel', approvedOn: '2026-01-01', changed: [] });
    const all = [v('2027-03-01'), v('2027-01-01'), v('2027-02-01')];
    expect(nowAndNext(all, '2026-12-31')).toMatchObject({ now: null, next: { from: '2027-01-01' } });
    expect(nowAndNext(all, '2027-02-01')).toMatchObject({ now: { from: '2027-02-01' }, next: { from: '2027-03-01' } });
    expect(nowAndNext(all, '2028-01-01')).toMatchObject({ now: { from: '2027-03-01' }, next: null });
  });
  it('the first addresses go on to the new ones', () => {
    for (const id of ids) expect(stepFor(`/${id}`, '')).toEqual({ redirect: `/legal/${id}`, status: 301 });
    for (const id of ids) expect(inShort[id].points.length).toBeGreaterThan(3);
  });
});
