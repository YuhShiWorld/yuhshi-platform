/**
 * The live picture (owner, 2026-12-19: YuhHome filled like the agreed design). While a host is live with the camera
 * on, their app sends a small still of their own camera every `photos.kinds.live.everySeconds` (and once soon after
 * going live), so YuhLive cards show the live picture. YuhShi's server rebuilds and scans each one like every
 * picture; only the newest shown still is kept, and all go when the live ends. Nothing is sent with the camera off.
 * The phone apps send theirs with their device builds (registers/photos.v1.json kinds.live).
 */
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { photos } from '@yuhshi/registers';
import { useApp } from '../context';

const LIVE = (photos.kinds as unknown as { live: { everySeconds: number; maxSidePx: number; minSidePx: number; maxBytes: number } }).live;

/** One still of a camera stream as base64 JPEG within the live picture's limits, or null when it can't be taken. */
export async function stillOf(stream: MediaStream): Promise<string | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const track = stream.getVideoTracks()[0];
  if (!track || track.readyState !== 'live' || !track.enabled) return null;
  const v = document.createElement('video');
  v.playsInline = true;
  // Only the camera's picture, no sound track, so the browser plays it without asking (no muting needed).
  v.srcObject = new MediaStream([track]);
  try {
    await v.play();
    if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
    const big = Math.max(v.videoWidth, v.videoHeight);
    if (!big) return null;
    const scale = Math.min(1, LIVE.maxSidePx / big);
    const w = Math.round(v.videoWidth * scale);
    const h = Math.round(v.videoHeight * scale);
    if (Math.min(w, h) < LIVE.minSidePx) return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')?.drawImage(v, 0, 0, w, h);
    for (const q of [0.8, 0.65, 0.5]) {
      const data = c.toDataURL('image/jpeg', q).split(',')[1] ?? '';
      if (data && (data.length * 3) / 4 <= LIVE.maxBytes) return data;
    }
    return null;
  } catch {
    return null;
  } finally {
    v.pause();
    v.srcObject = null;
  }
}

/** Sends the host's still to `path` (…/picture) while `on`, every few seconds; quiet when it can't. */
export function useLiveStill(stream: MediaStream | null, path: string | null, on: boolean) {
  const { session } = useApp();
  useEffect(() => {
    if (!stream || !path || !on) return;
    let stop = false;
    const send = async () => {
      const data = await stillOf(stream);
      if (!stop && data) await session.api.post(path, { data });
    };
    const first = setTimeout(() => void send(), 3000);
    const every = setInterval(() => void send(), LIVE.everySeconds * 1000);
    return () => {
      stop = true;
      clearTimeout(first);
      clearInterval(every);
    };
  }, [stream, path, on, session]);
}
