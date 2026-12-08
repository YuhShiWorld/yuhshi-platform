import { create } from '@yuhshi/registers';
import type { Light } from '../color';

/**
 * Enhance (owner, 2026-12-08): one tap that makes a dim or flat video brighter and livelier, chosen by the person,
 * shown before posting and undone with one more tap. It is never applied on its own (decision 4: no silent
 * changes). It only sets the same light controls a person can set by hand, so what it did is always visible.
 *
 * Fair to every skin tone (L27): it never aims the picture at an average grey, the old automatic-exposure habit
 * that lightens darker skin. It reads the brightest and darkest parts of the whole picture instead: a well-lit
 * person with dark skin is left as they are, and only a genuinely dim picture (nothing near white anywhere) is lifted.
 */
const E = create.editor.video.enhance;
const L = create.editor.light;

/** What Enhance measured on a few frames: values 0..1, as shown on screen. */
export interface Measure {
  /** Lightness of the brightest 1% of pixels (what should sit near white). */
  high: number;
  /** Lightness of the darkest 1%. */
  low: number;
  /** How colourful the picture is on average (the gap between a pixel's strongest and weakest colour). */
  colour: number;
}

const step = (v: number, s: number) => Math.floor(v / s + 1e-9) * s;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/** The light settings Enhance adds for a measured picture; nothing is ever darkened or dulled. */
export function enhanceFor(m: Measure): Partial<Light> {
  const out: Partial<Light> = {};
  // Exposure: only when even the brightest part of the picture is well below white. Rounded down to the control's
  // own steps, so it never pushes highlights past white.
  let gain = 1;
  if (m.high > 0 && m.high < E.liftBelow) {
    const stops = clamp(step(Math.log2(E.highTarget / m.high), L.exposure.step), 0, E.maxExposure);
    if (stops > 0) {
      out.exposure = round(stops);
      gain = 2 ** stops;
    }
  }
  // Contrast: only for a flat picture (little between its darkest and brightest), and gently.
  const spread = Math.min(1, m.high * gain) - Math.min(1, m.low * gain);
  if (spread < E.flatBelow) out.contrast = round(clamp(step(E.contrast, L.contrast.step), 0, L.contrast.max));
  // Colour: more for a dull picture, a little for an ordinary one, none for one already full of colour.
  const sat = m.colour < E.dullBelow ? E.saturationDull : m.colour < E.plainBelow ? E.saturationPlain : 0;
  if (sat > 0) out.saturation = round(clamp(step(sat, L.saturation.step), 0, L.saturation.max));
  return out;
}

/** A person's own light plus Enhance's, kept inside each control's range. */
export function withEnhance(own: Light, extra: Partial<Light> | null | undefined): Light {
  if (!extra) return own;
  const out = { ...own };
  for (const k of Object.keys(extra) as (keyof Light)[]) {
    const r = L[k];
    out[k] = round(clamp(out[k] + (extra[k] ?? 0), r.min, r.max));
  }
  return out;
}

/** Lightness as a screen shows it (Rec. 709 weights on the shown values). */
const lightness = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Measures RGBA pixels (0..255), for example a few small frames drawn one after another. */
export function measurePixels(data: Uint8ClampedArray | Uint8Array): Measure {
  const bins = new Uint32Array(256);
  let colour = 0;
  let n = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    bins[Math.round(lightness(r, g, b))]! += 1;
    colour += Math.max(r, g, b) - Math.min(r, g, b);
    n += 1;
  }
  if (!n) return { high: 1, low: 0, colour: 1 };
  const at = (share: number) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += bins[v]!;
      if (seen >= share * n) return v / 255;
    }
    return 1;
  };
  return { high: at(0.99), low: at(0.01), colour: colour / n / 255 };
}
