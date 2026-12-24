import { describe, expect, it } from 'vitest';
import { m1En } from '../../i18n/src/packs/lanes/m1.en';
import { m1Ar } from '../../i18n/src/packs/lanes/m1.ar';
import { keepRequest } from '../src/assist-keep';
import { presetOf } from '../src/keepup';
import { pushPrefs, saves, startSetting, STARTS } from '../src/push';

const people = [{ id: 1, n: 'Ama Mensah', u: 'ama' }, { id: 2, n: 'Kwame Asante', u: 'kwame.walks' }, { id: 3, n: 'Kwame Boateng', u: 'kb' }, { id: 4, n: 'أمل', u: 'amal' }];
const ask = (q: string, pack: object = m1En) => {
  const r = keepRequest(q, people, (p) => [p.n, p.u], (k) => (pack as Record<string, string>)[k] ?? k);
  return r && [r.person.id, r.preset];
};
describe('somebody’s alerts, asked for in plain words', () => {
  it('finds who and what, and never guesses', () => {
    expect(ask('Notify me only when Ama goes live')).toEqual([1, 'live-only']);
    expect(ask('Don’t notify me about Kwame Asante')).toEqual([2, 'nothing']);
    expect(ask('alerts from ama once a week please')).toEqual([1, 'weekly']);
    expect(ask('Can you pause Ama?')).toEqual([1, null]);
    // Two people called Kwame: it doesn't choose between them. Nobody named, or not about alerts: not this.
    expect(ask('Notify me when Kwame goes live')).toBeNull();
    expect(ask('How do notifications work?')).toBeNull();
    expect(ask('Who is Ama?')).toBeNull();
    expect(ask('نبهني فقط عند بث أمل المباشر', m1Ar)).toEqual([4, 'live-only']);
  });
  it('a start for new Keep ups is kept only when it is a real choice, and Data Saver never holds back Live', () => {
    expect(STARTS).not.toContain('choice');
    expect(pushPrefs({ start: 'weekly' }).start).toBe('weekly');
    expect(pushPrefs({ start: 'choice' }).start).toBeNull();
    for (const p of STARTS) expect(presetOf('person', startSetting(p))).toBe(p);
    expect(presetOf('person', startSetting(null))).toBe('essentials');
    expect([saves({ saverRoundUps: true }, true, 'glints'), saves({ saverRoundUps: true }, true, 'live'), saves({ saverRoundUps: false }, true, 'glints'), saves({ saverRoundUps: true }, false, 'glints')]).toEqual([true, false, false, false]);
  });
});
