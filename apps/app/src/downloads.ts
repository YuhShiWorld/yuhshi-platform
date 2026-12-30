import { Platform } from 'react-native';

/**
 * Download for later (L28; registers/video.v1.json downloads; storage item yuh_video_downloads): videos kept inside
 * the app only, sealed with the account's lock key so they open only in YuhShi and only for this account, with no
 * mark (they never leave the app; Save to phone is separate, L27). Removed 30 days after they were last opened,
 * at sign-out, and as soon as YuhShi says the person may no longer watch them. The web app keeps them in its own
 * offline database; phones keep them as app files once phone builds run on real devices.
 */
import type { Level } from './even-volume';
import { keepOffline } from './permissions';

export type Download = {
  id: string;
  ownerId: string;
  format: 'glints' | 'yarns' | 'sagas' | 'lessons';
  title: string | null;
  creator: string;
  seconds: number;
  aspect: number;
  bytes: number;
  savedAt: string;
  openedAt: string;
  /** Even volume, kept so a download plays at the same level offline. */
  loudness?: Level | null;
  /** Kept because it is in Watch later (taken away when it leaves Watch later); absent for downloads you chose. */
  from?: 'later' | 'yarns';
  /** A YuhYarn kept ready offline (owner, 2026-12-23): the YuhYarn as the player shows it, and when it expires. */
  yarn?: unknown;
  expiresAt?: string;
};

const DB = 'yuh_video_downloads';
export const DOWNLOAD_DAYS = 30;
const DAY = 24 * 3600_000;

export const downloadsSupported = (): boolean => Platform.OS === 'web' && typeof indexedDB !== 'undefined';

function open(): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('meta');
      r.result.createObjectStore('files');
    };
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  });
}

async function run<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((done, fail) => {
      const t = db.transaction(stores, mode);
      const req = fn(t);
      t.oncomplete = () => done(req ? req.result : undefined);
      t.onerror = () => fail(t.error);
      t.onabort = () => fail(t.error);
    });
  } finally {
    db.close();
  }
}

/** Your downloads. YuhYarns kept ready offline are not downloads you chose: they are listed only with `yarns`. */
export async function listDownloads(ownerId: string, which: 'chosen' | 'yarns' | 'all' = 'chosen'): Promise<Download[]> {
  if (!downloadsSupported()) return [];
  const all = (await run<Download[]>(['meta'], 'readonly', (t) => t.objectStore('meta').getAll() as IDBRequest<Download[]>)) ?? [];
  return all.filter((d) => d.ownerId === ownerId && (which === 'all' || (which === 'yarns') === (d.from === 'yarns'))).sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
}

export async function bytesUsed(ownerId: string): Promise<number> {
  return (await listDownloads(ownerId, 'all')).reduce((n, d) => n + d.bytes, 0);
}

export async function addDownload(meta: Download, sealed: Uint8Array): Promise<void> {
  await run(['meta', 'files'], 'readwrite', (t) => {
    t.objectStore('files').put(sealed, meta.id);
    t.objectStore('meta').put(meta, meta.id);
  });
  // The browser is asked to keep what is saved here (rule "permissions"). A question to the person comes only after a video
  // they saved themselves, never after one that YuhShi keeps ready by itself.
  void keepOffline({ quiet: meta.from !== undefined }).catch(() => undefined);
}

/** The sealed file, and the time it was opened (the 30 days start again). */
export async function readDownload(id: string, now = new Date()): Promise<Uint8Array | null> {
  const file = await run<Uint8Array>(['files'], 'readonly', (t) => t.objectStore('files').get(id) as IDBRequest<Uint8Array>);
  const meta = await run<Download>(['meta'], 'readonly', (t) => t.objectStore('meta').get(id) as IDBRequest<Download>);
  if (meta) await run(['meta'], 'readwrite', (t) => void t.objectStore('meta').put({ ...meta, openedAt: now.toISOString() }, id));
  return file ? new Uint8Array(file) : null;
}

export async function removeDownload(id: string): Promise<void> {
  await run(['meta', 'files'], 'readwrite', (t) => {
    t.objectStore('meta').delete(id);
    t.objectStore('files').delete(id);
  });
}

/** Sign-out and Clear space: every download on this device goes. */
export async function clearDownloads(): Promise<void> {
  if (!downloadsSupported()) return;
  await run(['meta', 'files'], 'readwrite', (t) => {
    t.objectStore('meta').clear();
    t.objectStore('files').clear();
  });
}

/** Removes downloads unopened for 30 days, and (when YuhShi answered) those the person may no longer watch. */
export async function tidyDownloads(ownerId: string, now: Date, available?: readonly string[]): Promise<number> {
  let removed = 0;
  for (const d of await listDownloads(ownerId)) {
    const expired = now.getTime() - new Date(d.openedAt).getTime() > DOWNLOAD_DAYS * DAY;
    if (expired || (available && !available.includes(d.id))) {
      await removeDownload(d.id);
      removed += 1;
    }
  }
  return removed;
}
