/**
 * Your own sounds and what rings for what, on this device alone (storage item yuh_sounds; registers/notice.v1.json):
 * the file you chose, your edit of it, the finished sound, and the last ten that rang. Each account on a shared phone
 * has its own; signing out takes them away. YuhShi's server only learns the word "own", never a sound.
 */
import { storageItem } from '@yuhshi/registers';
import { isTone, notice, type NoticeGroup, type Tone, type ToneKey } from '@yuhshi/registers/notice';
import type { ToneEdit } from './edit';
import { fromKept, keptSize, toKept, type KeptFile } from '../kept-file';

export type OwnSound = { id: string; owner: string; name: string; seconds: number; at: number; edit: ToneEdit; beats: number[]; shape: number[]; /** The chosen file, to edit again; not kept when the space is short. */ file: Blob | null; made: Blob };
/** As it lies in the browser's database (kept-file.ts). */
type Stored = Omit<OwnSound, 'file' | 'made'> & { file: KeptFile | Blob | null; made: KeptFile | Blob };
const whole = (s: Stored): OwnSound => ({ ...s, file: s.file && fromKept(s.file), made: fromKept(s.made) });
/** For each group, or one kind of notice: a word, or a sound of your own by its id. */
export type Choice = { tone: Tone; own?: string };
export type Choices = Partial<Record<ToneKey, Choice>>;
/** One kind's own sound, else its group's, else the device's. */
export const choiceFor = (c: Choices, group: NoticeGroup, kind?: string | null): Choice => (kind ? c[`kind:${kind}`] : undefined) ?? c[group] ?? { tone: 'device' };
export type Rang = { group: NoticeGroup; /** Only where this kind had a sound of its own. */ kind?: string; tone: Tone; own?: string; at: number };

const DB = 'yuh_sounds';
export const soundsSupported = (): boolean => typeof indexedDB !== 'undefined' && typeof OfflineAudioContext !== 'undefined';
const canKeep = () => typeof indexedDB !== 'undefined';

function open(): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('sounds', { keyPath: 'id' });
      r.result.createObjectStore('kept');
    };
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((done, fail) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => done(req.result);
      t.onerror = () => fail(t.error);
      t.onabort = () => fail(t.error);
    });
  } finally {
    db.close();
  }
}

export const listSounds = async (owner: string): Promise<OwnSound[]> => (canKeep() && owner ? (await run<Stored[]>('sounds', 'readonly', (s) => s.getAll())).filter((x) => x.owner === owner).map(whole).sort((a, b) => b.at - a.at) : []);
const bytes = (s: OwnSound | Stored) => keptSize(s.made) + (s.file ? keptSize(s.file) : 0);
/** Keeps a sound within its space (registers/storage.v1.json); the chosen file goes first. False: no room for it. */
export async function keepSound(s: OwnSound, lite: boolean): Promise<boolean> {
  const item = storageItem('yuh_sounds')!;
  const most = lite ? item.sizeBudgetLite : item.sizeBudget;
  const used = (await run<Stored[]>('sounds', 'readonly', (x) => x.getAll())).filter((x) => x.id !== s.id).reduce((n, x) => n + bytes(x), 0);
  if (used + s.made.size > most) return false;
  const stored: Stored = { ...s, made: await toKept(s.made), file: s.file && used + bytes(s) <= most ? await toKept(s.file) : null };
  await run('sounds', 'readwrite', (x) => x.put(stored));
  return true;
}
export const getSound = async (owner: string, id: string): Promise<OwnSound | null> => {
  const s = canKeep() ? await run<Stored | undefined>('sounds', 'readonly', (x) => x.get(id)) : undefined;
  return s?.owner === owner ? whole(s) : null;
};
export const mostSounds = (lite: boolean): number => (lite ? notice.sounds.own.mostLite : notice.sounds.own.most);

const read = async <T>(key: string): Promise<T | null> => (canKeep() ? ((await run<T | undefined>('kept', 'readonly', (s) => s.get(key))) ?? null) : null);
const write = (key: string, v: unknown) => (canKeep() ? run('kept', 'readwrite', (s) => s.put(v, key)) : Promise.resolve());

export async function readChoices(owner: string): Promise<Choices> {
  const all = (await read<Choices>(`choices:${owner}`).catch(() => null)) ?? {};
  return Object.fromEntries(Object.entries(all).filter(([, c]) => c && isTone(c.tone)));
}
/** How one person's calls ring (registers/notice.v1.json, point 23), by their ID; on this device alone, like every choice here. */
export type PersonChoice = Choice & { name: string };
export const readPeople = async (owner: string): Promise<Record<string, PersonChoice>> => Object.fromEntries(Object.entries((await read<Record<string, PersonChoice>>(`people:${owner}`).catch(() => null)) ?? {}).filter(([, c]) => c && isTone(c.tone)));
export const keepPeople = (owner: string, p: Record<string, PersonChoice>): Promise<unknown> => write(`people:${owner}`, p);
export const keepChoices = (owner: string, c: Choices): Promise<unknown> => write(`choices:${owner}`, c);

/** Favourites, shown first when choosing: a word for one of YuhShi's sounds, or `own:` and an ID. */
export const readFavourites = async (owner: string): Promise<string[]> => ((await read<unknown[]>(`favourites:${owner}`).catch(() => null)) ?? []).filter((x): x is string => typeof x === 'string');
export const keepFavourites = (owner: string, f: string[]): Promise<unknown> => write(`favourites:${owner}`, f);

/** A sound taken away: whatever rang with it rings with the device's own again, never with nothing. */
export async function removeSound(owner: string, id: string): Promise<Choices> {
  await run('sounds', 'readwrite', (s) => s.delete(id));
  const next = Object.fromEntries(Object.entries(await readChoices(owner)).filter(([, c]) => c?.own !== id)) as Choices;
  await keepChoices(owner, next);
  await keepFavourites(owner, (await readFavourites(owner)).filter((f) => f !== `own:${id}`));
  await keepPeople(owner, Object.fromEntries(Object.entries(await readPeople(owner)).filter(([, c]) => c.own !== id)));
  return next;
}

export const readDiary = async (owner: string): Promise<Rang[]> => (await read<Rang[]>(`diary:${owner}`).catch(() => null)) ?? [];
export const noteRang = async (owner: string, r: Rang): Promise<unknown> => write(`diary:${owner}`, [r, ...(await readDiary(owner))].slice(0, notice.sounds.diary));

/** What a person's sounds take here: the sounds themselves, and what they chose. */
export async function soundsBytes(owner: string): Promise<number> {
  if (!canKeep() || !owner) return 0;
  const sounds = (await run<Stored[]>('sounds', 'readonly', (s) => s.getAll())).filter((x) => x.owner === owner).reduce((n, x) => n + bytes(x), 0);
  const chosen = await Promise.all([`choices:${owner}`, `diary:${owner}`, `people:${owner}`, `favourites:${owner}`].map((k) => read<object>(k).catch(() => null)));
  return sounds + chosen.reduce((n: number, c) => n + (c && Object.keys(c).length ? JSON.stringify(c).length : 0), 0);
}

/** Signed out here: nothing of this account's sounds stays. */
export async function forgetSounds(owner: string): Promise<void> {
  if (!canKeep()) return;
  for (const s of await listSounds(owner)) await run('sounds', 'readwrite', (x) => x.delete(s.id));
  for (const k of [`choices:${owner}`, `diary:${owner}`, `people:${owner}`, `favourites:${owner}`]) await run('kept', 'readwrite', (x) => x.delete(k));
}
