import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parts } from '@yuhshi/tokens';
import { keepPosition, readPositions, RESUME, resumeAt } from '../src/resume';
import { fillFor, isShortStrip, stripHeightFor } from '../src/screens/Discover';

describe('videos fill the screen (owner, 2026-12-17)', () => {
  it('an upright 9:16 video covers a phone edge to edge; a squarer one shows whole on its glow; a wide one never covers', () => {
    expect(fillFor(9 / 16, { width: 390, height: 740 })).toBe('cover');
    expect(fillFor(9 / 16, { width: 360, height: 700 })).toBe('cover');
    expect(fillFor(3 / 4, { width: 390, height: 740 })).toBe('contain');
    expect(fillFor(16 / 9, { width: 390, height: 740 })).toBe('contain');
    expect(fillFor(9 / 16, { width: 1280, height: 800 })).toBe('contain');
    expect(fillFor(9 / 16, { width: 0, height: 0 })).toBe('contain');
  });
});

describe('the wide page strip (L12, 2026-12-18)', () => {
  it('keeps the kind and buttons over a 16:9 video on phones, and moves them off a short strip', () => {
    expect(stripHeightFor(16 / 9, 390)).toBe(219);
    expect(isShortStrip(stripHeightFor(16 / 9, 390), 1)).toBe(false);
    expect(isShortStrip(stripHeightFor(16 / 9, 360), 1)).toBe(false);
    // 200% text in a browser: half the CSS width; on a phone: the same width at twice the text size.
    expect(isShortStrip(stripHeightFor(16 / 9, 195), 1)).toBe(true);
    expect(isShortStrip(stripHeightFor(16 / 9, 390), 2)).toBe(true);
    // A very wide video stays within maxAspect, so its strip is never thinner than that.
    expect(stripHeightFor(4, 390)).toBe(stripHeightFor(2.4, 390));
  });
});

describe("a wide video's page is YouTube's structure in YuhShi's style (owner, 2026-12-18)", () => {
  const discover = readFileSync(join(import.meta.dirname, '..', 'src', 'screens', 'Discover.tsx'), 'utf8');
  const page = discover.slice(discover.indexOf('function WatchPageBelow'), discover.indexOf("/** The wide video's Keep up:"));
  it('reads title, one quiet line, the creator with Keep up and icon actions, the YuhComments card, then full-width videos', () => {
    const order = ['watch-page-title', 'watch-page-line', 'watch-page-who', 'watch-page-actions', 'page-comments', 'watch-page-chips', 'watch-page-list'].map((id) => page.indexOf(`testID="${id}"`));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(page).toMatch(/<IconButton key=\{testID\} icon=\{name\} accessibilityLabel=\{label\}/);
    expect(page).toMatch(/testID="page-comments-first"/);
    expect(page).not.toMatch(/numberOfLines=\{2\}>\{title\}/);
  });
  it('goes past YouTube: hashtags, the creator\'s chips, YuhBits as chapters, captions in any language and the glow', () => {
    for (const id of ['watch-page-hashtags', 'watch-page-searches', 'watch-page-bits', 'watch-page-captions']) expect(page).toContain(`testID="${id}"`);
    expect(discover).toMatch(/function BitRow[\s\S]*?handle\.player\.currentTime = b\.start/);
    expect(discover).toMatch(/page && dark \?[\s\S]*?<AmbientGlow id=\{item\.id\} on=\{!lite\} \/>/);
  });
  it('leaves only the line over the picture while it plays on touch screens', () => {
    expect(parts.watchPage.toolsMs).toBeGreaterThan(0);
    expect(discover).toMatch(/const pageTools = !page \|\| toolsShown \|\| input\.buttons \|\| reader;/);
    expect(discover).toMatch(/!pageTools \? null : shortStrip/);
  });
});

describe('resume where you left (owner, 2026-12-17)', () => {
  const now = Date.UTC(2026, 11, 17);
  it('carries on in videos over a minute, not near the start or the end', () => {
    let p = keepPosition({}, 'vid_a', 192, 754, now);
    expect(resumeAt(p, 'vid_a', 754)).toBe(192);
    p = keepPosition(p, 'vid_a', 750, 754, now);
    expect(resumeAt(p, 'vid_a', 754)).toBeNull();
    expect(resumeAt(keepPosition({}, 'vid_b', 3, 754, now), 'vid_b', 754)).toBeNull();
    expect(resumeAt(keepPosition({}, 'vid_c', 30, 41, now), 'vid_c', 41)).toBeNull();
  });
  it('keeps the newest 50 for 30 days, and reads nothing from a broken value', () => {
    let p = {};
    for (let i = 0; i < 60; i++) p = keepPosition(p, `vid_${i}`, 100, 600, now + i);
    expect(Object.keys(p)).toHaveLength(RESUME.keep);
    expect(resumeAt(p, 'vid_59', 600)).toBe(100);
    expect(resumeAt(p, 'vid_0', 600)).toBeNull();
    expect(readPositions(JSON.stringify(p), now + 31 * 86_400_000)).toEqual({});
    expect(readPositions('not json', now)).toEqual({});
  });
});

describe('End set on the progress line, Discover on its own (owner, 2026-12-18)', () => {
  it('the bottom bar never turns Discover into End set; End set sits at the end of the progress line', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const chrome = readFileSync(join(__dirname, '../src/components/Chrome.tsx'), 'utf8');
    const discover = readFileSync(join(__dirname, '../src/screens/Discover.tsx'), 'utf8');
    expect(chrome).not.toMatch(/tabs\.endSet|endViewerSet|tab-end-set/);
    expect(discover).toContain('testID="video-end-set"');
    // Every progress line (the stage, the wide page and the one under the controls circle) carries it at its end.
    expect(discover.match(/\{lineEnd\}/g)?.length).toBe(3);
  });
});
