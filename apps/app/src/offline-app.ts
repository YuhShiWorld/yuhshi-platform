/**
 * YuhShi's own files kept in this browser, so it opens without internet (registers/notice.v1.json install.offline; storage
 * item yuh_app_cache), and what installing still has to load (NOTICE 129). The keeping itself is done by
 * public/alerts.js. The phone apps have their files already.
 */
import { Platform } from 'react-native';
import { storageItem } from '@yuhshi/registers';
import { installWay } from './install';

const LIST = '/app-files.json';
const OWN = /^\/(_expo|assets|fonts)\//;
const preview = process.env.EXPO_PUBLIC_PREVIEW === '1';
const able = () => Platform.OS === 'web' && !preview && typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof caches !== 'undefined';

/** YuhShi's own files this page has loaded so far: keeping them costs no data, the browser has them. */
const loaded = new Set<string>();
if (Platform.OS === 'web' && typeof PerformanceObserver !== 'undefined' && typeof location !== 'undefined') {
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => {
      const u = new URL(e.name, location.origin);
      if (u.origin === location.origin && OWN.test(u.pathname)) loaded.add(u.pathname);
    })).observe({ type: 'resource', buffered: true });
  } catch {
    // A browser that doesn't tell keeps the files the page itself names.
  }
}

/** How many of its own files this page has loaded: more than before means a screen was opened for the first time. */
export const loadedSoFar = (): number => loaded.size;
/** What the page needs to start: the scripts it names. */
export const startFiles = (): string[] => [...document.scripts].map((s) => new URL(s.src || '/', location.origin)).filter((u) => u.origin === location.origin && u.pathname.endsWith('.js')).map((u) => u.pathname);
/** One name for one version: the fingerprint of its main script. */
export const versionOf = (start: readonly string[]): string | null => /([0-9a-f]{16,})\.js$/.exec(start.filter((x) => x.startsWith('/_expo/')).at(-1) ?? '')?.[1] ?? null;

type Files = Record<string, number>;
let list: Promise<Files | null> | null = null;
/** What each file weighs as it is sent. Null where it isn't known: then no size is said. */
function files(): Promise<Files | null> {
  const pretend = (globalThis as { __yuhFiles?: Files }).__yuhFiles;
  if (pretend) return Promise.resolve(pretend);
  if (!able()) return Promise.resolve(null);
  return (list ??= fetch(LIST).then(async (r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? ((await r.json()) as { files: Files }).files : null)).catch(() => null).then((f) => {
    if (!f) list = null;
    return f;
  }));
}
/** The files kept besides those already here, within the space for them; YuhShi Lite takes none it hasn't used. */
export function moreFiles(all: Files, have: ReadonlySet<string>, lite: boolean): string[] {
  if (lite) return [];
  const most = storageItem('yuh_app_cache')!.sizeBudget;
  let used = Object.entries(all).filter(([p]) => have.has(p)).reduce((n, [, b]) => n + b, 0);
  return Object.entries(all).filter(([p, b]) => !have.has(p) && (used += b) <= most).map(([p]) => p);
}
/** What installing still has to load, in bytes; null where it isn't known. */
export async function toLoad(lite: boolean): Promise<number | null> {
  const all = await files();
  if (!all) return null;
  return moreFiles(all, new Set([...loaded, ...((globalThis as { __yuhFiles?: Files }).__yuhFiles ? [] : startFiles())]), lite).reduce((n, p) => n + all[p]!, 0);
}

/** Keeps YuhShi here. `whole`: every screen, also those nobody opened yet. True once it opens without internet. */
export async function keepApp(o: { lite: boolean; whole: boolean }): Promise<boolean> {
  if (!able()) return false;
  const start = startFiles();
  const version = versionOf(start);
  if (!version) return false;
  try {
    await navigator.serviceWorker.register('/alerts.js', { scope: '/' });
    const worker = (await navigator.serviceWorker.ready).active;
    if (!worker) return false;
    const have = new Set([...loaded, ...start]);
    const all = o.whole && !o.lite ? await files() : null;
    const more = [...[...loaded].filter((p) => !start.includes(p)), ...(all ? moreFiles(all, have, false) : [])];
    return await new Promise<boolean>((done) => {
      const c = new MessageChannel();
      c.port1.onmessage = (e) => done((e.data as { ok?: boolean }).ok === true);
      worker.postMessage({ yuhshi: 'keep-app', version, start, more }, [c.port2]);
      setTimeout(() => done(false), 120_000);
    });
  } catch {
    // A private window or a browser without room: YuhShi works as before, with internet.
    return false;
  }
}
/** Does YuhShi open here without internet? */
export async function opensOffline(): Promise<boolean> {
  const pretend = (globalThis as { __yuhKept?: boolean }).__yuhKept;
  if (pretend !== undefined) return pretend;
  if (!able()) return Platform.OS !== 'web';
  try {
    return (await caches.match('/index.html', { ignoreVary: true })) !== undefined;
  } catch {
    return false;
  }
}
export const installed = (): boolean => installWay() === 'here';
