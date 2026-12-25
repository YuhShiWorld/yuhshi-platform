/** YuhPassport (registers/passport.v1.json, world-map.v1.json): all 248 places, every drawing the same for good, never a flag. */
import { describe, expect, it } from 'vitest';
import places from '../../../registers/places.v1.json';
import { dotsOf, dotsPath, fusionSvg, lettersOf, mapSize, MAP_PLACES, middleOf, milestonesOf, passport, placeStampSvg, regionOf, saidGood, skySpots, stampLook } from '../src/passport';

const inks = ['#5141D7', '#147E71', '#C2412F', '#8F6410', '#2F6AD0'];
const stamp = (code: string) => placeStampSvg({ code, kind: 'yuhgo', inks, size: 120, font: 'Figtree' });

describe('YuhPassport', () => {
  it('has every one of the 248 places on the map, each with at least one dot inside it and its three letters', () => {
    expect([...MAP_PLACES].sort()).toEqual(places.places.map((p) => p.code).sort());
    const seen = new Set<string>();
    for (const c of MAP_PLACES) {
      expect(dotsOf(c), c).toBeGreaterThan(0);
      expect(lettersOf(c), c).toMatch(/^[A-Z]{3}$/);
      const [x, y] = middleOf(c);
      expect(x >= 0 && x <= mapSize[0] && y >= 0 && y <= mapSize[1], c).toBe(true);
      seen.add(lettersOf(c));
    }
    expect(seen.size).toBe(248);
    expect(MAP_PLACES.filter((c) => !regionOf(c))).toEqual(['AQ']);
    expect(dotsPath(['MC'])).toMatch(/^M/);
  });
  it('gives each place one lasting stamp, never a flag, and uses every edge and pattern', () => {
    expect(stamp('CM')).toBe(stamp('CM'));
    expect(stamp('CM')).toContain('CMR');
    expect(stamp('CM')).not.toMatch(/<image|undefined|NaN/);
    const looks = MAP_PLACES.map(stampLook);
    expect(new Set(looks.map((l) => l.edge)).size).toBe(passport.stamps.edges);
    expect(new Set(looks.map((l) => l.pattern)).size).toBe(passport.stamps.patterns);
    expect(Math.max(...looks.map((l) => Math.abs(l.turn)))).toBeLessThanOrEqual(6);
  });
  it('draws one Fusion Moment for each YuhShi, always the same', () => {
    const one = fusionSvg({ id: 'xch_1', from: '#5141D7', to: '#20C6B2', size: 200 });
    expect(one).toBe(fusionSvg({ id: 'xch_1', from: '#5141D7', to: '#20C6B2', size: 200 }));
    expect(one).not.toBe(fusionSvg({ id: 'xch_2', from: '#5141D7', to: '#20C6B2', size: 200 }));
    expect(one).not.toMatch(/undefined|NaN/);
  });
  it('gives every star its place for good, inside the sky, and an older one never moves', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `xch_${i}`);
    const spots = skySpots(ids, 340, 240);
    expect(spots.every((s) => s.x > 0 && s.x < 340 && s.y > 0 && s.y < 240)).toBe(true);
    expect(skySpots(ids.slice(0, 6), 340, 240)).toEqual(skySpots(ids.slice(0, 5), 340, 240).concat(skySpots(ids.slice(0, 6), 340, 240)[5]!));
  });
  it('says only the milestones reached, each with its day', () => {
    const at = (country: string, day: number) => ({ country, awardedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z` });
    expect(milestonesOf([])).toEqual([]);
    expect(milestonesOf([at('BR', 2), at('BR', 3)])).toEqual([{ id: 'first', at: '2026-12-02T10:00:00.000Z', country: 'BR' }]);
    const five = milestonesOf([at('FR', 6), at('BR', 2), at('CM', 3), at('JP', 4), at('NZ', 5)]);
    expect(five.map((m) => m.id)).toEqual(['first', 'five', 'regions']);
    expect(five[2]!.country).toBe('FR');
  });
  it('takes a YuhShi as good only when something good was said and nothing worrying', () => {
    const never = ['uncomfortable', 'safety-concern'];
    expect(saidGood(['learned'], never)).toBe(true);
    expect(saidGood([], never)).toBe(false);
    expect(saidGood(['enjoyed', 'safety-concern'], never)).toBe(false);
  });
});
