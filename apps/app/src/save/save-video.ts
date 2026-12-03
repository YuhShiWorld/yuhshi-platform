import { startVideoEdit } from '../create/video/timeline';

/**
 * Saves a video with the Yuhshi mark: the Sequential Signature and the closing (web, L27, L22): Yuhshi's copy is fetched, every frame is
 * painted again with the mark, and a fresh MP4 is downloaded, so no location, device or account data can be in the
 * file. The mark is never off on videos. In-app playback never shows it.
 */
export type SaveVideoResult = 'saved' | 'unsupported' | 'failed';
export interface SaveVideoRequest {
  uri: string;
  headers?: Record<string, string>;
  username: string | null;
  codes?: string[];
  rtl: boolean;
  /** The saver's own profile picture for the Creator Label: photo or Yuhshi avatar address, else initials. */
  pictureUri?: string | null;
  picture?: { initials: string; hue: string; onHue?: string };
  lite: boolean;
  onProgress?: (k: number) => void;
}

export const canSaveVideo = () => typeof window !== 'undefined' && 'VideoEncoder' in window;

export function savedVideoName(at: Date = new Date()): string {
  return `yuhshi-video-${at.toISOString().slice(0, 19).replace(/[-:T]/g, '')}.mp4`;
}

export async function saveVideo(req: SaveVideoRequest): Promise<SaveVideoResult> {
  if (!canSaveVideo()) return 'unsupported';
  try {
    const res = await fetch(req.uri, { credentials: 'same-origin', ...(req.headers ? { headers: req.headers } : {}) });
    if (!res.ok) return 'failed';
    // The encoder loads only now, never with the screen.
    const { readOriginal, renderVideo } = await import('../create/video/encode');
    const read = await readOriginal(await res.blob());
    if (typeof read === 'string') return read === 'unsupported' ? 'unsupported' : 'failed';
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const out = await renderVideo(read, startVideoEdit(read.info.seconds), {
      lite: req.lite,
      mark: { username: req.username, ...(req.codes ? { codes: req.codes } : {}), rtl: req.rtl, reduced, pictureUri: req.pictureUri ?? null, ...(req.picture ? { picture: req.picture } : {}) },
      ...(req.onProgress ? { onProgress: req.onProgress } : {}),
    });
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
    return 'failed';
  }
}
