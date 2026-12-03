/** Rule "share-out" (Master Blueprint L22): every platform has a way, a shape and a limit; members share only their own. */
import { describe, expect, it } from 'vitest';
import { fitFor, partsFor, platformById, platforms, platformsFor, shapeSize } from '../src/platforms';
import { video } from '../src/video';

describe('rule "share-out" (L22)', () => {
  it('gives every platform a way, a known shape, a limit and a direct-posting status', () => {
    const ids = new Set<string>();
    for (const p of platforms.platforms) {
      expect(ids.has(p.id), p.id).toBe(false);
      ids.add(p.id);
      expect(p.ways.length, p.id).toBeGreaterThan(0);
      expect(Object.keys(platforms.shapes), p.id).toContain(p.shape);
      expect(p.maxSeconds, p.id).toBeGreaterThanOrEqual(30);
      expect(['awaiting-review', 'none', 'live'], p.id).toContain(p.direct);
      expect(Object.keys(platforms.safeZones), p.id).toContain(p.shape);
    }
    // A way that always works: somewhere else, through the phone's share sheet.
    expect(platformById('anywhere')?.ways).toContain('sheet');
  });

  it('keeps the locked rules: own videos only, the mark always, never on in-app playback, @username on by default', () => {
    expect(platforms.rules).toMatchObject({ onlyOwn: true, markAlways: true, neverOnInAppPlayback: true, usernameDefault: true });
    // Nothing is live for direct posting until a platform's review passes (owner item 9).
    expect(platforms.platforms.filter((p) => p.direct === 'live')).toEqual([]);
  });

  it('leaves out platforms where they are not available', () => {
    expect(platformsFor('IN').map((p) => p.id)).not.toContain('tiktok');
    expect(platformsFor('NG').map((p) => p.id)).toContain('tiktok');
    for (const p of platforms.platforms) if ('notIn' in p) for (const c of p.notIn as string[]) expect((p as { notInWhy?: Record<string, string> }).notInWhy?.[c], `${p.id} ${c}`).toBeTruthy();
  });

  it('fits the picture without squashing and splits long videos into equal parts within the limit', () => {
    expect(shapeSize('tall', { width: 1280, height: 720 }, 720)).toEqual({ width: 720, height: 1280 });
    expect(shapeSize('original', { width: 1080, height: 1920 }, 720)).toEqual({ width: 720, height: 1280 });
    expect(shapeSize('square', { width: 360, height: 640 }, 720)).toEqual({ width: 360, height: 360 });
    expect(fitFor({ width: 1280, height: 720 }, { width: 720, height: 1280 })).toBe('fill');
    expect(fitFor({ width: 1080, height: 1350 }, { width: 1080, height: 1080 })).toBe('fill');
    expect(fitFor({ width: 720, height: 1280 }, { width: 720, height: 1280 })).toBe('same');
    expect(fitFor({ width: 1000, height: 1100 }, { width: 1000, height: 1000 })).toBe('crop');
    expect(partsFor(45, 60)).toEqual([{ start: 0, end: 45 }]);
    const parts = partsFor(180, 60);
    expect(parts).toHaveLength(3);
    for (const q of parts) expect(q.end - q.start).toBeLessThanOrEqual(60);
    expect(partsFor(170, 60)).toHaveLength(3);
  });

  it('takes the longest Glint and Yarn to every platform', () => {
    const longest = Math.max(...video.formats.filter((f) => f.id !== 'lessons').map((f) => f.maxSeconds));
    for (const p of platforms.platforms) for (const q of partsFor(longest, p.maxSeconds)) expect(q.end - q.start, p.id).toBeLessThanOrEqual(p.maxSeconds);
  });
});
