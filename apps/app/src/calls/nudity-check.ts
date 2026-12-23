/**
 * YuhHop's on-phone nudity check (registers/now.v1.json safety.onPhoneNudityCheck; one of the four launch conditions,
 * owner 2026-12-09). Every couple of seconds this phone looks at the other person's picture as it arrives, with Yahoo's
 * open_nsfw model (BSD) run here by the ONNX runtime (MIT), both loaded from YuhShi's own address. Two high scores in a
 * row blur both pictures, end the call and offer Report. Nothing is sent or kept: no picture, score or result.
 *
 * Browsers run it now; the phone apps follow with their device builds. A phone that can't run it can't start a YuhHop.
 */
import { useEffect, useRef, useState } from 'react';
import { now as NOW } from '@yuhshi/registers/now';

type Rules = { everyMs: number; threshold: number; hitsInRow: number; input: { resize: number; crop: number; mean: [number, number, number] } };
export const NUDITY = (NOW as unknown as { safety: { onPhoneNudityCheck: Rules } }).safety.onPhoneNudityCheck;

/**
 * The model's input from a picture already drawn at `resize` × `resize` (RGBA, as a canvas gives it): the middle
 * `crop` × `crop`, blue-green-red, each channel less its mean; shape [1, crop, crop, 3].
 */
export function toInput(rgba: Uint8ClampedArray | Uint8Array, rules = NUDITY.input): Float32Array {
  const { resize, crop, mean } = rules;
  const off = Math.floor((resize - crop) / 2);
  const out = new Float32Array(crop * crop * 3);
  let k = 0;
  for (let y = 0; y < crop; y++) {
    for (let x = 0; x < crop; x++) {
      const i = ((y + off) * resize + (x + off)) * 4;
      out[k++] = rgba[i + 2]! - mean[0];
      out[k++] = rgba[i + 1]! - mean[1];
      out[k++] = rgba[i]! - mean[2];
    }
  }
  return out;
}

/** Whether to act: `hitsInRow` scores at or over the threshold, one after another. */
export function flagged(scores: readonly number[], rules: Pick<Rules, 'threshold' | 'hitsInRow'> = NUDITY): boolean {
  if (scores.length < rules.hitsInRow) return false;
  return scores.slice(-rules.hitsInRow).every((s) => s >= rules.threshold);
}

type Session = { run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>>; inputNames: string[]; outputNames: string[] };
type Ort = { env: { wasm: { wasmPaths: string; numThreads: number } }; InferenceSession: { create(url: string): Promise<Session> }; Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => unknown };

/** Loads a module from YuhShi's own address at run time, so the app's bundle never carries the runtime. */
const importFrom = new Function('u', 'return import(u)') as (u: string) => Promise<Ort>;

export type Checker = { score(picture: HTMLVideoElement): Promise<number | null> };
let loading: Promise<Checker | null> | null = null;

/** Loads the runtime and the model once (both cached by the browser); null where it can't run. */
export function loadChecker(base = ''): Promise<Checker | null> {
  if (loading) return loading;
  loading = (async () => {
    if (typeof document === 'undefined' || typeof WebAssembly === 'undefined') return null;
    try {
      const origin = base || (typeof location !== 'undefined' ? location.origin : '');
      const ort = await importFrom(`${origin}/ort/ort.wasm.min.mjs`);
      ort.env.wasm.wasmPaths = `${origin}/ort/`;
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create(`${origin}/models/open-nsfw.onnx`);
      const { resize, crop } = NUDITY.input;
      const canvas = document.createElement('canvas');
      canvas.width = resize;
      canvas.height = resize;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      if (!g) return null;
      return {
        async score(picture) {
          if (picture.readyState < 2 || !picture.videoWidth) return null;
          g.drawImage(picture, 0, 0, resize, resize);
          const input = toInput(g.getImageData(0, 0, resize, resize).data);
          const out = await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, crop, crop, 3]) });
          return out[session.outputNames[0]!]!.data[1] ?? null;
        },
      };
    } catch {
      return null;
    }
  })();
  return loading;
}

export type GuardState = 'loading' | 'on' | 'unavailable';

/**
 * Watches the other person's picture while `active`. `onFlag` is called once when two checks in a row are high.
 * `picture` finds the element showing the other person's picture on this phone.
 */
export function useNudityGuard(o: { active: boolean; picture: () => HTMLVideoElement | null; onFlag: () => void; load?: () => Promise<Checker | null> }): GuardState {
  const [state, setState] = useState<GuardState>('loading');
  const flag = useRef(o.onFlag);
  flag.current = o.onFlag;
  const find = useRef(o.picture);
  find.current = o.picture;
  useEffect(() => {
    let live = true;
    void (o.load ?? loadChecker)().then((c) => live && setState(c ? 'on' : 'unavailable'));
    return () => {
      live = false;
    };
  }, [o.load]);
  useEffect(() => {
    if (!o.active || state !== 'on') return;
    let live = true;
    let done = false;
    const scores: number[] = [];
    const t = setInterval(() => {
      void (o.load ?? loadChecker)().then(async (c) => {
        const el = find.current();
        if (!c || !el || done) return;
        const s = await c.score(el);
        if (!live || s === null) return;
        scores.push(s);
        if (scores.length > 8) scores.shift();
        if (flagged(scores)) {
          done = true;
          flag.current();
        }
      });
    }, NUDITY.everyMs);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [o.active, state, o.load]);
  return state;
}
