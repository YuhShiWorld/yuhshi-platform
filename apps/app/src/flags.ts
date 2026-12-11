/**
 * Country flags show at once (owner, 2026-12-11: "It should be in real time that it not noticeable and apply across
 * the entire YuhShi ecosystem"). All 247 flags are one flag file from `@yuhshi/icons`. Once the first screen is up,
 * the app loads it quietly and keeps it for the visit, so every `Flag` is drawn in the same frame as its screen.
 *
 * - Phones: the flags are inside the app; nothing is downloaded, the file is only read in.
 * - Web: a background download follows YuhShi's prefetch rule (registers/navigation.v1.json `prefetch.app`: network
 *   prefetch only on Wi-Fi or with data saver off). With data saver on and no Wi-Fi it waits; a flag a screen needs
 *   before then starts the same one load itself. Offline it waits for the connection, and a failed load is tried
 *   again when the connection changes.
 */
import { Platform as RNPlatform } from 'react-native';
import { flagsReady, loadFlags } from '@yuhshi/icons/src/flags/index';
import type { Platform } from './platform';

interface NetworkInformationLike {
  saveData?: boolean;
  type?: string;
}

/** May the app download the flag file in the background now? Always on phones; on the web, by the prefetch rule. */
export function mayLoadFlagsEarly(os: string, connection: NetworkInformationLike | undefined, online: boolean): boolean {
  if (os !== 'web') return true;
  if (!online) return false;
  // Wi-Fi, or data saver off (unknown counts as off: most browsers don't say).
  return connection?.type === 'wifi' || connection?.saveData !== true;
}

function webConnection(): NetworkInformationLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
}

/** After the first screen is drawn: a frame later, or when the browser is idle. */
function afterFirstScreen(run: () => void): () => void {
  const w = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void }) : undefined;
  if (w?.requestIdleCallback) {
    const id = w.requestIdleCallback(run, { timeout: 1500 });
    return () => w.cancelIdleCallback?.(id);
  }
  const t = setTimeout(run, 0);
  return () => clearTimeout(t);
}

/** Starts the one flag load when the rule allows it, now or when the connection changes. Returns a function that stops. */
export function startFlags(platform: Pick<Platform, 'connection' | 'onConnectionChange'>, os: string = RNPlatform.OS, connection: () => NetworkInformationLike | undefined = webConnection): () => void {
  let stopped = false;
  const tryLoad = () => {
    if (stopped || flagsReady()) return;
    if (!mayLoadFlagsEarly(os, connection(), platform.connection() !== 'offline')) return;
    void loadFlags().catch(() => undefined);
  };
  const cancel = afterFirstScreen(tryLoad);
  const off = platform.onConnectionChange(tryLoad);
  return () => {
    stopped = true;
    cancel();
    off();
  };
}
