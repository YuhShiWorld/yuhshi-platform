/**
 * Alerts on this device, web version (registers/push.v1.json; build session M1). Phones use push.native.ts with the
 * same shape. Nothing is asked for until the person taps Turn on alerts.
 */
import type { WordKey } from '@yuhshi/i18n';
import type { Alarm, Coming } from '@yuhshi/registers/notice';
import { comingUrl } from './coming';
import { NoAlertService } from './no-service';

export type PushState = 'unsupported' | 'install' | 'blocked' | 'off' | 'on';
export type PushAddress = { kind: 'web' | 'android' | 'ios'; address: string; p256dh?: string; auth?: string; callAddress?: string };
export type Tapped = { id: string; url: string };

const WORKER = '/alerts.js';
/** The preview has no server to send from, and never asks a browser for anything. */
const preview = process.env.EXPO_PUBLIC_PREVIEW === '1';
const able = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const registration = async () => (await navigator.serviceWorker.getRegistration('/')) ?? null;

export async function pushState(): Promise<PushState> {
  if (typeof window === 'undefined') return 'unsupported';
  const fixed = (window as { __yuhPush?: PushState }).__yuhPush;
  if (fixed) return fixed;
  if (preview) return 'off';
  if (!able()) {
    // iPhone and iPad allow alerts only for a site opened from the Home Screen.
    const apple = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return apple && !window.matchMedia('(display-mode: standalone)').matches ? 'install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'blocked';
  const s = await (await registration())?.pushManager.getSubscription();
  return s && Notification.permission === 'granted' ? 'on' : 'off';
}

const address = (s: PushSubscription): PushAddress => {
  const j = s.toJSON();
  return { kind: 'web', address: j.endpoint!, p256dh: j.keys!.p256dh!, auth: j.keys!.auth! };
};
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Asks the browser (only ever from a tap) and gives this device's address, or null when it was not allowed. */
export async function pushOn(key: string): Promise<PushAddress | null> {
  // The screen checks: allowed, and nothing brings them.
  if (preview && (globalThis as { __yuhNoService?: boolean }).__yuhNoService) throw new NoAlertService();
  if (preview || !able() || (await Notification.requestPermission()) !== 'granted') return null;
  const r = await navigator.serviceWorker.register(WORKER, { scope: '/' });
  await navigator.serviceWorker.ready;
  const was = await r.pushManager.getSubscription();
  const same = was && was.options.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(was.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === key;
  if (was && !same) await was.unsubscribe();
  return address(same ? was : await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
}
export async function pushOff(): Promise<void> {
  if (preview || !able()) return;
  const r = await registration();
  // The worker stays: it also keeps YuhShi's own files (kept-parts.ts).
  await (await r?.pushManager.getSubscription())?.unsubscribe();
}
/** This device's address when alerts are on already, so a changed one is told when YuhShi opens. */
export async function pushNow(): Promise<PushAddress | null> {
  if (preview || !able() || Notification.permission !== 'granted') return null;
  const s = await (await registration())?.pushManager.getSubscription();
  return s ? address(s) : null;
}

/** Phones keep their sounds and buttons ready; a browser gets the buttons with each alert and plays its own sound. */
export async function preparePush(_say: (key: WordKey, vars?: Record<string, string>) => string): Promise<void> {}

/** A button on an alert is done by alerts.js here, so `acted` is for the phones. An alert that was tapped while YuhShi is open, and word that something new arrived. */
/**
 * A notice came while YuhShi is open in some tab: alerts.js asks whether YuhShi rings it itself, and keeps the
 * browser's own sound when the answer is no or doesn't come. A call that stopped ringing stops here too.
 */
export function onRing(ring: (group: string, kind?: string) => Promise<boolean>, over: () => void): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return () => undefined;
  const hear = (e: MessageEvent) => {
    const d = e.data as { yuhshi?: string; group?: string; kind?: string } | null;
    if (d?.yuhshi === 'ring' && d.group) void ring(d.group, d.kind).then((heard) => e.ports[0]?.postMessage({ heard }), () => e.ports[0]?.postMessage({ heard: false }));
    if (d?.yuhshi === 'ring-over') over();
  };
  navigator.serviceWorker.addEventListener('message', hear);
  return () => navigator.serviceWorker.removeEventListener('message', hear);
}
/** An alert reached this browser while YuhShi is open: a call that has begun to ring shows at once. */
export function onCame(f: () => void): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return () => undefined;
  const hear = (e: MessageEvent) => (e.data as { yuhshi?: string } | null)?.yuhshi === 'new' && f();
  navigator.serviceWorker.addEventListener('message', hear);
  return () => navigator.serviceWorker.removeEventListener('message', hear);
}
export function onAlerts(tapped: (t: Tapped) => void, acted: (id: string, action: string) => void, arrived: (id?: string) => void): () => void {
  // The screen checks press a phone's alert button here.
  if (preview && typeof window !== 'undefined') Object.assign(window, { __yuhActed: acted, __yuhArrived: arrived });
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return () => undefined;
  const hear = (e: MessageEvent) => {
    const d = e.data as { yuhshi?: string; id?: string; url?: string } | null;
    if (d?.yuhshi === 'new') arrived(d.id);
    if (d?.yuhshi === 'open' && d.id && d.url) tapped({ id: d.id, url: d.url });
  };
  navigator.serviceWorker.addEventListener('message', hear);
  return () => navigator.serviceWorker.removeEventListener('message', hear);
}

/** A closed browser can't ring by itself, so it keeps none: YuhShi's server sends them, and an open tab shows them when there is no internet. */
export const keepComing = async (_list: readonly Coming[], _sound: 'device' | 'vibrate' | 'quiet', _alarms: readonly Alarm[] = []): Promise<{ dates: Coming[]; alarms: Alarm[] }> => ({ dates: [], alarms: [] });
/** On a phone an alarm set there is also taken away there. */
export const dropAlarm = async (_id: string): Promise<void> => undefined;
/** A coming date, with no internet and YuhShi open in a tab nobody is looking at. */
export async function showComing(c: Coming, silent: boolean, plain = false): Promise<void> {
  if (preview || !able() || (await pushState()) !== 'on') return;
  await (await registration())?.showNotification(c.title, { tag: c.id, icon: `/alerts/${plain ? 'plain' : 'icon'}-192.png`, badge: `/alerts/${plain ? 'plain-' : ''}badge.png`, silent, data: { id: `coming:${c.id}`, url: comingUrl(c) } });
}
export const RINGS_CLOSED = false;
/** Opened on another device: their alerts go from this one's screen. */
export async function closeAlerts(ids: readonly string[]): Promise<void> {
  if (preview || !able() || !ids.length) return;
  for (const n of (await (await registration())?.getNotifications()) ?? []) if (ids.includes(String((n.data as { id?: string } | null)?.id))) n.close();
}
