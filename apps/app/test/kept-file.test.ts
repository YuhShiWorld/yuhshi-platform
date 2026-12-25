/** Files kept in the browser's database go in as bytes: Safari's private windows take nothing else (kept-file.ts). */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { fromKept, keptSize } from '../src/kept-file';

it('comes out the file it was, and one kept before as a file stays readable', () => {
  const b = fromKept({ type: 'audio/wav', data: new Uint8Array([1, 2, 3]).buffer });
  expect([b.type, b.size]).toEqual(['audio/wav', 3]);
  const old = new Blob(['abcd'], { type: 'video/mp4' });
  expect(fromKept(old)).toBe(old);
  expect(keptSize(old)).toBe(4);
});
it('is how every part that keeps a file does it', () => {
  const root = join(__dirname, '../src');
  const keepers = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).filter((f) => {
    const s = readFileSync(join(root, f), 'utf8');
    return /indexedDB\.open/.test(s) && /\bBlob\b/.test(s);
  });
  expect(keepers.length).toBeGreaterThan(2);
  for (const f of keepers) expect(readFileSync(join(root, f), 'utf8'), f).toMatch(/kept-file'/);
});
