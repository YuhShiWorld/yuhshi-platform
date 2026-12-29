/** Only English comes with the app; every other language is taken when someone reads in it. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasLanguage, LANGUAGES, loadLanguage, PACK_CODES, words } from '../src/index';

describe('a language is a file of its own', () => {
  it('speaks English until the language is here, then that language', async () => {
    expect(hasLanguage('en')).toBe(true);
    expect(hasLanguage('ar')).toBe(false);
    expect(words('ar').lang).toBe('en');
    expect(await loadLanguage('ar')).toBe(true);
    expect(words('ar').t('common.tryAgain')).toBe('حاول مرة أخرى');
    expect(await loadLanguage('xx')).toBe(false);
  });
  it('has a file for every language, and servers have them all', () => {
    expect([...PACK_CODES].sort()).toEqual(LANGUAGES.map((l) => l.code).sort());
    const all = readFileSync(new URL('../src/all.ts', import.meta.url), 'utf8');
    for (const c of PACK_CODES.filter((x) => x !== 'en')) expect(all).toContain(`addPack('${c}'`);
    expect(readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')).not.toMatch(/^import \{ (?!en\b)\w+ \} from '\.\/packs\//m);
  });
});
