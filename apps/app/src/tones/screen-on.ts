/** Keeps the screen on for the half minute of a test, so the device doesn't fall asleep before it rings. Asks nobody anything; where it isn't possible, nothing happens. */
export function keepScreenOn(): () => void {
  const lock = (globalThis.navigator as (Navigator & { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } }) | undefined)?.wakeLock;
  const held = lock?.request('screen').catch(() => null);
  return () => void held?.then((h) => h?.release()).catch(() => undefined);
}
