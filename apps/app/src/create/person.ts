/**
 * Which spots of a picture are a person (registers/lenses.v1.json `backs.model`): MediaPipe Selfie Segmentation (Apache-2.0),
 * run on this device by the ONNX runtime (MIT), both from YuhShi's own address. It answers only "a person or not", never
 * who or anything about them, and nothing is sent or kept. It works away from the page where the browser allows it.
 */
import { lenses } from '@yuhshi/registers/lenses';

export const SIDE = lenses.backs.model.side;
export type Finder = { /** The picture at SIDE × SIDE (RGBA) in, how sure each spot is a person (0 to 1) out; null when it failed. */ find(rgba: Uint8ClampedArray): Promise<Float32Array | null> };

let loading: Promise<Finder | null> | null = null;

/** Loads the finder once for the visit; null where this device can't run it (asked again next time). */
export function loadFinder(): Promise<Finder | null> {
  loading ??= (typeof document === 'undefined' || typeof WebAssembly === 'undefined' ? Promise.resolve(null) : away().then((f) => f ?? here())).then((f) => {
    if (!f) loading = null;
    return f;
  });
  return loading;
}

/** In a worker. */
function away(): Promise<Finder | null> {
  return new Promise((done) => {
    let worker: Worker;
    try {
      worker = new Worker(`${location.origin}/person-finder.js`, { type: 'module' });
    } catch {
      return done(null);
    }
    const waiting = new Map<number, (mask: Float32Array | null) => void>();
    let next = 0;
    const end = () => {
      worker.terminate();
      for (const f of waiting.values()) f(null);
      waiting.clear();
      done(null);
    };
    worker.onerror = () => {
      loading = null;
      end();
    };
    worker.onmessage = ({ data }: MessageEvent<{ ready?: boolean; id?: number; mask?: Float32Array | null }>) => {
      if (data.ready === false) return end();
      if (data.ready) {
        return done({
          find: (rgba) =>
            new Promise((ok) => {
              const id = next++;
              waiting.set(id, ok);
              const copy = rgba.slice().buffer;
              worker.postMessage({ id, side: SIDE, rgba: copy }, [copy]);
            }),
        });
      }
      waiting.get(data.id!)?.(data.mask ?? null);
      waiting.delete(data.id!);
    };
  });
}

type Session = { run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>> };
type Ort = { env: { wasm: { wasmPaths: string; numThreads: number } }; InferenceSession: { create(url: string): Promise<Session> }; Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => unknown };
/** Loads a module from YuhShi's own address at run time, so the app's bundle never carries the runtime. */
const importFrom = new Function('u', 'return import(u)') as (u: string) => Promise<Ort>;

/** On the page itself, for a browser without module workers. */
async function here(): Promise<Finder | null> {
  try {
    const ort = await importFrom(`${location.origin}/ort/ort.wasm.min.mjs`);
    ort.env.wasm.wasmPaths = `${location.origin}/ort/`;
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(`${location.origin}/models/person.onnx`);
    return {
      async find(rgba) {
        try {
          const out = await session.run({ input: new ort.Tensor('float32', toInput(rgba), [1, SIDE, SIDE, 3]) });
          return out.mask!.data;
        } catch {
          return null;
        }
      },
    };
  } catch {
    return null;
  }
}

/** Red, green and blue from 0 to 1, as the model reads them. */
export function toInput(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array((rgba.length / 4) * 3);
  for (let i = 0, k = 0; i < rgba.length; i += 4) {
    out[k++] = rgba[i]! / 255;
    out[k++] = rgba[i + 1]! / 255;
    out[k++] = rgba[i + 2]! / 255;
  }
  return out;
}
