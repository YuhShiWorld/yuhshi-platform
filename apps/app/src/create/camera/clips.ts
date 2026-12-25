/**
 * Clips on this device (＋ Create, owner 2026-12-09): each clip is kept as soon as it is recorded, so a closed app or
 * a dead battery never loses it, and only leaves the device when the person posts. The web app keeps them in its own
 * offline database (yuh_camera_clips); a draft keeps them 30 days like every draft, and posting or Discard removes them.
 */
import { fromKept, toKept, type KeptFile } from '../../kept-file';

export type Clip = { id: string; seconds: number; type: string; uri: string | null };

const DB = 'yuh_camera_clips';

function open(): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((done, fail) => {
      const t = db.transaction('files', mode);
      const req = fn(t.objectStore('files'));
      t.oncomplete = () => done(req.result);
      t.onerror = () => fail(t.error);
    });
  } finally {
    db.close();
  }
}

const usable = () => typeof indexedDB !== 'undefined';

/** Keeps a clip; false when it couldn't be kept (no room), so the screen can say so. */
export async function keepClip(id: string, blob: Blob | null): Promise<boolean> {
  if (!blob || !usable()) return false;
  try {
    const stored = await toKept(blob);
    await run('readwrite', (s) => s.put(stored, id));
    return true;
  } catch {
    return false;
  }
}

export async function clipFile(c: Clip): Promise<Blob | null> {
  if (c.uri) return (await fetch(c.uri)).blob();
  if (!usable()) return null;
  try {
    const stored = (await run('readonly', (s) => s.get(c.id))) as KeptFile | Blob | undefined;
    return stored ? fromKept(stored) : null;
  } catch {
    return null;
  }
}

export async function forgetClips(ids: readonly string[]): Promise<void> {
  if (!usable() || !ids.length) return;
  try {
    const db = await open();
    await new Promise<void>((done) => {
      const t = db.transaction('files', 'readwrite');
      ids.forEach((id) => t.objectStore('files').delete(id));
      t.oncomplete = () => done();
      t.onerror = () => done();
    });
    db.close();
  } catch {
    /* nothing kept */
  }
}
