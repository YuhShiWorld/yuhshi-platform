/** Swap Games in the app (registers/swap-games.v1.json): lines on paper, words for every answer, and what a card may say. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ar, en } from '@yuhshi/i18n';
import { SWAP_GAMES, swapGames as G } from '@yuhshi/registers/swap-games';
import { linePath } from '../src/drawing-path';

const read = (f: string) => readFileSync(join(__dirname, '../src', f), 'utf8');

describe('Swap Games', () => {
  it('draws the same line at every size, and a dot where the pen only touched', () => {
    const line = { colour: '#000', at: [0.1, 0.2, 0.5, 0.25, 0.9, 0.7] };
    expect(linePath(line, 100)).toBe('M10 20L50 25L90 70');
    expect(linePath(line, 960)).toBe('M96 192L480 240L864 672');
    expect(linePath({ colour: '#000', at: [0.5, 0.5] }, 100)).toBe('M50 50l0.1 0');
  });

  it('has a name, a line about it and every answer in both languages, each answer different', () => {
    for (const pack of [en, ar] as Record<string, string>[]) {
      for (const g of SWAP_GAMES) expect(pack[`game.name.${g.id}`] && pack[`game.about.${g.id}`]).toBeTruthy();
      for (const list of [G.act, G.draw, G.place]) {
        const words = list.map((v) => pack[`game.word.${v}`]);
        expect(words.every(Boolean)).toBe(true);
        expect(new Set(words).size).toBe(list.length);
      }
    }
  });

  it('shares a card with countries and the game only', () => {
    for (const f of ['moment.ts', 'moment.native.ts', 'components/MomentCard.tsx']) expect(read(f)).not.toMatch(/displayName|username|\bwho\b|turns/);
  });

  it('never keeps score', () => {
    expect(Object.entries(en).filter(([k]) => k.startsWith('game.')).map(([, v]) => v).join(' ')).not.toMatch(/\b(score|points?|streak|win|won|lose|lost|wrong|correct)\b/i);
  });
});
