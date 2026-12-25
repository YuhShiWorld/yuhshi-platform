// Lenses (registers/lenses.v1.json; Master Blueprint L23): what each one draws, as plain shapes, so the camera, YuhEdit,
// the photo editor, the phones and the Console all show the same. Nothing here knows about faces: only the picture's size and the time.
import register from '../../../registers/lenses.v1.json';

export const lenses = register;
/** YuhShi's own colours (@yuhshi/tokens; apps/app/test/lenses.test.ts keeps them the same). */
export const LENS_COLOURS = { indigo: '#5141D7', violet: '#7860E8', teal: '#20C6B2', horizon: '#F5B942', pulse: '#FF705E' };
const L = LENS_COLOURS;
export type OwnLens = 'confetti' | 'evening-lights' | 'fusion-light' | 'hello' | 'leaf-wings' | 'orbit' | 'planet' | 'sparks';
export type LensWay = 'behind' | 'corners' | 'drift' | 'foot' | 'sides' | 'top';
export type CultureLens = { id: string; name: string; origin: string; meaning: string; artist: string; places: string[]; way: LensWay; aspect: number };
/** What an edit keeps: one of YuhShi's own, or a culture lens that was approved when it was chosen. */
export type LensPick = ({ id: OwnLens | 'none'; words?: string[] } | { id: string; way: LensWay; aspect: number }) & {
  /** What is behind the person (backs). With "none" as the lens, only that changes. */
  back?: Back;
};
export type OwnBack = 'hills' | 'leaves' | 'night' | 'soft-light' | 'waves';
export type Back = OwnBack | 'soft' | 'strong';

export type Shape =
  /** A light that fades to nothing at `r`. */
  | { k: 'glow'; x: number; y: number; r: number; colour: string; a: number }
  | { k: 'dot'; x: number; y: number; r: number; colour: string; a: number }
  /** A path drawn in its own units round (0, 0), then turned and made `s` times as big; a line when `line` (in its own units) is given. */
  | { k: 'path'; d: string; x: number; y: number; s: number; turn: number; colour: string; a: number; line?: number }
  /** A speech bubble with one word. */
  | { k: 'bubble'; x: number; y: number; w: number; h: number; size: number; words: string; colour: string; ink: string; a: number; tail: 1 | -1 }
  /** The culture lens's picture, its middle at (x, y). */
  | { k: 'art'; x: number; y: number; w: number; h: number; flip: boolean; a: number };

const SPARK = 'M0-10L2.6-2.6L10 0L2.6 2.6L0 10L-2.6 2.6L-10 0L-2.6-2.6Z';
/** YuhShi's leaf-wing (the avatar's), never the logo's wings. */
const LEAF = 'M0 10C-9 9-14 3-13-6C-6-5 0 1 0 10Z';
const PAPER = 'M-5-3H5V3H-5Z';
const INK = '#17192A';
/** YuhShi's lightest violet, for the quiet scenes. */
const PALE = '#EFECFF';
const COLOURS = [L.violet, L.horizon, L.pulse, L.teal, '#FFFFFF'];
const TAU = Math.PI * 2;
/** The same scattered numbers every time, so a preview and the finished video match. */
const pick = (i: number, salt: number) => {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const wave = (t: number, seconds: number, at = 0) => 0.5 + 0.5 * Math.sin(TAU * (t / seconds + at));
const colour = (i: number) => COLOURS[i % COLOURS.length]!;

/** Things drifting along both sides, never through the middle. `up` is 1 for rising, -1 for falling. */
function drift(n: number, w: number, h: number, t: number, up: 1 | -1, size: number, make: (i: number, x: number, y: number, a: number) => Shape): Shape[] {
  const lane = 0.17 * w - size;
  return Array.from({ length: n }, (_, i) => {
    const seconds = 7 + pick(i, 1) * 6;
    const p = (t / seconds + pick(i, 2)) % 1;
    const x = size + pick(i, 3) * Math.max(0, lane - size * 1.4) + (0.5 + 0.5 * Math.sin(TAU * (p * 1.5 + pick(i, 4)))) * size * 0.4;
    const y = (up === 1 ? 1 - p : p) * (h + size * 2) - size;
    // Each one comes and goes softly at the ends of its way.
    return make(i, i % 2 ? w - x : x, y, Math.min(1, p * 6, (1 - p) * 6));
  });
}

const HELLO = register.hello;
/** Hello in the person's languages first, then in others; never the same word twice. */
export function helloWords(languages: readonly string[]): string[] {
  const all = HELLO.words as Record<string, string>;
  const words = [...languages.map((l) => l.split('-')[0]!), ...HELLO.fillWith].map((l) => (Object.hasOwn(all, l) ? all[l]! : '')).filter(Boolean);
  return [...new Set(words)].slice(0, HELLO.bubbles);
}

const DRAW: Record<OwnLens, (w: number, h: number, t: number, words: readonly string[]) => Shape[]> = {
  confetti: (w, h, t) => {
    const s = Math.min(w, h) * 0.022;
    return drift(26, w, h, t, -1, s, (i, x, y, a) => ({ k: 'path', d: PAPER, x, y, s: (s / 6) * (0.7 + pick(i, 5) * 0.4), turn: (pick(i, 6) + t / (3 + pick(i, 7) * 3)) * 360, colour: colour(i), a: a * 0.95 }));
  },
  'evening-lights': (w, h, t) => {
    const u = Math.min(w, h);
    const out: Shape[] = [];
    for (const [row, sag, top] of [[0, 0.05, 0.015], [1, 0.035, 0.05]] as const) {
      const at = (p: number) => h * (top + sag * (1 - (2 * p - 1) ** 2));
      // One wire, then its lamps: quadratic, so the wire goes through every lamp.
      out.push({ k: 'path', d: `M0 ${at(0)}Q${w / 2} ${at(0) + 2 * sag * h} ${w} ${at(1)}`, x: 0, y: 0, s: 1, turn: 0, colour: L.violet, a: 0.7, line: Math.max(1, u * 0.004) });
      const n = Math.max(6, Math.round(w / (u * 0.13)));
      for (let i = 0; i < n; i++) {
        const p = (i + 0.5) / n;
        const lit = 0.55 + 0.45 * wave(t, 3 + pick(i, row + 1) * 2, pick(i, row + 9));
        const c = colour(i + row * 2);
        out.push({ k: 'glow', x: p * w, y: at(p) + u * 0.014, r: u * 0.05, colour: c, a: 0.55 * lit }, { k: 'dot', x: p * w, y: at(p) + u * 0.014, r: u * 0.013, colour: c, a: 0.6 + 0.4 * lit });
      }
    }
    return out;
  },
  'fusion-light': (w, h, t) => {
    const r = Math.min(w, h) * 0.36;
    return ([[0, 0, L.indigo], [1, 0, L.teal], [1, 1, L.pulse], [0, 1, L.violet]] as const).map(([x, y, c], i) => ({ k: 'glow', x: x * w, y: y * h, r: r * (0.86 + 0.14 * wave(t, 6, i / 4)), colour: c, a: 0.6 + 0.3 * wave(t, 5, i / 4) }));
  },
  hello: (w, h, t, words) => {
    const u = Math.min(w, h);
    const size = u * 0.048;
    const spots = [[0.21, 0.075], [0.8, 0.105], [0.2, 0.885], [0.79, 0.92]] as const;
    return words.slice(0, spots.length).map((word, i) => {
      const [x, y] = spots[i]!;
      const bw = Math.min(w * 0.38, Math.max(size * 3, [...word].length * size * 0.62 + size * 1.4));
      return { k: 'bubble', x: Math.min(w - bw / 2 - size * 0.4, Math.max(bw / 2 + size * 0.4, x * w)), y: y * h + Math.sin(TAU * (t / 4 + i / 4)) * u * 0.008, w: bw, h: size * 2, size, words: word, colour: [L.indigo, L.teal, L.pulse, L.horizon][i]!, ink: i ? '#17192A' : '#FFFFFF', a: 0.95, tail: x < 0.5 ? -1 : 1 };
    });
  },
  'leaf-wings': (w, h, t) => {
    const s = Math.min(w, h) * 0.04;
    return drift(12, w, h, t, -1, s, (i, x, y, a) => ({ k: 'path', d: LEAF, x, y, s: s / 17, turn: Math.sin(TAU * (t / (4 + pick(i, 5) * 3) + pick(i, 6))) * 60, colour: colour(i), a: a * 0.9 }));
  },
  orbit: (w, h, t) => {
    const u = Math.min(w, h);
    const out: Shape[] = [];
    for (const [cy, ry, n, c, seconds, way] of [[1, 0.1, 3, L.teal, 14, 1], [1, 0.055, 2, L.horizon, 11, -1], [0, 0.07, 2, L.violet, 13, -1]] as const) {
      const Rx = w * 0.62;
      const Ry = h * ry;
      const y0 = cy * h;
      out.push({ k: 'path', d: `M${-Rx} 0A${Rx} ${Ry} 0 0 ${cy ? 1 : 0} ${Rx} 0`, x: w / 2, y: y0, s: 1, turn: 0, colour: c, a: 0.9, line: Math.max(1.6, u * 0.008) });
      for (let i = 0; i < n; i++) {
        // Only the half that is in the picture.
        const p = (((t / seconds) * way + i / n) % 1 + 1) % 1;
        const x = w / 2 - Rx * Math.cos(Math.PI * p);
        const y = y0 + (cy ? -1 : 1) * Ry * Math.sin(Math.PI * p);
        out.push({ k: 'glow', x, y, r: u * 0.06, colour: c, a: 0.8 }, { k: 'path', d: SPARK, x, y, s: u * 0.0036, turn: 0, colour: '#FFFFFF', a: 1 });
      }
    }
    return out;
  },
  planet: (w, h, t) => {
    const u = Math.min(w, h);
    const R = w * 0.95;
    const top = h * 0.88;
    const cy = top + R;
    const out: Shape[] = [{ k: 'dot', x: w / 2, y: cy, r: R + u * 0.022, colour: L.teal, a: 0.28 }, { k: 'dot', x: w / 2, y: cy, r: R + u * 0.01, colour: L.teal, a: 0.45 }, { k: 'dot', x: w / 2, y: cy, r: R, colour: L.indigo, a: 0.9 }];
    for (let i = 0; i < 26; i++) {
      // Lights on the ground, turning with it: only the ones on this side show.
      const p = (pick(i, 1) + t / 60) % 1;
      const angle = (p - 0.5) * 1.25;
      const deep = pick(i, 2) * h * 0.1 + u * 0.015;
      const x = w / 2 + (R - deep) * Math.sin(angle);
      const y = cy - (R - deep) * Math.cos(angle);
      out.push({ k: 'dot', x, y, r: u * (0.004 + pick(i, 3) * 0.004), colour: i % 3 ? L.horizon : L.teal, a: Math.min(1, p * 8, (1 - p) * 8) * (0.6 + 0.4 * wave(t, 4, pick(i, 4))) });
    }
    return out;
  },
  sparks: (w, h, t) => {
    const s = Math.min(w, h) * 0.03;
    return drift(18, w, h, t, 1, s, (i, x, y, a) => ({ k: 'path', d: SPARK, x, y, s: (s / 10) * (0.45 + pick(i, 5) * 0.55), turn: 0, colour: i % 3 ? '#FFFFFF' : colour(i), a: a * (0.55 + 0.45 * wave(t, 2.4 + pick(i, 6) * 2, pick(i, 7))) }));
  },
};

/** Where a culture lens's picture goes; the same in the Console, the camera and the finished picture. */
export function layArt(way: LensWay, aspect: number, w: number, h: number, t: number): Shape[] {
  const u = Math.min(w, h);
  const art = (x: number, y: number, aw: number, ah: number, flip = false, a = 1): Shape => ({ k: 'art', x, y, w: aw, h: ah, flip, a });
  /** A row of whole pictures that fills a length, each at most `each` long, so none is ever stretched. */
  const row = (length: number, each: number) => {
    const n = Math.max(1, Math.ceil(length / each));
    return Array.from({ length: n }, (_, i) => ({ at: ((i + 0.5) * length) / n, size: length / n }));
  };
  // Behind the person: nothing goes in front (backOf).
  if (way === 'behind') return [];
  if (way === 'top') return row(w, h * 0.16 * aspect).map((c) => art(c.at, c.size / aspect / 2, c.size, c.size / aspect));
  if (way === 'foot') return row(w, h * 0.24 * aspect).map((c) => art(c.at, h - c.size / aspect / 2, c.size, c.size / aspect));
  if (way === 'sides') return row(h, (u * 0.13) / aspect).flatMap((c) => [art((c.size * aspect) / 2, c.at, c.size * aspect, c.size), art(w - (c.size * aspect) / 2, c.at, c.size * aspect, c.size, true)]);
  if (way === 'corners') {
    const aw = Math.min(u * 0.3, u * 0.3 * aspect);
    const ah = aw / aspect;
    const k = Math.min(1, (h * 0.18) / ah, (w * 0.3) / aw);
    const [cw, ch] = [aw * k, ah * k];
    return [art(cw / 2, ch / 2, cw, ch), art(w - cw / 2, ch / 2, cw, ch, true), art(cw / 2, h - ch / 2, cw, ch), art(w - cw / 2, h - ch / 2, cw, ch, true)];
  }
  const s = u * 0.055;
  const [aw, ah] = aspect >= 1 ? [s * 2, (s * 2) / aspect] : [s * 2 * aspect, s * 2];
  return drift(10, w, h, t, -1, s, (_i, x, y, a) => art(x, y, aw, ah, false, a));
}

export const isOwnLens = (id: unknown): id is OwnLens => (register.own as string[]).includes(id as string);
export const isLensWay = (v: unknown): v is LensWay => (register.culture.ways as string[]).includes(v as string);
/** Everything a lens draws on a picture of this size at this moment, back to front. */
export function lensShapes(lens: LensPick | null | undefined, w: number, h: number, t: number): Shape[] {
  if (!lens || lens.id === 'none') return [];
  if (isOwnLens(lens.id)) return DRAW[lens.id](w, h, t, 'words' in lens && lens.words ? lens.words : []);
  return 'way' in lens ? layArt(lens.way, lens.aspect, w, h, t) : [];
}

export const isOwnBack = (id: unknown): id is OwnBack => (register.backs.own as string[]).includes(id as string);
/** What a pick puts behind the person: a blur, one of YuhShi's scenes, a culture lens's own picture, or nothing. */
export function backOf(lens: LensPick | null | undefined): Back | { art: string; aspect: number } | null {
  if (!lens) return null;
  if ('way' in lens && lens.way === 'behind') return { art: lens.id, aspect: lens.aspect };
  return lens.back ?? null;
}
const isBehind = (lens: LensPick | null) => Boolean(lens && 'way' in lens && lens.way === 'behind');
/** The pick with another background; null when nothing is left of it. */
export function withBack(lens: LensPick | null, back: Back | null): LensPick | null {
  const { back: _was, ...front } = lens && !isBehind(lens) ? lens : ({ id: 'none' } as LensPick);
  if (back) return { ...front, back } as LensPick;
  return front.id === 'none' ? null : (front as LensPick);
}
/** The pick with another lens in front, keeping the background; a culture lens that goes behind takes its place. */
export function withLens(lens: LensPick | null, front: LensPick | null): LensPick | null {
  const back = lens?.back;
  if (isBehind(front) || !back) return front;
  return { ...(front ?? { id: 'none' }), back } as LensPick;
}

/** One of YuhShi's scenes: its sky from top to foot, and what stands on it. Still, so the person is what moves. */
export function backShapes(id: OwnBack, w: number, h: number): { from: string; to: string; shapes: Shape[] } {
  const u = Math.min(w, h);
  const glow = (x: number, y: number, r: number, c: string, a: number): Shape => ({ k: 'glow', x: x * w, y: y * h, r: r * u, colour: c, a });
  const hill = (top: number, rise: number, at: number, c: string, a: number): Shape => ({ k: 'path', d: `M0 ${h}V${h * top}C${w * at} ${h * (top - rise)} ${w * (at + 0.3)} ${h * (top + rise)} ${w} ${h * (top - rise * 0.4)}V${h}Z`, x: 0, y: 0, s: 1, turn: 0, colour: c, a });
  if (id === 'hills') return { from: L.violet, to: L.horizon, shapes: [glow(0.74, 0.34, 0.5, '#FFFFFF', 0.55), { k: 'dot', x: 0.74 * w, y: 0.34 * h, r: u * 0.075, colour: '#FFFFFF', a: 0.9 }, hill(0.56, 0.1, 0.2, L.pulse, 0.6), hill(0.68, 0.08, 0.4, L.violet, 0.75), hill(0.82, 0.06, 0.15, L.indigo, 0.95)] };
  if (id === 'waves') return { from: PALE, to: L.teal, shapes: [glow(0.25, 0.2, 0.6, '#FFFFFF', 0.8), hill(0.5, 0.06, 0.25, L.teal, 0.3), hill(0.6, 0.07, 0.45, L.teal, 0.5), hill(0.72, 0.06, 0.2, L.violet, 0.45), hill(0.84, 0.05, 0.5, L.indigo, 0.7)] };
  if (id === 'soft-light') return { from: '#FFFFFF', to: PALE, shapes: [glow(0.1, 0.15, 0.7, L.violet, 0.22), glow(0.95, 0.35, 0.7, L.teal, 0.2), glow(0.3, 1, 0.8, L.horizon, 0.2)] };
  if (id === 'leaves') {
    const across = Math.max(3, Math.round(w / (u * 0.28)));
    const down = Math.max(3, Math.round(h / (u * 0.28)));
    return { from: PALE, to: '#FFFFFF', shapes: Array.from({ length: across * down }, (_, i): Shape => ({ k: 'path', d: LEAF, x: ((i % across) + 0.2 + pick(i, 1) * 0.6) * (w / across), y: (Math.floor(i / across) + 0.2 + pick(i, 2) * 0.6) * (h / down), s: u * (0.004 + pick(i, 3) * 0.005), turn: pick(i, 4) * 360, colour: i % 3 === 0 ? L.violet : L.teal, a: 0.25 + pick(i, 5) * 0.3 })) };
  }
  const star = (i: number): Shape => ({ k: 'dot', x: pick(i, 1) * w, y: pick(i, 2) * h * 0.92, r: u * (0.0018 + pick(i, 3) * 0.003), colour: i % 5 ? '#FFFFFF' : L.horizon, a: 0.35 + pick(i, 4) * 0.55 });
  const spark = ([x, y]: readonly [number, number], i: number): Shape => ({ k: 'path', d: SPARK, x: x * w, y: y * h, s: u * (0.0016 + pick(i, 6) * 0.0016), turn: 0, colour: '#FFFFFF', a: 0.9 });
  return { from: INK, to: L.indigo, shapes: [glow(0.2, 0.75, 0.9, L.violet, 0.5), glow(0.85, 0.15, 0.6, L.teal, 0.28), ...Array.from({ length: 46 }, (_, i) => star(i)), ...([[0.14, 0.18], [0.86, 0.4], [0.68, 0.1], [0.3, 0.08], [0.92, 0.72]] as const).map(spark)] };
}
