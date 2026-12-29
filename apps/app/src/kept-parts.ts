/**
 * The parts of YuhShi kept on this device (Master Blueprint P-F; storage register `yuh_app_cache`: "YuhShi's own screens, so it
 * opens offline"). In a browser, and in YuhShi Lite for Android, which is the same app in the phone's own browser engine:
 *
 * - `public/alerts.js` keeps every file of YuhShi's own that is fetched, so a part opened once opens again at once and without
 *   internet. It never touches anything of a person's: those requests go straight to the server.
 * - This file remembers which service each part was opened from, so Storage can show them by name and remove one.
 * - After an update the parts this device had come again quietly; the old files go.
 *
 * The phone apps from the stores hold everything inside, so there is nothing to keep or remove there.
 */
import { Platform as RNPlatform } from 'react-native';
import { serviceFor } from '@yuhshi/registers/feedback';
import storageRegister from '../../../registers/storage.v1.json';
import type { Platform } from './platform';
import { PREVIEW } from './settings';

export const CACHE = 'yuh_app_cache';
const KEY = 'yuh_parts';
const WORKER = '/alerts.js';
/** What Lite's own core holds (P-F point 2) besides the first screen: these come quietly after it and are never removed. */
export const CORE = ['yuhshi', 'keepups', 'yuhshi-turns', 'passport', 'yuhwallet', 'safety', 'help', 'account', 'settings', 'notifications', 'profile'] as const;
const CORE_PARTS = ['KeepUps.KeepUps', 'Chat.Chat', 'Chat.ChatWith', 'World.World', 'Exchanges.Home', 'Passport.PassportPage', 'Safety.Safety', 'Help.GetHelpNow', 'Settings.Settings', 'Notifications.Notifications', 'Wallet.YuhWallet'];

export interface Kept { /** Files of each service, by address. */ files: Record<string, string[]>; /** Parts opened and their service, so an update brings them again. */ parts: Record<string, string>; /** When each service was last opened. */ at: Record<string, number>; /** The version these files belong to. */ version: string }

/** Every part that exists now, by id. */
export const known = new Map<string, () => Promise<boolean>>();
let screen: string | null = null;
/** While parts come by themselves: the service they are for, not the screen that happens to be in view. */
let bringingFor: string | null = null;
let noted: { id: string; service: string } | null = null;
const seen: Kept = { files: {}, parts: {}, at: {}, version: '' };
let dirty = false;

/** The screen in view, told by the shell: what loads now belongs to its service. */
export function onScreen(id: string): void {
  screen = id;
}

/** Runs a part's import and notes which files it asked for. The loader is asked in the same moment, so nothing else mixes in. */
export function noting<T>(id: string, from: () => Promise<T>): Promise<T> {
  noted = { id, service: bringingFor ?? serviceFor(screen) };
  try {
    return from();
  } finally {
    noted = null;
  }
}

type Loader = ((paths: string | readonly string[]) => Promise<void>) & { isReady?: (paths: readonly string[]) => boolean };
const note = (paths: string | readonly string[]) => {
  if (!noted) return;
  const { id, service } = noted;
  const had = (seen.files[service] ??= []);
  for (const f of typeof paths === 'string' ? [paths] : paths) if (!had.includes(f)) had.push(f);
  seen.parts[id] = service;
  seen.at[service] = Date.now();
  dirty = true;
};

// Looked at once: the app soon writes its own address.
const asked = typeof window !== 'undefined' && !!window.location && new URLSearchParams(window.location.search).has('keep');
const mayKeep = () => RNPlatform.OS === 'web' && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'caches' in window && (!PREVIEW || asked);

export function readKept(p: Pick<Platform, 'prefs'>): Kept {
  try {
    const k = JSON.parse(p.prefs.get(KEY) ?? '') as Kept;
    return { files: k.files ?? {}, parts: k.parts ?? {}, at: k.at ?? {}, version: k.version ?? '' };
  } catch {
    return { files: {}, parts: {}, at: {}, version: '' };
  }
}
/** What was noted since the start joins what is written down. */
function write(p: Pick<Platform, 'prefs'>, k: Kept): void {
  for (const [s, files] of Object.entries(seen.files)) k.files[s] = [...new Set([...(k.files[s] ?? []), ...files])];
  Object.assign(k.parts, seen.parts);
  Object.assign(k.at, seen.at);
  p.prefs.set(KEY, JSON.stringify(k));
  dirty = false;
}

/** This version of YuhShi: the name of its first file, which changes with every change of the code. */
const versionNow = () => [...document.scripts].map((s) => new URL(s.src || '/', location.href).pathname).find((x) => /\/index-[0-9a-f]+\.js$/.test(x)) ?? '';

/** Listens to the loader before any part is asked for; from index.ts. */
export function listenToLoader(): void {
  if (!mayKeep()) return;
  const g = globalThis as { __loadBundleAsync?: Loader };
  const own = g.__loadBundleAsync;
  if (!own) return;
  const mine: Loader = (paths) => (note(paths), own(paths));
  if (own.isReady) mine.isReady = (paths) => (note(paths), own.isReady!(paths));
  g.__loadBundleAsync = mine;
}

/** From the start: what was opened is written down every few seconds and when the page is left. */
export function rememberParts(p: Platform): () => void {
  if (!mayKeep()) return () => undefined;
  const now = () => dirty && write(p, readKept(p));
  const t = setInterval(now, 5000);
  window.addEventListener('pagehide', now);
  document.addEventListener('visibilitychange', now);
  return () => {
    clearInterval(t);
    window.removeEventListener('pagehide', now);
    document.removeEventListener('visibilitychange', now);
  };
}

/** On a first visit the files came before the worker was there, so they are put in now, from the browser's own copy. */
async function keepFirst(): Promise<void> {
  const c = await caches.open(CACHE);
  const add = async (path: string) => {
    if (await c.match(path)) return;
    const r = await fetch(path, { cache: 'force-cache' });
    if (r.ok) await c.put(path, r);
  };
  const here = performance.getEntriesByType('resource').map((e) => new URL(e.name)).filter((u) => u.origin === location.origin && /^\/(_expo\/static|assets)\//.test(u.pathname));
  for (const path of new Set(['/index.html', '/start.js', ...here.map((u) => u.pathname)])) await add(path);
}

/** After the first screen: YuhShi's files are kept from now on, the core comes quietly, and an update is put right. */
export async function startKeeping(p: Platform, calm: () => boolean): Promise<void> {
  if (!mayKeep()) return;
  try {
    await navigator.serviceWorker.register(WORKER, { scope: '/' });
    await navigator.serviceWorker.ready;
  } catch {
    return;
  }
  await keepFirst().catch(() => undefined);
  void (async () => {
    const k = readKept(p);
    const version = versionNow();
    // Also after a sign-out, which forgets what was opened: files nobody is known to use go then.
    const updated = k.version !== version;
    const wanted = updated ? k.parts : {};
    if (updated) {
      k.files = {};
      k.parts = {};
    }
    k.version = version;
    write(p, k);
    if (!navigator.onLine || !calm()) return;
    await bring({ ...wanted, ...Object.fromEntries(CORE_PARTS.map((x) => [x, 'yuhshi'])) });
    write(p, readKept(p));
    await tidy(p, updated);
  })();
}

/** One after the other, so nothing a person does waits for it. A part inside another shows itself once that one is here. */
async function bring(parts: Record<string, string>): Promise<void> {
  const left = new Map(Object.entries(parts));
  for (let round = 0; round < 3 && left.size; round++) {
    for (const [id, service] of [...left]) {
      const load = known.get(id);
      if (!load) continue;
      left.delete(id);
      // The loader is asked in the same moment, so the service is only set for this one.
      bringingFor = service;
      const coming = load();
      bringingFor = null;
      await coming;
    }
  }
}

const budget = (lite: boolean) => {
  const i = storageRegister.items.find((x) => x.name === CACHE)!;
  return lite ? i.sizeBudgetLite : i.sizeBudget;
};

const pathOf = (r: Request) => new URL(r.url).pathname;
async function sizes(): Promise<Map<string, number>> {
  const c = await caches.open(CACHE);
  const out = new Map<string, number>();
  for (const r of await c.keys()) {
    const it = await c.match(r);
    out.set(pathOf(r), Number(it?.headers.get('content-length')) || (await it!.clone().blob()).size);
  }
  return out;
}

/** The old version's files go; and past the budget, the services opened longest ago. */
async function tidy(p: Platform, updated: boolean): Promise<void> {
  const c = await caches.open(CACHE);
  const k = readKept(p);
  if (updated) {
    const loaded = new Set(performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname));
    const wanted = new Set([...Object.values(k.files).flat(), ...loaded]);
    for (const r of await c.keys()) if (pathOf(r).startsWith('/_expo/') && !wanted.has(pathOf(r))) await c.delete(r);
  }
  const old = Object.keys(k.files).filter((s) => !(CORE as readonly string[]).includes(s)).sort((a, b) => (k.at[a] ?? 0) - (k.at[b] ?? 0));
  for (const s of old) {
    if ([...(await sizes()).values()].reduce((a, b) => a + b, 0) <= budget(p.lowMemory())) return;
    await removePart(p, s);
  }
}

export interface PartLine { service: string; bytes: number; at: number; core: boolean }

/** The parts on this device for Storage, or null where nothing is kept (the phone apps, a private window). */
export async function partsHere(p: Platform): Promise<{ parts: PartLine[]; first: number } | null> {
  if (!mayKeep() || !navigator.serviceWorker.controller) return null;
  if (dirty) write(p, readKept(p));
  const k = readKept(p);
  const all = await sizes();
  const by = new Map<string, number>();
  for (const files of Object.values(k.files)) for (const f of files) by.set(f, (by.get(f) ?? 0) + 1);
  // A file that several services share is counted once, for none of them: removing one service leaves it here.
  const parts = Object.entries(k.files).map(([service, files]) => ({ service, core: (CORE as readonly string[]).includes(service), at: k.at[service] ?? 0, bytes: files.filter((f) => by.get(f) === 1).reduce((a, f) => a + (all.get(f) ?? 0), 0) }));
  const total = [...all.values()].reduce((a, b) => a + b, 0);
  return { parts: parts.filter((x) => x.bytes > 0), first: total - parts.reduce((a, x) => a + x.bytes, 0) };
}

/** Takes a service's own files off this device. It comes back the next time it is opened with a connection. */
export async function removePart(p: Pick<Platform, 'prefs'>, service: string): Promise<void> {
  const k = readKept(p);
  const rest = new Set(Object.entries(k.files).filter(([s]) => s !== service).flatMap(([, f]) => f));
  const c = await caches.open(CACHE);
  for (const f of k.files[service] ?? []) if (!rest.has(f)) await c.delete(f);
  delete k.files[service];
  delete k.at[service];
  delete seen.files[service];
  delete seen.at[service];
  p.prefs.set(KEY, JSON.stringify(k));
}
