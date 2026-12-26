import { describe, expect, it } from 'vitest';
import universal from '../../../registers/universal.v1.json';
import { centreOf, cells, designOf, placeAt, quilt, QUILT_PLACES, quiltMissions, quiltSvg, type QuiltDesign } from '../src/quilt';

const look = { hues: ['#112233', '#445566'], light: '#ffffff', dark: '#000000', line: '#cccccc', ink: '#111111' };
describe('rule "quilt"', () => {
  it('is in the shared rules', () => {
    expect(universal.rules.map((r) => r.id)).toContain('quilt');
  });
  it('gives every patch its own place, from the middle outwards, and finds it again under a finger', () => {
    expect(cells).toHaveLength(QUILT_PLACES);
    expect(new Set(cells.map(String)).size).toBe(QUILT_PLACES);
    for (let i = 0; i < QUILT_PLACES; i++) {
      const [u, v] = centreOf(i);
      expect(Math.max(Math.abs(u), Math.abs(v))).toBeLessThan(1);
      expect(placeAt(0.5 + u * 0.485, 0.5 + v * 0.485)).toBe(i);
    }
    expect(placeAt(0.01, 0.01)).toBeNull();
  });
  it('draws every picture whole, with only the patches given', () => {
    for (const d of quilt.designs as QuiltDesign[]) {
      const svg = quiltSvg(d, [{ place: 0, hue: 1, mission: quiltMissions[0]! }], look, 300);
      expect(svg).not.toMatch(/NaN|undefined|%/);
      expect(svg.match(/stroke-dasharray/g)).toHaveLength(1);
    }
    expect([1, 2, 5].map(designOf)).toEqual(['sunrise', 'rosette', 'sunrise']);
  });
});
