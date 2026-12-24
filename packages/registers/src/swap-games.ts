// Swap Games (registers/swap-games.v1.json; Master Blueprint L23): games played through a YuhShi's own turns.
import register from '../../../registers/swap-games.v1.json';

export const swapGames = register;
export type SwapGameId = 'guess-word' | 'draw-word' | 'street-sound' | 'teach-move' | 'two-truths' | 'taste-tell';
export type SwapGame = { id: SwapGameId; icon: string; clue: 'video' | 'drawing' | 'sound' | 'lines' | 'words'; answer: 'act' | 'draw' | 'place' | 'line' | 'own' | null };
export const SWAP_GAMES = register.games as SwapGame[];
export const swapGame = (id: unknown): SwapGame | null => SWAP_GAMES.find((g) => g.id === id) ?? null;
/** The list a game's answers come from; null where the person writes it, or there is nothing to guess. */
export const answersOf = (g: SwapGame): readonly string[] | null => (g.answer === 'act' || g.answer === 'draw' || g.answer === 'place' ? register[g.answer] : g.answer === 'line' ? ['1', '2', '3'] : null);
export const playableIn = (length: string): boolean => register.lengths.includes(length);

/** What the other person picks from: the answer among others of the same list, in an order that says nothing. `random` gives 0 to 1. */
export function choicesFor(g: SwapGame, answer: string, random: () => number): string[] | null {
  const all = answersOf(g);
  if (!all) return null;
  if (g.answer === 'line') return [...all];
  const mix = (list: string[]) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j]!, list[i]!];
    }
    return list;
  };
  return mix([answer, ...mix(all.filter((a) => a !== answer)).slice(0, register.choices - 1)]);
}

/** Two truths and a tradition: three numbered lines, so every reader sees which is which. */
export const linesText = (lines: readonly string[]): string => lines.map((l, i) => `${i + 1}. ${l.replace(/\s+/g, ' ').trim()}`).join('\n');
export const isThreeLines = (words: string): boolean => {
  const l = words.split('\n');
  return l.length === register.lines.count && l.every((x, i) => new RegExp(`^${i + 1}\\. \\S`).test(x));
};
