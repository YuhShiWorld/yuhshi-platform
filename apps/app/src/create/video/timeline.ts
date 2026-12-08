import { create } from '@yuhshi/registers';
import { NO_LIGHT, type FilterId, type Light } from '../color';
import type { TextItem } from '../edits';

/**
 * One video edit, as data (L27, W6.4). The video is a list of parts of the original, played in order; trimming,
 * splitting, removing and reordering only change that list, so the original is never touched and every change is
 * one step that Undo and Redo can take back. The same light, filter and text as photos apply to the whole video.
 */
const V = create.editor.video;
export type Speed = (typeof V.speeds)[number];

export interface Part {
  id: string;
  /** Seconds into the original. */
  start: number;
  end: number;
}

export interface VideoEdit {
  parts: Part[];
  speed: Speed;
  light: Light;
  filter: FilterId;
  strength: number;
  texts: TextItem[];
  sound: boolean;
  /** What Enhance added to the light, when the person turned it on; null when off (never on by itself). */
  enhance: Partial<Light> | null;
}

let nextPart = 0;
const newPart = (start: number, end: number): Part => ({ id: `p${nextPart++}`, start, end });
const round = (s: number) => Math.round(s * 1000) / 1000;

export function startVideoEdit(seconds: number): VideoEdit {
  return { parts: [newPart(0, round(Math.min(seconds, Number.MAX_SAFE_INTEGER)))], speed: 1, light: { ...NO_LIGHT }, filter: 'original', strength: 1, texts: [], sound: true, enhance: null };
}

/** How long the edited video plays, in seconds. */
export function playLength(e: VideoEdit): number {
  return round(e.parts.reduce((n, p) => n + (p.end - p.start), 0) / e.speed);
}

/** Splits the part playing at `at` seconds of the original into two; nothing happens too close to an edge. */
export function splitAt(e: VideoEdit, at: number): VideoEdit {
  const i = e.parts.findIndex((p) => at > p.start && at < p.end);
  if (i < 0) return e;
  const p = e.parts[i]!;
  if (at - p.start < V.minPartSeconds || p.end - at < V.minPartSeconds) return e;
  const parts = [...e.parts];
  parts.splice(i, 1, newPart(p.start, round(at)), newPart(round(at), p.end));
  return { ...e, parts };
}

/** Removes a part; the last part is never removed, so there is always something to send. */
export function removePart(e: VideoEdit, id: string): VideoEdit {
  return e.parts.length > 1 ? { ...e, parts: e.parts.filter((p) => p.id !== id) } : e;
}

/** Moves a part one place earlier (-1) or later (+1). */
export function movePart(e: VideoEdit, id: string, by: -1 | 1): VideoEdit {
  const i = e.parts.findIndex((p) => p.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= e.parts.length) return e;
  const parts = [...e.parts];
  [parts[i], parts[j]] = [parts[j]!, parts[i]!];
  return { ...e, parts };
}

/** Moves the start or end of a part, keeping it at least the shortest part long and inside the original. */
export function trimPart(e: VideoEdit, id: string, side: 'start' | 'end', by: number, seconds: number): VideoEdit {
  return {
    ...e,
    parts: e.parts.map((p) => {
      if (p.id !== id) return p;
      if (side === 'start') return { ...p, start: round(Math.min(Math.max(0, p.start + by), p.end - V.minPartSeconds)) };
      return { ...p, end: round(Math.max(Math.min(seconds, p.end + by), p.start + V.minPartSeconds)) };
    }),
  };
}

/** Keeps the edited video within the longest YuhShi (3 minutes) by shortening the last parts. */
export function fitToLimit(e: VideoEdit): VideoEdit {
  let room = V.maxSeconds * e.speed;
  const parts: Part[] = [];
  for (const p of e.parts) {
    if (room < V.minPartSeconds) break;
    const len = Math.min(p.end - p.start, room);
    parts.push(len < p.end - p.start ? { ...p, end: round(p.start + len) } : p);
    room -= len;
  }
  return { ...e, parts };
}

/**
 * Where a moment of the original lands in the edited video, part by part: the output time for `t` seconds of the
 * original inside part `index`, or null when that moment is cut.
 */
export function outputTime(e: VideoEdit, index: number, t: number): number | null {
  const p = e.parts[index];
  if (!p || t < p.start - 1e-6 || t > p.end + 1e-6) return null;
  const before = e.parts.slice(0, index).reduce((n, q) => n + (q.end - q.start), 0);
  return (before + (t - p.start)) / e.speed;
}

/** Whether the edit changes anything, so an untouched video can be sent as chosen. */
export function isUntouched(e: VideoEdit, seconds: number): boolean {
  const p = e.parts[0];
  return e.parts.length === 1 && !!p && p.start <= 0.001 && p.end >= seconds - 0.05 && e.speed === 1 && e.filter === 'original' && e.texts.length === 0 && e.sound && !e.enhance && Object.values(e.light).every((v) => v === 0);
}

export interface VideoHistory {
  past: VideoEdit[];
  now: VideoEdit;
  future: VideoEdit[];
}
export const videoHistoryOf = (e: VideoEdit): VideoHistory => ({ past: [], now: e, future: [] });
export function changeVideo(h: VideoHistory, next: VideoEdit): VideoHistory {
  return JSON.stringify(next) === JSON.stringify(h.now) ? h : { past: [...h.past.slice(-49), h.now], now: next, future: [] };
}
export function undoVideo(h: VideoHistory): VideoHistory {
  const prev = h.past[h.past.length - 1];
  return prev ? { past: h.past.slice(0, -1), now: prev, future: [h.now, ...h.future] } : h;
}
export function redoVideo(h: VideoHistory): VideoHistory {
  const next = h.future[0];
  return next ? { past: [...h.past, h.now], now: next, future: h.future.slice(1) } : h;
}
