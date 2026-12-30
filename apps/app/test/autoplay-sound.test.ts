/** Rule "autoplay-sound" (rule 50; registers/video.v1.json playback.autoplay): videos open playing, with sound. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { video } from '@yuhshi/registers/video';
import { DEFAULT_PREFS } from '../src/settings';
import { playPlan } from '../src/video-data';

const root = join(__dirname, '..', 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) ? [join(dir, f)] : []));
const read = (f: string) => readFileSync(f, 'utf8');
// Players nobody watches (they only load ahead) and exchange turns, which are small pictures until opened.
const NOT_WATCHED = ['video-ahead.tsx', 'TurnMedia.tsx'];

describe('rule "autoplay-sound"', () => {
  it('nobody starts muted by default', () => {
    expect(DEFAULT_PREFS.videoMuted).toBeUndefined();
    expect(video.playback.startsWithSound).toBe(true);
    expect(video.playback.autoplay.exceptions.map((e) => e.id)).toEqual(['data-saver-lite', 'person-choice', 'device-setting', 'small-pictures', 'mini-player', 'calls', 'quiet-hours']);
  });
  it('every player that people watch starts with sound unless the person chose muted', () => {
    const players = files(root).filter((f) => /useVideoPlayer\(/.test(read(f)) && !NOT_WATCHED.some((n) => f.endsWith(n)));
    expect(players.length).toBeGreaterThanOrEqual(3);
    for (const f of players) {
      const src = read(f);
      // Each player's setup sets muted from the person's choice, never a plain "muted = true".
      const setups = [...src.matchAll(/useVideoPlayer\([^,]+,\s*\(p\)\s*=>\s*\{([\s\S]*?)\n\s*\}\);/g)].map((m) => m[1]!);
      expect(setups.length, f).toBeGreaterThan(0);
      for (const body of setups) {
        expect(body, f).toMatch(/p\.muted = (chosenMute|[a-zA-Z]*[pP]refs\.videoMuted === true)/);
        expect(body, f).not.toMatch(/p\.muted = true/);
      }
    }
  });
  it("the only other muting is the browser refusing sound until the first tap, and the person's own mute", () => {
    const d = read(join(root, 'screens', 'Discover.tsx')) + read(join(root, 'playing.tsx'));
    // Refused by the browser: muted, then sound back at the first tap; never when the person chose muted.
    expect(d).toMatch(/if \(!autoPlay \|\| chosenMute \|\| Platform\.OS !== 'web' \|\| soundAllowed\(\)\) return;/);
    expect(d).toMatch(/onSoundAllowed\(\(\) => \{\s*player\.muted = false;/);
    // The person's mute is remembered (the controls circle and M; no button on the screen since NEW UPDATE).
    expect((d.match(/setPrefs\(\{ videoMuted:/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(d).toContain('testID="video-start-muted"');
  });
  it("the device's reduced data setting shows the still with Play; otherwise nothing waits for a tap", () => {
    const copies = { main: { bytes: 4_000_000, height: 720 }, small: { bytes: 900_000, height: 360 } };
    expect(playPlan(copies, { quality: 'balanced', metered: false, lite: false }).tapFirst).toBe(false);
    expect(playPlan(copies, { quality: 'balanced', metered: false, lite: false, reduced: true }).tapFirst).toBe(true);
  });
});
