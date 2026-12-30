/**
 * How someone watching a YuhDrop sees the people in it (owner, 2026-12-30; design of 2026-12-08; registers/video.v1.json
 * drops.layouts). Whatever they choose changes their own screen only, and everyone is always the same size: nobody can
 * be made bigger, and nobody is first for everyone.
 */
import { video } from '@yuhshi/registers/video';
import { TILE_MIN, tileLayout } from './tiles';

export type DropLayout = 'grid' | 'stack' | 'side' | 'turns';
export const DROP_LAYOUTS = { ...video.drops.layouts, all: video.drops.layouts.all as DropLayout[] };
export interface Box { x: number; y: number; w: number; h: number }
export interface Places { boxes: Box[]; /** How tall they are together; more than the room when they scroll. */ tall: number; scroll: boolean; /** One under the other, or beside each other first. */ first: 'under' | 'beside' }

/** Whose turn it is to stand first: a different person for each viewer and each drop, the same one every time it is opened. */
export function fairStart(viewer: string, drop: string, count: number): number {
  let h = 2166136261;
  for (const c of `${viewer}:${drop}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  // Mixed well at the end, so ids that differ only in their last letters are spread evenly.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return count > 0 ? ((h ^ (h >>> 16)) >>> 0) % count : 0;
}
/** The same people, everyone moved on by this many places. */
export function moveAlong<T>(list: readonly T[], by: number): T[] {
  const n = list.length;
  if (!n) return [];
  const from = ((by % n) + n) % n;
  return [...list.slice(from), ...list.slice(0, from)];
}

/** Rows of equal boxes in the middle of the room; a short last row stands in the middle too. */
function rows(count: number, cols: number, w: number, h: number, width: number, height: number, gap: number): Places {
  const lines = Math.ceil(count / cols);
  const tall = lines * h + gap * (lines - 1);
  const top = Math.max(0, (height - tall) / 2);
  const boxes = Array.from({ length: count }, (_, i) => {
    const line = Math.floor(i / cols);
    const here = line === lines - 1 ? count - cols * line : cols;
    const left = (width - (here * w + gap * (here - 1))) / 2;
    return { x: left + (i % cols) * (w + gap), y: top + line * (h + gap), w, h };
  });
  return { boxes, tall, scroll: tall > height + 1, first: cols === 1 ? 'under' : 'beside' };
}

/** Where each place is; `null` when this many people don't fit that way, or when Grid already looks the same. */
export function placesFor(layout: DropLayout, count: number, width: number, height: number, gap: number): Places | null {
  const g = tileLayout(Math.max(1, count), width, height, gap);
  if (layout === 'grid') return rows(count, g.cols, g.w, g.h, width, height, gap);
  if (count < 2) return null;
  if (layout === 'turns') {
    const w = Math.min(width, (height * 4) / 3);
    const box = { x: (width - w) / 2, y: 0, w, h: height };
    return { boxes: Array.from({ length: count }, () => box), tall: height, scroll: false, first: 'beside' };
  }
  if (layout === 'stack') {
    const h = Math.min((height - gap * (count - 1)) / count, (width * 4) / 3);
    return g.cols === 1 || h < TILE_MIN ? null : rows(count, 1, Math.min(width, h * 3), h, width, height, gap);
  }
  const w = (width - gap * (count - 1)) / count;
  return g.cols >= count || w < TILE_MIN ? null : rows(count, count, w, Math.min(height, w * 2), width, height, gap);
}
/** The layouts that fit now; Grid always does. */
export const layoutsHere = (count: number, width: number, height: number, gap: number): DropLayout[] => DROP_LAYOUTS.all.filter((l) => placesFor(l, count, width, height, gap) !== null);

/**
 * Equal turns: one person at a time, each for the same number of seconds, worked out from the drop's own clock so that
 * going back shows the same person again. Someone whose picture has not begun, or is over, is passed over for that turn.
 */
export function turnAt<T>(people: readonly T[], t: number, there: (p: T, at: number) => boolean): { now: T; next: T | null } | null {
  if (!people.length) return null;
  const s = DROP_LAYOUTS.turnSeconds;
  const pick = (slot: number) => {
    const in_ = people.filter((p) => there(p, slot * s));
    const from = in_.length ? in_ : people;
    return from[slot % from.length]!;
  };
  const slot = Math.max(0, Math.floor(t / s));
  const now = pick(slot);
  const next = pick(slot + 1);
  return { now, next: next === now ? null : next };
}
