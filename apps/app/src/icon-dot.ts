/**
 * A plain dot on YuhShi's own icon while something is new, never a number (NOTICE 123; registers/notice.v1.json iconDot).
 * Asked without a number, Chrome and Edge show a dot on an installed YuhShi; iPhone and iPad know only numbers and show
 * nothing. Android puts its own dot there with an alert. The same shape on phones: icon-dot.native.ts.
 */
import { useEffect } from 'react';

type Badge = { setAppBadge?: () => Promise<void>; clearAppBadge?: () => Promise<void> };
const api = (): Badge => (typeof navigator === 'undefined' ? {} : (navigator as Badge));
const apple = () => typeof navigator !== 'undefined' && (/iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const installed = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
/** Can this device show a dot without a number, now? */
export function dotWorks(): boolean {
  const pretend = (globalThis as { __yuhDot?: boolean }).__yuhDot;
  return pretend ?? (typeof api().setAppBadge === 'function' && !apple() && !/Android/.test(navigator.userAgent) && installed());
}
export function useIconDot(on: boolean): void {
  useEffect(() => {
    const b = api();
    void (on ? b.setAppBadge?.() : b.clearAppBadge?.())?.catch(() => undefined);
  }, [on]);
}
