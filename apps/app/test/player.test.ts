/**
 * Rule "player-feedback" (registers/universal.v1.json; owner, 2026-12-10): player feedback is symbols only, the
 * controls circle opens on every phone (compact where small), and the old panel never comes back.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parts } from '@yuhshi/tokens';
import universal from '../../../registers/universal.v1.json';
import { circleRadius, circleSize } from '../src/screens/watch-tools';

const src = join(__dirname, '..', 'src');
const files = (dir: string, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
};
const all = files(src).map((f) => [f, readFileSync(f, 'utf8')] as const);

describe('rule "player-feedback"', () => {
  it('is in the universal register', () => {
    expect(universal.rules.map((r) => r.id)).toContain('player-feedback');
  });

  it('no player shows words for play, pause, holding an edge or volume', () => {
    for (const [f, text] of all) {
      // say() puts words over the video; playback state never goes through it.
      expect(text, f).not.toMatch(/say\([^)]*video\.controls\.(play|pause)/);
      expect(text, f).not.toMatch(/'viewer\.(ff|rw|volume)'/);
    }
  });

  it('every player with YuhShi controls uses the shared symbol feedback', () => {
    const discover = readFileSync(join(src, 'screens', 'Discover.tsx'), 'utf8');
    for (const part of ['<PlayPulse', '<PlayResting', '<PlayWaiting', '<PlayPill', 'announcePlayback(']) expect(discover).toContain(part);
  });

  it('the old controls panel is gone everywhere', () => {
    for (const [f, text] of all) {
      expect(text, f).not.toMatch(/ControlsPanel|radialFits|RadialMenu/);
    }
  });
});

describe('the controls circle opens on every phone', () => {
  it('is regular on normal phones and compact on small phones, short video areas and large text', () => {
    expect(circleSize(390, 640, 1)).toBe('regular');
    expect(circleSize(360, 600, 1)).toBe('regular');
    // Measured on the video area: a 390 px phone's video is about 358 px wide, a 360 px phone's about 328.
    expect(circleSize(358, 640, 1)).toBe('regular');
    expect(circleSize(328, 600, 1)).toBe('compact');
    expect(circleSize(390, 460, 1)).toBe('compact');
    expect(circleSize(390, 700, 2)).toBe('compact');
    expect(circleSize(1280, 800, 1)).toBe('regular');
  });

  it('keeps every control inside the video at the smallest sizes', () => {
    const C = parts.controlsCircle;
    for (const [w, h] of [[180, 300], [240, 420], [320, 480], [360, 520], [390, 640], [1280, 720]] as const) {
      const kind = circleSize(w, h, 1);
      const r = circleRadius(w, h, kind);
      const half = (kind === 'compact' ? C.buttonCompact : C.labelWidth) / 2;
      expect(r + half, `${w}×${h}`).toBeLessThanOrEqual(w / 2);
      expect(r * 2, `${w}×${h}`).toBeLessThanOrEqual(h);
    }
    expect(circleRadius(390, 700, 'regular')).toBeGreaterThanOrEqual(C.radiusMin);
    expect(circleRadius(390, 700, 'regular')).toBeLessThanOrEqual(C.radiusMax);
    expect(circleRadius(320, 480, 'compact')).toBeGreaterThanOrEqual(C.compactRadiusMin);
  });

  it('slides to select from a set distance, closes by itself and unlocks only by holding', () => {
    const C = parts.controlsCircle;
    expect(C.aimFrom).toBe(28);
    expect(C.autoCloseMs).toBe(5000);
    expect(C.unlockMs).toBe(700);
    const tools = readFileSync(join(src, 'screens', 'watch-tools.tsx'), 'utf8');
    // Lock: press in starts the hold, letting go cancels it; there is no onPress, so a tap does nothing.
    const locked = tools.slice(tools.indexOf('export function Locked'));
    expect(locked).toMatch(/onPressIn=\{start\}/);
    expect(locked).toMatch(/onPressOut=\{stop\}/);
    expect(locked.slice(0, locked.indexOf('function buzzUnlock'))).not.toMatch(/\sonPress=/);
    // The circle has no Close button of its own: tap outside, Esc, Back or 5 s.
    expect(tools).not.toMatch(/video-controls-close" \/>\s*<GlassButton icon="close"/);
  });
});

describe('the YuhShi Orbit save ring (owner, 2026-12-10, LOCKED)', () => {
  it('saving shows no words on screen: the progress and "Saved" go only to screen readers through the ring', () => {
    for (const [f, text] of all) {
      // Words for saving appear only inside the ring's screen-reader words, never in say(), a toast or a Text.
      for (const m of text.matchAll(/w\.t\('save\.(making|videoSaved)'/g)) {
        const line = text.slice(text.lastIndexOf('\n', m.index) + 1, text.indexOf('\n', m.index));
        expect(line, `${f}: ${line.trim()}`).toMatch(/progress: \(percent: number\) =>|saved: w\.t/);
      }
    }
  });
  it('every Save to phone uses the ring', () => {
    const saves = all.filter(([, t]) => /saveVideo\(\{/.test(t));
    expect(saves.length).toBeGreaterThan(0);
    for (const [f, t] of saves) expect(t, f).toMatch(/OrbitProgress|ring=\{\{ phase: saveRing\.phase/);
  });
  it('every Save to phone stops on a second tap: it runs through useSaveRing and passes the stop signal on (owner, 2026-12-11)', () => {
    const saves = all.filter(([f, t]) => /saveVideo\(\{/.test(t) && !/src\/save\//.test(f));
    expect(saves.length).toBeGreaterThanOrEqual(2);
    for (const [f, t] of saves) {
      expect(t, f).toMatch(/useSaveRing\(w\.t\('save\.stopped'\)\)/);
      expect(t, f).toMatch(/saver\.run\(\(signal, onProgress\) => saveVideo\(\{[^\n]*signal \}\)\)/);
      expect(t, f).toMatch(/w\.t\('save\.stop'\)/);
    }
  });
});


describe('video rail order (owner, 2026-12-17)', () => {
  it('reads YuhLike, YuhComments, YuhShare, YuhSave, YuhGifts, More on every player', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const reg = JSON.parse(readFileSync(resolve(__dirname, '../../../registers/video.v1.json'), 'utf8'));
    expect(reg.playback.rail.order).toEqual(['react', 'comments', 'share', 'save', 'gift', 'more']);
    const src = readFileSync(resolve(__dirname, '../src/screens/Discover.tsx'), 'utf8');
    const rail = src.slice(src.indexOf('testID="video-rail"'), src.indexOf('testID="video-more"'));
    const seen = [...rail.matchAll(/testID="video-(react|comments|share|save|gift)"/g)].map((m) => m[1]);
    expect([...seen, 'more']).toEqual(reg.playback.rail.order);
  });
});
