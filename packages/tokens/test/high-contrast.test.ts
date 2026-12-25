/** High contrast (Settings › Display): every word at 7:1 or more on every background, every edge at 4.5:1. */
import { describe, expect, it } from 'vitest';
import { contrastRatio, highContrastThemes } from '../src';

describe('high contrast', () => {
  for (const t of Object.values(highContrastThemes)) {
    it(`${t.name}: words and edges`, () => {
      for (const bg of Object.values(t.background)) {
        const words = [...Object.values(t.text), t.brand.text, t.connection.text, t.pulse.text, t.horizon.text, t.orbit.text, ...Object.values(t.state).map((s) => s.text)];
        for (const c of words) expect(contrastRatio(c, bg), `${c} on ${bg}`).toBeGreaterThanOrEqual(7);
        for (const c of Object.values(t.border)) expect(contrastRatio(c, bg)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrastRatio(t.selected.text, t.selected.fill)).toBeGreaterThanOrEqual(7);
    });
  }
});
