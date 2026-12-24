/** Wings (registers/turn-wings.v1.json): every language has every kind, and only YuhShi's own phrases pass. */
import { describe, expect, it } from 'vitest';
import { languages } from '../src';
import { turnWings, WING_KINDS, wingLanguages, wingPhrase, wingsIn } from '../src/turn-wings';

describe('wings', () => {
  it('has every kind in every language, each a short phrase of its own', () => {
    for (const lang of Object.keys(turnWings.phrases)) {
      expect(languages.some((l) => l.code === lang), lang).toBe(true);
      const all = wingsIn(lang);
      expect(new Set(all.map((w) => w.kind)), lang).toEqual(new Set(WING_KINDS));
      expect(new Set(all.map((w) => w.phrase)).size, lang).toBe(all.length);
      for (const w of all) {
        expect(w.phrase.length, w.phrase).toBeLessThanOrEqual(26);
        expect(w.phrase, w.phrase).toBe(w.phrase.normalize('NFC'));
        expect(wingPhrase(w)).toBe(w.phrase);
      }
    }
  });
  it('offers the languages a person speaks, then the app’s, and English when none is listed', () => {
    expect(wingLanguages(['pt-BR', 'yo'], 'en')).toEqual(['pt', 'yo', 'en']);
    expect(wingLanguages(['is'], 'ar')).toEqual(['ar']);
    expect(wingLanguages(['is'], 'is')).toEqual(['en']);
  });
});
