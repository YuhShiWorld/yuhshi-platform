import { useSyncExternalStore } from 'react';
import type { Captions } from '@yuhshi/registers/video';

/**
 * What plays in the floating player (owner, 2026-12-23; registers/video.v1.json `floating`; before, the mini player of
 * 2026-12-17): one video kept playing at the app's level in a small window over any YuhShi screen. It carries the rest
 * of its set, so previous and next work in the window; a tap on Back to YuhShi returns to where it was opened, where
 * the video carries on from the same moment. Closing it stops the video.
 */
export type MiniItem = { id: string; copy: 'main' | 'small'; small: boolean; title: string; by: string; aspect: number; seconds: number; /** Captions stay on in the window when they are on. */ captions?: Captions | null };
export type Mini = MiniItem & {
  at: number;
  playing: boolean;
  /** The set it plays through, and where it is in it. */
  items: MiniItem[];
  index: number;
  /** YuhYarns float with their progress segments and go back to the YuhYarn player. */
  kind: 'video' | 'yarns';
};
let mini: Mini | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export function setMini(m: Mini | null) {
  mini = m;
  tell();
}
/** Where the floating player is now, so the screen it came from carries on from there. */
export function updateMini(at: number, playing: boolean) {
  if (!mini) return;
  mini = { ...mini, at, playing };
}
/** Moves to another video of its set; false at either end (sets end, nothing plays on endlessly). */
export function stepMini(way: 1 | -1): boolean {
  if (!mini) return false;
  const index = mini.index + way;
  const next = mini.items[index];
  if (!next) return false;
  setMini({ ...mini, ...next, index, at: 0, playing: true });
  return true;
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

/** Screens the floating player never shows over: signing in or up, money, PIN and security, the camera and the editor. */
const NEVER = [/^sign/, /^wallet/, /^security/, /^pin/, /^recover/, /^age/, /^create/, /^pay/, /^checkout/];
export function floatsOver(screenId: string): boolean {
  const last = screenId.split('.').slice(-2).join('.');
  return !NEVER.some((r) => r.test(screenId) || r.test(last) || screenId.split('.').some((p) => r.test(p)));
}
