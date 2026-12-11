/**
 * Tap to save, tap again to stop (owner, 2026-12-11: "So tap to save, tap again to stop save. This is to ensure people
 * dont save by mistake all the time"): a tap while the Orbit ring fills stops the copy, the ring resets and nothing is
 * kept; a stopped save never comes back to the ring.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import * as ui from '@yuhshi/ui';
import { useSaveRing, type SaveRun } from '../src/save/use-save-ring';
import type { SaveVideoResult } from '../src/save/save-video';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A save that waits until the test ends it, and reports whether it was asked to stop. */
function pending() {
  let finish: (r: SaveVideoResult) => void = () => {};
  let signal: AbortSignal | null = null;
  let progress: (k: number) => void = () => {};
  const run: SaveRun = (s, onProgress) => {
    signal = s;
    progress = onProgress;
    return new Promise((r) => (finish = r));
  };
  return { run, finish: (r: SaveVideoResult) => finish(r), progress: (k: number) => progress(k), get signal() { return signal; } };
}

describe('tap to save, tap again to stop', () => {
  it('the first tap starts the ring and follows the progress', async () => {
    const { result } = renderHook(() => useSaveRing('Saving stopped'));
    const p = pending();
    let done: Promise<SaveVideoResult | null> = Promise.resolve(null);
    act(() => {
      done = result.current.run(p.run);
    });
    expect(result.current.ring.phase).toBe('saving');
    expect(result.current.saving).toBe(true);
    act(() => p.progress(0.4));
    expect(result.current.ring.progress).toBe(0.4);
    await act(async () => {
      p.finish('saved');
      expect(await done).toBe('saved');
    });
    expect(result.current.ring.phase).toBe('saved');
  });

  it('a second tap while it fills stops it: the signal aborts, the ring resets and screen readers hear it stopped', async () => {
    const said = vi.spyOn(ui, 'announcePlayback').mockImplementation(() => {});
    const { result } = renderHook(() => useSaveRing('Saving stopped'));
    const p = pending();
    let first: Promise<SaveVideoResult | null> = Promise.resolve(null);
    act(() => {
      first = result.current.run(p.run);
    });
    act(() => p.progress(0.6));
    let second: SaveVideoResult | null = 'saved';
    await act(async () => {
      second = await result.current.run(pending().run);
    });
    expect(second).toBeNull();
    expect(p.signal?.aborted).toBe(true);
    expect(result.current.ring).toEqual({ phase: 'idle', progress: 0 });
    expect(said).toHaveBeenCalledWith('Saving stopped');
    // The stopped save winding down never moves the ring again, even if it reports progress or an ending.
    act(() => p.progress(0.9));
    await act(async () => {
      p.finish('stopped');
      expect(await first).toBeNull();
    });
    expect(result.current.ring).toEqual({ phase: 'idle', progress: 0 });
  });

  it('after a stop the next tap starts a fresh save', async () => {
    vi.spyOn(ui, 'announcePlayback').mockImplementation(() => {});
    const { result } = renderHook(() => useSaveRing('Saving stopped'));
    const a = pending();
    act(() => void result.current.run(a.run));
    act(() => result.current.stop());
    const b = pending();
    let done: Promise<SaveVideoResult | null> = Promise.resolve(null);
    act(() => {
      done = result.current.run(b.run);
    });
    expect(result.current.ring.phase).toBe('saving');
    expect(b.signal?.aborted).toBe(false);
    // The old one finishing late does not touch the new ring.
    await act(async () => a.finish('saved'));
    expect(result.current.ring.phase).toBe('saving');
    await act(async () => {
      b.finish('failed');
      expect(await done).toBe('failed');
    });
    expect(result.current.ring.phase).toBe('failed');
  });

  it('taps during the short Saved ending do nothing', async () => {
    const { result } = renderHook(() => useSaveRing('Saving stopped'));
    const a = pending();
    let done: Promise<SaveVideoResult | null> = Promise.resolve(null);
    act(() => {
      done = result.current.run(a.run);
    });
    await act(async () => {
      a.finish('saved');
      await done;
    });
    const b = pending();
    let again: SaveVideoResult | null = 'saved';
    await act(async () => {
      again = await result.current.run(b.run);
    });
    expect(again).toBeNull();
    expect(b.signal).toBeNull();
    expect(result.current.ring.phase).toBe('saved');
    act(() => result.current.settle());
    expect(result.current.ring.phase).toBe('idle');
  });
});
