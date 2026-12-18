import { useSyncExternalStore } from 'react';

/**
 * The mini player (YouTube's, owner 2026-12-17: "structure is same as YouTube"): a wide video playing on its watch page
 * keeps playing in a small player above the bottom bar when the person goes to another tab or screen. A tap brings it
 * back to Discover where it left off; Close stops it. Upright YuhGlints and YuhYarns pause as before (Shorts have none).
 */
export type Mini = { id: string; copy: 'main' | 'small'; title: string; by: string; aspect: number; at: number; playing: boolean };
let mini: Mini | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export function setMini(m: Mini | null) {
  mini = m;
  tell();
}
/** Where the mini player is now, so the watch page carries on from there. */
export function updateMini(at: number, playing: boolean) {
  if (!mini) return;
  mini = { ...mini, at, playing };
}
export function currentMini(): Mini | null {
  return mini;
}
export function useMini(): Mini | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => mini,
    () => mini,
  );
}
