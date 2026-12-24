/**
 * Cutting a YuhGlint or YuhYarn from a YuhDrop, on the phone (open build list B8; owner, 2026-12-23: option A, nothing
 * encoded on YuhShi's server). The cut is drawn exactly as the drop plays for everyone: each person's own picture in
 * the drop's tile layout, clear and heard only if they said yes, blurred and silent otherwise. It is recorded upright
 * (9:16) in real time, then goes on through YuhEdit and YuhStudio like any other video, labelled with where it came
 * from. Only people shown clearly in a drop can cut from it; the server checks that again when it is posted.
 *
 * Browsers make the cut with a canvas and MediaRecorder; the phone apps with their device builds (`canCut`).
 */
import { video as VIDEO } from '@yuhshi/registers/video';
import { recordTypes } from './drop-record';
import { tileLayout } from './GroupStage';

export type CutPerson = { file: string; clear: boolean; heard: boolean; offsetMs: number; seconds: number | null };
type Format = { id: string; minSeconds: number; maxSeconds: number; suggestedSeconds: number[] };
const FORMATS = (VIDEO as unknown as { formats: Format[] }).formats;

/** The cut's picture: upright, like every YuhGlint and YuhYarn shot on a phone. */
export const CUT_SIZE = { w: 720, h: 1280 } as const;
const FPS = 30;
const GAP = 8;

/** How long a cut can be, by kind, from the video register; never past the drop's end. */
export function cutLengths(format: 'glints' | 'yarns', from: number, dropSeconds: number): number[] {
  const f = FORMATS.find((x) => x.id === format)!;
  const room = Math.max(0, Math.floor(dropSeconds - from));
  const options = [15, 30, 60, f.maxSeconds].filter((s, i, all) => all.indexOf(s) === i && s >= f.minSeconds && s <= f.maxSeconds);
  const fit = options.filter((s) => s <= room);
  // Whatever is left of the drop, when it is shorter than the shortest choice but long enough for the kind.
  return fit.length ? fit : room >= f.minSeconds ? [room] : [];
}

/** Where each person sits on the cut's picture: the drop's own tile layout, centred. */
export function cutTiles(count: number): Array<{ x: number; y: number; w: number; h: number }> {
  const g = tileLayout(Math.max(1, count), CUT_SIZE.w, CUT_SIZE.h, GAP);
  const rows = Math.ceil(count / g.cols);
  const usedH = rows * g.h + GAP * (rows - 1);
  const top = Math.max(0, (CUT_SIZE.h - usedH) / 2);
  return Array.from({ length: count }, (_, i) => {
    const r = Math.floor(i / g.cols);
    const inRow = Math.min(g.cols, count - r * g.cols);
    const left = (CUT_SIZE.w - (inRow * g.w + GAP * (inRow - 1))) / 2;
    return { x: left + (i % g.cols) * (g.w + GAP), y: top + r * (g.h + GAP), w: g.w, h: g.h };
  });
}

/** Whether this phone can make a cut now. */
export function canCut(): boolean {
  return typeof document !== 'undefined' && typeof MediaRecorder !== 'undefined' && typeof AudioContext !== 'undefined' && recordTypes() !== null;
}

/** Draws a picture to cover its box, like the drop's tiles. */
function cover(g: CanvasRenderingContext2D, v: HTMLVideoElement, b: { x: number; y: number; w: number; h: number }) {
  const vw = v.videoWidth || b.w;
  const vh = v.videoHeight || b.h;
  const k = Math.max(b.w / vw, b.h / vh);
  const sw = b.w / k;
  const sh = b.h / k;
  g.save();
  g.beginPath();
  g.roundRect?.(b.x, b.y, b.w, b.h, 16);
  g.clip();
  g.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, b.x, b.y, b.w, b.h);
  g.restore();
}

/**
 * Makes the cut: `seconds` of the drop from `from`, in real time. `onProgress` gets 0 to 1; `signal` stops it.
 * Answers the video, or null when it was stopped or could not be made.
 */
export async function makeCut(o: { base: string; people: CutPerson[]; from: number; seconds: number; onProgress?: (share: number) => void; signal?: AbortSignal }): Promise<{ blob: Blob; type: string; seconds: number } | null> {
  const types = recordTypes();
  if (!types || !canCut()) return null;
  const canvas = document.createElement('canvas');
  canvas.width = CUT_SIZE.w;
  canvas.height = CUT_SIZE.h;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const boxes = cutTiles(o.people.length);
  const audio = new AudioContext();
  const mix = audio.createMediaStreamDestination();
  const els = o.people.map((p) => {
    const v = document.createElement('video');
    v.crossOrigin = 'use-credentials';
    v.playsInline = true;
    v.preload = 'auto';
    v.src = `${o.base}${p.file}`;
    // Only people who said yes are heard; their sound goes into the cut and not out of the speaker.
    if (p.heard) audio.createMediaElementSource(v).connect(mix);
    else v.setAttribute('muted', '');
    return v;
  });
  await Promise.all(els.map((v) => new Promise<void>((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', () => r(), { once: true })))));
  const stream = new MediaStream([...(canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(FPS).getVideoTracks(), ...mix.stream.getAudioTracks()]);
  const parts: Blob[] = [];
  const rec = new MediaRecorder(stream, { mimeType: types.clear });
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const night = '#14162a';
  const begun = performance.now();
  let stopped = false;
  const tick = () => {
    const t = o.from + (performance.now() - begun) / 1000;
    g.fillStyle = night;
    g.fillRect(0, 0, CUT_SIZE.w, CUT_SIZE.h);
    o.people.forEach((p, i) => {
      const v = els[i]!;
      const at = t - p.offsetMs / 1000;
      const inside = at >= 0 && (p.seconds === null || at <= p.seconds);
      if (!inside) {
        if (!v.paused) v.pause();
        return;
      }
      if (Math.abs(v.currentTime - at) > 0.4) v.currentTime = at;
      if (v.paused) void v.play().catch(() => undefined);
      if (v.readyState >= 2) cover(g, v, boxes[i]!);
    });
    o.onProgress?.(Math.min(1, (t - o.from) / o.seconds));
  };
  tick();
  rec.start(1000);
  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      if (o.signal?.aborted) stopped = true;
      if (stopped || performance.now() - begun >= o.seconds * 1000) {
        clearInterval(timer);
        resolve();
        return;
      }
      tick();
    }, 1000 / FPS);
  });
  await new Promise<void>((r) => ((rec.onstop = () => r()), rec.stop()));
  els.forEach((v) => {
    v.pause();
    v.removeAttribute('src');
    v.load();
  });
  stream.getTracks().forEach((tr) => tr.stop());
  void audio.close();
  if (stopped) return null;
  return { blob: new Blob(parts, { type: types.clear.split(';')[0] }), type: types.clear.split(';')[0]!, seconds: o.seconds };
}
