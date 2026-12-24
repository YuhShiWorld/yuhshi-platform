// Swap Games (registers/swap-games.v1.json; Master Blueprint L23): nothing scored, choices that give nothing away.
import { describe, expect, it } from 'vitest';
import { SWAP_GAMES, answersOf, choicesFor, isThreeLines, linesText, playableIn, swapGame, swapGames } from '../src/swap-games';

describe('Swap Games', () => {
  it('are the six of L23, in Quick, Mini and Classic, and promise no score, count, timer or payment', () => {
    expect(SWAP_GAMES.map((g) => g.id)).toEqual(['guess-word', 'draw-word', 'street-sound', 'teach-move', 'two-truths', 'taste-tell']);
    expect(['quick', 'mini', 'classic', 'deep'].map(playableIn)).toEqual([true, true, true, false]);
    for (const n of ['scores', 'streaks', 'counts', 'rankings', 'timers', 'gifts', 'points']) expect(swapGames.never).toContain(n);
  });

  it('gives the answer among three others, each once, in every place', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const at = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const c = choicesFor(swapGame('guess-word')!, 'rain', random)!;
      expect(new Set(c).size).toBe(4);
      expect(c).toContain('rain');
      expect(c.every((v) => answersOf(swapGame('guess-word')!)!.includes(v))).toBe(true);
      at.add(c.indexOf('rain'));
    }
    expect(at.size).toBe(4);
    expect(choicesFor(swapGame('two-truths')!, '2', random)).toEqual(['1', '2', '3']);
    expect(choicesFor(swapGame('taste-tell')!, 'Jollof rice', random)).toBeNull();
  });

  it('writes the three lines with their numbers, and knows when one is missing', () => {
    const words = linesText(['I have  four\nsisters', 'We share the first yam', 'I swim every day']);
    expect(words).toBe('1. I have four sisters\n2. We share the first yam\n3. I swim every day');
    expect(isThreeLines(words)).toBe(true);
    expect(isThreeLines('1. One\n2. Two')).toBe(false);
    expect(isThreeLines('1. One\n2. \n3. Three')).toBe(false);
  });
});
