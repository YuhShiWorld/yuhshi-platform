import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { ImageLabel } from '@yuhshi/providers';
import { imageScan } from '@yuhshi/registers/scan';
import type { Pixels } from './codecs';
import { rgb, shrink } from './codecs';

/**
 * Content check (Image Upload Criteria Framework, check 6): sexual content and nudity, read by an open model
 * (NSFWJS MobileNetV2, MIT) that ships inside its package, run with TensorFlow.js's WebAssembly backend on
 * YuhShi's server. Thresholds come from the image scan register.
 */
export type ContentScores = Record<'Drawing' | 'Hentai' | 'Neutral' | 'Porn' | 'Sexy', number>;
const s = imageScan.content;

/** Labels from model scores. Pure, so the thresholds are tested on their own. */
export function labelsForScores(c: ContentScores): ImageLabel[] {
  const sexual = Math.max(c.Porn, c.Hentai);
  if (sexual >= s.sexualAt) return ['sexual'];
  if (sexual >= s.reviewAt || c.Sexy >= s.suggestiveReviewAt) return ['uncertain'];
  return [];
}

type Model = { classify(x: unknown, top?: number): Promise<{ className: keyof ContentScores; probability: number }[]> };
type Tf = { setBackend(b: string): Promise<boolean>; ready(): Promise<void>; tensor3d(d: Int32Array, shape: [number, number, number], t: 'int32'): { dispose(): void } };
let loaded: Promise<{ tf: Tf; model: Model }> | null = null;
const require = createRequire(import.meta.url);

function load() {
  loaded ??= (async () => {
    const tf = (await import('@tensorflow/tfjs')) as unknown as Tf;
    const wasm = (await import('@tensorflow/tfjs-backend-wasm')) as unknown as { setWasmPaths(p: string): void };
    wasm.setWasmPaths(`${dirname(require.resolve('@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm'))}/`);
    await tf.setBackend('wasm');
    await tf.ready();
    const nsfw = (await import('nsfwjs')) as unknown as { load(name: string): Promise<Model> };
    // The model files are inside the package; nothing is downloaded.
    const model = await nsfw.load('MobileNetV2');
    return { tf, model };
  })();
  return loaded;
}

export async function contentScores(p: Pixels): Promise<ContentScores> {
  const { tf, model } = await load();
  // The model looks at 224 x 224; a square fit of the whole picture (stretched, as it was trained).
  const small = await shrink(p, Math.min(p.width, 448));
  const side = 224;
  const src = rgb(small);
  const data = new Int32Array(side * side * 3);
  for (let y = 0; y < side; y++) {
    const sy = Math.min(small.height - 1, Math.floor((y * small.height) / side));
    for (let x = 0; x < side; x++) {
      const sx = Math.min(small.width - 1, Math.floor((x * small.width) / side));
      const i = (sy * small.width + sx) * 3;
      const o = (y * side + x) * 3;
      data[o] = src[i]!;
      data[o + 1] = src[i + 1]!;
      data[o + 2] = src[i + 2]!;
    }
  }
  const t = tf.tensor3d(data, [side, side, 3], 'int32');
  try {
    const r = await model.classify(t, 5);
    const out = { Drawing: 0, Hentai: 0, Neutral: 0, Porn: 0, Sexy: 0 } as ContentScores;
    for (const x of r) out[x.className] = x.probability;
    return out;
  } finally {
    t.dispose();
  }
}

export async function contentLabels(p: Pixels, skin?: (share: number) => void): Promise<ImageLabel[]> {
  const scores = await contentScores(p);
  skin?.(scores.Sexy);
  return labelsForScores(scores);
}
