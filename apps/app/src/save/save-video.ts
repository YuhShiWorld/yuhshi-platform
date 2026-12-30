import { placesAroundFaces } from './faces';
import { startVideoEdit } from '../create/video/timeline';
import type { EndKind, Scan } from '../create/video/paint';

/**
 * Saves a video with the YuhShi mark: the Sequential Signature and the closing (web, L27, L22): YuhShi's copy is fetched, every frame is
 * painted again with the mark, and a fresh MP4 is downloaded, so no location, device or account data can be in the
 * file. The mark is never off on videos. In-app playback never shows it.
 */
/** `stopped`: the person tapped Save again while it was being made; nothing is downloaded or kept. */
export type SaveVideoResult = 'saved' | 'stopped' | 'unsupported' | 'failed';
export interface SaveVideoRequest {
  uri: string;
  headers?: Record<string, string>;
  username: string | null;
  codes?: string[];
  /** The kind of video, for its end screen (registers/create.v1.json mark.endCard.kinds). */
  kind?: EndKind;
  /** A video made for a business (rule 92): its "Paid partnership with {business}" words, drawn into the file. */
  paid?: string;
  /** The video's own address for the end screen's QR code, when everyone can open it (`scanOf`). */
  scan?: Scan;
  rtl: boolean;
  /** The saver's own profile picture for the Creator Label: photo or YuhShi avatar address, else initials. */
  pictureUri?: string | null;
  picture?: { initials: string; hue: string; onHue?: string };
  lite: boolean;
  onProgress?: (k: number) => void;
  /** A second tap on Save stops the copy being made (owner, 2026-12-11). */
  signal?: AbortSignal;
}

export const canSaveVideo = () => typeof window !== 'undefined' && 'VideoEncoder' in window;

export function savedVideoName(at: Date = new Date()): string {
  return `yuhshi-video-${at.toISOString().slice(0, 19).replace(/[-:T]/g, '')}.mp4`;
}

export async function saveVideo(req: SaveVideoRequest): Promise<SaveVideoResult> {
  if (!canSaveVideo()) return 'unsupported';
  const stopped = () => req.signal?.aborted === true;
  try {
    const res = await fetch(req.uri, { credentials: 'same-origin', ...(req.headers ? { headers: req.headers } : {}), ...(req.signal ? { signal: req.signal } : {}) });
    if (stopped()) return 'stopped';
    if (!res.ok) return 'failed';
    // The encoder loads only now, never with the screen.
    const { readOriginal, renderVideo } = await import('../create/video/encode');
    const copy = await res.blob();
    const read = await readOriginal(copy);
    if (stopped()) return 'stopped';
    if (typeof read === 'string') return read === 'unsupported' ? 'unsupported' : 'failed';
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const places = req.lite ? null : await placesAroundFaces(copy, read.info.seconds, stopped);
    const out = await renderVideo(read, startVideoEdit(read.info.seconds), {
      lite: req.lite,
      mark: { places, username: req.username, ...(req.codes ? { codes: req.codes } : {}), ...(req.kind ? { kind: req.kind } : {}), ...(req.paid ? { paid: req.paid } : {}), ...(req.scan ? { scan: req.scan } : {}), lite: req.lite, rtl: req.rtl, reduced, pictureUri: req.pictureUri ?? null, ...(req.picture ? { picture: req.picture } : {}) },
      ...(req.onProgress ? { onProgress: req.onProgress } : {}),
      ...(req.signal ? { signal: req.signal } : {}),
    });
    // Stopped: no partial file is ever handed to the browser.
    if (stopped()) return 'stopped';
    if (typeof out === 'string') return out === 'unsupported' ? 'unsupported' : 'failed';
    const url = URL.createObjectURL(out.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = savedVideoName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return 'saved';
  } catch {
    return stopped() ? 'stopped' : 'failed';
  }
}
