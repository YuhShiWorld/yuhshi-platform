// The scene model in a thread of its own, so reading a picture never holds up the server (src/scenes.ts).
// Plain JavaScript: a thread starts without the server's own way of reading TypeScript.
import { readFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import * as ort from 'onnxruntime-web/wasm';

ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';
const session = ort.InferenceSession.create(new Uint8Array(await readFile(workerData.model)), { executionProviders: ['wasm'] });

parentPort.on('message', async ({ id, picture }) => {
  try {
    const out = await (await session).run({ picture: new ort.Tensor('float32', picture, [1, 3, 224, 224]) });
    parentPort.postMessage({ id, meaning: new Float32Array(out.meaning.data) });
  } catch (e) {
    parentPort.postMessage({ id, error: String(e?.message ?? e) });
  }
});
