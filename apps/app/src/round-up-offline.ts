/**
 * The round-up ready without a connection (Keep up settings, improvement 23, LOCKED; build session M1): on Wi-Fi, the
 * videos of the newest round-up and of the next one are kept like any download: sealed inside the app, only for this
 * account, within the downloads space. They go when a newer round-up takes their place. With Data Saver or YuhShi Lite
 * nothing is kept unless the person switches it on.
 */
import { useEffect } from 'react';
import { video } from '@yuhshi/registers/video';
import { useApp } from './context';
import { addDownload, bytesUsed, downloadsSupported, listDownloads, removeDownload, type Download } from './downloads';
import type { Level } from './even-volume';
import type { Platform } from './platform';
import type { AppSession } from './session';

declare module './settings' {
  interface Prefs {
    /** Keep the round-up's videos on this device: unset is on, except with Data Saver or YuhShi Lite. */
    roundUpOffline?: boolean;
  }
}
const DL = video.downloads;
type Copy = { bytes: number; height: number };
type Item = { id: string; format: string; title: string | null; seconds: number; aspect: number; creator: { displayName?: string | null; username?: string | null } | null; copies: { main: Copy; small: Copy | null } | null; loudness?: Level | null };
/** `from` marks why it is here; the downloads list treats it like Watch later's. */
type Kept = Omit<Download, 'from'> & { from?: string };
const ours = (d: Download) => (d as Kept).from === 'round-up';

const copyOf = (c: Item['copies']) => (!c ? null : c.main.height <= DL.freeMaxHeight ? { copy: 'main', bytes: c.main.bytes } : c.small && c.small.height <= DL.freeMaxHeight ? { copy: 'small', bytes: c.small.bytes } : null);

export const roundUpOfflineOn = (o: { choice?: boolean | undefined; saver: boolean; lite: boolean }): boolean => o.choice ?? !(o.saver || o.lite);
/** What was kept for the round-up, newest first. */
export const keptRoundUp = async (me: string): Promise<Download[]> => (me && downloadsSupported() ? (await listDownloads(me)).filter(ours) : []);

let running = false;
export async function keepRoundUp(o: { session: AppSession; platform: Platform; me: string; lite: boolean; on: boolean }): Promise<number> {
  if (running || !downloadsSupported() || !o.me || o.platform.connection() === 'offline') return 0;
  running = true;
  try {
    const kept = await listDownloads(o.me);
    if (!o.on) {
      for (const d of kept.filter(ours)) await removeDownload(d.id);
      return 0;
    }
    const r = await o.session.api.get<{ items: Item[] }>('/v1/me/keep-ups/ready');
    if (!r.ok) return 0;
    for (const d of kept.filter(ours)) if (!r.data.items.some((i) => i.id === d.id)) await removeDownload(d.id);
    // Never on mobile data.
    if (o.platform.meteredData()) return 0;
    const limit = (o.lite ? DL.spaceMb.lite : DL.spaceMb.free) * 1024 * 1024;
    const sealer = await o.session.fileSealer();
    if (!sealer) return 0;
    let added = 0;
    for (const i of r.data.items) {
      const pick = copyOf(i.copies);
      if (!pick || kept.some((d) => d.id === i.id) || (await bytesUsed(o.me)) + pick.bytes > limit) continue;
      const res = await fetch(`${o.platform.apiBase}/v1/videos/${i.id}/file?copy=${pick.copy}`, { credentials: 'same-origin' }).catch(() => null);
      const bytes = res?.ok ? await res.arrayBuffer().catch(() => null) : null;
      const sealed = bytes ? await sealer.sealBytes(new Uint8Array(bytes)) : null;
      if (!sealed) continue;
      const now = new Date().toISOString();
      const meta: Kept = { id: i.id, ownerId: o.me, format: i.format === 'sagas' ? 'sagas' : 'glints', title: i.title, creator: i.creator?.displayName ?? (i.creator?.username ? `@${i.creator.username}` : ''), seconds: i.seconds, aspect: i.aspect, bytes: sealed.length, savedAt: now, openedAt: now, loudness: i.loudness ?? null, from: 'round-up' };
      await addDownload(meta as Download, sealed);
      added += 1;
    }
    return added;
  } finally {
    running = false;
  }
}

/** After the first screen has settled, whenever the connection changes, and every hour while YuhShi stays open. */
export function useRoundUpOffline(): void {
  const { session, platform, snap, prefs, lite } = useApp();
  const me = snap.me?.userId ?? '';
  const on = roundUpOfflineOn({ choice: prefs.roundUpOffline, saver: prefs.videoQuality === 'data-saver', lite });
  useEffect(() => {
    if (!me || !downloadsSupported()) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    // After Watch later, which goes first when room is short.
    const soon = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => void keepRoundUp({ session, platform, me, lite, on }).catch(() => 0), 8000);
    };
    soon();
    const hour = setInterval(soon, 3600_000);
    const off = platform.onConnectionChange(soon);
    return () => {
      if (t) clearTimeout(t);
      clearInterval(hour);
      off();
    };
  }, [session, platform, me, lite, on]);
}
