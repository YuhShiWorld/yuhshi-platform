import { budgetFor, DAY_MS, MEDIA_DAYS } from './budgets';
import type { LocalStore } from './store';

/** Where media files live on the device (app files or the browser cache); the list itself is in the store. */
export interface MediaFiles {
  remove(ref: string): Promise<void>;
}

export class MemoryMediaFiles implements MediaFiles {
  removed: string[] = [];
  async remove(ref: string) {
    this.removed.push(ref);
  }
}

export interface MediaItem {
  id: string;
  ownerId: string;
  /** The file on the device. */
  ref: string;
  bytes: number;
  /** Compressed on the phone before it was kept (L9, Lean Free rule). */
  compressed: boolean;
  /** Kept beyond 90 days only when both people chose to save it (G9). */
  savedByBoth: boolean;
  /** Still waiting to upload: this is waiting work and is never removed to make room. */
  pendingUpload: boolean;
  addedAt: string;
  lastOpenedAt: string;
}

export const MEDIA_WORDS = {
  full: "There isn't room on your phone for this. Remove some saved photos or videos in Storage, then try again. Nothing waiting to send was removed.",
  notCompressed: 'Media is made smaller on your phone before it is kept.',
} as const;

/**
 * The media list for yuh_media (W2): photos, voice and video from exchanges and chats, kept small.
 * Deleted after 90 days unless both people saved it (G9). When space runs out, the oldest media already on
 * Yuhshi's servers makes room; media still waiting to upload never does.
 */
export class MediaCache {
  constructor(
    private store: LocalStore,
    private files: MediaFiles,
    private opts: { ownerId: string; lite: boolean; now?: () => Date },
  ) {}

  private now() {
    return (this.opts.now ?? (() => new Date()))();
  }

  private async everything(): Promise<MediaItem[]> {
    return (await this.store.all<MediaItem>('media')).map((r) => r.value);
  }

  async bytesUsed(): Promise<number> {
    return (await this.everything()).reduce((n, m) => n + m.bytes, 0);
  }

  private async drop(m: MediaItem) {
    await this.files.remove(m.ref);
    await this.store.delete('media', m.id);
  }

  async add(input: Omit<MediaItem, 'ownerId' | 'addedAt' | 'lastOpenedAt'>): Promise<{ ok: true; freed: number } | { ok: false; reason: 'storage-full' | 'not-compressed'; message: string }> {
    if (!input.compressed) return { ok: false, reason: 'not-compressed', message: MEDIA_WORDS.notCompressed };
    const budget = budgetFor('yuh_media', this.opts.lite);
    const needed = (await this.bytesUsed()) + input.bytes - budget;
    let freed = 0;
    if (needed > 0) {
      freed = await this.clearSpace(needed);
      if (freed < needed) return { ok: false, reason: 'storage-full', message: MEDIA_WORDS.full };
    }
    const now = this.now().toISOString();
    await this.store.put<MediaItem>('media', input.id, { ...input, ownerId: this.opts.ownerId, addedAt: now, lastOpenedAt: now });
    return { ok: true, freed };
  }

  async opened(id: string) {
    const m = await this.store.get<MediaItem>('media', id);
    if (m) await this.store.put('media', id, { ...m, lastOpenedAt: this.now().toISOString() });
  }

  async uploaded(id: string) {
    const m = await this.store.get<MediaItem>('media', id);
    if (m) await this.store.put('media', id, { ...m, pendingUpload: false });
  }

  async savedByBoth(id: string) {
    const m = await this.store.get<MediaItem>('media', id);
    if (m) await this.store.put('media', id, { ...m, savedByBoth: true });
  }

  /** Makes room by removing the least recently opened media that is already safely on Yuhshi's servers. */
  async clearSpace(bytes: number): Promise<number> {
    const candidates = (await this.everything()).filter((m) => !m.pendingUpload).sort((a, b) => (a.lastOpenedAt < b.lastOpenedAt ? -1 : 1));
    let freed = 0;
    for (const m of candidates) {
      if (freed >= bytes) break;
      await this.drop(m);
      freed += m.bytes;
    }
    return freed;
  }

  /** The 90-day rule (G9): media not saved by both people is removed; media still waiting to upload stays. */
  async sweep(): Promise<number> {
    const cutoff = this.now().getTime() - MEDIA_DAYS * DAY_MS;
    let n = 0;
    for (const m of await this.everything()) {
      if (!m.savedByBoth && !m.pendingUpload && new Date(m.addedAt).getTime() < cutoff) {
        await this.drop(m);
        n++;
      }
    }
    return n;
  }

  /** At sign-out: this person's media goes, except files still waiting to upload when their work is kept. */
  async clearMine(keepPending: boolean): Promise<number> {
    let n = 0;
    for (const m of await this.everything()) {
      if (m.ownerId !== this.opts.ownerId || (keepPending && m.pendingUpload)) continue;
      await this.drop(m);
      n++;
    }
    return n;
  }
}
