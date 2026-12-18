/**
 * Rule "search" (owner, 2026-12-11): every search field matches the start of what people see, the same way.
 * packages/ui/test/search.test.ts refuses a search field that matches its own way.
 */
import { describe, expect, it } from 'vitest';
import { findMatches, foldForSearch, SEARCH_WORDS_FROM } from '../src/find';

const COUNTRIES = [
  { code: 'KM', name: 'Comoros', english: 'Comoros' },
  { code: 'CI', name: "Côte d'Ivoire", english: "Côte d'Ivoire" },
  { code: 'CD', name: 'Congo (Democratic Republic)', english: 'Congo (Democratic Republic)' },
  { code: 'DK', name: 'Denmark', english: 'Denmark' },
  { code: 'DJ', name: 'Djibouti', english: 'Djibouti' },
  { code: 'DM', name: 'Dominica', english: 'Dominica' },
  { code: 'DE', name: 'Germany', english: 'Germany' },
  { code: 'IN', name: 'India', english: 'India' },
  { code: 'KR', name: 'South Korea', english: 'South Korea' },
  { code: 'SE', name: 'Sverige', english: 'Sweden' },
] as const;
const find = (q: string) => findMatches(COUNTRIES, q, { name: (c) => c.name, also: (c) => [c.english], code: (c) => c.code }).map((c) => c.code);

const LANGUAGES = ['Comorian, Ndzwani (Shindzuani)', 'Comorian, Ngazidja (Shingazidja)', 'Danish', 'Dari', 'Dutch', 'German', 'Hindi'];
const lang = (q: string) => findMatches(LANGUAGES, q, { name: (l) => l });

describe('rule "search"', () => {
  it('one letter finds only names that start with it, in list order (owner, 2026-12-11: "d")', () => {
    expect(find('d')).toEqual(['DK', 'DJ', 'DM']);
    expect(find('D')).toEqual(['DK', 'DJ', 'DM']);
    expect(lang('d')).toEqual(['Danish', 'Dari', 'Dutch']);
    expect(lang('n')).toEqual([]);
  });

  it('never finds letters from the middle of a word', () => {
    expect(lang('dz')).toEqual([]);
    expect(lang('in')).toEqual([]);
    expect(find('ark')).toEqual([]);
    expect(find('nd')).toEqual([]);
  });

  it('from two letters, names that start come first, then other words of a name', () => {
    expect(SEARCH_WORDS_FROM).toBe(2);
    expect(find('do')).toEqual(['DM']);
    expect(find('de')).toEqual(['DK', 'CD', 'DE']);
    expect(find('kor')).toEqual(['KR']);
    expect(find('south kor')).toEqual(['KR']);
    expect(find('south-kor')).toEqual(['KR']);
    expect(lang('ndz')).toEqual(['Comorian, Ndzwani (Shindzuani)']);
    expect(lang('com')).toEqual(LANGUAGES.slice(0, 2));
  });

  it('other names and exact codes come last, from two letters', () => {
    expect(find('swe')).toEqual(['SE']);
    expect(find('s')).toEqual(['KR', 'SE']);
    expect(find('in')).toEqual(['IN']);
    expect(find('km')).toEqual(['KM']);
    expect(find('k')).toEqual([]);
  });

  it('folds case, accents and special letters the same on every device', () => {
    expect(find('cote')).toEqual(['CI']);
    expect(find('cote d')).toEqual(['CI']);
    expect(foldForSearch('Türkiye')).toBe('turkiye');
    expect(foldForSearch('Ørsted Łódź Straße Đà Nẵng İstanbul')).toBe('orsted lodz strasse da nang istanbul');
    expect(foldForSearch('ÆØÅ')).toBe('aeoa');
  });

  it('works in scripts without spaces or with marks', () => {
    expect(findMatches(['日本', '中国'], '日', { name: (n) => n })).toEqual(['日本']);
    expect(findMatches(['مِصر', 'المغرب'], 'مصر', { name: (n) => n })).toEqual(['مِصر']);
  });

  it('an empty search keeps the whole list', () => {
    expect(find('')).toHaveLength(COUNTRIES.length);
    expect(find('   ')).toHaveLength(COUNTRIES.length);
  });
});

describe('matched letters and plain words (menu-order, improvement 2)', () => {
  it('finds the matching letters at the start of a word, folding case and accents', async () => {
    const { matchedRange } = await import('../src/find');
    expect(matchedRange('Privacy and safety', 'priv')).toEqual([0, 4]);
    expect(matchedRange('Côte d’Ivoire', 'cote')).toEqual([0, 4]);
    expect(matchedRange('South Korea', 'kor')).toEqual([6, 9]);
    expect(matchedRange('Denmark', 'enm')).toBeNull();
  });
  it('gives the plain words of the Yuh names inside a label, plurals included', async () => {
    const { plainWordsFor } = await import('../src/name-words');
    expect(plainWordsFor('YuhKin').join(' ').toLowerCase()).toContain('group');
    expect(plainWordsFor('YuhComments').length).toBeGreaterThan(0);
    expect(plainWordsFor('Appearance')).toEqual([]);
  });
});
