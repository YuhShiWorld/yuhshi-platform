/** WCAG 2.x contrast utilities. Used by tests and by runtime checks for user-chosen hues. */

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`Invalid hex color: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Contrast ratio between two colors, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG AA thresholds (§16.11). */
export const AA = { normalText: 4.5, largeText: 3, uiGraphics: 3 } as const;

export function meetsAA(fg: string, bg: string, kind: keyof typeof AA = 'normalText'): boolean {
  return contrastRatio(fg, bg) >= AA[kind];
}

/**
 * The same colour, darkened only as far as white words need (owner, 2026-12-09: white words on every colour).
 * Keeps the hue and saturation; returns the colour itself when white already passes.
 */
export function deepenForWhite(hex: string, ratio: number = AA.normalText): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const toHex = (ll: number) => {
    const c = (1 - Math.abs(2 * ll - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = ll - c / 2;
    const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return '#' + [r1, g1, b1].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  if (contrastRatio('#FFFFFF', hex) >= ratio) return hex;
  let out = toHex(l);
  while (contrastRatio('#FFFFFF', out) < ratio && l > 0) {
    l = Math.max(0, l - 0.005);
    out = toHex(l);
  }
  return out;
}

/** Pick whichever of the candidates reads best on a background. Words on colour are white: see `deepenForWhite`. */
export function bestTextOn(bg: string, candidates: readonly string[] = ['#17192A', '#FFFFFF']): string {
  let best = candidates[0]!;
  for (const c of candidates) if (contrastRatio(c, bg) > contrastRatio(best, bg)) best = c;
  return best;
}
