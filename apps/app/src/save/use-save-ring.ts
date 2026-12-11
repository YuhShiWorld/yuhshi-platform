import { useCallback, useRef, useState } from 'react';
import { announcePlayback, type OrbitPhase } from '@yuhshi/ui';
import type { SaveVideoResult } from './save-video';

/**
 * Tap to save, tap again to stop (owner, 2026-12-11: "So tap to save, tap again to stop save. This is to ensure people
 * dont save by mistake all the time"). Every Save to phone with the YuhShi Orbit ring runs through this: the first tap
 * starts the copy and fills the ring; a tap while the ring is filling stops it at once, the ring goes back to the plain
 * icon and nothing is downloaded or kept. While saving, screen readers call the button "Stop saving"; when it stops
 * they hear that it stopped. Taps during the short Saved or failed ending do nothing.
 */
export type SaveRing = { phase: OrbitPhase; progress: number };
const IDLE: SaveRing = { phase: 'idle', progress: 0 };

export type SaveRun = (signal: AbortSignal, onProgress: (k: number) => void) => Promise<SaveVideoResult>;

export function useSaveRing(stoppedWords: string) {
  const [ring, setRing] = useState<SaveRing>(IDLE);
  // The save being made now; a stopped or older save never touches the ring again.
  const current = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    const c = current.current;
    if (!c) return;
    current.current = null;
    c.abort();
    setRing(IDLE);
    announcePlayback(stoppedWords);
  }, [stoppedWords]);

  /** Starts a save, or stops the one being made. Returns how a started save ended, or null when nothing more is to be said. */
  const run = useCallback(
    async (save: SaveRun): Promise<SaveVideoResult | null> => {
      if (current.current) {
        stop();
        return null;
      }
      if (ring.phase !== 'idle') return null;
      const c = new AbortController();
      current.current = c;
      setRing({ phase: 'saving', progress: 0 });
      const r = await save(c.signal, (k) => {
        if (current.current === c) setRing({ phase: 'saving', progress: k });
      });
      if (current.current !== c) return null;
      current.current = null;
      if (r === 'stopped') {
        setRing(IDLE);
        return null;
      }
      setRing(r === 'saved' ? { phase: 'saved', progress: 1 } : (x) => ({ ...x, phase: 'failed' }));
      return r;
    },
    [ring.phase, stop],
  );

  const settle = useCallback(() => setRing(IDLE), []);
  return { ring, saving: ring.phase === 'saving', run, stop, settle };
}
