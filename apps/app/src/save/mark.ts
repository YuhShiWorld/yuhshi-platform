import { create } from '@yuhshi/registers';
import * as logoLight from '@yuhshi/brand/svg/logo-light';
import * as logoDark from '@yuhshi/brand/svg/logo-dark';
import { aspects } from '@yuhshi/brand';
import { themes } from '@yuhshi/tokens';

/**
 * The Yuhshi mark on anything saved or shared out of Yuhshi (L27, L22; owner 2026-12-02): the full official logo
 * (emblem and wordmark, never the emblem alone), in its light or dark version for the picture under it, never
 * mirrored. Photos carry it in a corner with the creator's @username, plus a faint full logo across the middle so
 * cropping the corner off never removes Yuhshi. Same layout on the web and on phones.
 */
const M = create.mark;
export type Corner = (typeof M.corners)[number];
type Box = { x: number; y: number; width: number; height: number };

export interface MarkLayout {
  logo: Box;
  text: { x: number; y: number; size: number; align: 'left' | 'right' };
  /** The area to read the background from, to pick the logo for light or dark backgrounds. */
  sample: Box;
}

/** Full logo width for a picture: a share of its shorter side, never under 96 px (the full-logo minimum). */
export function logoWidth(width: number, height: number): number {
  const short = Math.min(width, height);
  return Math.round(Math.min(M.logo.maxWidthPx, Math.max(M.logo.minWidthPx, short * M.logo.widthOfShorterSide)));
}

const aspect = aspects['logo-light'];
const clampBox = (b: Box, width: number, height: number): Box => {
  const x = Math.max(0, Math.round(b.x));
  const y = Math.max(0, Math.round(b.y));
  return { x, y, width: Math.max(1, Math.min(width - x, Math.round(b.width))), height: Math.max(1, Math.min(height - y, Math.round(b.height))) };
};

export function markLayout(width: number, height: number, opts: { corner?: Corner; rtl?: boolean; withName?: boolean } = {}): MarkLayout {
  const short = Math.min(width, height);
  const w = logoWidth(width, height);
  const h = Math.round(w / aspect);
  const margin = Math.round(Math.max(M.minMarginPx, short * M.safeZoneOfShorterSide));
  const size = Math.max(12, Math.round(h * 0.42));
  const textBlock = opts.withName === false ? 0 : Math.round(size * 1.4);
  const corner = opts.corner ?? (M.defaultCorner as Corner);
  // "end" is the reading end: right in left-to-right languages, left in right-to-left ones.
  const atRight = corner.endsWith('end') !== Boolean(opts.rtl);
  const x = atRight ? width - margin - w : margin;
  const y = corner.startsWith('bottom') ? height - margin - h - textBlock : margin;
  return {
    logo: { x, y, width: w, height: h },
    text: { x: atRight ? x + w : x, y: y + h + Math.round(size * 1.15), size, align: atRight ? 'right' : 'left' },
    sample: clampBox({ x: x - 8, y: y - 8, width: w + 16, height: h + textBlock + 16 }, width, height),
  };
}

/** The faint full logo across the middle of a saved photo. */
export function insideLayout(width: number, height: number): { logo: Box; sample: Box; opacity: number } {
  const short = Math.min(width, height);
  const w = Math.round(Math.min(width * 0.9, Math.max(M.inside.minWidthPx, short * M.inside.widthOfShorterSide)));
  const h = Math.round(w / aspect);
  const logo = { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h };
  return { logo, sample: clampBox(logo, width, height), opacity: M.inside.opacity };
}

/** Relative luminance (WCAG) of an average colour, 0 to 1. */
export function luma(r: number, g: number, b: number): number {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

const clean = (svg: string) => svg.replace(/ role="img" aria-label="[^"]*"/, '').replace(/<title>[^<]*<\/title>/, '');

/** The logo and name colour for the background under the mark. */
export function markStyle(backgroundLuma: number) {
  const light = backgroundLuma >= M.lumaThreshold;
  return {
    svg: clean((light ? logoLight : logoDark).svg),
    light,
    ink: light ? themes.light.text.primary : themes.dark.text.primary,
    halo: light ? themes.light.background.main : themes.dark.background.main,
  };
}

/**
 * The dark logo taken apart for the closing animation: the three wings, the head, the wordmark and its i-dot, each
 * as its own drawing on the logo's full canvas, so each can move into place and the last frame is the exact logo.
 * Nothing is redrawn or recoloured: each part is the official path with the official transforms.
 */
export function logoParts(): { wings: string[]; head: string; word: string; dot: string; viewBox: { width: number; height: number } } {
  const svg = clean(logoDark.svg);
  const open = svg.slice(0, svg.indexOf('>') + 1);
  const groups = [...svg.matchAll(/<g transform="([^"]+)">([\s\S]*?)<\/g>/g)];
  const emblem = groups[0]!;
  const word = groups[1]!;
  const paths = [...emblem[2]!.matchAll(/<path[^>]*\/>/g)].map((m) => m[0]);
  const wrap = (transform: string, inner: string) => `${open}<g transform="${transform}">${inner}</g></svg>`;
  const wordPath = word[2]!.match(/<path[^>]*\/>/)![0];
  const dot = word[2]!.match(/<circle[^>]*\/>/)![0];
  const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!;
  return {
    wings: paths.slice(0, 3).map((p) => wrap(emblem[1]!, p)),
    head: wrap(emblem[1]!, paths[3]!),
    word: wrap(word[1]!, wordPath),
    dot: wrap(word[1]!, dot),
    viewBox: { width: Number(vb[1]), height: Number(vb[2]) },
  };
}

/** Both logo drawings, for painters that switch as the picture under them changes (videos). */
export const logoSvgs = { light: clean(logoLight.svg), dark: clean(logoDark.svg) };

export function savedName(kind: 'photo', at: Date = new Date()): string {
  const stamp = at.toISOString().slice(0, 19).replace(/[-:T]/g, '');
  return `yuhshi-${kind}-${stamp}.jpg`;
}
