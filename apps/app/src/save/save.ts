import { create } from '@yuhshi/registers';
import { insideLayout, luma, markLayout, markStyle, savedName, type Corner } from './mark';

/**
 * Saves a photo with the Yuhshi mark (web): the full logo and @username in the corner and a faint full logo across the
 * middle, drawn on a canvas from Yuhshi's copy and downloaded as a fresh JPEG, so no location, device or account data can be in the file (L27).
 */
export type SaveResult = 'saved' | 'denied' | 'failed';
export interface SaveRequest {
  uri: string;
  headers?: Record<string, string>;
  username: string | null;
  mark: boolean;
  corner?: Corner;
  rtl?: boolean;
}

/** Blends a colour with transparency for the soft halo behind the name. */
function withAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export async function savePhoto(req: SaveRequest): Promise<SaveResult> {
  try {
    const res = await fetch(req.uri, { credentials: 'same-origin', ...(req.headers ? { headers: req.headers } : {}) });
    if (!res.ok) return 'failed';
    const bitmap = await createImageBitmap(await res.blob());
    const max = create.save.photo.maxSidePx;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'failed';
    ctx.drawImage(bitmap, 0, 0, width, height);
    if (req.mark) {
      const average = (box: { x: number; y: number; width: number; height: number }) => {
        const px = ctx.getImageData(box.x, box.y, box.width, box.height).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < px.length; i += 4) {
          r += px[i]!;
          g += px[i + 1]!;
          b += px[i + 2]!;
        }
        const n = px.length / 4 || 1;
        return luma(r / n, g / n, b / n);
      };
      const picture = async (svg: string) => {
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        await img.decode();
        return img;
      };
      // Both places are read from the photo before anything is drawn on it.
      const L = markLayout(width, height, { corner: req.corner, rtl: req.rtl, withName: Boolean(req.username) });
      const I = insideLayout(width, height);
      const corner = markStyle(average(L.sample));
      const inside = markStyle(average(I.sample));
      // The faint logo across the middle: seen, never over the picture.
      ctx.globalAlpha = I.opacity;
      ctx.drawImage(await picture(inside.svg), I.logo.x, I.logo.y, I.logo.width, I.logo.height);
      ctx.globalAlpha = 1;
      ctx.shadowColor = withAlpha(corner.halo, 0.6);
      ctx.shadowBlur = Math.round(L.logo.height * 0.2);
      ctx.drawImage(await picture(corner.svg), L.logo.x, L.logo.y, L.logo.width, L.logo.height);
      if (req.username) {
        ctx.font = `600 ${L.text.size}px Figtree, "Noto Sans", sans-serif`;
        ctx.textAlign = L.text.align;
        ctx.fillStyle = corner.ink;
        ctx.fillText(`@${req.username}`, L.text.x, L.text.y);
      }
      ctx.shadowBlur = 0;
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, create.save.photo.format, create.save.photo.quality));
    if (!blob) return 'failed';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = savedName('photo');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'saved';
  } catch {
    return 'failed';
  }
}

/** The phone version needs a host mounted in the app; the web needs none. */
export function SaveHost() {
  return null;
}
