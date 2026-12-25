/** YuhDuet: both people the same size, and off until the creator says yes. */
import { describe, expect, it } from 'vitest';
import { cover, duetFrame, duets, layoutsFor } from '../src/duets';
import { video } from '../src/video';

describe('YuhDuet', () => {
  it('shows both people at exactly the same size, the first video first', () => {
    for (const aspect of [9 / 16, 1, 16 / 9]) for (const layout of layoutsFor(aspect)) {
      const f = duetFrame(aspect, layout);
      expect([f.first.w, f.first.h]).toEqual([f.you.w, f.you.h]);
      expect(f.first).toMatchObject({ x: 0, y: 0 });
      expect(f.you.x + f.you.w).toBe(f.width);
      expect(f.you.y + f.you.h).toBe(f.height);
      // Always upright or square: it lives in Glints, and every encoder takes even sizes.
      expect(f.width / f.height).toBeLessThan((video as unknown as { sections: { wideFrom: number } }).sections.wideFrom);
      expect(f.width % 2 + f.height % 2).toBe(0);
      expect(Math.max(f.width, f.height)).toBeLessThanOrEqual(video.posting.maxSidePx);
    }
    expect(layoutsFor(16 / 9)).toEqual(['stacked']);
  });
  it('fills a box without stretching', () => {
    const c = cover(1080, 1920, { w: 720, h: 640 });
    expect(c.w / c.h).toBeCloseTo(720 / 640);
    expect(c.x).toBeCloseTo(0);
  });
  it('is off by default and only from YuhGlints', () => {
    expect(duets.onByDefault).toBe(false);
    expect(duets.formats).toEqual(['glints']);
    expect(duets.name).toBe('YuhDuet');
  });
});
