import { describe, expect, it } from 'vitest';
import { loadStickerArt } from '@yuhshi/icons/src/stickers/index';
import { ownColours } from '../src/components/StickerArt';

describe('sticker colours', () => {
  it('gives every sticker its own colour names, so a hidden sticker never empties another', async () => {
    const all = await loadStickerArt();
    for (const [id, svg] of Object.entries(all)) {
      const a = ownColours(svg, 'a');
      const ids = new Set([...a.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!));
      for (const x of ids) expect(x.endsWith('-a'), `${id}: ${x}`).toBe(true);
      for (const m of a.matchAll(/url\(#([^)]+)\)/g)) expect(ids.has(m[1]!), `${id}: ${m[1]}`).toBe(true);
    }
  });
});
