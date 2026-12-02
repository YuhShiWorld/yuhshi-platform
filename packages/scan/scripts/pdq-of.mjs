// Prints the PDQ hash of each PNG's drawn part (cropped exactly like contentBox() in src/fingerprints.ts) (Meta's order) and quality of each PNG given, one "hash quality file" line each.
// Used by scripts/scan/brand-fingerprints.py; plain JavaScript so it runs with node alone.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
const { PDQ } = require('pdq-wasm');
const png = await import('@jsquash/png/decode.js');
await png.init(readFileSync(join(dirname(require.resolve('@jsquash/png/package.json')), 'codec/pkg/squoosh_png_bg.wasm')));
PDQ.disableLogging();
await PDQ.init();
function contentBox(p, tolerance = 28) {
  const at = (x, y) => (y * p.width + x) * 4;
  const corners = [at(0, 0), at(p.width - 1, 0), at(0, p.height - 1), at(p.width - 1, p.height - 1)].map((i) => [p.data[i], p.data[i + 1], p.data[i + 2]]);
  const bg = [0, 1, 2].map((k) => corners.map((c) => c[k]).sort((a, b) => a - b)[1]);
  let x0 = p.width, y0 = p.height, x1 = -1, y1 = -1;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const i = at(x, y);
    if (Math.abs(p.data[i] - bg[0]) > tolerance || Math.abs(p.data[i + 1] - bg[1]) > tolerance || Math.abs(p.data[i + 2] - bg[2]) > tolerance) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (x1 < 0 || w * h < p.width * p.height * 0.01 || w * h > p.width * p.height * 0.9) return p;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) out.set(p.data.subarray(at(x0, y0 + y), at(x0, y0 + y) + w * 4), y * w * 4);
  return { data: out, width: w, height: h };
}
for (const file of process.argv.slice(2)) {
  const decoded = await png.default(readFileSync(file).buffer);
  const img = contentBox({ data: new Uint8Array(decoded.data.buffer), width: decoded.width, height: decoded.height });
  const rgb = new Uint8Array(img.width * img.height * 3);
  for (let i = 0, j = 0; i < img.data.length; i += 4, j += 3) {
    const a = img.data[i + 3] / 255;
    for (let k = 0; k < 3; k++) rgb[j + k] = Math.round(img.data[i + k] * a + 255 * (1 - a));
  }
  const r = PDQ.hash({ data: rgb, width: img.width, height: img.height, channels: 3 });
  console.log(PDQ.toHex(r.hash).match(/.{4}/g).reverse().join(''), r.quality, file);
}
