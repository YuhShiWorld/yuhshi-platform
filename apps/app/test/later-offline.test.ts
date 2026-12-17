/** Watch later works offline (owner, 2026-12-17): its newest videos kept as sealed downloads, on Wi-Fi, in step with the list. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aesGcmSealer } from '@yuhshi/sync';
import { video } from '@yuhshi/registers/video';
import { addDownload, clearDownloads, listDownloads } from '../src/downloads';
import { keepLaterOffline } from '../src/later-offline';

const KEY = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA';
const item = (id: string, extra: Record<string, unknown> = {}) => ({ id, format: 'glints', title: id, seconds: 20, aspect: 0.56, creator: { displayName: 'Ama' }, copies: { main: { bytes: 1000, height: 720 }, small: null }, ...extra });

function setup(items: unknown[], metered = false) {
  const session = { api: { get: vi.fn(async () => ({ ok: true, data: { items } })) }, fileSealer: async () => aesGcmSealer(KEY) };
  const platform = { connection: () => 'online', meteredData: () => metered, apiBase: '' };
  return { session: session as never, platform: platform as never, me: 'usr_me', lite: false, onMobileData: false, on: true };
}

beforeEach(async () => {
  await clearDownloads();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(1000).fill(3))));
});
afterEach(() => vi.unstubAllGlobals());

describe('Watch later offline', () => {
  it('keeps the newest videos only, never lessons or text YuhYarns, and leaves your own downloads alone', async () => {
    const items = [item('vid_t', { card: { words: 'hi' } }), item('vid_l', { format: 'lessons' }), ...Array.from({ length: 7 }, (_, k) => item(`vid_${k}`))];
    await addDownload({ id: 'vid_mine', ownerId: 'usr_me', format: 'glints', title: null, creator: 'Kofi', seconds: 9, aspect: 1, bytes: 10, savedAt: '2026-12-17T00:00:00.000Z', openedAt: '2026-12-17T00:00:00.000Z' }, new Uint8Array(10));
    // The newest five that can be kept (lessons and text YuhYarns are skipped, not counted).
    expect(await keepLaterOffline(setup(items))).toBe(video.lists.laterOffline.newest);
    const kept = await listDownloads('usr_me');
    expect(kept.filter((d) => d.from === 'later').map((d) => d.id).sort()).toEqual(['vid_0', 'vid_1', 'vid_2', 'vid_3', 'vid_4']);
    expect(kept.some((d) => d.id === 'vid_mine')).toBe(true);
  });

  it('takes a video away when it leaves Watch later, and waits on mobile data', async () => {
    await keepLaterOffline(setup([item('vid_a'), item('vid_b')]));
    expect((await listDownloads('usr_me')).map((d) => d.id).sort()).toEqual(['vid_a', 'vid_b']);
    await keepLaterOffline(setup([item('vid_b'), item('vid_c')], true));
    // vid_a left Watch later: gone. vid_c waits for Wi-Fi.
    expect((await listDownloads('usr_me')).map((d) => d.id).sort()).toEqual(['vid_b']);
  });

  it('removes them all when switched off', async () => {
    await keepLaterOffline(setup([item('vid_a')]));
    await keepLaterOffline({ ...setup([item('vid_a')]), on: false });
    expect(await listDownloads('usr_me')).toEqual([]);
  });
});
