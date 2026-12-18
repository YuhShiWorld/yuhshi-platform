/**
 * Frames of a chosen video suggested as its thumbnail in YuhStudio (NEW UPDATE, owner 2026-12-18: "you can choose from
 * the suggestions from your video what thumbnail to use"). On the web the frames are drawn from the video itself on
 * this device; on phones the moments are offered by time, and the picture is made by YuhShi's server when the video
 * is checked (the phone apps' own frame pictures come with their device builds). The best one is chosen the same way
 * as the server's automatic thumbnail (`thumbnailScore`).
 */
import { Platform } from 'react-native';
import { THUMBNAIL_CANDIDATES, thumbnailScore } from '@yuhshi/registers/video';

export type SuggestedFrame = { at: number; uri: string | null; best: boolean };

const SIDE = 240;
const WAIT_MS = 4000;

function seek(el: HTMLVideoElement, at: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      el.removeEventListener('seeked', onSeeked);
      el.removeEventListener('error', onError);
      clearTimeout(timer);
      resolve(ok);
    };
    const onSeeked = () => done(true);
    const onError = () => done(false);
    const timer = setTimeout(() => done(false), WAIT_MS);
    el.addEventListener('seeked', onSeeked);
    el.addEventListener('error', onError);
    el.currentTime = at;
  });
}

function loaded(el: HTMLVideoElement): Promise<boolean> {
  if (el.readyState >= 1) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), WAIT_MS);
    el.addEventListener('loadedmetadata', () => (clearTimeout(timer), resolve(true)), { once: true });
    el.addEventListener('error', () => (clearTimeout(timer), resolve(false)), { once: true });
  });
}

/** The moments to suggest, in time order, the best marked. Pictures where this device can draw them. */
export async function suggestFrames(blob: Blob | null, seconds: number): Promise<SuggestedFrame[]> {
  const times = THUMBNAIL_CANDIDATES.map((s) => Math.round(seconds * s * 10) / 10);
  const plain = (): SuggestedFrame[] => times.map((at, i) => ({ at, uri: null, best: i === 1 }));
  if (Platform.OS !== 'web' || !blob || typeof document === 'undefined') return plain();
  const url = URL.createObjectURL(blob);
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.preload = 'auto';
  el.src = url;
  try {
    if (!(await loaded(el)) || !el.videoWidth) return plain();
    const scale = SIDE / Math.max(el.videoWidth, el.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(el.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(el.videoHeight * scale));
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return plain();
    const out: { at: number; uri: string | null; score: number }[] = [];
    for (const at of times) {
      if (!(await seek(el, at))) {
        out.push({ at, uri: null, score: -1 });
        continue;
      }
      g.drawImage(el, 0, 0, canvas.width, canvas.height);
      const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
      const grey = new Uint8Array(px.length / 4);
      for (let i = 0; i < grey.length; i++) grey[i] = Math.round(0.299 * px[i * 4]! + 0.587 * px[i * 4 + 1]! + 0.114 * px[i * 4 + 2]!);
      out.push({ at, uri: canvas.toDataURL('image/jpeg', 0.75), score: thumbnailScore(grey) });
    }
    const top = out.reduce((b, f, i) => (f.score > out[b]!.score ? i : b), 0);
    return out.map((f, i) => ({ at: f.at, uri: f.uri, best: i === top }));
  } catch {
    return plain();
  } finally {
    el.removeAttribute('src');
    el.load();
    URL.revokeObjectURL(url);
  }
}
