/** Download for later (L28): kept per account, sealed, removed after 30 days unopened or when no longer allowed. */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { aesGcmSealer } from '@yuhshi/sync';
import { addDownload, bytesUsed, clearDownloads, listDownloads, readDownload, tidyDownloads, type Download } from '../src/downloads';

const KEY = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA';
const meta = (id: string, ownerId: string, openedAt: string): Download => ({ id, ownerId, format: 'glints', title: null, creator: 'Ana', seconds: 30, aspect: 0.56, bytes: 100, savedAt: openedAt, openedAt });

describe('downloads for later (L28)', () => {
  it('keeps them sealed per account, tidies them by 30 days and by what Yuhshi still allows, and clears them', async () => {
    await clearDownloads();
    const sealer = aesGcmSealer(KEY);
    const video = new Uint8Array(100).fill(7);
    await addDownload(meta('vid_a', 'usr_ama', '2026-12-01T00:00:00.000Z'), await sealer.sealBytes(video));
    await addDownload(meta('vid_b', 'usr_ama', '2026-10-01T00:00:00.000Z'), await sealer.sealBytes(video));
    await addDownload(meta('vid_c', 'usr_ama', '2026-12-01T00:00:00.000Z'), await sealer.sealBytes(video));
    await addDownload(meta('vid_d', 'usr_kofi', '2026-12-01T00:00:00.000Z'), await sealer.sealBytes(video));
    expect((await listDownloads('usr_ama')).map((d) => d.id).sort()).toEqual(['vid_a', 'vid_b', 'vid_c']);
    // Stored sealed: only the account's key opens it.
    const stored = (await readDownload('vid_a', new Date('2026-12-02T00:00:00.000Z')))!;
    expect(await sealer.openBytes(stored)).toEqual(video);
    expect(await aesGcmSealer('B'.repeat(43)).openBytes(stored)).toBeNull();
    // vid_b unopened for over 30 days; vid_c no longer allowed (deleted or blocked).
    expect(await tidyDownloads('usr_ama', new Date('2026-12-02T00:00:00.000Z'), ['vid_a', 'vid_b'])).toBe(2);
    expect((await listDownloads('usr_ama')).map((d) => d.id)).toEqual(['vid_a']);
    expect(await bytesUsed('usr_kofi')).toBe(100);
    await clearDownloads();
    expect(await listDownloads('usr_kofi')).toEqual([]);
  });
});
