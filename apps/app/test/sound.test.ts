/**
 * Rule "sound-first" (registers/universal.v1.json; owner, 2026-12-10): every video starts with its sound across
 * YuhShi; a browser that refuses sound before the first tap gets a muted start that ends at the first tap or key.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import universal from '../../../registers/universal.v1.json';
import videoRegister from '../../../registers/video.v1.json';

const src = join(__dirname, '..', 'src');
const files = (dir: string, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
};
const all = files(src).map((f) => [relative(src, f).split(sep).join('/'), readFileSync(f, 'utf8')] as const);

/** Players nobody hears or that must stay silent (registers/video.v1.json playback.exceptions). */
const EXCEPTIONS = [/^create\//, /^video-length\.ts$/];

describe('rule "sound-first"', () => {
  it('is in the universal register, and the video register starts everything with sound', () => {
    expect(universal.rules.map((r) => r.id)).toContain('sound-first');
    expect(videoRegister.playback.startsWithSound).toBe(true);
    expect(videoRegister.sets.startsMuted).toBe(false);
    expect(videoRegister.sets.autoplay.withSound).toBe(true);
    const video = universal.rules.find((r) => r.id === 'video')!;
    expect(video.rule).not.toMatch(/muted with captions/);
  });

  it('no player starts muted, except where the browser refused sound or a listed exception', () => {
    for (const [f, text] of all) {
      if (EXCEPTIONS.some((e) => e.test(f))) continue;
      // A muted start is only allowed as the browser's refusal, which always hands the sound back.
      if (/\.muted\s*=\s*true/.test(text)) expect(text, f).toContain('onSoundAllowed(');
      expect(text, f).not.toMatch(/\.muted\s*=\s*!\s*sound/);
      expect(text, f).not.toMatch(/useVideoPlayer\([^)]*\)\s*=>\s*\{[^}]*muted\s*=\s*true/);
    }
  });

  it('the other person in a call is heard; only your own picture is muted', () => {
    const now = all.find(([f]) => f === 'screens/Now.tsx')![1];
    expect(now).toMatch(/testID="now-remote"/);
    expect(now).toMatch(/<VideoTile stream=\{remote\}[^>]*muted=\{false\}/);
    expect(now).toMatch(/<VideoTile stream=\{local\} muted /);
  });
});

describe('sound on the web', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('waits for the first tap or key, then gives every muted video its sound back', async () => {
    const m = await import('../src/sound-first');
    expect(m.soundAllowed()).toBe(false);
    const a = vi.fn();
    const b = vi.fn();
    m.onSoundAllowed(a);
    const cancel = m.onSoundAllowed(b);
    cancel();
    expect(a).not.toHaveBeenCalled();
    m.allowSound();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
    expect(m.soundAllowed()).toBe(true);
    // Once allowed, a new video gets its sound at once.
    const c = vi.fn();
    m.onSoundAllowed(c);
    expect(c).toHaveBeenCalledTimes(1);
  });

  it('trusts the browser when it says sound is already allowed', async () => {
    Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: true }, configurable: true });
    try {
      const m = await import('../src/sound-first');
      expect(m.soundAllowed()).toBe(true);
    } finally {
      delete (navigator as unknown as { userActivation?: unknown }).userActivation;
    }
  });
});
