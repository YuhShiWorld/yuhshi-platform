import { describe, expect, it } from 'vitest';
import navigation from '../../../registers/navigation.v1.json';
import { placeGroups, places } from '../src/all-places';

const screens = new Set(navigation.screens.map((s) => s.id));

describe('All of YuhShi (owner, 2026-12-23)', () => {
  it('every place is a real screen, or one a build session is still adding', () => {
    const soon = places.soon as Record<string, string>;
    for (const g of places.groups) for (const p of g.places) expect(screens.has(p.screen) || p.screen in soon, p.screen).toBe(true);
  });
  it('lists each place once and shows only the ones that exist', () => {
    const all = places.groups.flatMap((g) => g.places.map((p) => p.screen));
    expect(new Set(all).size).toBe(all.length);
    const shown = placeGroups((id) => screens.has(id)).flatMap((g) => g.places.map((p) => p.screen));
    expect(shown.every((id) => screens.has(id))).toBe(true);
    expect(placeGroups(() => false)).toEqual([]);
  });
});
