import { placesAroundFaces } from './faces';
import type { EndKind, Scan } from '../create/video/paint';
import { create } from '@yuhshi/registers';
import { fitFor, partsFor, platforms, shapeSize, type Platform, type ShapeId } from '@yuhshi/registers/platforms';
import type { Captions } from '@yuhshi/registers/video';
import { startVideoEdit } from '../create/video/timeline';
import { canSaveVideo } from './save-video';

/**
 * Share Out on the web (Master Blueprint L22): the member's own video made again on the phone in the platform's
 * shape and length, each part with the YuhShi mark and the closing, then handed to the phone's share sheet (or saved
 * where there is none). The file is painted fresh, so no location, device or account data is in it. Nothing is posted
 * by YuhShi and nothing is read back.
 */
export type ShareOutResult = { state: 'shared' | 'saved' | 'cancelled'; parts: number } | { state: 'unsupported' | 'failed'; parts: 0 };

export interface ShareOutRequest {
  uri: string;
  headers?: Record<string, string>;
  platform: Platform;
  /** The creator's @username under the mark (on by default; off for this share only). */
  username: string | null;
  captions: Captions | null;
  burnCaptions: boolean;
  viewerLang: string;
  rtl: boolean;
  lite: boolean;
  /** The kind of video, for its end screen; a part of a longer video shared on its own closes as a YuhBit. */
  kind?: EndKind;
  /** A video made for a business (rule 92): its "Paid partnership with {business}" words, drawn into the file. */
  paid?: string;
  /** The video's own address for the end screen's QR code, when everyone can open it (`scanOf`). */
  scan?: Scan;
  onProgress?: (k: number) => void;
}

export const canShareOut = canSaveVideo;

export function shareFileName(platform: string, part: number, parts: number, at: Date = new Date()): string {
  const stamp = at.toISOString().slice(0, 19).replace(/[-:T]/g, '');
  return `yuhshi-${platform}-${stamp}${parts > 1 ? `-part${part}of${parts}` : ''}.mp4`;
}

/**
 * The files for one platform, made on the phone: its shape and length, each part with the YuhShi mark and the closing.
 * Used by the share sheet and by direct posting (owner, 2026-12-24), so both send exactly the same video.
 */
export async function makeShareFiles(req: ShareOutRequest): Promise<{ files: File[] } | { state: 'unsupported' | 'failed' }> {
  if (!canShareOut()) return { state: 'unsupported' };
  try {
    const res = await fetch(req.uri, { credentials: 'same-origin', ...(req.headers ? { headers: req.headers } : {}) });
    if (!res.ok) return { state: 'failed' };
    const { readOriginal, renderVideo } = await import('../create/video/encode');
    const blob = await res.blob();
    const read = await readOriginal(blob);
    if (typeof read === 'string') return { state: read === 'unsupported' ? 'unsupported' : 'failed' };
    const info = read.info;
    const shape = req.platform.shape as ShapeId;
    const out = shapeSize(shape, info, create.editor.video.output.shortSidePx);
    const layout = { fit: fitFor(info, out), source: { width: info.width, height: info.height } };
    const parts = partsFor(info.seconds, req.platform.maxSeconds);
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Captions travel in one language, the video's own words (owner, 2026-12-11: two lines only).
    const burn = req.burnCaptions && req.captions?.tracks[0] ? req.captions : null;
    const files: File[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const base = startVideoEdit(info.seconds);
      const edit = { ...base, parts: [{ id: `share${i}`, start: part.start, end: part.end }] };
      // Only where the picture keeps its shape: cropped or set on a blur, its faces are somewhere else.
      const places = req.lite || Math.abs(info.width / info.height - out.width / out.height) > 0.02 ? null : await placesAroundFaces(blob, part.end - part.start, () => false, part.start);
      const made = await renderVideo(read, edit, {
        lite: req.lite,
        out,
        layout,
        captions: burn ? { track: burn.tracks[0]!, bottom: platforms.safeZones[shape].bottom, offset: part.start } : null,
        mark: { places, username: req.username, rtl: req.rtl, reduced, address: true, lite: req.lite, ...(parts.length > 1 ? { kind: 'bit' as EndKind } : req.kind ? { kind: req.kind } : {}), ...(req.paid ? { paid: req.paid } : {}), ...(req.scan ? { scan: req.scan } : {}) },
        onProgress: (k) => req.onProgress?.((i + k) / parts.length),
      });
      if (typeof made === 'string') return { state: made === 'unsupported' ? 'unsupported' : 'failed' };
      files.push(new File([made.blob], shareFileName(req.platform.id, i + 1, parts.length), { type: 'video/mp4' }));
    }
    return { files };
  } catch {
    return { state: 'failed' };
  }
}

export async function shareOut(req: ShareOutRequest): Promise<ShareOutResult> {
  try {
    const made = await makeShareFiles(req);
    if ('state' in made) return { state: made.state, parts: 0 };
    const files = made.files;
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files })) {
      try {
        await nav.share({ files });
        return { state: 'shared', parts: files.length };
      } catch (e) {
        if ((e as { name?: string })?.name === 'AbortError') return { state: 'cancelled', parts: files.length };
        // The share sheet refused (for example inside another app's frame): fall back to saving.
      }
    }
    for (const f of files) {
      const url = URL.createObjectURL(f);
      const a = document.createElement('a');
      a.href = url;
      a.download = f.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
    return { state: 'saved', parts: files.length };
  } catch {
    return { state: 'failed', parts: 0 };
  }
}
