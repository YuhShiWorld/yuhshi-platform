/**
 * Text on pictures and videos, YuhShi-style (open build list B11): everything a person puts on a picture (words,
 * emoji, a country's flag, a YuhShi sticker) is one item that is moved with one finger, sized with a pinch and turned
 * a full 360° with a two-finger twist, snaps to the centre lines, goes in the bin, and, on a video, shows only while
 * its own time runs. The numbers and the looks live here so the screen, the saved picture and the saved video agree.
 */
import { brand, themes } from '@yuhshi/tokens';
import type { TextItem } from './edits';

/** The looks one button cycles through: plain words with a shadow, a filled box, a soft dark box, an outline. */
export const LOOKS = ['plain', 'box', 'soft', 'outline'] as const;
export type Look = (typeof LOOKS)[number];

/** The row of colour dots, from YuhShi's own colours (white and the deep neutral first, then the brand colours). */
export const COLOURS = {
  white: themes.dark.text.primary,
  universe: brand.universe,
  spirit: brand.spirit,
  human: brand.human,
  pulse: brand.pulse,
  horizon: brand.horizon,
  orbit: brand.orbit,
} as const;
export type Colour = keyof typeof COLOURS;
export const COLOUR_IDS = Object.keys(COLOURS) as Colour[];

/** How close to a centre line an item snaps onto it, as a share of the picture. */
export const SNAP = 0.025;
/** The smallest and largest sizes, as a share of the picture's width. */
export const SIZE_MIN = 0.03;
export const SIZE_MAX = 0.4;
/** Shapes and blurred areas may be larger than words. */
export const sizeMax = (kind: TextItem['kind']) => (kind === 'blur' || kind === 'shape' ? 0.9 : SIZE_MAX);
/** The bin's reach around its centre, in screen points: a dragged item let go inside it is removed. */
export const BIN_REACH = 44;

export const nextLook = (l: Look): Look => LOOKS[(LOOKS.indexOf(l) + 1) % LOOKS.length]!;

/** An older item's look and colour (light, dark or YuhShi, with or without a box) in the new terms. */
export function lookOf(t: TextItem): { look: Look; colour: Colour } {
  const colour: Colour = t.colour ?? (t.style === 'dark' ? 'universe' : t.style === 'brand' ? 'spirit' : 'white');
  return { look: t.look ?? (t.box ? 'box' : 'plain'), colour };
}

/** What a look paints: the words' ink, a box behind them (or none), and an outline (or none). */
export function paintOf(t: TextItem): { ink: string; box: string | null; stroke: string | null; shadow: boolean } {
  const { look, colour } = lookOf(t);
  const c = COLOURS[colour];
  const light = colour === 'white' || colour === 'horizon' || colour === 'human';
  const onColour = light ? brand.universe : themes.dark.text.primary;
  switch (look) {
    case 'box':
      return { ink: onColour, box: c, stroke: null, shadow: false };
    case 'soft':
      return { ink: c, box: brand.universe, stroke: null, shadow: false };
    case 'outline':
      return { ink: themes.dark.text.primary, box: null, stroke: c === COLOURS.white ? brand.universe : c, shadow: false };
    default:
      return { ink: c, box: null, stroke: null, shadow: true };
  }
}

/** The centre lines an item at (x, y) snaps onto, and where it ends up. */
export function snapTo(x: number, y: number): { x: number; y: number; across: boolean; down: boolean } {
  const across = Math.abs(x - 0.5) < SNAP;
  const down = Math.abs(y - 0.5) < SNAP;
  return { x: across ? 0.5 : clamp(x, 0, 1), y: down ? 0.5 : clamp(y, 0, 1), across, down };
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Two fingers: how far apart they are and the angle between them, in degrees. */
export function twoFingers(a: { x: number; y: number }, b: { x: number; y: number }): { distance: number; angle: number } {
  return { distance: Math.hypot(b.x - a.x, b.y - a.y), angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
}

/** An angle kept between 0 and 360, snapping to the nearest quarter turn within 4°, so straight is easy to find. */
export function turnTo(angle: number): number {
  const a = ((angle % 360) + 360) % 360;
  const q = Math.round(a / 90) * 90;
  return Math.abs(a - q) < 4 ? q % 360 : a;
}

/** A pinch and twist from the start of two fingers to now, applied to the item as it was at the start. */
export function pinch(start: { size: number; angle: number }, from: { distance: number; angle: number }, now: { distance: number; angle: number }, max = SIZE_MAX): { size: number; angle: number } {
  const scale = from.distance > 0 ? now.distance / from.distance : 1;
  return { size: clamp(start.size * scale, SIZE_MIN, max), angle: turnTo(start.angle + (now.angle - from.angle)) };
}

/** The bin at the foot of the picture, in the middle: smaller on a small picture, so it never covers what is on it. */
export function binOf(box: { width: number; height: number }): { x: number; y: number; reach: number } {
  const reach = Math.max(18, Math.min(BIN_REACH, box.height * 0.12, box.width * 0.12));
  return { x: box.width / 2, y: box.height - reach - 4, reach };
}

/** Whether a point (screen points, inside the picture) is in the bin. */
export function inBin(p: { x: number; y: number }, box: { width: number; height: number }): boolean {
  const b = binOf(box);
  return Math.hypot(p.x - b.x, p.y - b.y) <= b.reach;
}

/** Whether an item shows at `t` seconds of the result (always on a photo, or when it has no times). */
export function showsAt(t: TextItem, at: number | null): boolean {
  if (at === null) return true;
  if (t.from !== undefined && at < t.from) return false;
  if (t.to !== undefined && at >= t.to) return false;
  return true;
}

/** The choices for when an item shows on a video: all the way, or a stretch starting where the video is now. */
export const WHEN = ['all', 'now3', 'now5', 'nowEnd'] as const;
export type When = (typeof WHEN)[number];
export function timesFor(when: When, now: number, length: number): { from?: number; to?: number } {
  const at = Math.max(0, Math.min(now, length));
  if (when === 'all') return {};
  if (when === 'nowEnd') return { from: round(at) };
  const seconds = when === 'now3' ? 3 : 5;
  return { from: round(at), to: round(Math.min(length, at + seconds)) };
}
export function whenOf(t: TextItem): When {
  if (t.from === undefined && t.to === undefined) return 'all';
  if (t.to === undefined) return 'nowEnd';
  const d = t.to - (t.from ?? 0);
  return d <= 3.05 ? 'now3' : 'now5';
}
const round = (s: number) => Math.round(s * 100) / 100;

/** The words a screen reader hears for an item. */
export function itemWords(t: TextItem): string {
  return t.kind === 'flag' || t.kind === 'sticker' ? (t.code ?? '') : t.text;
}

let next = 1;
export function newItem(kind: NonNullable<TextItem['kind']>, more: Partial<TextItem> = {}): TextItem {
  return {
    id: `t${Date.now().toString(36)}${next++}`,
    kind,
    text: '',
    x: 0.5,
    y: 0.5,
    size: kind === 'text' ? 0.07 : kind === 'emoji' ? 0.14 : 0.18,
    angle: 0,
    style: 'light',
    box: false,
    look: 'plain',
    colour: 'white',
    ...more,
  };
}
