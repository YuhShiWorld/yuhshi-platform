/**
 * Drawing on photos and videos in YuhEdit (L27; registers/create.v1.json editor.draw). A line is data like everything else
 * in an edit: its points as shares of the picture, a colour, a pen and a size. The screen, the saved photo and the saved
 * video all draw it from `strokesOf`, so they look the same.
 */
import { create } from '@yuhshi/registers';
import { fusion, themes } from '@yuhshi/tokens';
import { COLOURS, type Colour } from './text-layer';

export const D = create.editor.draw;
export type Pen = 'pen' | 'marker' | 'glow' | 'fusion';
export type PenSize = keyof typeof D.sizes;
export const PENS = D.pens as Pen[];
export const PEN_SIZES = Object.keys(D.sizes) as PenSize[];

export interface DrawnLine {
  id: string;
  /** x, y, x, y… each 0 to 1 across and down the picture. */
  at: number[];
  pen: Pen;
  colour: Colour;
  size: PenSize;
  /** On a video: shows from and until these seconds of the result; left out means from the start and to the end. */
  from?: number;
  to?: number;
}
export interface Stroke {
  d: string;
  colour: string;
  width: number;
  alpha: number;
}

const f = (n: number) => Math.round(n * 10) / 10;
type Pt = readonly [number, number];
const pointsOf = (l: Pick<DrawnLine, 'at'>, w: number, h: number): Pt[] => Array.from({ length: l.at.length / 2 }, (_, i) => [l.at[i * 2]! * w, l.at[i * 2 + 1]! * h] as const);
const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** The points as one soft curve; a touch without a move is a dot. */
export function curve(p: readonly Pt[]): string {
  if (!p.length) return '';
  if (p.length === 1) return `M${f(p[0]![0])} ${f(p[0]![1])}l0.1 0`;
  let d = `M${f(p[0]![0])} ${f(p[0]![1])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const m = mid(p[i]!, p[i + 1]!);
    d += `Q${f(p[i]![0])} ${f(p[i]![1])} ${f(m[0])} ${f(m[1])}`;
  }
  const e = p[p.length - 1]!;
  return `${d}L${f(e[0])} ${f(e[1])}`;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const between = (a: string, b: string, t: number) => `#${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i]! - v) * t).toString(16).padStart(2, '0')).join('')}`;
/** YuhShi's Fusion, along a line from its start to its end. */
export function fusionAt(t: number): string {
  const c = [fusion.indigo, fusion.violet, fusion.teal];
  const x = Math.min(0.9999, Math.max(0, t)) * (c.length - 1);
  return between(c[Math.floor(x)]!, c[Math.floor(x) + 1]!, x % 1);
}

/** What to paint for a line on a picture of w by h points, the lowest first. */
export function strokesOf(l: DrawnLine, w: number, h: number): Stroke[] {
  const width = Math.max(2, D.sizes[l.size] * Math.min(w, h));
  const p = pointsOf(l, w, h);
  const colour = COLOURS[l.colour];
  if (l.pen === 'marker') return [{ d: curve(p), colour, width: width * 2.4, alpha: 0.45 }];
  if (l.pen === 'glow') {
    const d = curve(p);
    return [
      { d, colour, width: width * 3.4, alpha: 0.18 },
      { d, colour, width: width * 2.1, alpha: 0.4 },
      { d, colour: themes.dark.text.primary, width, alpha: 1 },
    ];
  }
  if (l.pen === 'fusion' && p.length > 2) {
    // The colours run along the line, in steps too small to see.
    const steps = Math.min(D.fusionSteps, p.length - 1);
    return Array.from({ length: steps }, (_, i) => {
      const from = Math.floor((i * (p.length - 1)) / steps), to = Math.floor(((i + 1) * (p.length - 1)) / steps);
      // Each step begins where the one before it ended, halfway between two points, so no gap or seam shows.
      const part = [from ? mid(p[from]!, p[from + 1]!) : p[0]!, ...p.slice(from + 1, to + 1), ...(to < p.length - 1 ? [mid(p[to]!, p[to + 1]!)] : [])];
      return { d: curve(part), colour: fusionAt((i + 0.5) / steps), width, alpha: 1 };
    });
  }
  return [{ d: curve(p), colour: l.pen === 'fusion' ? fusionAt(0) : colour, width, alpha: 1 }];
}

export const lineShows = (l: { from?: number; to?: number }, at: number | null) => at === null || ((l.from === undefined || at >= l.from) && (l.to === undefined || at < l.to));

/** Adds a point to a line being drawn: only where it moved enough to matter, never outside the picture. */
export function addPoint(at: number[], x: number, y: number): number[] {
  const cx = Math.min(1, Math.max(0, x)), cy = Math.min(1, Math.max(0, y));
  const n = at.length;
  if (n && Math.hypot(cx - at[n - 2]!, cy - at[n - 1]!) < D.minStep) return at;
  return n / 2 >= D.maxPoints ? at : [...at, Math.round(cx * 1e4) / 1e4, Math.round(cy * 1e4) / 1e4];
}

/** The topmost line under a finger (points on the screen), for the eraser. */
export function lineUnder(lines: readonly DrawnLine[], x: number, y: number, w: number, h: number, reach = 14): string | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]!;
    const p = pointsOf(l, w, h);
    const near = Math.max(reach, D.sizes[l.size] * Math.min(w, h));
    for (let k = 0; k < p.length; k++) {
      const a = p[k]!, b = p[Math.min(k + 1, p.length - 1)]!;
      const len = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      const t = len ? Math.min(1, Math.max(0, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / len)) : 0;
      if (Math.hypot(x - a[0] - t * (b[0] - a[0]), y - a[1] - t * (b[1] - a[1])) <= near) return l.id;
    }
  }
  return null;
}

/** Paints the lines on a canvas (the saved photo and every frame of a saved video). */
export function drawLines(ctx: CanvasRenderingContext2D, lines: readonly DrawnLine[] | undefined, w: number, h: number, at: number | null = null) {
  if (!lines?.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const l of lines) {
    if (!lineShows(l, at)) continue;
    for (const s of strokesOf(l, w, h)) {
      ctx.globalAlpha = s.alpha;
      ctx.strokeStyle = s.colour;
      ctx.lineWidth = s.width;
      ctx.stroke(new Path2D(s.d));
    }
  }
  ctx.restore();
}

/** Shapes for pointing something out: placed, moved, sized and turned like words, so they need no steady hand and no touch. */
export const SHAPES = D.shapes as Array<'arrow' | 'ring' | 'line'>;
export type Shape = (typeof SHAPES)[number];
/** The shape as a path round its centre, `size` across, and how thick it is drawn. */
export function shapePath(code: string | undefined, size: number): { d: string; width: number } {
  const r = size / 2, width = Math.max(3, size * 0.07);
  if (code === 'ring') return { d: `M${-r} 0A${r} ${f(r * 0.72)} 0 1 1 ${r} 0A${r} ${f(r * 0.72)} 0 1 1 ${-r} 0Z`, width };
  if (code === 'line') return { d: `M${-r} 0L${r} 0`, width };
  const head = r * 0.45;
  return { d: `M${-r} 0L${r} 0M${f(r - head)} ${f(-head)}L${r} 0L${f(r - head)} ${f(head)}`, width };
}
