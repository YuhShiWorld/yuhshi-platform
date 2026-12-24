/** The round-up ready without a connection (Keep up settings, improvement 23): only on Wi-Fi, within the space, and gone with the next one. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type D = { id: string; from?: string; bytes: number };
const store = new Map<string, D>();
vi.mock('../src/downloads', () => ({
  downloadsSupported: () => true,
  listDownloads: async () => [...store.values()],
  bytesUsed: async () => [...store.values()].reduce((n, d) => n + d.bytes, 0),
  addDownload: async (d: D) => void store.set(d.id, d),
  removeDownload: async (id: string) => void store.delete(id),
}));
import { keepRoundUp, roundUpOfflineOn } from '../src/round-up-offline';

const video = (id: string, height = 720) => ({ id, format: 'glints', title: null, seconds: 10, aspect: 0.56, creator: { displayName: 'Ama' }, copies: { main: { bytes: 100, height }, small: null } });
let items: ReturnType<typeof video>[] = [];
let metered = false;
const session = { api: { get: async () => ({ ok: true, data: { items } }) }, fileSealer: async () => ({ sealBytes: async (b: Uint8Array) => b }) };
const go = (on = true) => keepRoundUp({ session: session as never, platform: { connection: () => 'online', meteredData: () => metered, apiBase: '' } as never, me: 'usr_1', lite: false, on });

describe('the round-up ready offline', () => {
  beforeEach(() => {
    store.clear();
    metered = false;
    items = [video('a'), video('b'), video('big', 1080)];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(100))));
  });
  it('keeps what fits, once, and lets go of what a newer round-up replaced; chosen downloads stay', async () => {
    store.set('mine', { id: 'mine', bytes: 5 });
    expect(await go()).toBe(2);
    expect(await go()).toBe(0);
    expect([...store.keys()]).toEqual(['mine', 'a', 'b']);
    items = [video('b'), video('c')];
    expect(await go()).toBe(1);
    expect([...store.keys()]).toEqual(['mine', 'b', 'c']);
    expect(await go(false)).toBe(0);
    expect([...store.keys()]).toEqual(['mine']);
  });
  it('never uses mobile data, and Data Saver or Lite keep nothing unless the person switches it on', async () => {
    metered = true;
    expect(await go()).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    expect([roundUpOfflineOn({ saver: false, lite: false }), roundUpOfflineOn({ saver: true, lite: false }), roundUpOfflineOn({ saver: false, lite: true }), roundUpOfflineOn({ choice: true, saver: true, lite: false }), roundUpOfflineOn({ choice: false, saver: false, lite: false })]).toEqual([true, false, false, true, false]);
  });
});
