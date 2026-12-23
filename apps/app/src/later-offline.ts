/**
 * Watch later works offline (owner, 2026-12-17: "Apply and build all"; registers/video.v1.json lists.laterOffline).
 * The newest videos in Watch later are kept as Downloads for later: sealed inside the app for this account, like any
 * download, never a file on the phone. Only on Wi-Fi (or mobile data when the person allows downloads on it), only
 * within the downloads space, and only while they stay in Watch later; the download rules (30 days unopened, gone
 * when the creator deletes or limits it) still apply. Phones follow when phone builds run (the downloads module).
 */
import { video } from '@yuhshi/registers/video';
import { addDownload, bytesUsed, downloadsSupported, listDownloads, removeDownload } from './downloads';
import type { Level } from './even-volume';
import type { Platform } from './platform';
import type { AppSession as Session } from './session';
import { useEffect } from 'react';
import { useApp } from './context';

const DL = video.downloads;
const NEWEST = video.lists.laterOffline.newest;

type LaterItem = {
  id: string;
  format: 'glints' | 'yarns' | 'sagas' | 'lessons';
  title: string | null;
  seconds: number;
  aspect: number;
  creator: { displayName?: string | null; username?: string | null } | null;
  copies: { main: { bytes: number; height: number }; small: { bytes: number; height: number } | null } | null;
  card?: unknown;
  loudness?: Level | null;
};

/** The copy a download keeps: at most 720p on the free plans. */
function copyOf(c: LaterItem['copies']): { copy: 'main' | 'small'; bytes: number } | null {
  if (!c) return null;
  if (c.main.height <= DL.freeMaxHeight) return { copy: 'main', bytes: c.main.bytes };
  if (c.small && c.small.height <= DL.freeMaxHeight) return { copy: 'small', bytes: c.small.bytes };
  return null;
}

let running = false;

/** Brings the offline copies in line with Watch later now. Returns how many videos it added. */
export async function keepLaterOffline(o: { session: Session; platform: Platform; me: string; lite: boolean; onMobileData: boolean; on: boolean }): Promise<number> {
  if (running || !downloadsSupported() || !o.me) return 0;
  if (o.platform.connection() === 'offline') return 0;
  running = true;
  try {
    const kept = await listDownloads(o.me);
    const r = await o.session.api.get<{ items: LaterItem[] }>(`/v1/people/${o.me}/lists/later`);
    if (!r.ok) return 0;
    const wanted = o.on ? r.data.items.filter((i) => i.format !== 'lessons' && !i.card).slice(0, NEWEST) : [];
    // Taken away when it left Watch later (or the person switched this off); downloads you chose stay.
    for (const d of kept) if (d.from === 'later' && !wanted.some((i) => i.id === d.id)) await removeDownload(d.id);
    if (!wanted.length) return 0;
    if (o.platform.meteredData() && !o.onMobileData) return 0;
    const limit = (o.lite ? DL.spaceMb.lite : DL.spaceMb.free) * 1024 * 1024;
    const sealer = await o.session.fileSealer();
    if (!sealer) return 0;
    let added = 0;
    for (const item of wanted) {
      if (kept.some((d) => d.id === item.id)) continue;
      const pick = copyOf(item.copies);
      if (!pick || (await bytesUsed(o.me)) + pick.bytes > limit) continue;
      const res = await fetch(`${o.platform.apiBase}/v1/videos/${item.id}/file?copy=${pick.copy}`, { credentials: 'same-origin' }).catch(() => null);
      if (!res?.ok) continue;
      const bytes = await res.arrayBuffer().catch(() => null);
      const sealed = bytes ? await sealer.sealBytes(new Uint8Array(bytes)) : null;
      if (!sealed) continue;
      const now = new Date().toISOString();
      const who = item.creator?.displayName ?? (item.creator?.username ? `@${item.creator.username}` : '');
      await addDownload({ id: item.id, ownerId: o.me, format: item.format === 'yarns' ? 'yarns' : 'glints', title: item.title, creator: who, seconds: item.seconds, aspect: item.aspect, bytes: sealed.length, savedAt: now, openedAt: now, loudness: item.loudness ?? null, from: 'later' }, sealed);
      added += 1;
    }
    return added;
  } finally {
    running = false;
  }
}

/**
 * YuhYarns ready offline (owner, 2026-12-23; registers/video.v1.json yarns.offline): on Wi-Fi only, the new YuhYarns
 * from your Keep ups are kept sealed inside the app so they play with no connection. Never with Data Saver or YuhShi
 * Lite, never on mobile data. Each is removed when it expires (24 hours) or once you have watched it online.
 */
type OfflineYarn = LaterItem & { seen?: boolean; postedAt?: string | null };
const YARN_OFFLINE = (video as unknown as { yarns: { offline: { max: number } }; sets: { yarnHours?: number } }).yarns.offline;
const YARN_HOURS = 24;
let yarnsRunning = false;
export async function keepYarnsOffline(o: { session: Session; platform: Platform; me: string; lite: boolean; saver: boolean }): Promise<number> {
  if (yarnsRunning || !downloadsSupported() || !o.me) return 0;
  if (o.platform.connection() === 'offline') return 0;
  yarnsRunning = true;
  try {
    const kept = await listDownloads(o.me, 'yarns');
    const now = Date.now();
    // Expired ones go, connection or not.
    for (const d of kept) if (d.expiresAt && Date.parse(d.expiresAt) <= now) await removeDownload(d.id);
    if (o.lite || o.saver || o.platform.meteredData()) return 0;
    const r = await o.session.api.get<{ yarns: OfflineYarn[] }>('/v1/yarns');
    if (!r.ok) return 0;
    const wanted = r.data.yarns.filter((y) => !y.seen).slice(0, YARN_OFFLINE.max);
    for (const d of kept) if (!wanted.some((y) => y.id === d.id)) await removeDownload(d.id);
    const limit = DL.spaceMb.free * 1024 * 1024;
    const sealer = await o.session.fileSealer();
    if (!sealer) return 0;
    let added = 0;
    for (const item of wanted) {
      if (kept.some((d) => d.id === item.id)) continue;
      const pick = item.card ? { copy: 'main' as const, bytes: 0 } : copyOf(item.copies);
      if (!pick || (await bytesUsed(o.me)) + pick.bytes > limit) continue;
      let sealed: Uint8Array = new Uint8Array(0);
      if (!item.card) {
        const res = await fetch(`${o.platform.apiBase}/v1/videos/${item.id}/file?copy=${pick.copy}`, { credentials: 'same-origin' }).catch(() => null);
        if (!res?.ok) continue;
        const bytes = await res.arrayBuffer().catch(() => null);
        const done = bytes ? await sealer.sealBytes(new Uint8Array(bytes)) : null;
        if (!done) continue;
        sealed = done;
      }
      const at = new Date().toISOString();
      const who = item.creator?.displayName ?? (item.creator?.username ? `@${item.creator.username}` : '');
      const expiresAt = new Date((item.postedAt ? Date.parse(item.postedAt) : now) + YARN_HOURS * 3_600_000).toISOString();
      await addDownload({ id: item.id, ownerId: o.me, format: 'yarns', title: item.title, creator: who, seconds: item.seconds, aspect: item.aspect, bytes: sealed.length, savedAt: at, openedAt: at, loudness: item.loudness ?? null, from: 'yarns', yarn: item, expiresAt }, sealed);
      added += 1;
    }
    return added;
  } finally {
    yarnsRunning = false;
  }
}

/** The YuhYarns kept on this phone that have not expired, for the player when there is no connection. */
export async function offlineYarns<T>(me: string, now = Date.now()): Promise<T[]> {
  if (!me) return [];
  return (await listDownloads(me, 'yarns')).filter((d) => d.yarn && (!d.expiresAt || Date.parse(d.expiresAt) > now)).map((d) => d.yarn as T);
}

const nudges = new Set<() => void>();
/** Something changed Watch later (a save or a removal): bring the offline copies in line soon. */
export function nudgeLaterOffline(): void {
  nudges.forEach((n) => n());
}

/** Keeps Watch later offline for the signed-in person: after the first screen, on a new connection, and after changes. */
export function useLaterOffline(): void {
  const { session, platform, snap, prefs, lite } = useApp();
  const me = snap.me?.userId ?? '';
  const on = prefs.laterOffline !== false;
  useEffect(() => {
    if (!me) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      if (t) clearTimeout(t);
      // A short pause gathers several quick saves into one pass, after the screen has settled.
      t = setTimeout(() => {
        void keepLaterOffline({ session, platform, me, lite, onMobileData: prefs.downloadsOnMobileData, on }).then(() => keepYarnsOffline({ session, platform, me, lite, saver: prefs.videoQuality === 'data-saver' }));
      }, 2000);
    };
    run();
    const off = platform.onConnectionChange(run);
    nudges.add(run);
    return () => {
      if (t) clearTimeout(t);
      off();
      nudges.delete(run);
    };
  }, [session, platform, me, lite, prefs.downloadsOnMobileData, prefs.videoQuality, on]);
}
