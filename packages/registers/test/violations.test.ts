/** What follows after a broken rule, in one register for all of YuhShi (owner, 2026-12-29: "same facebook style"). */
import { describe, expect, it } from 'vitest';
import { safety } from '../src/index';
import { ads } from '../src/ads';
import { kindWords } from '../src/kind-words';
import { consequence, FEATURES, featureOf, isFeature, ladder, ruleHow, standing, stepsOf, trackFor, TRACKS, violations as V } from '../src/violations';

const c = (number: number, rule = 'no-harassment', what = 'comment') => consequence({ track: trackFor(what, rule), number, rule, what });

describe('violations', () => {
  it('every rule, kind of thing and step names something that exists', () => {
    expect(Object.keys(V.rules).sort()).toEqual(safety.guidelines.map((g) => g.id).sort());
    for (const f of Object.values(V.featureOf)) expect(isFeature(f), f).toBe(true);
    for (const t of Object.values(V.trackOf)) expect(TRACKS).toContain(t);
    for (const r of Object.values(V.rules) as Array<{ limits?: string[] }>) for (const l of r.limits ?? []) expect(isFeature(l), l).toBe(true);
    for (const t of TRACKS) for (const s of stepsOf(t)) for (const l of s.limits) expect(l === 'here' || isFeature(l), l).toBe(true);
    expect(Object.keys(V.covered.rules).sort()).toEqual(kindWords.rules.map((r) => r.id).sort());
    for (const g of Object.values(V.covered.rules)) expect(safety.guidelines.map((x) => x.id)).toContain(g);
    expect(Object.keys(V.adRules).sort()).toEqual([...ads.reasons].sort());
    expect(FEATURES).toHaveLength(9);
  });

  it('grows slowly and never jumps to closing an account by itself', () => {
    expect([1, 2, 3, 4, 6, 7, 8, 9, 10].map((n) => [c(n).outcome, c(n).days])).toEqual([['warning', 7], ['limit', 1], ['limit', 3], ['limit', 7], ['limit', 7], ['limit', 1], ['limit', 3], ['limit', 7], ['limit', 30]]);
    expect(c(2).limits).toEqual(['comments']);
    expect(c(2, 'no-spam', 'post').limits).toEqual(['posts']);
    expect(c(7).limits).toHaveLength(7);
    // Selling to people who already bought is never cut off by what someone wrote.
    expect(c(10).limits).not.toContain('selling');
    for (const t of TRACKS) for (let n = 1; n < 20; n++) expect(consequence({ track: t, number: n, rule: 'no-spam', what: 'comment' }).outcome).not.toBe('removal');
    expect(c(11)).toMatchObject({ outcome: 'suspension', closing: true });
  });

  it('a serious rule switches its own things off from the first time, longer than the step when it is longer', () => {
    expect(c(1, 'no-scams', 'message')).toMatchObject({ outcome: 'limit', days: 30, limits: ['ads', 'gifts', 'selling'] });
    expect(c(2, 'no-threats')).toMatchObject({ days: 1, limits: ['comments'], more: { limits: ['live', 'messages'], days: 7 } });
    // Said once: the step already covers it for as long.
    expect(c(10, 'no-threats').more).toBeNull();
    expect(c(1, 'never-allowed')).toMatchObject({ outcome: 'suspension', closing: true });
  });

  it('keeps each count apart', () => {
    expect([trackFor('comment', 'no-hate'), trackFor('market-item', 'fair-work'), trackFor('ad', 'no-scams'), trackFor('ad', 'intellectual-property'), trackFor('post', 'intellectual-property')]).toEqual(['community', 'selling', 'ads', 'ads', 'copyright']);
    // A business's ads never switch off what its owner does as a person.
    expect(consequence({ track: 'ads', number: 1, rule: 'no-scams', what: 'ad' }).limits).toEqual(['ads']);
    expect(consequence({ track: 'copyright', number: 3, rule: 'intellectual-property', what: 'post' }).closing).toBe(true);
    expect(consequence({ track: 'selling', number: 4, rule: 'fair-work', what: 'market-item' })).toMatchObject({ days: null, limits: ['selling'] });
  });

  it('one word says how an account stands', () => {
    const s = (counts: object, more: object = {}) => standing({ closed: false, paused: false, limited: false, counts, ...more });
    expect([s({}), s({ community: 1 }), s({ community: 2 }, { limited: true }), s({ community: 10 }, { limited: true }), s({ copyright: 2 }), s({}, { paused: true }), s({}, { closed: true })]).toEqual(['good', 'warned', 'limited', 'risk', 'risk', 'paused', 'closed']);
  });

  it('shows its steps without gaps', () => {
    for (const t of TRACKS) {
      const l = ladder(t);
      expect(l[0]!.from).toBe(1);
      expect(l.at(-1)!.to).toBeNull();
      l.slice(1).forEach((x, i) => expect(x.from).toBe(l[i]!.to! + 1));
    }
    expect(ruleHow('self-harm').how).toBe('care');
    expect(featureOf('kin-post')).toBe('groups');
  });
});
