/**
 * The shared CruxOmni list (owner, 2026-12-10, LOCKED) and the geo rules: exactly 248 places and 122 languages,
 * valid codes, every main language of every place in the 122, and every place pack with a currency, a time zone
 * and a price band (geo currency, geo time, geo pricing). The register is generated from LynkOmni v0.184.0.
 */
import { describe, expect, it } from 'vitest';
import placesRegister from '../../../registers/places.v1.json';
import languagesRegister from '../../../registers/languages.v1.json';
import scriptsRegister from '../../../registers/scripts.v1.json';
import waves from '../../../registers/language-waves.v1.json';
import { languageByCode, languageCodes, languages, placeByCode, places } from '../src';

describe('the shared CruxOmni list', () => {
  it('has exactly 248 places and 122 languages, from the pinned LynkOmni version', () => {
    expect(places).toHaveLength(248);
    expect(languageCodes).toHaveLength(122);
    expect(new Set(places.map((p) => p.code)).size).toBe(248);
    expect(new Set(languageCodes).size).toBe(122);
    for (const r of [placesRegister, languagesRegister, scriptsRegister, waves]) expect(r.source).toEqual({ repository: 'LynkOmni/lynkomni-platform', version: 'v0.187.0', commit: '16fa35b' });
    expect(Object.keys(placesRegister.sourceFiles)).toHaveLength(251); // waves, scripts and 249 packs (248 places; XX is the template)
  });

  it('uses ISO 3166-1 codes and BCP 47 language tags', () => {
    for (const p of places) expect(p.code).toMatch(/^[A-Z]{2}$/);
    // Kosovo joined the shared list on 2026-12-15 (owner, both products together): XK, as the EU and the World Bank write it,
    // and on the counsel review list like the other places whose status is disputed.
    expect(placeByCode('XK')).toMatchObject({ name: 'Kosovo', currencies: ['EUR'], phoneCode: '383', priceBand: 'B', sensitive: true });
    // Kosovo opens in no language until Albanian is built (owner, 2026-12-15); Serbian stays one of its languages.
    expect(placeByCode('XK')).toMatchObject({ defaultLanguage: null, locale: null, opensWhenReady: 'sq', languages: ['sq', 'sr', 'sr-Latn'] });
    for (const c of ['TF', 'UM', 'AQ']) expect(placeByCode(c)).toBeDefined();
    for (const l of languages) expect(l.code).toMatch(/^[a-z]{2,3}(-[A-Z][a-z]{3})?$/);
  });

  it('every main language of every place is in the 122', () => {
    const ok = new Set([...languageCodes, 'sr-Latn']);
    for (const p of places) {
      for (const l of p.languages) expect(ok.has(l), `${p.code} ${l}`).toBe(true);
      // A place that waits for its main language opens in none until that language is built (owner, 2026-12-15).
      if (p.opensWhenReady) expect([p.defaultLanguage, p.locale, ok.has(p.opensWhenReady)], p.code).toEqual([null, null, true]);
      else expect(ok.has(p.defaultLanguage as string), p.code).toBe(true);
    }
  });

  it('every place pack has its geo fields: currency, time zones, locale and price band', () => {
    for (const p of places) {
      expect(p.currencies.length, p.code).toBeGreaterThan(0);
      for (const c of p.currencies) expect(c, p.code).toMatch(/^[A-Z]{3}$/);
      expect(p.timeZones.length, p.code).toBeGreaterThan(0);
      for (const z of p.timeZones) expect(() => new Intl.DateTimeFormat('en', { timeZone: z }), `${p.code} ${z}`).not.toThrow();
      expect(['A', 'B', 'C', 'D']).toContain(p.priceBand);
      expect(p.bandFrom).toMatch(/^World Bank /);
      if (p.locale !== null) expect(p.locale).toMatch(/^[a-z]{2,3}(-[A-Za-z]+)*$/);
    }
  });

  it('waves: wave A is the 50 live in LynkOmni, and every language is in exactly one wave', () => {
    const all = waves.waves.flatMap((w) => w.languages);
    expect(all).toHaveLength(121);
    expect(new Set(all).size).toBe(121);
    expect(waves.waves.find((w) => w.wave === 'A')!.languages).toHaveLength(50);
  });

  it('every script has a YuhShi font and a direction; right to left only for Arabic, Hebrew and Thaana', () => {
    for (const l of languages) {
      const s = (scriptsRegister.scripts as Record<string, { font: string; direction: string }>)[l.script];
      expect(s, l.code).toBeDefined();
      expect(s!.font).toMatch(/^(Figtree|Noto (Sans|Serif)\b)/);
      expect(l.direction).toBe(s!.direction);
    }
    expect(languages.filter((l) => l.direction === 'rtl').map((l) => l.code).sort()).toEqual(['ar', 'ckb', 'dv', 'fa', 'he', 'ps', 'sd', 'ug', 'ur', 'yi']);
    expect(languageByCode('no')?.code).toBe('nb');
  });
});
