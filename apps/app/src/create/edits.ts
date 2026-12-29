import { create } from '@yuhshi/registers';
import type { LensPick } from '@yuhshi/registers/lenses';
import type { DrawnLine } from './draw';
import { NO_LIGHT, type FilterId, type Light } from './color';

/**
 * One photo edit, as data (L27). Nothing touches the original: the screen and the saved result are both drawn from
 * this state, and every change is one step in the history, so Undo and Redo always work.
 */
export type Aspect = '3:4' | '1:1' | '4:3' | '3:1' | '9:16' | '16:9';
export type Use = keyof typeof create.editor.aspects;

export interface TextItem {
  id: string;
  text: string;
  /** Centre of the text, as a share of the picture's width and height. */
  x: number;
  y: number;
  /** Size as a share of the picture's width. */
  size: number;
  style: 'light' | 'dark' | 'brand';
  box: boolean;
  /**
   * Text on pictures and videos, YuhShi-style (open build list B11). Left out on items made before it: they read as
   * words, unturned, in their old look (`lookOf` in text-layer.ts).
   */
  /** Words (typed straight onto the picture), one emoji, a country's flag, a YuhShi sticker, a shape, or a blurred area on a video. */
  kind?: 'text' | 'emoji' | 'flag' | 'sticker' | 'shape' | 'blur';
  /** The flag's country code, the sticker's id or the shape's name. */
  code?: string;
  /** A template's place for words nobody has written in yet: shown while editing, never saved (templates.ts). */
  prompt?: boolean;
  /** Turned clockwise, in degrees (0 to 360). */
  angle?: number;
  look?: 'plain' | 'box' | 'soft' | 'outline';
  colour?: 'white' | 'universe' | 'spirit' | 'human' | 'pulse' | 'horizon' | 'orbit';
  /** On a video: shows from and until these seconds of the result; left out means from the start and to the end. */
  from?: number;
  to?: number;
}
export interface BlurArea {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Edit {
  aspect: Aspect;
  zoom: number;
  /** Where the crop sits when zoomed in: -1 (start) to 1 (end) across and down. */
  panX: number;
  panY: number;
  rotate: 0 | 90 | 180 | 270;
  flip: boolean;
  straighten: number;
  light: Light;
  filter: FilterId;
  strength: number;
  /** A lens over the picture (registers/lenses.v1.json); left out means none. */
  lens?: LensPick | null;
  texts: TextItem[];
  blurs: BlurArea[];
  /** Lines drawn on the picture (draw.ts); left out means none. */
  lines?: DrawnLine[];
  /** YuhShi Day's frame of that year (create/day-studio.ts), offered only while it is the Day; left out means none. */
  dayFrame?: number | null;
}

export function startEdit(use: Use): Edit {
  const aspects = create.editor.aspects[use] as Aspect[];
  return { aspect: aspects.includes('4:3') ? '4:3' : aspects[0]!, zoom: 1, panX: 0, panY: 0, rotate: 0, flip: false, straighten: 0, light: { ...NO_LIGHT }, filter: 'original', strength: 1, texts: [], blurs: [] };
}

export const ratio = (a: Aspect) => {
  const [w, h] = a.split(':').map(Number) as [number, number];
  return w / h;
};

/**
 * The part of the turned picture that is kept: the largest rectangle of the chosen shape, made smaller by the zoom
 * and moved by the pan. Straightening zooms in just enough that no empty corners show.
 */
export function cropRect(width: number, height: number, e: Edit): { x: number; y: number; w: number; h: number } {
  const turned = e.rotate % 180 === 90;
  const W = turned ? height : width;
  const H = turned ? width : height;
  const want = ratio(e.aspect);
  let w = W, h = W / want;
  if (h > H) {
    h = H;
    w = H * want;
  }
  const rad = (Math.abs(e.straighten) * Math.PI) / 180;
  const cover = Math.cos(rad) + Math.sin(rad) * Math.max(w / h, h / w);
  w /= e.zoom * cover;
  h /= e.zoom * cover;
  const x = (W - w) / 2 + ((W - w) / 2) * e.panX;
  const y = (H - h) / 2 + ((H - h) / 2) * e.panY;
  return { x, y, w, h };
}

/** Clamps a light or turn setting to the register's range and step. */
export function clampSetting(name: keyof Light | 'straighten' | 'zoom', v: number): number {
  const r = (name === 'straighten' ? create.editor.straighten : name === 'zoom' ? create.editor.zoom : create.editor.light[name]) as { min: number; max: number; step: number };
  const stepped = Math.round(v / r.step) * r.step;
  return Math.min(r.max, Math.max(r.min, Number(stepped.toFixed(4))));
}

export interface History {
  past: Edit[];
  now: Edit;
  future: Edit[];
}
export const historyOf = (e: Edit): History => ({ past: [], now: e, future: [] });
export function change(h: History, next: Edit): History {
  return JSON.stringify(next) === JSON.stringify(h.now) ? h : { past: [...h.past.slice(-49), h.now], now: next, future: [] };
}
export function undo(h: History): History {
  const prev = h.past[h.past.length - 1];
  return prev ? { past: h.past.slice(0, -1), now: prev, future: [h.now, ...h.future] } : h;
}
export function redo(h: History): History {
  const next = h.future[0];
  return next ? { past: [...h.past, h.now], now: next, future: h.future.slice(1) } : h;
}
