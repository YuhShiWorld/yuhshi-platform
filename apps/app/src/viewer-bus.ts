/**
 * What the bottom bar and the video viewer tell each other (owner, 2026-12-03 and 2026-12-08): while a set plays,
 * Discover becomes End Set; other screens can ask the viewer for a set (from Keep Ups, a person's YuhYarns, or a
 * country found in Search or World).
 */
import { useEffect, useState } from 'react';

export type WatchRequest = { kind: 'keep-up' } | { kind: 'country'; country: string } | { kind: 'mine'; id: string } | { kind: 'yarns'; userId: string };

type State = { playing: boolean };
let state: State = { playing: false };
let endSet: (() => void) | null = null;
let pending: WatchRequest | null = null;
const listeners = new Set<() => void>();
const requestListeners = new Set<(r: WatchRequest) => void>();

function emit() {
  listeners.forEach((l) => l());
}

/** The viewer says whether a video is on screen, and how to end the set. */
export function setViewer(playing: boolean, onEnd: (() => void) | null): void {
  endSet = onEnd;
  if (state.playing !== playing) {
    state = { playing };
    emit();
  }
}

export function endViewerSet(): void {
  endSet?.();
}

export function useViewerPlaying(): boolean {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return state.playing;
}

/** Asks the viewer for a set; it is kept until the viewer is open to take it. */
export function requestWatch(r: WatchRequest): void {
  pending = r;
  requestListeners.forEach((l) => l(r));
}

export function useWatchRequests(on: (r: WatchRequest) => void): void {
  useEffect(() => {
    if (pending) {
      const r = pending;
      pending = null;
      on(r);
    }
    const l = (r: WatchRequest) => {
      pending = null;
      on(r);
    };
    requestListeners.add(l);
    return () => void requestListeners.delete(l);
  }, [on]);
}

/** The format Post a video opens with, when started from the ＋ menu (YuhGlint or YuhYarn). */
let postFormat: 'glints' | 'yarns' | null = null;
export function presetPostFormat(f: 'glints' | 'yarns'): void {
  postFormat = f;
}
export function takePostFormat(): 'glints' | 'yarns' | null {
  const f = postFormat;
  postFormat = null;
  return f;
}

/** The Data Saver tip shows once each time YuhShi opens, someone signs in or signs up (owner, 2026-12-03). */
let tipDue = true;
export function appOpened(): void {
  tipDue = true;
}
export function takeSaverTip(): boolean {
  const due = tipDue;
  tipDue = false;
  return due;
}
