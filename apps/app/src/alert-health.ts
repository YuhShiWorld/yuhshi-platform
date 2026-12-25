/**
 * Do alerts reach this device? (NOTICE, points 55 to 57; registers/notice.v1.json health.) What the browser can say, and
 * the moment a test really came. Phones use alert-health.native.ts.
 */
import { fixFor, type BlockedWay, type NotSeenWay } from '@yuhshi/registers/notice';

const heard = new Set<() => void>();
/** The test alert has come: the only thing that counts as arrived. */
export const testCame = (): void => heard.forEach((f) => f());
export const onTestCame = (f: () => void): (() => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

export function fixHere(): { blocked: BlockedWay; notSeen: NotSeenWay } {
  const fixed = (globalThis as { __yuhFix?: { blocked: BlockedWay; notSeen: NotSeenWay } }).__yuhFix;
  if (fixed) return fixed;
  return typeof navigator === 'undefined' ? { blocked: 'other', notSeen: 'computer' } : fixFor(navigator.userAgent, navigator.maxTouchPoints);
}
/** A browser doesn't say whether the device saves battery. */
export const savesBattery = async (): Promise<boolean> => (globalThis as { __yuhSaving?: boolean }).__yuhSaving === true;
