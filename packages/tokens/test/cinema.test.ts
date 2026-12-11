import { describe, expect, it } from 'vitest';
import { cinemaDark, cinemaFor, cinemaLight, contrastRatio } from '../src';

/** Blends an rgba() colour over a solid hex and returns the hex seen. */
function over(rgba: string, base: string): string {
  const m = rgba.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
  if (!m) return rgba;
  const a = m[4] === undefined ? 1 : Number(m[4]);
  const mix = [Number(m[1]), Number(m[2]), Number(m[3])].map((c, i) => Math.round(c * a + [r, g, b][i]! * (1 - a)));
  return `#${mix.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

describe('viewing colours follow the theme (owner, 2026-12-03)', () => {
  it('picks the set for each theme', () => {
    expect(cinemaFor('light')).toBe(cinemaLight);
    expect(cinemaFor('dark')).toBe(cinemaDark);
    expect(Object.keys(cinemaLight).sort()).toEqual(Object.keys(cinemaDark).sort());
  });

  it('light: ink stays readable on glass and scrims over any video, black or white', () => {
    const c = cinemaLight;
    for (const video of ['#000000', '#FFFFFF', '#808080']) {
      for (const behind of [c.glass, c.glassStrong, c.scrim, c.tealGlass]) {
        expect(contrastRatio(c.ink, over(behind, video))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('dark: strong glass and scrims stay readable over any video', () => {
    // Dark see-through glass (0.42) and teal glass rely on blur and a text shadow over bright video; raised to the owner.
    const c = cinemaDark;
    for (const video of ['#000000', '#FFFFFF', '#808080']) {
      for (const behind of [c.glassStrong, c.scrim]) {
        expect(contrastRatio(c.ink, over(behind, video))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps ink readable on the stage background and solid glass', () => {
    for (const c of [cinemaLight, cinemaDark]) {
      expect(contrastRatio(c.ink, c.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.ink, c.glassSolid)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.inkSoft.startsWith('#') ? c.inkSoft : over(c.inkSoft, c.background), c.background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('captions over video (owner, 2026-12-11: clean YouTube style)', () => {
  it('white and key words stay readable against the shadow over any video, white even against the faint halo over white', async () => {
    const { captionColors: c } = await import('../src');
    for (const video of ['#000000', '#FFFFFF', '#808080', c.key]) {
      expect(contrastRatio(c.ink, over(c.edge, video))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.ink, over(c.halo, video))).toBeGreaterThanOrEqual(4.5);
      // Key words are edged like every word: the tight edge keeps them clear over any picture, their own colour too.
      expect(contrastRatio(c.key, over(c.edge, video))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('key words are a YuhShi brand colour, clearly apart from the white words (owner, 2026-12-11)', async () => {
    const { captionColors: c, brand } = await import('../src');
    expect(Object.values(brand)).toContain(c.key);
    expect(contrastRatio(c.key, c.ink)).toBeGreaterThanOrEqual(2);
  });

  it('the shadow is neutral black, never tinted', async () => {
    const { captionColors: c } = await import('../src');
    for (const shadow of [c.edge, c.halo]) expect(shadow).toMatch(/^rgba\(0, 0, 0, 0\.\d+\)$/);
  });

  it('caption sizes come from the locked type scale, semibold, 16 on phones (owner, 2026-12-11: "a little big")', async () => {
    const { typography, typeScale } = await import('../src');
    const sizes: number[] = Object.values(typeScale).map((t) => t.fontSize);
    for (const k of ['video.caption', 'video.captionSmall', 'video.captionWide', 'video.captionLarge'] as const) {
      expect(sizes).toContain(typography[k].fontSize);
      expect(typography[k].fontWeight).toBe(600);
    }
    expect(typography['video.captionSmall'].fontSize).toBeLessThan(typography['video.caption'].fontSize);
    expect(typography['video.caption'].fontSize).toBeLessThan(typography['video.captionWide'].fontSize);
    expect(typography['video.captionWide'].fontSize).toBeLessThan(typography['video.captionLarge'].fontSize);
    expect(typography['video.caption'].fontSize).toBe(typeScale.bodyLarge.fontSize);
  });
});
