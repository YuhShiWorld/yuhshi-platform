/**
 * The app's mood (Hybrid Premium Layout V1, owner 2026-12-08): clean for browsing and reading, immersive on Watch.
 * The phone's status bar and the browser's theme colour follow it (decision 15), so the top of the screen matches the
 * dark video stage on Watch instead of only the person's light or dark setting.
 */
import { useSyncExternalStore } from 'react';

let immersive = false;
const listeners = new Set<() => void>();

export function setImmersive(on: boolean): void {
  if (on === immersive) return;
  immersive = on;
  for (const l of listeners) l();
}

export function useImmersive(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => immersive,
    () => false,
  );
}

/** What the phone's status bar shows: light icons over the dark stage on Watch, otherwise the theme's own. */
export function statusBarStyle(scheme: 'light' | 'dark', isImmersive: boolean): 'light' | 'dark' {
  return isImmersive || scheme === 'dark' ? 'light' : 'dark';
}
