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

describe("a wide video's page is YouTube's structure in YuhShi's style (NEW UPDATE, owner 2026-12-18)", () => {
  const discover = readFileSync(join(import.meta.dirname, '..', 'src', 'screens', 'Discover.tsx'), 'utf8');
  const page = discover.slice(discover.indexOf('function WatchPageBelow'), discover.indexOf("/** The wide video's Keep up:"));
  it('reads kind, hashtags, title, one quiet line, the creator and Keep up, the action bar, the YuhComments card, the chips, then the next videos', () => {
    const order = ['watch-page-kind', 'watch-page-hashtags', 'watch-page-title', 'watch-page-line', 'watch-page-who', 'watch-page-actions', 'page-comments', 'watch-page-chips', 'watch-page-list'].map((id) => page.indexOf(`testID="${id}"`));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Nothing off the screen (owner, 2026-12-22): no sideways row; the actions share the width as one bar.
    expect(page).not.toMatch(/<ScrollView horizontal[^>]*testID="watch-page-who"/);
    expect(page).toMatch(/<PageAction icon="rail-react"/);
    // The title is two lines, then the details (YouTube's); hashtags are one small line above it, not chips.
    expect(page).toMatch(/numberOfLines=\{2\} testID="watch-page-title-words"/);
    expect(page).not.toMatch(/label: t === item.topic \? topicName\(t\) : `#\$\{t\}`/);
    // The list goes on as you scroll: no Previous or Next buttons; Back to top once a screen down.
    expect(page).not.toMatch(/watch-page-previous|watch-page-next/);
    expect(page).toMatch(/void growList\(\)/);
    expect(page).toContain('<BackToTop');
    // The YuhComments card cycles the top few, with dots; YouTube's Top.
    expect(page).toMatch(/comments\?order=top/);
    expect(page).toContain('testID="page-comments-dots"');
    // Gone: the creator's search chips, the YuhBit time chips and the captions choice on the page.
    expect(page).not.toMatch(/watch-page-searches|watch-page-bits|watch-page-captions"/);
    // Hold a next video's picture to save it to Watch later.
    expect(page).toMatch(/onLongPress=\{onLater\}/);
  });
  it('keeps only the line over the picture while it plays: everything else fades after toolsMs and comes back with a tap', () => {
    expect(parts.watchPage.toolsMs).toBe(2500);
    expect(discover).toMatch(/const pageTools = !page \|\| toolsShown \|\| \(reader && Platform\.OS !== 'web'\);/);
    expect(discover).toMatch(/style=\{fadeStyle\(pageTools\)\}/);
    expect(discover).toMatch(/setToolsPoke\(\(n\) => n \+ 1\)/);
  });
  it('never swipes to the next video on the page, and the bottom bar steps aside while it plays', () => {
    expect(discover).toMatch(/if \(page\) return;/);
    expect(discover).toMatch(/if \(page && vertical\) return false;/);
    const shell = readFileSync(join(import.meta.dirname, '..', 'src', 'screens', 'Shell.tsx'), 'utf8');
    expect(shell).toMatch(/\(plainBar && !wide && viewerOn\) \? null : <TabBar/);
  });
  it('fills the screen itself where the browser refuses its own full screen, turned on an upright phone', () => {
    expect(discover).toMatch(/setOwn\(true\);\s*setFull\(true\);/);
    expect(discover).toMatch(/function ownFull\(turned: boolean/);
    expect(discover).toMatch(/if \(turned\) gs = \{ \.\.\.gs, dx: gs\.dy, dy: -gs\.dx/);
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
    // Every progress line (the stage upright and sideways, the wide page and the one under the controls circle) carries it at its end.
    expect(discover.match(/\{lineEnd\}/g)?.length).toBe(4);
  });
});

describe('minimal zones and sideways full screen (NEW UPDATE, owner 2026-12-22)', () => {
  const discover = readFileSync(join(import.meta.dirname, '..', 'src', 'screens', 'Discover.tsx'), 'utf8');
  it('one setting drives every player: a short rail with no gaps, a packed words zone and a shade only as tall as the words', () => {
    expect(parts.rail.icon).toBe(28);
    expect(parts.videoZones.railGap).toBe(0);
    expect(parts.videoZones.captionLines).toBe(2);
    expect(discover).toMatch(/gap: parts\.videoZones\.railGap/);
    expect(discover).toMatch(/lines=\{parts\.videoZones\.captionLines\} expands/);
    expect(discover).toMatch(/zoneScrim\(cinema, zoneTall \+ barInset \+ parts\.videoZones\.scrimPad\)/);
    // The fitted shade is fixed to the foot, never `fill` with its top cleared (it hung from the top with a hard edge).
    expect(discover).toMatch(/const foot = \{ position: 'absolute' as const, start: 0, end: 0, bottom: 0, height \};/);
    expect(discover).not.toMatch(/\[fill, !page && zoneTall/);
  });
  it('sideways: the line across the foot, then who and the title, More like this, and the reactions in one row that fades in play', () => {
    const at = discover.indexOf('testID="video-zone-sideways"');
    expect(at).toBeGreaterThan(0);
    const zone = discover.slice(at, discover.indexOf(') : (', at));
    const order = ['<Progress', 'testID="video-sideways-row"', 'testID="video-sideways-who"', '<SimilarLine', '{rail}'].map((x) => zone.indexOf(x));
    expect(order.every((x) => x > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(zone).toMatch(/fadeStyle\(sideTools\)/);
    expect(discover).toMatch(/flexDirection: sideways \? 'row' : 'column'/);
    expect(parts.videoZones.sidewaysFadeMs).toBe(3000);
  });
  it('the kind label is a step smaller, on the line of Market, the bell and search, with a full touch area', () => {
    expect(discover).toMatch(/const variant = compact \? 'body\.primary' : 'heading\.card';/);
    expect(discover).toMatch(/minHeight: touchTarget\.min, justifyContent: 'center' \}\)\}\s*testID="video-kind-word"/);
    expect(discover).toMatch(/flexWrap: playing \? 'nowrap' : 'wrap', alignItems: 'center'/);
  });
});

describe('scrubbing and fading (owner, 2026-12-23)', () => {
  it('reads a finger along the line as drawn, and down it where the video is turned on its side', async () => {
    const { scrubShare } = await import('../src/screens/Discover');
    expect(scrubShare({ left: 20, top: 300, width: 200, height: 32 }, 120, 310)).toBeCloseTo(0.5);
    expect(scrubShare({ left: 100, top: 40, width: 32, height: 400 }, 110, 340)).toBeCloseTo(0.75);
    expect(scrubShare({ left: 20, top: 300, width: 200, height: 32 }, 900, 310)).toBe(1);
    expect(scrubShare({ left: 20, top: 300, width: 200, height: 32 }, -5, 310)).toBe(0);
  });
  it('keeps one drag through the clock\'s redraws, fades sideways details on the web too and folds faded rows away', async () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'screens', 'Discover.tsx'), 'utf8');
    const progress = src.slice(src.indexOf('function Progress('));
    expect(progress).toMatch(/PanResponder\.create\([\s\S]*?\n    \[\],\n/);
    expect(src).toContain("const sideTools = !sideways || toolsShown || (reader && Platform.OS !== 'web');");
    expect(src).toContain('fadeStyle(pageTools), pageTools ? null : away]');
    expect(src).toContain('fadeStyle(sideTools), sideTools ? null : away]');
    expect(src).toContain('if (toolsAway.current) return;');
  });
});

