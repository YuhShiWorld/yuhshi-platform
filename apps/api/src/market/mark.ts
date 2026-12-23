/**
 * The YuhShi mark across a preview nobody has paid for (owner, 2026-12-09; registers/market.v1.json previews.mark): the
 * official one-colour logo from @yuhshi/brand with the author's @username under it, repeated at an angle at about 15%.
 * Drawn here, on YuhShi's server, onto a copy of the preview; the clean preview and the original are never changed.
 */
import { svg as logoSvg } from '@yuhshi/brand/svg/logo-mono';
import { aspect as logoAspect } from '@yuhshi/brand/svg/logo-mono';
import type { Pixels } from '@yuhshi/scan';
import { glyphs, UNITS } from './username-glyphs';

/** How strong the mark is, and how it leans (the approved preview: about 15%, 24 degrees). */
export const MARK_OPACITY = 0.17;
export const MARK_ANGLE = (-24 * Math.PI) / 180;

type M = readonly [number, number, number, number, number, number];
const times = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/** "translate(x y) scale(s)" as one matrix. */
export function matrixOf(transform: string): M {
  let m: M = [1, 0, 0, 1, 0, 0];
  for (const [, name, args] of transform.matchAll(/(translate|scale)\(([^)]*)\)/g)) {
    const [a = 0, b] = args!.split(/[\s,]+/).filter(Boolean).map(Number) as [number, number?];
    m = times(m, name === 'translate' ? [1, 0, 0, 1, a, b ?? 0] : [a, 0, 0, b ?? a, 0, 0]);
  }
  return m;
}

type Poly = number[][];
/** A path's outline as closed polygons (M, L, H, V, Q, C and Z, the commands the masters and the letters use). */
export function polygons(d: string, m: M, steps = 8): Poly {
  const tokens = d.match(/[MLHVQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
  const out: Poly = [];
  let cur: number[] = [];
  let i = 0;
  let cmd = '';
  let x = 0;
  let y = 0;
  const n = () => Number(tokens[i++]);
  const put = (px: number, py: number) => cur.push(m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]);
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i]!) && !/^-?\d/.test(tokens[i]!)) cmd = tokens[i++]!;
    if (cmd !== cmd.toUpperCase()) throw new Error('The mark reads only absolute paths');
    if (cmd === 'Z') {
      if (cur.length) out.push(cur);
      cur = [];
      continue;
    }
    if (cmd === 'M') {
      if (cur.length) out.push(cur);
      cur = [];
      [x, y] = [n(), n()];
      put(x, y);
      cmd = 'L';
    } else if (cmd === 'L') {
      [x, y] = [n(), n()];
      put(x, y);
    } else if (cmd === 'H') {
      x = n();
      put(x, y);
    } else if (cmd === 'V') {
      y = n();
      put(x, y);
    } else if (cmd === 'Q') {
      const [cx, cy, ex, ey] = [n(), n(), n(), n()];
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        put(u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey);
      }
      [x, y] = [ex, ey];
    } else if (cmd === 'C') {
      const [ax, ay, bx, by, ex, ey] = [n(), n(), n(), n(), n(), n()];
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        put(u * u * u * x + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * ex, u * u * u * y + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * ey);
      }
      [x, y] = [ex, ey];
    } else throw new Error(`The mark can't read "${cmd}"`);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Fills polygons (non-zero winding) into a coverage map, 0 to 255, with 4 lines a pixel and exact edges across. */
export function fill(polys: Poly, width: number, height: number): Uint8Array {
  const SUB = 4;
  const acc = new Float32Array(width * height);
  type Edge = { x0: number; y0: number; x1: number; y1: number; dir: number };
  const rows: Edge[][] = Array.from({ length: height }, () => []);
  for (const p of polys) {
    for (let k = 0; k < p.length; k += 2) {
      const [ax, ay] = [p[k]!, p[k + 1]!];
      const [bx, by] = [p[(k + 2) % p.length]!, p[(k + 3) % p.length]!];
      if (ay === by) continue;
      const e: Edge = ay < by ? { x0: ax, y0: ay, x1: bx, y1: by, dir: 1 } : { x0: bx, y0: by, x1: ax, y1: ay, dir: -1 };
      for (let r = Math.max(0, Math.floor(e.y0)); r <= Math.min(height - 1, Math.floor(e.y1)); r++) rows[r]!.push(e);
    }
  }
  for (let r = 0; r < height; r++) {
    for (let s = 0; s < SUB; s++) {
      const y = r + (s + 0.5) / SUB;
      const hits = rows[r]!.filter((e) => y >= e.y0 && y < e.y1).map((e) => ({ x: e.x0 + ((y - e.y0) / (e.y1 - e.y0)) * (e.x1 - e.x0), dir: e.dir })).sort((a, b) => a.x - b.x);
      let wind = 0;
      for (let h = 0; h < hits.length - 1; h++) {
        wind += hits[h]!.dir;
        if (!wind) continue;
        const from = Math.max(0, hits[h]!.x);
        const to = Math.min(width, hits[h + 1]!.x);
        for (let px = Math.floor(from); px < to; px++) acc[r * width + px]! += Math.max(0, Math.min(to, px + 1) - Math.max(from, px)) / SUB;
      }
    }
  }
  const out = new Uint8Array(width * height);
  for (let k = 0; k < out.length; k++) out[k] = Math.min(255, Math.round(acc[k]! * 255));
  return out;
}

export type Tile = { data: Uint8Array; width: number; height: number };

/** One logo with the @username under it, centred, as a coverage map with its share of empty space round it. */
export function markTile(username: string, logoWidth: number): Tile {
  const logoHeight = logoWidth / logoAspect;
  const view = /viewBox="0 0 ([\d.]+) /.exec(logoSvg);
  const s = logoWidth / Number(view![1]);
  const handle = `@${username.toLowerCase()}`.split('').filter((c) => glyphs[c]);
  const advance = handle.reduce((n, c) => n + glyphs[c]![0], 0) / UNITS;
  // The name is written at the logo's own letter height, smaller only when a long one would be much wider than the logo.
  const size = Math.min(logoWidth * 0.15, (logoWidth * 1.35) / advance);
  const textWidth = advance * size;
  const inner = Math.max(logoWidth, textWidth);
  const width = Math.ceil(inner + logoWidth * 0.34);
  const height = Math.ceil(logoHeight + size * 1.35 + logoWidth * 0.34);
  const polys: Poly = [];
  const left = (width - logoWidth) / 2;
  for (const [, transform, body] of logoSvg.matchAll(/<g transform="([^"]*)">(.*?)<\/g>/g)) {
    const m = times([s, 0, 0, s, left, 0], matrixOf(transform!));
    for (const [, d] of body!.matchAll(/<path[^>]* d="([^"]*)"/g)) polys.push(...polygons(d!, m));
    for (const [circle] of body!.matchAll(/<circle[^>]*>/g)) {
      const at = (k: string) => Number(new RegExp(`\\b${k}="(-?[\\d.]+)"`).exec(circle!)![1]);
      const [cx, cy, r] = [at('cx'), at('cy'), at('r')];
      const ring: number[] = [];
      for (let a = 0; a < 48; a++) {
        const [px, py] = [cx + r * Math.cos((a * Math.PI) / 24), cy + r * Math.sin((a * Math.PI) / 24)];
        ring.push(m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]);
      }
      polys.push(ring);
    }
  }
  let x = (width - textWidth) / 2;
  const k = size / UNITS;
  for (const c of handle) {
    const [w, d] = glyphs[c]!;
    polys.push(...polygons(d, [k, 0, 0, -k, x, logoHeight + size * 1.15], 5));
    x += w * k;
  }
  return { data: fill(polys, width, height), width, height };
}

/** Whether a picture is bright enough for the dark mark (light and dark versions by the picture). */
export function brightPicture(p: Pixels): boolean {
  let sum = 0;
  let n = 0;
  const step = Math.max(1, Math.floor((p.width * p.height) / 4000)) * 4;
  for (let i = 0; i + 3 < p.data.length; i += step) {
    const a = p.data[i + 3]! / 255;
    sum += (0.2126 * p.data[i]! + 0.7152 * p.data[i + 1]! + 0.0722 * p.data[i + 2]!) * a + 255 * (1 - a);
    n += 1;
  }
  return sum / Math.max(1, n) > 150;
}

/** How wide each logo is on a picture: readable, and repeated at least twice across it. */
const logoWidthFor = (width: number, height: number) => Math.max(72, Math.round(Math.min(Math.min(width, height) * 0.3, 260)));

/** Reads the leaning, repeating pattern at a place in the picture; every other row is moved half a tile along. */
function patternAt(t: Tile, x: number, y: number, cos: number, sin: number): number {
  const u = x * cos + y * sin;
  const v = -x * sin + y * cos;
  const row = Math.floor(v / t.height);
  let tx = (u + (row % 2 ? t.width / 2 : 0)) % t.width;
  if (tx < 0) tx += t.width;
  const ty = v - row * t.height;
  // Two by two, so leaning edges stay smooth.
  const x0 = Math.floor(tx);
  const y0 = Math.floor(ty);
  const fx = tx - x0;
  const fy = ty - y0;
  const x1 = (x0 + 1) % t.width;
  const y1 = Math.min(t.height - 1, y0 + 1);
  const a = t.data[y0 * t.width + x0]! * (1 - fx) + t.data[y0 * t.width + x1]! * fx;
  const b = t.data[y1 * t.width + x0]! * (1 - fx) + t.data[y1 * t.width + x1]! * fx;
  return a * (1 - fy) + b * fy;
}

/** A new picture with the mark across it; the one given stays as it was. */
export function markPicture(p: Pixels, username: string): Pixels {
  const tile = markTile(username, logoWidthFor(p.width, p.height));
  const ink = brightPicture(p) ? 23 : 255;
  const cos = Math.cos(MARK_ANGLE);
  const sin = Math.sin(MARK_ANGLE);
  const data = new Uint8Array(p.data);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const cover = patternAt(tile, x, y, cos, sin);
      if (cover < 1) continue;
      const a = (cover / 255) * (ink === 23 ? MARK_OPACITY * 1.2 : MARK_OPACITY * 1.5);
      const i = (y * p.width + x) * 4;
      // On a see-through picture the mark is drawn on white, as people see it.
      const back = data[i + 3]! / 255;
      for (let c = 0; c < 3; c++) data[i + c] = Math.round((data[i + c]! * back + 255 * (1 - back)) * (1 - a) + ink * a);
      if (back < 1) data[i + 3] = Math.max(data[i + 3]!, Math.round(255 * Math.max(back, a)));
    }
  }
  return { data, width: p.width, height: p.height };
}

/** The mark alone on nothing (RGBA), larger than the video, for ffmpeg to slide slowly across it. */
export function markSheet(username: string, width: number, height: number): Pixels {
  const w = Math.ceil(width * 1.5);
  const h = Math.ceil(height * 1.5);
  const tile = markTile(username, logoWidthFor(width, height));
  const cos = Math.cos(MARK_ANGLE);
  const sin = Math.sin(MARK_ANGLE);
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const cover = patternAt(tile, x, y, cos, sin);
      // White with a soft dark edge just below it, so it reads on bright and dark moments of the same video.
      const under = patternAt(tile, x - 1, y - 1, cos, sin);
      const c = cover / 255;
      const dark = Math.max(0, under / 255 - c);
      data[i] = data[i + 1] = data[i + 2] = c >= dark ? 255 : 0;
      data[i + 3] = Math.round(255 * Math.max(c * 0.28, dark * 0.3));
    }
  }
  return { data, width: w, height: h };
}
