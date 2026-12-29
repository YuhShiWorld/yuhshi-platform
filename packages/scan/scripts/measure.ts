/**
 * Tries the scene check on labelled pictures (registers/image-scan.v1.json scenes.measured and unproven).
 *
 *     node --import tsx packages/scan/scripts/measure.ts <folder>
 *
 * The folder holds one folder for each label (weapons, drugs, violence, gore, hate-symbol, child) and one called
 * ordinary, with JPEG, PNG or WebP pictures. Nothing is kept or sent; only the numbers are printed.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { imageScan } from '@yuhshi/registers/scan';
import { closeScenes, decode, labelsForScenes, meaningOf, scoresFor, type SceneLabel } from '../src';

const root = process.argv[2];
if (!root) throw new Error('Say which folder: measure.ts <folder>');
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
const labels = Object.keys(imageScan.scenes.at) as SceneLabel[];
for (const folder of readdirSync(root).filter((f) => statSync(join(root, f)).isDirectory()).sort()) {
  const found = Object.fromEntries(labels.map((l) => [l, 0])) as Record<SceneLabel, number>;
  let n = 0;
  let any = 0;
  for (const name of readdirSync(join(root, folder))) {
    const type = TYPES[name.split('.').pop()!.toLowerCase() as keyof typeof TYPES];
    if (!type) continue;
    try {
      const l = labelsForScenes(scoresFor(await meaningOf(await decode(new Uint8Array(readFileSync(join(root, folder, name))), type))), { use: 'profile' });
      n += 1;
      if (l.length) any += 1;
      for (const x of l) found[x as SceneLabel] += 1;
    } catch {
      console.error(`Not read: ${folder}/${name}`);
    }
  }
  console.log(`${folder} (${n}): ${labels.map((l) => `${l} ${((found[l] / Math.max(1, n)) * 100).toFixed(1)}%`).join(', ')}; a person asked for ${((any / Math.max(1, n)) * 100).toFixed(1)}%`);
}
await closeScenes();
