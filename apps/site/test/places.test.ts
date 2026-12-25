import { describe, expect, it } from 'vitest';
import { isOpen, PLACES, placeAt, placePath, placesByLetter, placeSlug, spoken } from '../lib/places';

describe('yuhshi.com/countries', () => {
  it('gives each of the 248 its own plain address, also by its code', () => {
    expect(PLACES).toHaveLength(248);
    expect(new Set(PLACES.map(placeSlug)).size).toBe(248);
    for (const p of PLACES) {
      expect(placeSlug(p), p.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(placeAt(placeSlug(p))).toBe(p);
      expect(placeAt(p.code.toLowerCase())).toBe(p);
    }
    expect([placePath('CI'), placePath('NG'), placePath('HK'), placePath('BA')]).toEqual(['/countries/cote-divoire', '/countries/nigeria', '/countries/hong-kong', '/countries/bosnia-and-herzegovina']);
    expect(placeAt('atlantis')).toBeNull();
  });
  it('lists every one once, A to Z, and says how people greet each other where YuhShi knows it', () => {
    expect(placesByLetter('en').flatMap((l) => l.places)).toHaveLength(248);
    expect(placesByLetter('en')[0]!.places.map((p) => p.name)).toContain('Åland Islands');
    expect(spoken(placeAt('kenya')!, 'en').map((l) => l.hello)).toContain('Habari za asubuhi');
    expect(isOpen('NG')).toBe(false);
  });
});
