/**
 * The one door out of YuhShi (Master Blueprint L38; registers/yuhcheck.v1.json links): every address that isn't
 * YuhShi's own opens through `openOutside`, which shows the site and what YuhCheck says before it opens in the browser.
 * Getting help in danger and the payment partner's own page never wait behind it.
 */
import { Linking, Platform } from 'react-native';
import { PREVIEW } from './settings';
import { isOurs, siteOf, webAddress } from '@yuhshi/registers/yuhcheck';

declare module './settings' {
  interface Prefs {
    /** Sites the person chose not to be asked about again, and until when. On this device only, never sent. */
    outsideOk?: Record<string, number>;
  }
}
/** `person`: someone wrote it, so it is always asked about. `page`: YuhShi, a business or an app linked to it. */
export type Leaving = { url: string; from: 'person' | 'page' };
export const REMEMBER_DAYS = 30;

/** Opens in a new tab or the phone's browser; the site never learns which page the person came from. */
export function openNow(url: string): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
  else void Linking.openURL(url).catch(() => undefined);
}

let host: ((l: Leaving) => void) | null = null;
export function onLeaving(show: (l: Leaving) => void): () => void {
  host = show;
  return () => {
    if (host === show) host = null;
  };
}
export function openOutside(address: string, from: Leaving['from'] = 'page'): void {
  const url = webAddress(address);
  if (!url) return;
  if (isOurs(url) || !host) return openNow(url);
  host({ url, from });
}

/** Whether this device was told not to ask about the site again. */
export const remembered = (ok: Record<string, number> | undefined, l: Leaving, now: number): boolean => l.from === 'page' && (ok?.[siteOf(l.url)] ?? 0) > now;
export function remember(ok: Record<string, number> | undefined, url: string, now: number): Record<string, number> {
  const kept = Object.entries(ok ?? {}).filter(([, until]) => until > now).slice(-49);
  return { ...Object.fromEntries(kept), [siteOf(url)]: now + REMEMBER_DAYS * 86_400_000 };
}

// Preview builds only: the screen checks open the notice for an address of their own.
if (PREVIEW && Platform.OS === 'web' && typeof window !== 'undefined') Object.assign(window, { __yuhshiLeave: openOutside });
