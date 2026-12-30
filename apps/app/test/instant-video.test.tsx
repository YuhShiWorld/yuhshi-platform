/**
 * Rule "instant-video" (owner, 2026-12-30: "When you swipe for next video or so, there is a quick play loader before shows and
 * delay screen", "Even when you pause or replay after pause, there is a quick loader", "surpass YouTube experience",
 * "applicable through out YuhShi ecosystem").
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parts } from '@yuhshi/tokens';
import { PlayWaiting } from '@yuhshi/ui';
import { video } from '@yuhshi/registers/video';

const src = join(__dirname, '..', 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : /\.tsx?$/.test(n) ? [join(dir, n)] : []));
const read = (...p: string[]) => readFileSync(join(src, ...p), 'utf8');

afterEach(() => vi.useRealTimers());

describe('the waiting ring means waiting', () => {
  it('shows only once a wait has lasted, and goes at once', () => {
    vi.useFakeTimers();
    expect(parts.playPulse.waitAfterMs).toBe(video.playback.instant.ringAfterMs);
    const r = render(<PlayWaiting on />);
    act(() => void vi.advanceTimersByTime(parts.playPulse.waitAfterMs - 20));
    expect(r.queryByTestId('play-waiting')).toBeNull();
    act(() => void vi.advanceTimersByTime(40));
    expect(r.queryByTestId('play-waiting')).not.toBeNull();
    r.rerender(<PlayWaiting on={false} />);
    expect(r.queryByTestId('play-waiting')).toBeNull();
  });
  it('a tap on pause or play draws no ring, only its symbol, for less than half a second', () => {
    const ui = readFileSync(join(__dirname, '../../../packages/ui/src/components/PlayPulse.tsx'), 'utf8');
    const pulse = ui.slice(ui.indexOf('export function PlayPulse'), ui.indexOf('/** Paused: a small calm play disc'));
    expect(pulse).toContain('name={shown.glyph}');
    expect(pulse).not.toMatch(/Ring|Circle|trace/);
    expect(parts.playPulse.showMs).toBeLessThan(500);
  });
});

describe('the player that gets a video ready is the one that plays it', () => {
  it('in the viewer and in the YuhYarn player', () => {
    expect(read('screens', 'Discover.tsx')).toMatch(/<VideoDeck now=\{item\}/);
    expect(read('screens', 'YarnPlayer.tsx')).toMatch(/<VideoDeck now=/);
    // Nothing loads a video ahead in a player that is thrown away.
    for (const f of files(src)) expect(readFileSync(f, 'utf8'), f).not.toMatch(/<Warm\b/);
  });
  it('nothing is loaded ahead on YuhShi Lite or with Data Saver, and the next ones wait until this one can play', () => {
    const deck = read('video-deck.tsx');
    expect(deck).toContain("const off = lite || prefs.videoQuality === 'data-saver' || reduced;");
    expect(deck).toMatch(/ready === now\.id/);
    expect(deck).toMatch(/metered \? 1 : 2/);
  });
  it('every video in a browser plays inside its page, never in the phone\'s own full screen', () => {
    for (const f of files(src)) {
      const views = [...readFileSync(f, 'utf8').matchAll(/<VideoView\s([\s\S]*?)\/>/g)].map((m) => m[1]!);
      // The deck's view on phones has no page to stay in.
      for (const v of views) if (!v.includes('style={whole}')) expect(v, f).toContain('playsInline');
    }
  });
});
