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
/** Allowed or blocked somewhere else: in the box beside the address the page stays in view, so coming back isn't enough. */
export function onAllowedChange(tell: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  let over = false;
  let status: PermissionStatus | null = null;
  void navigator.permissions?.query?.({ name: 'notifications' }).then((s) => {
    if (over) return;
    status = s;
    s.addEventListener?.('change', tell);
  }).catch(() => undefined);
  // Browsers that don't tell: the page gets the focus back when that box closes.
  window.addEventListener('focus', tell);
  document.addEventListener('visibilitychange', tell);
  return () => {
    over = true;
    status?.removeEventListener?.('change', tell);
    window.removeEventListener('focus', tell);
    document.removeEventListener('visibilitychange', tell);
  };
}
/** A browser doesn't say whether the device saves battery. */
export const savesBattery = async (): Promise<boolean> => (globalThis as { __yuhSaving?: boolean }).__yuhSaving === true;
