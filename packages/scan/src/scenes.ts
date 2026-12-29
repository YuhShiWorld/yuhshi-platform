import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { ImageLabel } from '@yuhshi/providers';
import { imageScan } from '@yuhshi/registers/scan';
import type { Pixels } from './codecs';
import { rgb } from './codecs';

/**
 * What a picture shows (Image Upload Criteria Framework, check 6): weapons, drugs, violence, gore, hate symbols, and a
 * child as the subject of a profile photo. Microsoft's open TinyCLIP (MIT) compares the picture with short sentences;
 * a label is found when its own sentences fit better than every ordinary one (packages/scan/scripts/scenes.py).
 * It only ever asks a person to look: the register says how sure it must be, and nothing here refuses a picture.
 */
const s = imageScan.scenes;
export type SceneLabel = keyof typeof s.at;
export type SceneScores = Record<SceneLabel, number>;
type Sentences = { sentences: string[]; meaning: string };
type File = { size: number; sha256: string; compare: Record<string, Sentences>; labels: Record<SceneLabel, Sentences & { against: string }> };

const folder = new URL('../models/', import.meta.url);
const floats = (b64: string) => new Float32Array(Uint8Array.from(Buffer.from(b64, 'base64')).buffer);
let words: { label: SceneLabel; own: Float32Array; against: Float32Array }[] | null = null;
function sentences() {
  if (!words) {
    const f = JSON.parse(readFileSync(new URL(s.words, folder), 'utf8')) as File;
    const compare = Object.fromEntries(Object.entries(f.compare).map(([k, v]) => [k, floats(v.meaning)]));
    words = (Object.entries(f.labels) as [SceneLabel, File['labels'][SceneLabel]][]).map(([label, l]) => ({ label, own: floats(l.meaning), against: compare[l.against]! }));
  }
  return words;
}

const SIDE = 224;
const MEAN = [0.48145466, 0.4578275, 0.40821073] as const;
const SPREAD = [0.26862954, 0.26130258, 0.27577711] as const;
/** How much each source line gives to each of the 224: every line counts, so nothing small is skipped over. */
function lines(from: number): { start: number; weights: number[] }[] {
  const step = from / SIDE;
  const reach = Math.max(1, step);
  return Array.from({ length: SIDE }, (_, i) => {
    const mid = (i + 0.5) * step - 0.5;
    const start = Math.max(0, Math.ceil(mid - reach));
    const end = Math.min(from - 1, Math.floor(mid + reach));
    const weights: number[] = [];
    for (let x = start; x <= end; x++) weights.push(1 - Math.abs(x - mid) / reach);
    const sum = weights.reduce((a, b) => a + b, 0);
    return sum > 0 ? { start, weights: weights.map((w) => w / sum) } : { start: Math.min(from - 1, Math.max(0, Math.round(mid))), weights: [1] };
  });
}
/** The whole picture as the model looks at it: 224 by 224, so nothing at the edges is cut off. */
export function asSeen(p: Pixels): Float32Array {
  const src = rgb(p);
  const across = lines(p.width);
  const down = lines(p.height);
  const rows = new Float32Array(p.height * SIDE * 3);
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < SIDE; x++) {
      const { start, weights } = across[x]!;
      for (let c = 0; c < 3; c++) {
        let v = 0;
        for (let k = 0; k < weights.length; k++) v += src[(y * p.width + start + k) * 3 + c]! * weights[k]!;
        rows[(y * SIDE + x) * 3 + c] = v;
      }
    }
  const out = new Float32Array(3 * SIDE * SIDE);
  for (let y = 0; y < SIDE; y++) {
    const { start, weights } = down[y]!;
    for (let x = 0; x < SIDE; x++)
      for (let c = 0; c < 3; c++) {
        let v = 0;
        for (let k = 0; k < weights.length; k++) v += rows[((start + k) * SIDE + x) * 3 + c]! * weights[k]!;
        out[c * SIDE * SIDE + y * SIDE + x] = (v / 255 - MEAN[c]!) / SPREAD[c]!;
      }
  }
  return out;
}

type Waiting = { yes: (v: Float32Array) => void; no: (e: Error) => void };
let thread: { worker: Worker; waiting: Map<number, Waiting> } | null = null;
let next = 0;
function reader() {
  if (thread) return thread;
  const worker = new Worker(new URL('./scenes-worker.mjs', import.meta.url), { workerData: { model: fileURLToPath(new URL(s.file, folder)) }, execArgv: [] });
  const mine = { worker, waiting: new Map<number, Waiting>() };
  // A thread that stopped lets every picture that waited try again later, and the next one starts a new thread.
  const stopped = (e: Error) => {
    if (thread === mine) thread = null;
    for (const w of mine.waiting.values()) w.no(e);
    mine.waiting.clear();
  };
  worker.on('message', (m: { id: number; meaning?: Float32Array; error?: string }) => {
    const w = mine.waiting.get(m.id);
    mine.waiting.delete(m.id);
    if (!mine.waiting.size) worker.unref();
    if (m.meaning) w?.yes(m.meaning);
    else w?.no(new Error(m.error ?? 'The scene model gave no answer'));
  });
  worker.on('error', stopped);
  worker.on('exit', (code) => stopped(new Error(`The scene model stopped (${code})`)));
  worker.unref();
  thread = mine;
  return mine;
}

/** What the picture means to the model: 512 numbers of length 1. Used for the check alone and never kept. */
export function meaningOf(p: Pixels): Promise<Float32Array> {
  const picture = asSeen(p);
  const { worker, waiting } = reader();
  const id = next++;
  return new Promise((yes, no) => {
    waiting.set(id, { yes, no });
    worker.ref();
    worker.postMessage({ id, picture }, [picture.buffer as ArrayBuffer]);
  });
}

/** How well each label's own sentences fit, from 0 to 1, against the ordinary ones. */
export function scoresFor(meaning: Float32Array): SceneScores {
  const fit = (set: Float32Array) => {
    const out: number[] = [];
    for (let at = 0; at < set.length; at += meaning.length) {
      let v = 0;
      for (let i = 0; i < meaning.length; i++) v += meaning[i]! * set[at + i]!;
      out.push(v * s.sharpness);
    }
    return out;
  };
  return Object.fromEntries(
    sentences().map(({ label, own, against }) => {
      const a = fit(own);
      const b = fit(against);
      const top = Math.max(...a, ...b);
      const sum = (v: number[]) => v.reduce((n, x) => n + Math.exp(x - top), 0);
      const mine = sum(a);
      return [label, mine / (mine + sum(b))];
    }),
  ) as SceneScores;
}

/** The labels a person must look at. One frame of a video must be clearer than a picture: there are many of them. */
export function labelsForScenes(scores: SceneScores, about: { use?: string; frame?: boolean } = {}): ImageLabel[] {
  return (Object.keys(s.at) as SceneLabel[]).filter((l) => {
    const only = (s.only as Partial<Record<SceneLabel, readonly string[]>>)[l];
    if (only && !only.includes(about.use ?? '')) return false;
    return scores[l] >= (about.frame ? Math.max(s.frameAt, s.at[l]) : s.at[l]);
  });
}

export async function sceneLabels(p: Pixels, about?: { use?: string; frame?: boolean }): Promise<ImageLabel[]> {
  return labelsForScenes(scoresFor(await meaningOf(p)), about);
}

/** Ends the thread (tests, and the server when it closes). */
export async function closeScenes(): Promise<void> {
  await thread?.worker.terminate();
}
