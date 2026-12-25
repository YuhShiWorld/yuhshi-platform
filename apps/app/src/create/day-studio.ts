/**
 * YuhShi Day in YuhStudio (Master Blueprint L37, the Day's "studio" part): the Day frame and the Day stickers, for
 * pictures and videos made while it is YuhShi Day where the person is.
 *
 * - **The frame:** a thin line round the picture in the year's own colours (the stamp's order), with the Day's globe
 *   breaking it at the top and the stamp's words breaking it at the foot. It sits outside the mark's places and
 *   captions, and the mark never goes to the top or foot middle, so nothing covers anything.
 * - **The stickers:** the Day badge (the official emblem, never redrawn, and the year), the globe, and the Day's
 *   hellos (`hello` in the register) each with its country's flag from YuhShi's one flag file. They are ordinary
 *   stickers on the picture (`code` "day:…"), moved, sized, turned and timed like the others.
 *
 * Never the passport stamp: a stamp is earned once a year and never bought or copied (registers/yuhshi-day.v1.json
 * stamp.rule). Everything is drawn on the device, and the art is the Day's own (registers/day-art.ts).
 */
import * as emblemLight from '@yuhshi/brand/svg/emblem-light';
import { flagSvg, loadFlags } from '@yuhshi/icons/src/flags/index';
import { globeSvg } from '@yuhshi/registers/day-art';
import { stampColours, yuhshiDay } from '@yuhshi/registers/yuhshi-day';
import { neutral, parts } from '@yuhshi/tokens';
import { canvasFont } from '../save/canvas-font';

const F = parts.dayStudio;
const D = parts.day;
const GLOBE = D.globe as unknown as Parameters<typeof globeSvg>[0];
const FONT = "Figtree, 'Noto Sans', sans-serif";

export type DayHello = (typeof yuhshiDay.hello)[number];
/**
 * A Day sticker's code is "day:{year}:{what}", so a sticker made on one year's Day keeps that year's colours in a
 * draft opened later. `what` is badge, globe or hello-{place}.
 */
export const dayStickerCode = (year: number, what: string) => `day:${year}:${what}`;
/** The Day's stickers for `year`, in the order the sheet shows them: the badge, the globe, then each hello. */
export const dayStickers = (year: number): string[] => ['badge', 'globe', ...yuhshiDay.hello.map((h) => `hello-${h.place}`)].map((x) => dayStickerCode(year, x));
export const isDaySticker = (code: string | undefined): code is string => !!code && /^day:\d{4}:/.test(code);
export function readDaySticker(code: string): { year: number; what: string } | null {
  const m = /^day:(\d{4}):([a-z]+(?:-[A-Z]{2})?)$/.exec(code);
  return m ? { year: Number(m[1]), what: m[2]! } : null;
}
export const helloOf = (what: string): DayHello | null => yuhshiDay.hello.find((h) => what === `hello-${h.place}`) ?? null;
/** The words a screen reader says for a Day sticker; the hello itself is read as written, in its own language. */
export function dayStickerWords(code: string, t: (k: 'studio.day.badge' | 'studio.day.globe' | 'studio.day.hello', p?: Record<string, string>) => string): string {
  const d = readDaySticker(code);
  if (!d) return '';
  if (d.what === 'badge') return t('studio.day.badge', { year: String(d.year) });
  if (d.what === 'globe') return t('studio.day.globe');
  const h = helloOf(d.what);
  return h ? t('studio.day.hello', { words: h.say ?? h.words }) : '';
}
/** How wide a Day sticker is against its height (the badge and hellos are pills, the globe is round). */
export function dayStickerShape(code: string): number {
  const d = readDaySticker(code);
  if (!d || d.what === 'globe') return 1;
  if (d.what === 'badge') return 400 / 112;
  const h = helloOf(d.what);
  return h ? helloWidth(h) / 112 : 1;
}
/** A Day sticker's box on a picture whose sticker size is `size`: the globe is size square, a pill is 0.6 size high. */
export function dayStickerBox(code: string, size: number): { w: number; h: number } {
  const r = dayStickerShape(code);
  if (r === 1) return { w: size, h: size };
  const h = size * 0.6;
  return { w: h * r, h };
}
/** Room for the hello at 40 points: wide letters (Chinese, Japanese, Korean) take a whole square each. */
const helloWidth = (h: DayHello) => Math.max(260, 150 + [...(h.say ?? h.words)].reduce((n, c) => n + (/[\u3000-\u9fff\uac00-\ud7af]/.test(c) ? 42 : 26), 0));

/** Puts a whole SVG (the emblem, a flag) inside another at x, y, w, h, keeping its own drawing untouched. */
function placed(svg: string, x: number, y: number, w: number, h: number, more = ''): string {
  const inner = svg.replace(/^<\?xml[^>]*>/, '').trim();
  return inner.replace(/<svg([^>]*)>/, (_, attrs: string) => `<svg${attrs.replace(/\s(width|height|x|y)="[^"]*"/g, '')} x="${x}" y="${y}" width="${w}" height="${h}"${more}>`);
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A Day sticker's drawing as an image address, for the editor's layer. */
export const dayStickerUri = (code: string): string | null => {
  const svg = dayStickerSvg(code);
  return svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null;
};

/** The sticker's drawing, as SVG words, or null while its flag is still loading. */
export function dayStickerSvg(code: string): string | null {
  const d = readDaySticker(code);
  if (!d) return null;
  const year = d.year;
  const col = stampColours(year);
  const grad = (id: string) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${col.map((c, i) => `<stop offset="${(i / (col.length - 1)).toFixed(2)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  if (d.what === 'globe') return globeSvg(GLOBE, { size: 300, id: `dg${year}` });
  if (d.what === 'badge') {
    const emblem = placed(emblemLight.svg, 22, 28, 76, 56);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 112" width="400" height="112"><defs>${grad('db')}</defs><rect x="4" y="4" width="392" height="104" rx="52" fill="${D.ink}" stroke="url(#db)" stroke-width="8"/>${emblem}<text x="116" y="62" font-family="${FONT}" font-weight="800" font-size="40" fill="${neutral.white}">YuhShi Day</text><text x="116" y="92" font-family="${FONT}" font-weight="700" font-size="22" letter-spacing="3" fill="url(#db)">${year}</text></svg>`;
  }
  const h = helloOf(d.what);
  if (!h) return null;
  const flag = flagSvg(h.place);
  if (!flag) return null;
  const words = esc(h.say ?? h.words);
  // Wide enough for the longest hello at this size; the picture is scaled as one, so it is never cut.
  const width = helloWidth(h);
  const nested = placed(flag, 22, 26, 80, 60, ' preserveAspectRatio="xMidYMid slice"');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 112" width="${width}" height="112"><defs>${grad('dh')}<clipPath id="dhf"><rect x="22" y="26" width="80" height="60" rx="10"/></clipPath></defs><rect x="4" y="4" width="${width - 8}" height="104" rx="52" fill="${neutral.white}" stroke="url(#dh)" stroke-width="8"/><g clip-path="url(#dhf)">${nested}</g><text x="118" y="70" font-family="${FONT}" font-weight="800" font-size="40" fill="${D.ink}">${words}</text></svg>`;
}

/** Loads what the Day's stickers need (the flag file) before they are drawn or saved. */
export const readyDayStickers = () => loadFlags().then(() => true).catch(() => false);

const pictures = new Map<string, HTMLImageElement>();
function picture(key: string, svg: string | null): HTMLImageElement | null {
  if (typeof Image === 'undefined' || !svg) return null;
  const have = pictures.get(key);
  if (have) return have.complete && have.naturalWidth > 0 ? have : null;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  pictures.set(key, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}
const globeKey = (year: number) => `frame-globe:${year}`;
const globeFor = (year: number) => picture(globeKey(year), globeSvg(GLOBE, { size: 300, id: `fg${year}` }));

/** Everything the frame needs, ready to draw, so a saved picture or video never leaves its globe out. */
export async function readyDayFrame(year: number): Promise<boolean> {
  globeFor(year);
  const img = pictures.get(globeKey(year));
  if (!img) return false;
  if (img.complete && img.naturalWidth > 0) return true;
  return new Promise((resolve) => {
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
  });
}

/** Where the frame's parts go on a w × h picture, for the drawing and its tests. */
export function dayFrameLayout(w: number, h: number) {
  const s = Math.min(w, h);
  const inset = Math.max(4, s * F.inset);
  const line = Math.max(2, s * F.line);
  const corner = s * F.corner;
  const globe = s * F.globe;
  const words = Math.max(9, s * F.words);
  return { inset, line, corner, globe, words, box: { x: inset, y: inset, w: w - inset * 2, h: h - inset * 2 } };
}

/** Draws the Day frame of `year` over the picture. */
export function drawDayFrame(ctx: CanvasRenderingContext2D, w: number, h: number, year: number) {
  const L = dayFrameLayout(w, h);
  const col = stampColours(year);
  const words = yuhshiDay.stamp.edge.replace('{year}', String(year)).replace(/\s*·\s*$/, '');
  ctx.save();
  ctx.font = canvasFont(700, L.words);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'ltr';
  const wordsWide = Math.min(ctx.measureText(words).width, L.box.w - L.corner * 4);
  const gapWords = wordsWide + L.words * F.wordsPad * 4;
  const gapGlobe = L.globe * 1.1;
  // The line, in the year's colours, leaving room for the globe at the top and the words at the foot.
  const g = ctx.createLinearGradient(0, 0, w, h);
  col.forEach((c, i) => g.addColorStop(i / (col.length - 1), c));
  ctx.strokeStyle = g;
  ctx.lineWidth = L.line;
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = L.line * 1.5;
  const { x, y, w: bw, h: bh } = L.box;
  const r = Math.min(L.corner, bw / 4, bh / 4);
  const cx = w / 2;
  ctx.beginPath();
  // From the globe's right, clockwise round to the words' right; then from the words' left round to the globe's left.
  ctx.moveTo(cx + gapGlobe / 2, y);
  ctx.arcTo(x + bw, y, x + bw, y + bh, r);
  ctx.arcTo(x + bw, y + bh, x, y + bh, r);
  ctx.lineTo(cx + gapWords / 2, y + bh);
  ctx.moveTo(cx - gapWords / 2, y + bh);
  ctx.arcTo(x, y + bh, x, y, r);
  ctx.arcTo(x, y, x + bw, y, r);
  ctx.lineTo(cx - gapGlobe / 2, y);
  ctx.stroke();
  // The globe, sitting on the line.
  const globe = globeFor(year);
  if (globe) {
    ctx.shadowBlur = L.globe * 0.25;
    // Its top just over the line, so it hangs from it and is never cut by the picture's edge.
    ctx.drawImage(globe, cx - L.globe / 2, Math.max(0, y - L.line * 1.5), L.globe, L.globe);
  }
  // The stamp's words, on the line at the foot, in white with a soft dark edge so they read over any picture.
  ctx.shadowBlur = L.words * 0.6;
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.fillStyle = neutral.white;
  ctx.fillText(words, cx, y + bh, wordsWide);
  ctx.restore();
}
