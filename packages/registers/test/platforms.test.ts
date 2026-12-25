/** Rule "share-out" (Master Blueprint L22): every platform has a way, a shape and a limit; members share only their own. */
import { describe, expect, it } from 'vitest';
import { accountName, directAccounts, directFor, fitFor, partsFor, placesOf, platformById, platforms, platformsFor, shapeSize } from '../src/platforms';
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
      expect(['api', 'none'], p.id).toContain(p.direct);
      expect(Object.keys(platforms.safeZones), p.id).toContain(p.shape);
    }
    // A way that always works: somewhere else, through the phone's share sheet.
    expect(platformById('anywhere')?.ways).toContain('sheet');
  });

  it('keeps the locked rules: own videos only, the mark always, never on in-app playback, @username on by default', () => {
    expect(platforms.rules).toMatchObject({ onlyOwn: true, markAlways: true, neverOnInAppPlayback: true, usernameDefault: true });
    // Direct posting is the member's own videos only, and never with YuhShi library music.
    expect(platforms.rules).toHaveProperty('directOwnOnly');
    expect(platforms.rules).toHaveProperty('directMusic');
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

  it('posts straight to the place chosen where the platform has an official way, and says why where it has none (owner, 2026-12-24)', () => {
    expect(directAccounts.sort()).toEqual(['facebook', 'instagram', 'linkedin', 'threads', 'tiktok', 'x', 'youtube']);
    // Feed, Reels, Stories and Shorts, where each platform has them.
    expect(placesOf('instagram').map((p) => directFor(p)!.place).sort()).toEqual(['reels', 'story']);
    expect(placesOf('facebook').map((p) => directFor(p)!.place).sort()).toEqual(['reels', 'story', 'video']);
    expect(placesOf('youtube').map((p) => directFor(p)!.place).sort()).toEqual(['shorts', 'video']);
    for (const a of directAccounts) {
      const r = (platforms.accounts as unknown as Record<string, { authorize: string; token: string; scopes: string[]; needs: string }>)[a]!;
      expect(r.authorize, a).toMatch(/^https:\/\//);
      expect(r.token, a).toMatch(/^https:\/\//);
      expect(r.scopes.length, a).toBeGreaterThan(0);
      expect(r.needs.length, a).toBeGreaterThan(0);
      expect(accountName(a).length, a).toBeGreaterThan(0);
      expect(placesOf(a).length, a).toBeGreaterThan(0);
    }
    // No official way to post a person's Status or story: the share screen, with the reason.
    for (const id of ['whatsapp-status', 'snapchat-story', 'telegram']) {
      const p = platformById(id)!;
      expect(directFor(p), id).toBeNull();
      expect((p as { directWhy?: string }).directWhy, id).toBeTruthy();
    }
    // Stories stay within the 60 seconds the platforms take.
    for (const id of ['instagram-stories', 'facebook-stories']) expect(platformById(id)!.maxSeconds).toBe(60);
  });
});
