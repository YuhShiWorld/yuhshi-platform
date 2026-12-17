import { create } from '@yuhshi/registers';
import { textCards, typography, type TextCardId } from '@yuhshi/tokens';
import { breakable, directionOf } from '../text-breaks';
import { insideLayout, luma, markLayout, markStyle, savedName, type Corner } from './mark';

/**
 * Saves a photo with the YuhShi mark (web): the full logo and @username in the corner and a faint full logo across the
 * middle, drawn on a canvas from YuhShi's copy and downloaded as a fresh JPEG, so no location, device or account data can be in the file (L27).
 */
export type SaveResult = 'saved' | 'denied' | 'failed';
export interface SaveRequest {
  uri: string;
  headers?: Record<string, string>;
  username: string | null;
  mark: boolean;
  corner?: Corner;
  rtl?: boolean;
  /** A text YuhYarn: draw its words on its colour card (9:16) instead of reading a picture from `uri`. */
  card?: { words: string; card: string };
}

/** The size a text YuhYarn is saved at: a 9:16 story picture. */
export const CARD_PICTURE = { width: 1080, height: 1920 } as const;

/** Lines of words that fit a width at a font, broken between words (a very long word is broken where it must be). */
function wrap(ctx: CanvasRenderingContext2D, words: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of words.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+|\u200B)/u)) {
      const next = line + word;
      if (ctx.measureText(next).width <= width || !line.trim()) line = next;
      else {
        lines.push(line.trimEnd());
        line = word.trimStart();
      }
      while (ctx.measureText(line).width > width && [...line].length > 1) {
        let cut = [...line].length - 1;
        while (cut > 1 && ctx.measureText([...line].slice(0, cut).join('')).width > width) cut -= 1;
        lines.push([...line].slice(0, cut).join(''));
        line = [...line].slice(cut).join('');
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** Draws a text YuhYarn's card and words on a canvas, the words as large as the type scale allows and centred. */
export async function drawCard(ctx: CanvasRenderingContext2D, value: { words: string; card: string }, width: number, height: number): Promise<void> {
  const c = textCards[(value.card in textCards ? value.card : 'spirit') as TextCardId];
  if ('fillTo' in c) {
    const g = ctx.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, c.fill);
    g.addColorStop(1, c.fillTo);
    ctx.fillStyle = g;
  } else ctx.fillStyle = c.fill;
  ctx.fillRect(0, 0, width, height);
  // The words' room: clear of the YuhShi mark at the foot, like the player keeps them clear of the rail.
  const roomW = width * 0.84;
  const roomH = height * 0.7;
  // Steps of the type scale, scaled to the picture (the phone's 390-point width is the reference).
  const k = width / 390;
  const steps = (['display.hero', 'heading.screen', 'heading.section', 'heading.card', 'body.reading'] as const).map((v) => typography[v]);
  if (typeof document !== 'undefined' && 'fonts' in document) await (document as Document).fonts.ready.catch(() => undefined);
  let chosen = steps[steps.length - 1]!;
  let lines: string[] = [];
  for (const t of steps) {
    ctx.font = `${t.fontWeight} ${Math.round(t.fontSize * k)}px Figtree, "Noto Sans", sans-serif`;
    lines = wrap(ctx, breakable(value.words), roomW);
    chosen = t;
    if (lines.length * t.fontSize * k * t.lineHeight <= roomH) break;
  }
  const size = Math.round(chosen.fontSize * k);
  const lineH = size * chosen.lineHeight;
  ctx.font = `${chosen.fontWeight} ${size}px Figtree, "Noto Sans", sans-serif`;
  ctx.fillStyle = c.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  (ctx as CanvasRenderingContext2D & { direction?: string }).direction = directionOf(value.words);
  const top = (height - lines.length * lineH) / 2 - height * 0.04;
  lines.forEach((line, i) => ctx.fillText(line, width / 2, top + lineH * (i + 0.5)));
}

/** Blends a colour with transparency for the soft halo behind the name. */
function withAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export async function savePhoto(req: SaveRequest): Promise<SaveResult> {
  try {
    let width: number;
    let height: number;
    const canvas = document.createElement('canvas');
    let ctx: CanvasRenderingContext2D | null;
    if (req.card) {
      // A text YuhYarn: drawn here from its words and card; nothing is downloaded.
      width = CARD_PICTURE.width;
      height = CARD_PICTURE.height;
      canvas.width = width;
      canvas.height = height;
      ctx = canvas.getContext('2d');
      if (!ctx) return 'failed';
      await drawCard(ctx, req.card, width, height);
    } else {
      const res = await fetch(req.uri, { credentials: 'same-origin', ...(req.headers ? { headers: req.headers } : {}) });
      if (!res.ok) return 'failed';
      const bitmap = await createImageBitmap(await res.blob());
      const max = create.save.photo.maxSidePx;
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      width = Math.round(bitmap.width * scale);
      height = Math.round(bitmap.height * scale);
      canvas.width = width;
      canvas.height = height;
      ctx = canvas.getContext('2d');
      if (!ctx) return 'failed';
      ctx.drawImage(bitmap, 0, 0, width, height);
    }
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
