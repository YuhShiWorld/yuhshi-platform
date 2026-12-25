/**
 * Finds which spots of a picture are a person (registers/lenses.v1.json `backs`), away from the page's own work so
 * nothing on the screen waits for it. The model and its runtime come from YuhShi's own address; nothing is sent or kept.
 */
import * as ort from './ort/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = new URL('./ort/', import.meta.url).href;
ort.env.wasm.numThreads = 1;
const ready = ort.InferenceSession.create(new URL('./models/person.onnx', import.meta.url).href);
ready.then(() => postMessage({ ready: true }), () => postMessage({ ready: false }));

onmessage = async ({ data }) => {
  try {
    const session = await ready;
    const { id, side } = data;
    const rgba = new Uint8ClampedArray(data.rgba);
    const input = new Float32Array(side * side * 3);
    for (let i = 0, k = 0; i < rgba.length; i += 4) {
      input[k++] = rgba[i] / 255;
      input[k++] = rgba[i + 1] / 255;
      input[k++] = rgba[i + 2] / 255;
    }
    const out = await session.run({ input: new ort.Tensor('float32', input, [1, side, side, 3]) });
    const mask = new Float32Array(out.mask.data);
    postMessage({ id, mask }, [mask.buffer]);
  } catch {
    postMessage({ id: data.id, mask: null });
  }
};
