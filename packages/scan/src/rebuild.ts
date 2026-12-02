import { photos } from '@yuhshi/registers';
import { imageScan } from '@yuhshi/registers/scan';
import type { Pixels } from './codecs';
import { decode, encodeWebp, shrink } from './codecs';

export type PictureKind = keyof typeof photos.kinds;
export type PictureType = 'image/png' | 'image/jpeg' | 'image/webp';

/**
 * Clean rebuild (Image Upload Criteria Framework, check 4): the upload is decoded to pixels, turned upright and
 * written again as fresh WebP files at each size the register keeps for its kind. Nothing from the uploaded
 * file (metadata, colour profiles, hidden chunks, trailing bytes) survives, and every size is ready for phones
 * and Lite. Throws when the picture cannot be decoded.
 */
export async function cleanRebuild(bytes: Uint8Array, type: PictureType, kind: PictureKind): Promise<{ upright: Pixels; sizes: { width: number; bytes: Uint8Array }[] }> {
  const upright = await decode(bytes, type);
  const kept = [...photos.kinds[kind].kept].sort((a, b) => b - a);
  const quality = imageScan.rebuild.quality;
  const sizes: { width: number; bytes: Uint8Array }[] = [];
  for (const w of kept) {
    const width = Math.min(w, upright.width);
    if (sizes.some((s) => s.width === width)) continue;
    sizes.push({ width, bytes: await encodeWebp(await shrink(upright, width), quality) });
  }
  return { upright, sizes };
}

/** The stored size to send for a wanted width: the smallest at least that wide, else the largest. */
export function sizeFor(stored: readonly number[], wanted: number | undefined): number {
  const sorted = [...stored].sort((a, b) => a - b);
  if (!wanted) return sorted[sorted.length - 1]!;
  return sorted.find((w) => w >= wanted) ?? sorted[sorted.length - 1]!;
}
