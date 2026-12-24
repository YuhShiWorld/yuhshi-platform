/**
 * Paints a lens (registers/lenses.v1.json) on a canvas: the camera's live picture, the photo editor and every frame of a
 * video all use this, so they match. The shapes come from `lensShapes`; a culture lens's picture is read once from
 * YuhShi's own address and kept for the visit.
 */
import { isOwnLens, lensShapes, type LensPick, type Shape } from '@yuhshi/registers/lenses';
import { platform } from '../platform';

const paths = new Map<string, Path2D>();
const path = (d: string) => paths.get(d) ?? (paths.size > 60 && paths.clear(), paths.set(d, new Path2D(d)), paths.get(d)!);
const arts = new Map<string, HTMLImageElement>();
export const lensArtUri = (id: string) => `${platform.apiBase}/v1/lenses/${id}/art`;

/** Loads what a lens needs. False when a culture lens's picture can't be had: it was taken down, or there is no connection. */
export async function readyLens(lens: LensPick | null | undefined): Promise<boolean> {
  if (!lens || lens.id === 'none' || isOwnLens(lens.id) || arts.has(lens.id)) return true;
  try {
    const r = await fetch(lensArtUri(lens.id));
    if (!r.ok) return false;
    const img = new Image();
    img.src = URL.createObjectURL(await r.blob());
    await img.decode();
    arts.set(lens.id, img);
    return true;
  } catch {
    return false;
  }
}

export function drawLens(ctx: CanvasRenderingContext2D, lens: LensPick | null | undefined, w: number, h: number, t: number) {
  if (lens) drawShapes(ctx, lensShapes(lens, w, h, t), arts.get(lens.id));
}

/** A culture lens's picture filling w × h, cut at the sides rather than stretched. */
export function drawArt(ctx: CanvasRenderingContext2D, id: string, w: number, h: number) {
  const img = arts.get(id);
  if (!img) return;
  const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  ctx.drawImage(img, (w - img.naturalWidth * k) / 2, (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
}

export function drawShapes(ctx: CanvasRenderingContext2D, shapes: readonly Shape[], img?: HTMLImageElement) {
  ctx.save();
  for (const s of shapes) {
    ctx.globalAlpha = Math.max(0, Math.min(1, s.a));
    if (s.k === 'glow') {
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
      g.addColorStop(0, s.colour);
      g.addColorStop(1, `${s.colour}00`);
      ctx.fillStyle = g;
      ctx.fillRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
    } else if (s.k === 'dot') {
      ctx.fillStyle = s.colour;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.k === 'path') {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate((s.turn * Math.PI) / 180);
      ctx.scale(s.s, s.s);
      if (s.line) {
        ctx.lineWidth = s.line;
        ctx.strokeStyle = s.colour;
        ctx.stroke(path(s.d));
      } else {
        ctx.fillStyle = s.colour;
        ctx.fill(path(s.d));
      }
      ctx.restore();
    } else if (s.k === 'bubble') {
      ctx.fillStyle = s.colour;
      ctx.beginPath();
      ctx.roundRect(s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, s.h / 2);
      const foot = s.x + s.tail * s.w * 0.28;
      ctx.moveTo(foot - s.size * 0.35, s.y + s.h / 2 - 1);
      ctx.lineTo(foot + s.tail * s.size * 0.35, s.y + s.h / 2 + s.size * 0.5);
      ctx.lineTo(foot + s.size * 0.35, s.y + s.h / 2 - 1);
      ctx.fill();
      ctx.fillStyle = s.ink;
      ctx.font = `700 ${s.size}px Figtree, "Noto Sans", "Noto Sans Arabic", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.words, s.x, s.y + s.size * 0.04, s.w - s.size);
    } else {
      if (!img) continue;
      ctx.save();
      ctx.translate(s.x, s.y);
      if (s.flip) ctx.scale(-1, 1);
      ctx.drawImage(img, -s.w / 2, -s.h / 2, s.w, s.h);
      ctx.restore();
    }
  }
  ctx.restore();
}
