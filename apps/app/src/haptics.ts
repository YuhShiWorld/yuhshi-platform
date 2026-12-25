/**
 * A light tap of vibration where the phone allows it (owner, 2026-12-03): when the Start menu or the controls circle
 * opens and when a set ends. Never with reduced motion; silently nothing where the phone has no vibration.
 */
import { AccessibilityInfo, Platform, Vibration } from 'react-native';

let reduced = false;
void AccessibilityInfo.isReduceMotionEnabled?.().then((r) => (reduced = r)).catch(() => undefined);

export function buzz(ms = 12): void {
  if (reduced) return;
  try {
    if (Platform.OS === 'web') (globalThis.navigator as { vibrate?: (n: number) => boolean } | undefined)?.vibrate?.(ms);
    else Vibration.vibrate(ms);
  } catch {
    // No vibration on this device: nothing to do.
  }
}

/** A ringing sound's own beat, on and off in milliseconds; 0 ends it. Never with reduced motion. */
export function buzzPattern(pattern: number[] | 0): void {
  if (reduced && pattern) return;
  try {
    if (Platform.OS === 'web') (globalThis.navigator as { vibrate?: (n: number | number[]) => boolean } | undefined)?.vibrate?.(pattern);
    else if (pattern) Vibration.vibrate([0, ...pattern]);
    else Vibration.cancel();
  } catch {
    // No vibration on this device: nothing to do.
  }
}

/**
 * The lightest tap, for a control that catches something: a crop edge clicking onto a third or the middle, a trim handle
 * onto the playing line (owner, 2026-12-15). At most one every 60 ms, so a drag along a line doesn't buzz.
 */
let lastTick = 0;
export function tick(): void {
  const now = Date.now();
  if (now - lastTick < 60) return;
  lastTick = now;
  buzz(6);
}
