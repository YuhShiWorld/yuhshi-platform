/**
 * Rule "prompts" (registers/universal.v1.json; owner, 2026-12-11): notices over a video are one short line for the one
 * prompt timing (the reaction stamp's), the controls circle lets the video show through with even spacing and
 * controls that stay clear on any picture, and volume is a ring round Play and Pause, from 0 at the bottom
 * clockwise to 100 at the bottom again, fitted to each kind of device.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cinemaDark, parts, promptMs, promptTiming, space } from '@yuhshi/tokens';
import universal from '../../../registers/universal.v1.json';
import { applyVolume, circleAngle, CIRCLE_ORDER, levelOf } from '../src/screens/watch-tools';
import { personalVolume } from '../src/even-volume';
import { ringFollow, ringLevel, ringSizes } from '../src/screens/VolumeRing';

const root = join(__dirname, '..', '..', '..');
const files = (dir: string, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n === '.next' || n === 'dist') continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
};
const sources = [...files(join(root, 'apps', 'app', 'src')), ...files(join(root, 'apps', 'console', 'components')), ...files(join(root, 'apps', 'site', 'components'))].map((f) => [f, readFileSync(f, 'utf8')] as const);
const read = (...p: string[]) => readFileSync(join(root, ...p), 'utf8');

describe('rule "prompts"', () => {
  it('is in the universal register', () => {
    expect(universal.rules.map((r) => r.id)).toContain('prompts');
  });

  it('every prompt lasts as long as the reaction stamp: one timing, about 1.4 s', () => {
    expect(promptMs).toBe(promptTiming.inMs + promptTiming.holdMs + promptTiming.outMs);
    expect(promptMs).toBe(1400);
    const seal = parts.reactionSeal;
    expect(seal.inMs + seal.holdMs + seal.outMs).toBe(promptMs);
    expect(seal.reducedMs).toBe(promptTiming.reducedMs);
    const P = parts.prompt;
    expect(P.inMs + P.holdMs + P.outMs).toBe(promptMs);
  });

  it('no notice sets its own time on screen', () => {
    for (const [f, text] of sources) {
      // say() takes no time of its own, and nothing clears a notice after a number of its own.
      expect(text, f).not.toMatch(/\bsay\([^;\n]*,\s*\d{3,5}\)/);
      expect(text, f).not.toMatch(/setTimeout\(\(\) => set(Flash|LinkNote|Copied|Saved|Note|Notice|Toast)\w*\((null|false)\), \d{3,5}\)/);
    }
  });

  it('a notice is one short line on a small chip, with the full sentence read out', () => {
    const ui = read('packages', 'ui', 'src', 'components', 'PlayPulse.tsx');
    const prompt = ui.slice(ui.indexOf('export function PlayPrompt'), ui.indexOf('export type SealCue'));
    // One short line; with very large text it wraps once rather than cut the words off.
    expect(prompt).toMatch(/numberOfLines=\{2\}/);
    expect(prompt).toMatch(/announcePlayback\(cue\.said \?\? cue\.text\)/);
    const discover = read('apps', 'app', 'src', 'screens', 'Discover.tsx');
    expect(discover).toContain('<PlayPrompt');
    expect(discover).not.toContain('viewer-flash');
    // The long reasons are read out; the screen shows the short line.
    for (const key of ['video.shareOff', 'video.saveOff', 'save.videoCant', 'save.videoFailed', 'video.dropSoon']) {
      const line = discover.split('\n').find((l) => l.includes(`'${key}Short'`));
      expect(line, key).toBeDefined();
      expect(line, key).toContain('said:');
      expect(line, key).toContain(`'${key}'`);
    }
  });

  it('the sample caption lives only in the preview, never in the apps', () => {
    for (const [f, text] of sources) expect(text, f).not.toMatch(/Exemple de sous-titre|sample caption/i);
  });
});

describe('the controls circle lets the video show through', () => {
  it('has no dark disc and no veil behind it', () => {
    const tools = read('apps', 'app', 'src', 'screens', 'watch-tools.tsx');
    const circle = tools.slice(tools.indexOf('export function ControlsCircle'), tools.indexOf('function CircleButton'));
    expect(circle).not.toMatch(/cinema\.veil/);
    expect(circle).not.toMatch(/left: cx - r, top: cy - r, width: r \* 2/);
  });

  it('spaces the controls evenly however many a video has, speed at the top', () => {
    for (const n of [5, 6, 7, 8]) {
      const angles = Array.from({ length: n }, (_, k) => circleAngle(k, n));
      expect(angles[0]).toBe(-90);
      for (let k = 1; k < n; k++) expect(angles[k]! - angles[k - 1]!).toBeCloseTo(360 / n);
    }
    expect(CIRCLE_ORDER[0]).toBe('speed');
    expect(new Set(CIRCLE_ORDER).size).toBe(CIRCLE_ORDER.length);
  });

  it('every control carries its own contrast: a light rim and a dark halo on strong glass', () => {
    expect(cinemaDark.rim).toMatch(/rgba\(255, 255, 255, 0\.[5-9]/);
    expect(cinemaDark.halo).toMatch(/rgba\(23, 25, 42, 0\.[4-9]/);
    const tools = read('apps', 'app', 'src', 'screens', 'watch-tools.tsx');
    const disc = tools.slice(tools.indexOf('function glassDisc'), tools.indexOf('function CircleLabel'));
    expect(disc).toMatch(/borderColor: cinema\.rim/);
    expect(disc).toMatch(/cinema\.glassStrong/);
    expect(disc).toMatch(/cinema\.halo/);
  });
});

describe('holding the sides of a video', () => {
  it('keeps the touch through a phone browser\'s long press, so hold right fast-forwards and hold left rewinds (owner, 2026-12-11)', () => {
    const discover = read('apps', 'app', 'src', 'screens', 'Discover.tsx');
    const surface = discover.slice(discover.indexOf('const responder = useMemo('), discover.indexOf('// Keyboards (web)'));
    expect(surface).toMatch(/onPanResponderTerminationRequest: \(\) => false/);
    expect(surface).toMatch(/addEventListener\('contextmenu', off\)/);
    // The gesture layer holds the surface and everything on the video, so a swipe from the name or the rail counts too
    // (owner, 2026-12-17); the surface itself keeps the browser's own long press and panning off.
    expect(discover).toMatch(/<View pointerEvents="box-none" style=\{fill\} \{\.\.\.responder\.panHandlers\} testID="video-gestures">\s*<View ref=\{surfaceRef\} style=\{\[fill, Platform\.OS === 'web' \? \(holdSurface as object\) : null\]\}/);
    expect(surface).toMatch(/onMoveShouldSetPanResponderCapture/);
    expect(discover).toMatch(/const holdSurface = \{ touchAction: 'none', userSelect: 'none'/);
    // Right fast-forwards at twice the speed, left rewinds, the middle opens the circle.
    // The one hold rule of every player (owner, 2026-12-23): the sides and their numbers live in `hold-seek.ts` and `parts.scrub`.
    expect(surface).toMatch(/holdZone\(share\)[\s\S]*startHoldSeek\(handle\.player, 'ff'\)[\s\S]*startHoldSeek\(handle\.player, 'rw'\)/);
    const hold = readFileSync(join(__dirname, '..', 'src', 'hold-seek.ts'), 'utf8');
    expect(hold).toMatch(/playbackRate = S\.holdRate[\s\S]*seekBy\(-S\.holdBackSeconds\)/);
    expect([parts.scrub.holdSide, parts.scrub.holdRate, parts.scrub.holdBackSeconds]).toEqual([0.3, 2, 0.5]);
  });
});

describe('volume: the ring round Play and Pause', () => {
  const player = () => ({ muted: false, volume: 1 }) as unknown as Parameters<typeof applyVolume>[0];

  it('sets the person’s own level, and 0 is sound off without losing the level', () => {
    const p = player();
    expect(applyVolume(p, 0.4)).toBeCloseTo(0.4);
    expect(personalVolume()).toBeCloseTo(0.4);
    expect(applyVolume(p, 0)).toBe(0);
    expect(p.muted).toBe(true);
    expect(personalVolume()).toBeCloseTo(0.4);
    expect(applyVolume(p, 2)).toBe(1);
    expect(levelOf(p)).toBe(1);
  });

  it('turns the volume with a ring round Play and Pause, from 0 at the bottom clockwise to 100 at the bottom again (owner, 2026-12-11)', () => {
    // Left of the middle is a quarter, the top half, the right three quarters.
    expect(ringLevel(0, 1)).toBeCloseTo(0);
    expect(ringLevel(-1, 0)).toBeCloseTo(0.25);
    expect(ringLevel(0, -1)).toBeCloseTo(0.5);
    expect(ringLevel(1, 0)).toBeCloseTo(0.75);
    // A drag never jumps across the bottom.
    expect(ringFollow(0.97, 0.02)).toBe(1);
    expect(ringFollow(0.03, 0.98)).toBe(0);
    expect(ringFollow(0.4, 0.45)).toBe(0.45);
    // It sits just outside Play and Pause, inside the controls round it.
    const { mid, touch } = ringSizes(parts.controlsCircle.centre);
    expect(mid).toBeGreaterThan(parts.controlsCircle.centre / 2);
    expect(mid + parts.volume.knob / 2).toBeLessThan(parts.controlsCircle.compactRadiusMin - parts.controlsCircle.buttonCompact / 2);
    expect(touch).toBeLessThanOrEqual(parts.controlsCircle.compactRadiusMin - parts.controlsCircle.buttonCompact / 2 + 1);
    const ring = read('apps', 'app', 'src', 'screens', 'VolumeRing.tsx');
    expect(ring).toMatch(/from="bottom"/);
    expect(ring).toMatch(/'wheel'/);
    expect(ring).toMatch(/ArrowUp/);
    expect(ring).toMatch(/accessibilityRole="adjustable"/);
    const tools = read('apps', 'app', 'src', 'screens', 'watch-tools.tsx');
    expect(tools).toMatch(/fixedVolume \|\| !ringFits \? null : \(\s*<Animated\.View[\s\S]*<VolumeRing/);
    // The ring always fits the regular and compact circles; only a squeezed one (very large zoom) leaves it out.
    const C = parts.controlsCircle;
    expect(mid + parts.volume.knob / 2 + space.xs + C.button / 2).toBeLessThanOrEqual(C.radiusMin);
    expect(mid + parts.volume.knob / 2 + space.xs + C.buttonCompact / 2).toBeLessThanOrEqual(C.compactRadiusMin);
  });

  it('leaves Sound as plain on and off, with no volume on it and none along the edge (owner, 2026-12-11)', () => {
    const tools = read('apps', 'app', 'src', 'screens', 'watch-tools.tsx');
    expect(tools).not.toMatch(/VolumeControl/);
    const discover = read('apps', 'app', 'src', 'screens', 'Discover.tsx');
    expect(discover).not.toMatch(/VolumeControl|s\.vol\b|parts\.volume\.(edge|travel)/);
    expect(parts.volume).not.toHaveProperty('edge');
    expect(parts.volume).not.toHaveProperty('holdMs');
    // No sound button on the screen (NEW UPDATE, owner 2026-12-18): only the controls circle and M.
    expect(discover).not.toMatch(/testID="video-volume"/);
    expect(discover).toMatch(/e\.key === '\+'/);
    expect(discover).toMatch(/e\.key === 'm' \|\| e\.key === 'M'/);
  });

  it('has no Tap for sound button: the symbol shows for a moment and screen readers hear it (NEW UPDATE, owner 2026-12-18)', () => {
    const discover = read('apps', 'app', 'src', 'screens', 'Discover.tsx');
    expect(discover).not.toMatch(/testID="viewer-tap-sound"/);
    expect(discover).toMatch(/setBlocked\(true\);\s*showPill\(\{ icon: 'sound-off' \}\);\s*announcePlayback\(w\.t\('viewer\.tapForSound'\)\);/);
  });

  it('makes the ring read as volume: a speaker where 0 and 100 meet, and the level in the middle while it turns (owner, 2026-12-11)', () => {
    const tools = read('apps', 'app', 'src', 'screens', 'watch-tools.tsx');
    expect(tools).toMatch(/mark=\{markFits\}/);
    expect(tools).toMatch(/testID="video-volume-readout"/);
    expect(tools).toMatch(/setTimeout\(\(\) => setReadout\(null\), promptMs\)/);
    // The speaker fits under the ring in the regular circle, clear of the controls round it.
    const { mid } = ringSizes(parts.controlsCircle.centre);
    const C = parts.controlsCircle;
    expect(mid + parts.volume.knob / 2 + space.xxs + parts.volume.mark + space.xs).toBeLessThanOrEqual(C.radiusMin - C.button / 2);
    // The level shows once, in the middle: no percent pill at the top as well while the ring turns.
    const discover = read('apps', 'app', 'src', 'screens', 'Discover.tsx');
    expect(discover).not.toMatch(/onLevel/);
    expect(tools).not.toMatch(/onLevel/);
  });

  it('keeps each circle label whole: the chip padding sits outside the label width', () => {
    const tools = read('apps', 'app', 'src', 'screens', 'watch-tools.tsx');
    const label = tools.slice(tools.indexOf('function CircleLabel'), tools.indexOf('export function AmbientGlow'));
    expect(label).toMatch(/width: parts\.controlsCircle\.labelWidth \+ pad \* 2/);
  });
});
