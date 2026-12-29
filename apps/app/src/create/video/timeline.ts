import { create } from '@yuhshi/registers';
import type { LensPick } from '@yuhshi/registers/lenses';
import { NO_LIGHT, type FilterId, type Light } from '../color';
import type { DrawnLine } from '../draw';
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

export type CropShape = (typeof V.crop.shapes)[number];
/** The kept part of the upright picture, as shares of its width and height (0 to 1). */
export interface Crop {
  shape: CropShape;
  x: number;
  y: number;
  w: number;
  h: number;
}
export type SoundSource = (typeof V.addedSound.sources)[number];
/** One added sound (library, a partner's track, a file from the phone, or a recorded voice). Its bytes are kept by the editor, not here. */
export interface AddedSound {
  kind: SoundSource;
  /** A library track's id, or the editor's own id for a file or a recording. */
  id: string;
  /** What the person sees: a track's id (named by the words), a file's name, or nothing for a voice. */
  name: string;
  seconds: number;
  volume: number;
  /** Fade the added sound in at the start and out at the end (on by default for library tracks; left out means off). */
  fadeIn?: boolean;
  fadeOut?: boolean;
  /** Voice-over ducking: the video's own sound dips while the added voice speaks (on by default for a voice). */
  duck?: boolean;
  /** A music partner's track (registers/music.v1.json): its key, credit and the link to its file while it lasts. */
  track?: PartnerUse;
}

/** A partner track as the editor and the post keep it; `file` is YuhShi's own link to it, which ends after an hour. */
export interface PartnerUse {
  key: string;
  source: 'epidemic' | 'pixabay';
  title: string;
  artists: string[];
  seconds: number;
  credit: string;
  file: string;
}

/** How long fades take and how far the video's own sound dips under a voice (registers/create.v1.json addedSound.fades). */
export const FADE_IN_SECONDS = 1;
export const FADE_OUT_SECONDS = 2;
export const DUCK = { level: 0.3, threshold: 0.02, windowSeconds: 0.05, attackSeconds: 0.08, releaseSeconds: 0.4 };

export interface VideoEdit {
  parts: Part[];
  speed: Speed;
  light: Light;
  filter: FilterId;
  strength: number;
  /** A lens over the picture (registers/lenses.v1.json); left out means none. */
  lens?: LensPick | null;
  /** YuhShi Day's frame of that year (create/day-studio.ts), offered only while it is the Day; left out means none. */
  dayFrame?: number | null;
  texts: TextItem[];
  /** Lines drawn on the video, each with the time it shows (create/draw.ts); left out means none. */
  lines?: DrawnLine[];
  /** False when muted (Mute, one tap). */
  sound: boolean;
  /** The video's own sound, 0 to 2 (100% is 1). */
  volume: number;
  /** Null for the whole picture. */
  crop: Crop | null;
  added: AddedSound | null;
  /** What Enhance added to the light, when the person turned it on; null when off (never on by itself). */
  enhance: Partial<Light> | null;
  /** The person's own turn, clockwise, on top of how the phone held it (owner, 2026-12-15); left out means 0. */
  turn?: Turn;
  /** Mirrored left to right; left out means not. */
  flip?: boolean;
  /**
   * Seconds of the original where its own sound is silent (the copyright check's Mute this part and Replace this
   * part, registers/rights.v1.json fixes); left out means none.
   */
  quiet?: Array<{ from: number; to: number }>;
}

export type Turn = 0 | 90 | 180 | 270;

/** The picture as the edit shows it: its upright size after the person's turn, and the whole turn to apply. */
export function turnedView(info: { width: number; height: number; rotation: number }, e: Pick<VideoEdit, 'turn' | 'flip'> | null): { width: number; height: number; rotation: Turn; flip: boolean } {
  const t = e?.turn ?? 0;
  const across = t % 180 === 90;
  return { width: across ? info.height : info.width, height: across ? info.width : info.height, rotation: (((info.rotation + t) % 360) as Turn), flip: e?.flip === true };
}

/** Turns the picture a quarter left or right; the crop starts again, since its sides have moved. */
export function turnBy(e: VideoEdit, by: 90 | -90): VideoEdit {
  return { ...e, turn: ((((e.turn ?? 0) + by) % 360 + 360) % 360) as Turn, crop: null };
}

let nextPart = 0;
const newPart = (start: number, end: number): Part => ({ id: `p${nextPart++}`, start, end });
const round = (s: number) => Math.round(s * 1000) / 1000;

export function startVideoEdit(seconds: number): VideoEdit {
  return { parts: [newPart(0, round(Math.min(seconds, Number.MAX_SAFE_INTEGER)))], speed: 1, light: { ...NO_LIGHT }, filter: 'original', strength: 1, texts: [], sound: true, volume: 1, crop: null, added: null, enhance: null };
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

/**
 * Takes seconds `from` to `to` of the original out of every part (the copyright check's Cut this part). Parts that
 * fall wholly inside go; a part it crosses keeps what is left on each side. Something always stays.
 */
export function cutRange(e: VideoEdit, from: number, to: number): VideoEdit {
  const parts: Part[] = [];
  for (const p of e.parts) {
    if (to <= p.start || from >= p.end) parts.push(p);
    else {
      if (from - p.start >= V.minPartSeconds) parts.push(newPart(p.start, round(from)));
      if (p.end - to >= V.minPartSeconds) parts.push(newPart(round(to), p.end));
    }
  }
  return parts.length ? { ...e, parts } : e;
}

/** Silences the video's own sound from `from` to `to` seconds of the original (Mute this part). */
export function quietRange(e: VideoEdit, from: number, to: number): VideoEdit {
  return { ...e, quiet: [...(e.quiet ?? []).filter((q) => q.to <= from || q.from >= to), { from: round(from), to: round(to) }].sort((a, b) => a.from - b.from) };
}

/** Whether a moment of the original is silenced. */
export const isQuiet = (e: VideoEdit, t: number) => (e.quiet ?? []).some((q) => t >= q.from && t < q.to);

/** The gain for one sample of the original's own sound: 0 inside a silenced range, with a short fade at its edges. */
export function quietGain(quiet: ReadonlyArray<{ from: number; to: number }>, t: number, fade: number): number {
  let g = 1;
  for (const q of quiet) {
    if (t <= q.from - fade || t >= q.to + fade) continue;
    const edge = t < q.from ? (q.from - t) / fade : t > q.to ? (t - q.to) / fade : 0;
    g = Math.min(g, edge);
  }
  return g;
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
  return e.parts.length === 1 && !!p && p.start <= 0.001 && p.end >= seconds - 0.05 && e.speed === 1 && e.filter === 'original' && e.texts.length === 0 && !e.lines?.length && e.sound && e.volume === 1 && !e.crop && !e.added && !e.enhance && !e.lens && !e.dayFrame && !e.turn && !e.flip && !e.quiet?.length && Object.values(e.light).every((v) => v === 0);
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

/* Trim ---------------------------------------------------------------------------------------------------------- */

/** Moves a part's start or end to `to` seconds of the original, on the trim step, within the rules of trimPart. */
export function trimTo(e: VideoEdit, id: string, side: 'start' | 'end', to: number, seconds: number, step: number = V.trim.stepSeconds): VideoEdit {
  const p = e.parts.find((q) => q.id === id);
  if (!p) return e;
  const at = Math.round((Math.round(to / step) * step) * 1000) / 1000;
  return trimPart(e, id, side, at - p[side], seconds);
}

/** A time to tenths of a second: 0:03.4, 1:02.0; with `digits` 2, to hundredths for frame-exact work (0:03.43). */
export function preciseClock(s: number, digits: 1 | 2 = 1): string {
  const k = digits === 2 ? 100 : 10;
  const t = Math.max(0, Math.round(s * k) / k);
  const m = Math.floor(t / 60);
  const rest = t - m * 60;
  return `${m}:${rest.toFixed(digits).padStart(digits + 3, '0')}`;
}

/** One frame of the saved video (it is always written at the output frame rate). */
export const FRAME_SECONDS = 1 / V.output.fps;

/**
 * The stretch of the video the strip shows (owner, 2026-12-15: zoom the strip to trim exactly). At zoom 1 the whole
 * video; zoomed in, a window around `centre`, kept inside the video.
 */
export function stripWindow(seconds: number, zoom: number, centre: number): { from: number; span: number } {
  const z = Math.min(V.trim.zoomMax, Math.max(1, zoom));
  const span = Math.max(0.01, seconds / z);
  const from = Math.min(Math.max(0, centre - span / 2), Math.max(0, seconds - span));
  return { from, span };
}

/** The step a dragged handle moves in: tenths of a second, or single frames once zoomed in far enough. */
export function trimStep(zoom: number): number {
  return zoom >= V.trim.frameStepsFromZoom ? FRAME_SECONDS : V.trim.stepSeconds;
}

/** A dragged handle clicks onto the nearest target (the playing line, another part's edge) within `within` seconds. */
export function snapTime(t: number, targets: readonly number[], within: number): { t: number; caught: number | null } {
  let best: number | null = null;
  for (const g of targets) if (Math.abs(g - t) <= within && (best === null || Math.abs(g - t) < Math.abs(best - t))) best = g;
  return best === null ? { t, caught: null } : { t: best, caught: best };
}

/* Crop ---------------------------------------------------------------------------------------------------------- */

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Width over height of a shape, or null for Free. */
export function shapeRatio(shape: CropShape): number | null {
  if (shape === 'free') return null;
  const [w, h] = shape.split(':').map(Number) as [number, number];
  return w / h;
}

/** The largest centred crop of a shape on a picture of W×H (Free: the whole picture). */
export function cropFor(shape: CropShape, W: number, H: number): Crop {
  const r = shapeRatio(shape);
  if (!r) return { shape, x: 0, y: 0, w: 1, h: 1 };
  let w = 1;
  let h = (W / r) / H;
  if (h > 1) {
    h = 1;
    w = (H * r) / W;
  }
  return { shape, x: r4((1 - w) / 2), y: r4((1 - h) / 2), w: r4(w), h: r4(h) };
}

/** Keeps a crop inside the picture and at least the smallest share. */
function inside(c: Crop): Crop {
  const w = clamp(c.w, V.crop.minShare, 1);
  const h = clamp(c.h, V.crop.minShare, 1);
  return { ...c, w: r4(w), h: r4(h), x: r4(clamp(c.x, 0, 1 - w)), y: r4(clamp(c.y, 0, 1 - h)) };
}

/** Moves a crop by shares of the picture. */
export function moveCrop(c: Crop, dx: number, dy: number): Crop {
  return inside({ ...c, x: c.x + dx, y: c.y + dy });
}

/** Zooms a crop around its centre: k > 1 zooms in (a smaller part kept). The shape is kept. */
export function zoomCrop(c: Crop, k: number, W: number, H: number): Crop {
  const r = shapeRatio(c.shape);
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  let w = c.w / k;
  let h = c.h / k;
  // Never smaller than the smallest share, never bigger than the picture, in the shape's own ratio.
  const grow = Math.max(V.crop.minShare / w, V.crop.minShare / h, 1);
  w *= grow;
  h *= grow;
  const shrink = Math.min(1 / w, 1 / h, 1);
  w *= shrink;
  h *= shrink;
  if (r) {
    h = (w * W) / (r * H);
    if (h > 1) {
      w /= h;
      h = 1;
    }
  }
  return inside({ ...c, x: cx - w / 2, y: cy - h / 2, w, h });
}

/** How far a crop is zoomed in, compared with the largest crop of its shape (1 to 1 / minShare). */
export function cropZoom(c: Crop, W: number, H: number): number {
  const full = cropFor(c.shape, W, H);
  return r4(full.w / c.w);
}

/** Sets the zoom to `z` (1 is the largest crop of the shape), around the crop's centre. */
export function setCropZoom(c: Crop, z: number, W: number, H: number): Crop {
  return zoomCrop(c, Math.max(1, z) / cropZoom(c, W, H), W, H);
}

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

export type Side = 'top' | 'bottom' | 'left' | 'right';

/**
 * Free hand (owner, 2026-12-15: "the crop function should not be fixed, it should be hand free"): dragging a corner or a
 * side always follows the finger in both directions, to any shape. A picked shape is only where the frame starts; once
 * the person drags, the crop is Free.
 */
export function dragFree(c: Crop, handle: Corner | Side, dx: number, dy: number): Crop {
  const min = V.crop.minShare;
  let { x, y, w, h } = c;
  const moveLeft = handle === 'tl' || handle === 'bl' || handle === 'left';
  const moveRight = handle === 'tr' || handle === 'br' || handle === 'right';
  const moveTop = handle === 'tl' || handle === 'tr' || handle === 'top';
  const moveBottom = handle === 'bl' || handle === 'br' || handle === 'bottom';
  if (moveLeft) {
    const right = x + w;
    x = clamp(x + dx, 0, right - min);
    w = right - x;
  }
  if (moveRight) w = clamp(w + dx, min, 1 - x);
  if (moveTop) {
    const bottom = y + h;
    y = clamp(y + dy, 0, bottom - min);
    h = bottom - y;
  }
  if (moveBottom) h = clamp(h + dy, min, 1 - y);
  return inside({ shape: 'free', x: r4(x), y: r4(y), w: r4(w), h: r4(h) });
}

/**
 * Snapping (owner, 2026-12-15): an edge being dragged clicks onto the thirds or the middle when it comes within a small
 * share of the picture, and a frame being moved centres itself the same way. `snapped` names what it caught (empty when
 * nothing), so the phone can give one light tap as it catches.
 */
export function snapCrop(c: Crop, by: Corner | Side | 'move'): { crop: Crop; snapped: string } {
  const near = V.crop.snapShare;
  const lines = V.crop.snapTo as readonly number[];
  const catchAt = (v: number) => lines.find((l) => Math.abs(l - v) <= near);
  let { x, y, w, h } = c;
  const caught: string[] = [];
  if (by === 'move') {
    if (Math.abs(x + w / 2 - 0.5) <= near) {
      x = r4(0.5 - w / 2);
      caught.push('cx');
    }
    if (Math.abs(y + h / 2 - 0.5) <= near) {
      y = r4(0.5 - h / 2);
      caught.push('cy');
    }
    return { crop: { ...c, x, y }, snapped: caught.join(',') };
  }
  const left = by === 'tl' || by === 'bl' || by === 'left';
  const right = by === 'tr' || by === 'br' || by === 'right';
  const top = by === 'tl' || by === 'tr' || by === 'top';
  const bottom = by === 'bl' || by === 'br' || by === 'bottom';
  const min = V.crop.minShare;
  if (left) {
    const l = catchAt(x);
    if (l !== undefined && x + w - l >= min) {
      w = r4(x + w - l);
      x = l;
      caught.push(`l${l}`);
    }
  }
  if (right) {
    const l = catchAt(x + w);
    if (l !== undefined && l - x >= min) {
      w = r4(l - x);
      caught.push(`r${l}`);
    }
  }
  if (top) {
    const l = catchAt(y);
    if (l !== undefined && y + h - l >= min) {
      h = r4(y + h - l);
      y = l;
      caught.push(`t${l}`);
    }
  }
  if (bottom) {
    const l = catchAt(y + h);
    if (l !== undefined && l - y >= min) {
      h = r4(l - y);
      caught.push(`b${l}`);
    }
  }
  return { crop: { ...c, x, y, w, h }, snapped: caught.join(',') };
}

/** The saved picture's size for a crop, and whether it falls below HD on its short side (never upscaled). */
export function cropPixels(W: number, H: number, c: Crop | null): { width: number; height: number; belowHd: boolean } {
  const s = croppedSize(W, H, c);
  const width = Math.round(s.width);
  const height = Math.round(s.height);
  return { width, height, belowHd: Math.min(width, height) < V.crop.hdShortSidePx };
}

/** Width and height as shares of the picture, keeping the centre where there is room (keyboard and TV, rule 19). */
export function setCropSize(c: Crop, w: number, h: number): Crop {
  const min = V.crop.minShare;
  const nw = clamp(w, min, 1);
  const nh = clamp(h, min, 1);
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  return inside({ shape: 'free', x: r4(clamp(cx - nw / 2, 0, 1 - nw)), y: r4(clamp(cy - nh / 2, 0, 1 - nh)), w: r4(nw), h: r4(nh) });
}

/** Whether an earlier edit still fits a video of this length (the same recording, so its parts lie inside it). */
export function fitsVideo(e: VideoEdit, seconds: number): boolean {
  return Array.isArray(e.parts) && e.parts.length > 0 && e.parts.every((p) => p.start >= 0 && p.end > p.start && p.end <= seconds + 0.05);
}

/** The picture size of a crop, in pixels of the upright original. */
export function croppedSize(W: number, H: number, c: Crop | null): { width: number; height: number } {
  return c ? { width: Math.max(2, W * c.w), height: Math.max(2, H * c.h) } : { width: W, height: H };
}

/* Sound --------------------------------------------------------------------------------------------------------- */

const VOL = V.volume;
/** A volume on the slider's steps and range. */
export function clampVolume(v: number): number {
  return Math.round(clamp(v, VOL.min, VOL.max) / VOL.step) * VOL.step;
}

/** A soft limit above 0.9, so a mix turned up never crackles. Changes the samples in place. */
export function softLimit(ch: Float32Array): Float32Array {
  for (let i = 0; i < ch.length; i++) {
    const v = ch[i]!;
    const a = Math.abs(v);
    if (a > 0.9) ch[i] = Math.sign(v) * (0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1));
  }
  return ch;
}

/**
 * Mixes the video's own sound (already cut and at its speed; null when muted or silent) with an added sound,
 * each at its volume, over `length` samples. The added sound starts with the video and stops at its own end, or,
 * with `loop` (library tracks, made to loop cleanly), plays again until the video ends.
 */
export function mixSound(own: Float32Array[] | null, ownVolume: number, added: Float32Array[] | null, addedVolume: number, length: number, loop = false, o: { sampleRate?: number; fadeIn?: boolean; fadeOut?: boolean; duck?: boolean } = {}): Float32Array[] | null {
  if (!own && !added) return null;
  const sr = o.sampleRate ?? 48000;
  const channels = Math.max(own?.length ?? 1, added?.length ?? 1);
  // Where the added sound plays: to the video's end when it loops, else to its own end.
  const addedEnd = added?.[0]?.length ? (loop ? length : Math.min(length, added[0].length)) : 0;
  const fade = (i: number) => {
    let g = 1;
    if (o.fadeIn) g = Math.min(g, i / (FADE_IN_SECONDS * sr));
    if (o.fadeOut) g = Math.min(g, (addedEnd - i) / (FADE_OUT_SECONDS * sr));
    return Math.max(0, Math.min(1, g));
  };
  const duck = o.duck && added && own ? duckEnvelope(added, addedEnd, sr) : null;
  const out: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) {
    const a = own ? own[Math.min(ch, own.length - 1)]! : null;
    const b = added ? added[Math.min(ch, added.length - 1)]! : null;
    const mix = new Float32Array(length);
    if (a) for (let i = 0; i < Math.min(length, a.length); i++) mix[i] = a[i]! * ownVolume * (duck && i < duck.length ? duck[i]! : 1);
    if (b && b.length) for (let i = 0; i < addedEnd; i++) mix[i] = mix[i]! + b[i % b.length]! * addedVolume * fade(i);
    out.push(softLimit(mix));
  }
  return out;
}

/**
 * Voice-over ducking: a gain for the video's own sound, sample by sample, that dips to `DUCK.level` while the added
 * voice is speaking (its level over short windows above a quiet threshold) and comes back up smoothly after it.
 */
export function duckEnvelope(voice: Float32Array[], length: number, sr: number): Float32Array {
  const env = new Float32Array(length);
  const win = Math.max(1, Math.round(DUCK.windowSeconds * sr));
  const ch = voice[0]!;
  const attack = 1 / Math.max(1, DUCK.attackSeconds * sr);
  const release = 1 / Math.max(1, DUCK.releaseSeconds * sr);
  let g = 1;
  for (let start = 0; start < length; start += win) {
    let sum = 0;
    const end = Math.min(length, start + win);
    for (let i = start; i < end; i++) {
      const v = ch[i % ch.length] ?? 0;
      sum += v * v;
    }
    const speaking = Math.sqrt(sum / Math.max(1, end - start)) > DUCK.threshold;
    const target = speaking ? DUCK.level : 1;
    for (let i = start; i < end; i++) {
      g = g > target ? Math.max(target, g - attack * (1 - DUCK.level)) : Math.min(target, g + release * (1 - DUCK.level));
      env[i] = g;
    }
  }
  return env;
}
