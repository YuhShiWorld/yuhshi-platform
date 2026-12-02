import { create } from '@yuhshi/registers';
import * as emblemLight from '@yuhshi/brand/svg/emblem-light';
import * as emblemDark from '@yuhshi/brand/svg/emblem-dark';
import { aspects } from '@yuhshi/brand';
import { themes } from '@yuhshi/tokens';

/**
 * The still Orbit Mark on a saved photo (L27, L22): the locked emblem, 7% of the shorter side within 40 to 120 px,
 * inside the safe zone, with the creator's @username under it. Same layout on the web and on phones.
 */
const M = create.mark;
export type Corner = (typeof M.corners)[number];

export interface MarkLayout {
  emblem: { x: number; y: number; width: number; height: number };
  text: { x: number; y: number; size: number; align: 'left' | 'right' };
  /** The area to read the background from, to pick the emblem for light or dark backgrounds. */
  sample: { x: number; y: number; width: number; height: number };
}

export function markLayout(width: number, height: number, opts: { corner?: Corner; rtl?: boolean; withName?: boolean } = {}): MarkLayout {
  const short = Math.min(width, height);
  const h = Math.round(Math.min(M.maxPx, Math.max(M.minPx, short * M.sizeOfShorterSide)));
  const w = Math.round(h * aspects['emblem-light']);
  const margin = Math.round(Math.max(M.minMarginPx, short * M.safeZoneOfShorterSide));
  const size = Math.max(12, Math.round(h * 0.32));
  const textBlock = opts.withName === false ? 0 : Math.round(size * 1.4);
  const corner = opts.corner ?? (M.defaultCorner as Corner);
  // "end" is the reading end: right in left-to-right languages, left in right-to-left ones.
  const atRight = corner.endsWith('end') !== Boolean(opts.rtl);
  const x = atRight ? width - margin - w : margin;
  const y = corner.startsWith('bottom') ? height - margin - h - textBlock : margin;
  return {
    emblem: { x, y, width: w, height: h },
    text: { x: atRight ? x + w : x, y: y + h + Math.round(size * 1.15), size, align: atRight ? 'right' : 'left' },
    sample: { x: Math.max(0, x - 8), y: Math.max(0, y - 8), width: Math.min(width, w + 16), height: Math.min(height, h + textBlock + 16) },
  };
}

/** Relative luminance (WCAG) of an average colour, 0 to 1. */
export function luma(r: number, g: number, b: number): number {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

/** The emblem and name colour for the background under the mark. */
export function markStyle(backgroundLuma: number) {
  const light = backgroundLuma >= M.lumaThreshold;
  return {
    svg: (light ? emblemLight : emblemDark).svg.replace(/ role="img" aria-label="[^"]*"/, '').replace(/<title>[^<]*<\/title>/, ''),
    ink: light ? themes.light.text.primary : themes.dark.text.primary,
    halo: light ? themes.light.background.main : themes.dark.background.main,
  };
}

export function savedName(kind: 'photo', at: Date = new Date()): string {
  const stamp = at.toISOString().slice(0, 19).replace(/[-:T]/g, '');
  return `yuhshi-${kind}-${stamp}.jpg`;
}
