/**
 * Rule "prompts" (registers/universal.v1.json; owner, 2026-12-11): notices over a video are one short line for the one
 * prompt timing (the reaction stamp's), the controls circle lets the video show through with even spacing and
 * controls that stay clear on any picture, and volume has both a slide along the edge and hold and slide on Sound,
 * fitted to each kind of device.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cinemaDark, parts, promptMs, promptTiming } from '@yuhshi/tokens';
import universal from '../../../registers/universal.v1.json';
import { applyVolume, circleAngle, CIRCLE_ORDER, levelOf } from '../src/screens/watch-tools';
import { personalVolume } from '../src/even-volume';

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

describe('volume, with both gestures', () => {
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

  it('slides along the edge on the holding hand’s side, and only there', () => {
    const discover = read('apps', 'app', 'src', 'screens', 'Discover.tsx');
    expect(discover).toMatch(/parts\.volume\.edge/);
    expect(discover).toMatch(/railOnRight \? s\.x0 >= size\.width - strip : s\.x0 <= strip/);
    expect(discover).toMatch(/if \(s\.vol\) \{/);
    expect(parts.volume.edge).toBeLessThanOrEqual(40);
  });

  it('holds and slides on Sound in the circle and on the Sound button where there is no touch', () => {
    const tools = read('apps', 'app', 'src', 'screens', 'watch-tools.tsx');
    expect(tools).toMatch(/it\.key === 'sound' \? \(\s*<VolumeControl/);
    const control = tools.slice(tools.indexOf('export function VolumeControl'), tools.indexOf('export function AmbientGlow'));
    expect(control).toMatch(/V\.holdMs/);
    expect(control).toMatch(/'wheel'/);
    expect(control).toMatch(/ArrowUp/);
    expect(control).toMatch(/accessibilityRole="adjustable"/);
    expect(control).toMatch(/OrbitRing/);
    const discover = read('apps', 'app', 'src', 'screens', 'Discover.tsx');
    expect(discover).toMatch(/input\.buttons && chrome && !covered[\s\S]*testID="video-volume"/);
    expect(discover).toMatch(/e\.key === 'm' \|\| e\.key === 'M'/);
  });

  it('shows Tap for sound as a small speaker icon in the top corner, still named for screen readers (owner, 2026-12-11)', () => {
    const discover = read('apps', 'app', 'src', 'screens', 'Discover.tsx');
    expect(discover).toMatch(/<GlassButton icon="sound-off" size=\{touchTarget\.min\}[^>]*accessibilityLabel=\{w\.t\('viewer\.tapForSound'\)\}[^>]*testID="viewer-tap-sound"/);
    expect(discover).not.toMatch(/label=\{w\.t\('viewer\.tapForSound'\)\}/);
  });

  it('keeps each circle label whole: the chip padding sits outside the label width', () => {
    const tools = read('apps', 'app', 'src', 'screens', 'watch-tools.tsx');
    const label = tools.slice(tools.indexOf('function CircleLabel'), tools.indexOf('export function VolumeControl'));
    expect(label).toMatch(/width: parts\.controlsCircle\.labelWidth \+ pad \* 2/);
  });
});
