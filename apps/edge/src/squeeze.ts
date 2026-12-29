/** Makes the app's text files smaller once, when the image is built: `node --import tsx src/squeeze.ts ../app/dist`. */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { writeAppFiles } from './app-files';

const root = process.argv[2]!;
let n = 0;
for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
  const p = join(root, f);
  if (!/\.(html|js|mjs|css|json|svg|webmanifest|txt|ttf|otf|wasm)$/.test(f) || !statSync(p).isFile() || statSync(p).size < 1024) continue;
  const b = readFileSync(p);
  writeFileSync(`${p}.br`, brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 10, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }));
  writeFileSync(`${p}.gz`, gzipSync(b, { level: 9 }));
  n++;
}
writeAppFiles(root);
console.log(`${n} files made smaller`);
