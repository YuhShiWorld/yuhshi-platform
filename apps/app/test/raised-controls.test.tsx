/** Sound and Play/Pause beside a video raised above a sheet (owner, 2026-12-25). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const setPrefs = vi.fn(async () => {});
vi.mock('../src/context', () => ({ useApp: () => ({ w: { t: (k: string) => k }, setPrefs }) }));
import { RaisedControls } from '../src/components/RaisedControls';
import type { Handle } from '../src/screens/watch-tools';

afterEach(cleanup);
beforeEach(() => setPrefs.mockClear());

function player(o: { muted?: boolean; playing?: boolean } = {}) {
  const heard = new Map<string, Set<() => void>>();
  const tell = (k: string) => act(() => heard.get(k)?.forEach((f) => f()));
  const p = {
    muted: o.muted ?? false, playing: o.playing ?? true, volume: 1, currentTime: 10, duration: 40, playbackRate: 1, status: 'readyToPlay', timeUpdateEventInterval: 0,
    play() { p.playing = true; tell('playingChange'); },
    pause() { p.playing = false; tell('playingChange'); },
    addListener(k: string, f: () => void) { heard.set(k, (heard.get(k) ?? new Set()).add(f)); return { remove: () => heard.get(k)?.delete(f) }; },
  };
  return p;
}
const show = (p: ReturnType<typeof player>, at: { width: number; centre: number; half: number; foot: number } = { width: 390, centre: 195, half: 60, foot: 240 }) =>
  render(<RaisedControls handle={{ player: p } as unknown as Handle} {...at} />);
const box = (id: string) => screen.getByTestId(id).parentElement!.style;
const name = (id: string) => screen.getByTestId(id).getAttribute('aria-label');

describe('Sound and Play/Pause beside the raised video', () => {
  it('Play/Pause stands left of the picture and Sound right of it, both whole on the screen', () => {
    for (const at of [{ width: 390, centre: 195, half: 60, foot: 240 }, { width: 360, centre: 180, half: 70, foot: 112 }, { width: 768, centre: 384, half: 110, foot: 300 }]) {
      show(player(), at);
      const play = parseFloat(box('raised-play').left), sound = parseFloat(box('raised-sound').left), top = parseFloat(box('raised-sound').top);
      expect(play).toBeGreaterThanOrEqual(0);
      expect(play + 48).toBeLessThanOrEqual(at.centre - at.half);
      expect(sound).toBeGreaterThanOrEqual(at.centre + at.half);
      expect(sound + 48).toBeLessThanOrEqual(at.width);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top + 48).toBeLessThan(at.foot);
      cleanup();
    }
  });
  it('Sound turns the sound off and on, says so, and the choice is remembered', () => {
    const p = player();
    show(p);
    expect(name('raised-sound')).toBe('video.controls.turnSoundOff');
    fireEvent.click(screen.getByTestId('raised-sound'));
    expect(p.muted).toBe(true);
    expect(name('raised-sound')).toBe('video.controls.turnSoundOn');
    expect(setPrefs).toHaveBeenLastCalledWith({ videoMuted: true });
    fireEvent.click(screen.getByTestId('raised-sound'));
    expect(p.muted).toBe(false);
    expect(setPrefs).toHaveBeenLastCalledWith({ videoMuted: false });
  });
  it('Play/Pause pauses and plays, and never touches the sound', () => {
    const p = player();
    show(p);
    fireEvent.click(screen.getByTestId('raised-play'));
    expect(p.playing).toBe(false);
    expect(name('raised-play')).toBe('video.controls.play');
    fireEvent.click(screen.getByTestId('raised-play'));
    expect(p.playing).toBe(true);
    expect(p.muted).toBe(false);
    expect(setPrefs).not.toHaveBeenCalled();
  });
});
