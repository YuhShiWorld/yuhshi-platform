// Copies the ONNX runtime's WebAssembly into public/ort, so the on-phone nudity check (YuhHop) loads it from YuhShi's
// own address and never from an outside one. Run after every install; the files always match the installed version.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// The package's own folder, linked into this app's node_modules by pnpm (its exports don't list package.json).
const dist = join(here, '..', 'node_modules', 'onnxruntime-web', 'dist');
if (existsSync(dist)) {
  const out = join(here, '..', 'public', 'ort');
  mkdirSync(out, { recursive: true });
  for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) copyFileSync(join(dist, f), join(out, f));
}
