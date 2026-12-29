import { brand } from '@yuhshi/tokens';
import { editColour, hexToRgb } from './color';
import { drawLines, shapePath } from './draw';
import { cropRect, ratio, type Edit, type TextItem } from './edits';
import { lenses } from '@yuhshi/registers/lenses';
import { drawLens } from './lens';
import { dayStickerBox, drawDayFrame, isDaySticker } from './day-studio';
import { itemPicture } from './item-pictures';
import { COLOURS, lookOf, paintOf } from './text-layer';

/**
 * Draws an edit on the web (L27): turn and flip, straighten, crop, colour matrix, the filter's soft overlay, vignette,
 * blurred areas and text, in that order. The same order is used on phones (render.native.tsx), so the preview, the
 * saved photo and what YuhShi checks all match.
 */
export type Source = ImageBitmap | HTMLImageElement | HTMLCanvasElement;


function rgba(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
}

export function renderEdit(src: Source, e: Edit, maxSide: number): HTMLCanvasElement {
  const sw = 'naturalWidth' in src ? src.naturalWidth : src.width;
  const sh = 'naturalHeight' in src ? src.naturalHeight : src.height;
  const c = cropRect(sw, sh, e);
  const want = ratio(e.aspect);
  // The longer side is at most maxSide, and never larger than the cropped part of the original.
  const outW = Math.max(1, Math.round(want >= 1 ? Math.min(maxSide, c.w) : Math.min(maxSide, c.h) * want));
  const outH = Math.max(1, Math.round(outW / want));
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const k = outW / c.w;
  ctx.save();
  // Work in the turned picture's space: centre of the crop at the canvas centre, then straighten, turn and flip.
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((e.straighten * Math.PI) / 180);
  ctx.scale(k, k);
  const turned = e.rotate % 180 === 90;
  const W = turned ? sh : sw;
  const H = turned ? sw : sh;
  ctx.translate(W / 2 - (c.x + c.w / 2), H / 2 - (c.y + c.h / 2));
  ctx.rotate((e.rotate * Math.PI) / 180);
  if (e.flip) ctx.scale(-1, 1);
  ctx.drawImage(src, -sw / 2, -sh / 2, sw, sh);
  ctx.restore();

  // Colour: one matrix for light and filter.
  const { matrix: m, overlay } = editColour(e.light, e.filter, e.strength);
  const img = ctx.getImageData(0, 0, outW, outH);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]! / 255, g = d[i + 1]! / 255, b = d[i + 2]! / 255;
    d[i] = (m[0]! * r + m[1]! * g + m[2]! * b + m[4]!) * 255;
    d[i + 1] = (m[5]! * r + m[6]! * g + m[7]! * b + m[9]!) * 255;
    d[i + 2] = (m[10]! * r + m[11]! * g + m[12]! * b + m[14]!) * 255;
  }
  ctx.putImageData(img, 0, 0);
  drawFinish(ctx, outW, outH, overlay, e.light.vignette);
  // Blurred areas: pixelated so faces, plates and screens can't be read, on every phone the same.
  for (const a of e.blurs) {
    const x = Math.round(a.x * outW), y = Math.round(a.y * outH), w = Math.max(1, Math.round(a.w * outW)), h = Math.max(1, Math.round(a.h * outH));
    const block = Math.max(6, Math.round(Math.min(w, h) / 8));
    const area = ctx.getImageData(x, y, w, h);
    for (let by = 0; by < h; by += block) {
      for (let bx = 0; bx < w; bx += block) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let yy = by; yy < Math.min(h, by + block); yy++) for (let xx = bx; xx < Math.min(w, bx + block); xx++) {
          const i = (yy * w + xx) * 4;
          r += area.data[i]!; g += area.data[i + 1]!; b += area.data[i + 2]!; n++;
        }
        for (let yy = by; yy < Math.min(h, by + block); yy++) for (let xx = bx; xx < Math.min(w, bx + block); xx++) {
          const i = (yy * w + xx) * 4;
          area.data[i] = r / n; area.data[i + 1] = g / n; area.data[i + 2] = b / n;
        }
      }
    }
    ctx.putImageData(area, x, y);
  }
  drawLens(ctx, e.lens, outW, outH, lenses.motion.stillAt);
  if (e.dayFrame) drawDayFrame(ctx, outW, outH, e.dayFrame);
  drawLines(ctx, e.lines, outW, outH);
  for (const t of e.texts) drawText(ctx, t, outW, outH);
  return canvas;
}

/** The filter's soft overlay and the vignette, drawn over the coloured picture (photos and video frames alike). */
export function drawFinish(ctx: CanvasRenderingContext2D, w: number, h: number, overlay: { from: string; to: string; alpha: number } | null | undefined, vignette: number) {
  if (overlay) {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, rgba(overlay.from, overlay.alpha));
    g.addColorStop(1, rgba(overlay.to, overlay.alpha));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  if (vignette > 0) {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) / 2);
    g.addColorStop(0, rgba(brand.universe, 0));
    g.addColorStop(1, rgba(brand.universe, vignette));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}

/** A blurred area on a frame of a video: at most 8 blocks each way, so a face, a plate or a screen can't be read. */
let small: HTMLCanvasElement | null = null;
export function drawBlurItem(ctx: CanvasRenderingContext2D, t: TextItem, w: number, h: number) {
  const side = t.size * w;
  const x = Math.max(0, Math.round(t.x * w - side / 2)), y = Math.max(0, Math.round(t.y * h - side / 2));
  const bw = Math.min(w, Math.round(t.x * w + side / 2)) - x, bh = Math.min(h, Math.round(t.y * h + side / 2)) - y;
  if (bw < 1 || bh < 1) return;
  small ??= document.createElement('canvas');
  small.width = small.height = 8;
  const s = small.getContext('2d')!;
  s.imageSmoothingEnabled = true;
  s.imageSmoothingQuality = 'high';
  s.drawImage(ctx.canvas, x, y, bw, bh, 0, 0, 8, 8);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, 8, 8, x, y, bw, bh);
  ctx.restore();
}

export function drawText(ctx: CanvasRenderingContext2D, t: TextItem, w: number, h: number) {
  if (t.kind === 'blur') return; // Painted into the picture itself, under everything else (drawBlurItem).
  const size = Math.max(12, Math.round(t.size * w));
  const cx = t.x * w, cy = t.y * h;
  ctx.save();
  ctx.translate(cx, cy);
  if (t.angle) ctx.rotate((t.angle * Math.PI) / 180);
  if (t.kind === 'flag' || t.kind === 'sticker') {
    // Flags are drawn round, as everywhere in YuhShi; stickers keep their own shape.
    const img = itemPicture(t);
    if (img) {
      if (t.kind === 'flag') {
        ctx.beginPath();
        ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
        ctx.clip();
      }
      // YuhShi Day's pills keep their own width (day-studio.ts); every other sticker is drawn in its square.
      const box = t.kind === 'sticker' && isDaySticker(t.code) ? dayStickerBox(t.code, size) : { w: size, h: size };
      ctx.drawImage(img, -box.w / 2, -box.h / 2, box.w, box.h);
    }
    ctx.restore();
    return;
  }
  if (t.kind === 'shape') {
    const s = shapePath(t.code, size);
    ctx.strokeStyle = COLOURS[lookOf(t).colour];
    ctx.lineWidth = s.width;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(s.d));
    ctx.restore();
    return;
  }
  const p = paintOf(t);
  ctx.font = `700 ${size}px Figtree, "Noto Sans", "Noto Sans Arabic", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = t.text.split('\n');
  const lh = size * 1.25;
  if (p.box && t.kind !== 'emoji') {
    const width = Math.max(...lines.map((l) => ctx.measureText(l).width)) + size;
    ctx.fillStyle = rgba(p.box, lookOf(t).look === 'soft' ? 0.72 : 0.92);
    const bh = lines.length * lh + size * 0.5;
    ctx.beginPath();
    ctx.roundRect(-width / 2, -bh / 2, width, bh, size * 0.4);
    ctx.fill();
  }
  if (p.shadow && t.kind !== 'emoji') {
    ctx.shadowColor = rgba(brand.universe, 0.55);
    ctx.shadowBlur = size * 0.25;
    ctx.shadowOffsetY = size * 0.04;
  }
  lines.forEach((l, i) => {
    const y = (i - (lines.length - 1) / 2) * lh;
    if (p.stroke && t.kind !== 'emoji') {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, size * 0.16);
      ctx.strokeStyle = p.stroke;
      ctx.strokeText(l, 0, y);
    }
    ctx.fillStyle = p.ink;
    ctx.fillText(l, 0, y);
  });
  ctx.restore();
}

/** Loads a picture for editing (a data or blob address). */
export function loadImage(uri: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = uri;
  });
}

/** The finished picture as base64 JPEG, ready to send. */
export function toJpegBase64(canvas: HTMLCanvasElement, quality = 0.85): string {
  return canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
}
