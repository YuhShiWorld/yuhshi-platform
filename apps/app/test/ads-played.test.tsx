/** How far a video ad really played (registers/ads.v1.json results.video), counted by the player that shows it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { useWatched } from '../src/components/ad-watched';

const told: Array<{ did: string; step?: number }> = [];
const session = { api: { post: (_: string, b: { did: string }) => (told.push(b), Promise.resolve({ ok: true })) } };
vi.mock('../src/context', () => ({ useApp: () => ({ session }) }));
beforeEach(() => {
  vi.useFakeTimers();
  told.length = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const steps = () => told.filter((x) => x.did === 'played').map((x) => x.step);
function play(length: number, cut: { from?: number; seconds: number } | null = null) {
  let end = () => {};
  const player = { playing: true, currentTime: 0, duration: length, play() {}, pause() {}, addListener: (_: string, fn: () => void) => ((end = fn), { remove() {} }) };
  const Host = () => {
    useWatched(player, 'ash_1', cut);
    return null;
  };
  render(<Host />);
  return { player, end: () => end() };
}
it('tells each step once, and skipping ahead tells none', () => {
  const p = play(8);
  vi.advanceTimersByTime(1000);
  expect(steps()).toEqual([0]);
  // The person jumps to the end: only what really played counts.
  p.player.currentTime = 7.9;
  p.end();
  expect(steps()).toEqual([0]);
  p.player.playing = false;
  vi.advanceTimersByTime(60_000);
  expect(steps()).toEqual([0]);
  p.player.playing = true;
  vi.advanceTimersByTime(6000);
  expect(steps()).toEqual([0, 1, 2, 3, 4]);
  expect(told.filter((x) => x.did === 'watched')).toHaveLength(1);
});
it('goes by the part an ad plays, and its end is an end', () => {
  const p = play(300, { from: 40, seconds: 15 });
  vi.advanceTimersByTime(12_000);
  expect(steps()).toEqual([0, 1, 2, 3]);
  p.end();
  expect(steps()).toEqual([0, 1, 2, 3, 4]);
});
