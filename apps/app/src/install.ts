/**
 * Putting YuhShi on this device, and which one fits it (NOTICE; registers/notice.v1.json install). Everything here is
 * worked out on the device and never sent. The phone apps are installed already.
 */
import { Platform } from 'react-native';
import { insideApp, type DeviceFacts, type InsideApp } from '@yuhshi/registers/notice';

type Offer = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let offer: Offer | null = null;
const heard = new Set<() => void>();
if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // The browser's own button to install is kept for YuhShi's, so it never pops up by itself.
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e as Offer;
    heard.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    heard.forEach((f) => f());
  });
}
export const onInstall = (f: () => void): (() => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

/** `button`: one tap. The others are two steps in that browser's own menu. `none`: this browser can't. `elsewhere`: a phone's or tablet's browser that can't, where another one can. `inside`: a page shown inside another app. */
export type InstallWay = 'inside' | 'button' | 'ios' | 'mac' | 'firefox' | 'other' | 'none' | 'elsewhere' | 'here';
const fixed = () => (globalThis as { __yuhInstall?: InstallWay }).__yuhInstall;
/** The app YuhShi is shown inside, or null. Opened from the Home Screen it never is. */
export function insideHere(): InsideApp | 'other' | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  const f = (globalThis as { __yuhInside?: InsideApp | 'other' }).__yuhInside;
  if (f) return f;
  if (fixed() || window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone) return null;
  return insideApp(navigator.userAgent);
}
/** On an iPhone or iPad, opened from the Home Screen: Apple keeps no sign-in from Safari there. */
export function onAppleHome(): boolean {
  const f = (globalThis as { __yuhAppleHome?: boolean }).__yuhAppleHome;
  if (f !== undefined) return f;
  return Platform.OS === 'web' && typeof navigator !== 'undefined' && (navigator as { standalone?: boolean }).standalone === true;
}
export function installWay(): InstallWay {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'here';
  const f = fixed();
  if (f) return f;
  if (insideHere()) return 'inside';
  if (window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone) return 'here';
  if (offer) return 'button';
  const ua = navigator.userAgent;
  const touch = navigator.maxTouchPoints > 1;
  if (/iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) return 'ios';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrom|Firefox/.test(ua)) return 'mac';
  // Only a browser that knows installing at all has it in its menu: Opera Mini and very old ones don't (point 118).
  const knows = 'onbeforeinstallprompt' in window && 'serviceWorker' in navigator;
  if (/Android/.test(ua)) return /Firefox/.test(ua) ? 'firefox' : knows ? 'other' : 'elsewhere';
  return knows ? 'other' : 'none';
}
export async function installNow(): Promise<boolean> {
  const o = offer;
  if (!o) return false;
  offer = null;
  await o.prompt();
  return (await o.userChoice).outcome === 'accepted';
}

/** What this device says about itself; what it doesn't say stays out. */
export async function deviceFacts(): Promise<DeviceFacts> {
  const pretend = (globalThis as { __yuhDevice?: DeviceFacts }).__yuhDevice;
  if (pretend) return pretend;
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return {};
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string; downlink?: number } };
  const room = await n.storage?.estimate?.().catch(() => null);
  const free = room?.quota ? (room.quota - (room.usage ?? 0)) / 1024 / 1024 : undefined;
  return {
    ...(n.deviceMemory !== undefined ? { memoryGb: n.deviceMemory } : {}),
    ...(n.connection?.saveData !== undefined ? { saveData: n.connection.saveData } : {}),
    ...(n.connection?.effectiveType ? { network: n.connection.effectiveType } : {}),
    ...(n.connection?.downlink !== undefined ? { downlinkMbps: n.connection.downlink } : {}),
    ...(free !== undefined ? { freeMb: free } : {}),
  };
}
