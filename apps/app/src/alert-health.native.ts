/** Phones: the same as alert-health.ts, with what the phone says about saving battery. */
import * as Battery from 'expo-battery';
import { AppState, Platform } from 'react-native';
import type { BlockedWay, NotSeenWay } from '@yuhshi/registers/notice';

const heard = new Set<() => void>();
export const testCame = (): void => heard.forEach((f) => f());
export const onTestCame = (f: () => void): (() => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
export const fixHere = (): { blocked: BlockedWay; notSeen: NotSeenWay } => (Platform.OS === 'ios' ? { blocked: 'ios', notSeen: 'ios' } : { blocked: 'android-app', notSeen: 'android' });
/** Back from the phone's settings. */
export function onAllowedChange(tell: () => void): () => void {
  const s = AppState.addEventListener('change', (x) => x === 'active' && tell());
  return () => s.remove();
}
/** The phone saves battery, or Android keeps YuhShi from working in the background: alerts can come late. */
export async function savesBattery(): Promise<boolean> {
  const [low, held] = await Promise.all([Battery.isLowPowerModeEnabledAsync().catch(() => false), Platform.OS === 'android' ? Battery.isBatteryOptimizationEnabledAsync().catch(() => false) : false]);
  return low || held;
}
