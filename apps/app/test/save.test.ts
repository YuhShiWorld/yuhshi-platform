/** Create and Save (L27): the still Orbit Mark's size, place and colour on saved photos. */
import { describe, expect, it } from 'vitest';
import { luma, markLayout, markStyle, savedName } from '../src/save/mark';

describe('the still Orbit Mark (L27, L22)', () => {
  it('is 7% of the shorter side, never under 40 or over 120 px, inside the safe zone', () => {
    expect(markLayout(1280, 960).emblem.height).toBe(67);
    expect(markLayout(320, 427).emblem.height).toBe(40);
    expect(markLayout(4000, 3000).emblem.height).toBe(120);
    const L = markLayout(1280, 960);
    expect(L.emblem.x + L.emblem.width).toBeLessThanOrEqual(1280 - 38);
    expect(L.text.y).toBeLessThanOrEqual(960 - 38 + 1);
  });
  it('sits at the reading end: right in English, left in Arabic, and moves to the chosen corner', () => {
    expect(markLayout(1000, 1000).text.align).toBe('right');
    expect(markLayout(1000, 1000, { rtl: true }).emblem.x).toBe(40);
    expect(markLayout(1000, 1000, { corner: 'top-start' }).emblem.y).toBe(40);
  });
  it('uses the emblem for the background under it, unchanged, and names the file without any personal detail', () => {
    expect(markStyle(luma(250, 250, 250)).svg).toContain('#5141D7');
    expect(markStyle(luma(10, 10, 20)).svg).toContain('#8577FF');
    expect(markStyle(1).svg).not.toContain('<title>');
    expect(savedName('photo', new Date('2026-12-02T10:20:30Z'))).toBe('yuhshi-photo-20261202102030.jpg');
  });
});
