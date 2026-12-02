import { brand, fusion } from '@yuhshi/tokens';

/**
 * The colour core of the photo editor (L27): every light setting and every Yuhshi filter is a 4x5 colour matrix
 * (rows R, G, B, A; columns R, G, B, A, offset with offsets in 0..1), plus at most one soft colour overlay. The same
 * numbers drive the web canvas and the phone's colour-matrix view, so a picture looks the same everywhere.
 */
export type Matrix = number[];
export const IDENTITY: Matrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** a then b: the matrix that applies a first, then b. */
export function concat(a: Matrix, b: Matrix): Matrix {
  const out: number[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      let v = c === 4 ? b[r * 5 + 4]! : 0;
      for (let k = 0; k < 4; k++) v += b[r * 5 + k]! * a[k * 5 + c]!;
      out.push(v);
    }
  }
  return out;
}

const lum = [0.2126, 0.7152, 0.0722] as const;

export const brightness = (b: number): Matrix => [1, 0, 0, 0, b, 0, 1, 0, 0, b, 0, 0, 1, 0, b, 0, 0, 0, 1, 0];
export const exposure = (e: number): Matrix => {
  const m = 2 ** e;
  return [m, 0, 0, 0, 0, 0, m, 0, 0, 0, 0, 0, m, 0, 0, 0, 0, 0, 1, 0];
};
export const contrast = (c: number): Matrix => {
  const m = 1 + c;
  const o = 0.5 * (1 - m);
  return [m, 0, 0, 0, o, 0, m, 0, 0, o, 0, 0, m, 0, o, 0, 0, 0, 1, 0];
};
export const saturation = (s: number): Matrix => {
  const m = 1 + s;
  const [r, g, b] = lum.map((l) => l * (1 - m)) as [number, number, number];
  return [r + m, g, b, 0, 0, r, g + m, b, 0, 0, r, g, b + m, 0, 0, 0, 0, 0, 1, 0];
};
/** Warmer (positive) lifts red and lowers blue; cooler does the opposite. */
export const warmth = (w: number): Matrix => [1 + w * 0.5, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1 - w * 0.5, 0, 0, 0, 0, 0, 1, 0];
/** Positive tint adds magenta, negative adds green. */
export const tint = (t: number): Matrix => [1, 0, 0, 0, 0, 0, 1 - t * 0.5, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
/** Fade lifts the blacks and softens the whites, like old film. */
export const fade = (f: number): Matrix => [1 - f, 0, 0, 0, f * 0.6, 0, 1 - f, 0, 0, f * 0.6, 0, 0, 1 - f, 0, f * 0.6, 0, 0, 0, 1, 0];

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Blends towards one colour by `a` (0 none, 1 all). */
export function mix(hex: string, a: number): Matrix {
  const [r, g, b] = hexToRgb(hex);
  const k = 1 - a;
  return [k, 0, 0, 0, r * a, 0, k, 0, 0, g * a, 0, 0, k, 0, b * a, 0, 0, 0, 1, 0];
}

export interface Light {
  brightness: number;
  contrast: number;
  exposure: number;
  saturation: number;
  warmth: number;
  tint: number;
  fade: number;
  vignette: number;
}
export const NO_LIGHT: Light = { brightness: 0, contrast: 0, exposure: 0, saturation: 0, warmth: 0, tint: 0, fade: 0, vignette: 0 };

export type FilterId = 'original' | 'fusion' | 'dawn' | 'orbit-blue' | 'living-teal' | 'spirit' | 'horizon' | 'night-market' | 'monsoon' | 'harmattan' | 'paper' | 'postcard';

/** A soft wash over the whole picture, drawn from Yuhshi's own colours. */
export interface Overlay {
  from: string;
  to: string;
  alpha: number;
}

interface FilterSpec {
  light: Partial<Light>;
  overlay?: Overlay;
}

/** Yuhshi's filters, from its colours (Human Spectrum, Fusion) and the light of times of day and seasons. */
export const FILTERS: Record<FilterId, FilterSpec> = {
  original: { light: {} },
  fusion: { light: { contrast: 0.08, saturation: 0.1 }, overlay: { from: fusion.indigo, to: fusion.teal, alpha: 0.14 } },
  dawn: { light: { warmth: 0.12, contrast: -0.02 }, overlay: { from: brand.horizon, to: brand.pulse, alpha: 0.07 } },
  'orbit-blue': { light: { warmth: -0.12, contrast: 0.06 }, overlay: { from: brand.orbit, to: brand.orbit, alpha: 0.08 } },
  'living-teal': { light: { saturation: 0.08 }, overlay: { from: brand.human, to: brand.human, alpha: 0.08 } },
  spirit: { light: { contrast: 0.08, saturation: -0.1, exposure: -0.1 }, overlay: { from: brand.spirit, to: brand.universe, alpha: 0.1 } },
  horizon: { light: { warmth: 0.16, saturation: 0.12, contrast: 0.05 }, overlay: { from: brand.horizon, to: brand.horizon, alpha: 0.08 } },
  'night-market': { light: { contrast: 0.14, saturation: 0.2, exposure: -0.1 }, overlay: { from: brand.pulse, to: fusion.violet, alpha: 0.1 } },
  monsoon: { light: { warmth: -0.1, contrast: -0.04, saturation: -0.15, fade: 0.02 } },
  harmattan: { light: { warmth: 0.1, contrast: -0.03, saturation: -0.08 }, overlay: { from: brand.horizon, to: brand.horizon, alpha: 0.05 } },
  paper: { light: { saturation: -1, contrast: 0.06 } },
  postcard: { light: { fade: 0.03, saturation: -0.2, warmth: 0.08, contrast: -0.02 } },
};

/** The light settings of a filter at a strength (0..1), added to the person's own settings. */
export function combinedLight(own: Light, filter: FilterId, strength: number): Light {
  const f = FILTERS[filter].light;
  const out = { ...own };
  for (const k of Object.keys(f) as (keyof Light)[]) out[k] += (f[k] ?? 0) * strength;
  return out;
}

export function lightMatrix(l: Light): Matrix {
  let m = IDENTITY;
  if (l.exposure) m = concat(m, exposure(l.exposure));
  if (l.brightness) m = concat(m, brightness(l.brightness));
  if (l.contrast) m = concat(m, contrast(l.contrast));
  if (l.saturation) m = concat(m, saturation(l.saturation));
  if (l.warmth) m = concat(m, warmth(l.warmth));
  if (l.tint) m = concat(m, tint(l.tint));
  if (l.fade) m = concat(m, fade(l.fade));
  return m;
}

/** The whole colour step for an edit: the light matrix, then the filter's overlay as a blend at its strength. */
export function editColour(own: Light, filter: FilterId, strength: number): { matrix: Matrix; overlay: Overlay | null } {
  const matrix = lightMatrix(combinedLight(own, filter, strength));
  const o = FILTERS[filter].overlay;
  return { matrix, overlay: o && strength > 0 ? { ...o, alpha: o.alpha * strength } : null };
}

/** Applies a matrix to one colour (0..255), clamped. */
export function applyMatrix(m: Matrix, r: number, g: number, b: number): [number, number, number] {
  const x = r / 255, y = g / 255, z = b / 255;
  const c = (i: number) => Math.min(255, Math.max(0, Math.round((m[i]! * x + m[i + 1]! * y + m[i + 2]! * z + m[i + 4]!) * 255)));
  return [c(0), c(5), c(10)];
}

/** Hue (degrees) and lightness (0..1) of a colour, for the fairness check. */
export function hueLight(r: number, g: number, b: number): { hue: number; light: number } {
  const x = r / 255, y = g / 255, z = b / 255;
  const max = Math.max(x, y, z), min = Math.min(x, y, z);
  const light = (max + min) / 2;
  if (max === min) return { hue: 0, light };
  const d = max - min;
  const h = max === x ? ((y - z) / d) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return { hue: (h * 60 + 360) % 360, light };
}

/** Perceived lightness (CIE L*, 0..1) of a colour: what the eye sees, used by the fairness check. */
export function perceivedLightness(r: number, g: number, b: number): number {
  const c = (v: number) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const y = 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
  const l = y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
  return l / 100;
}
