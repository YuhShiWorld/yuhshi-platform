// Group YuhShi (registers/group-yuhshi.v1.json; Master Blueprint L23): who is put together, and when.
import { describe, expect, it } from 'vitest';
import { groupYuhshi as G, nextGroup, type Waiting } from '../src/group-yuhshi';
import { swapGame } from '../src/swap-games';

const w = (id: string, country: string, since = 0): Waiting => ({ id, country, since });
const LATER = G.waiting.fillMinutes * 60_000;
const yes = () => true;

describe('Group YuhShi', () => {
  it('starts at once with six, and with three to five only after the first has waited', () => {
    const six = ['NG', 'BR', 'JP', 'FR', 'IN', 'KE'].map((c, i) => w(`u${i}`, c, i));
    expect(nextGroup(six, 10, yes)?.map((p) => p.country)).toEqual(['NG', 'BR', 'JP', 'FR', 'IN', 'KE']);
    expect(nextGroup(six.slice(0, 3), 10, yes)).toBeNull();
    expect(nextGroup(six.slice(0, 3), LATER, yes)).toHaveLength(3);
    expect(nextGroup(six.slice(0, 2), LATER * 9, yes)).toBeNull();
  });
  it('never puts two people from one country together, or two who may not meet', () => {
    const list = [w('a', 'NG', 1), w('b', 'NG', 2), w('c', 'BR', 3), w('d', 'JP', 4), w('e', 'FR', 5)];
    expect(nextGroup(list, LATER * 2, yes)?.map((p) => p.id)).toEqual(['a', 'c', 'd', 'e']);
    expect(nextGroup(list, LATER * 2, (x, y) => !(x + y).match(/ad|da/))?.map((p) => p.id)).toEqual(['a', 'c', 'e']);
    // Someone nobody can join doesn't hold the others up.
    expect(nextGroup(list, LATER * 2, (x, y) => x !== 'a' && y !== 'a')?.map((p) => p.id)).toEqual(['b', 'c', 'd', 'e']);
  });
  it('plays only games of words or a drawing, and promises no score', () => {
    for (const g of G.games) expect(['drawing', 'lines', 'words']).toContain(swapGame(g)!.clue);
    for (const n of ['scores', 'rankings', 'counts', 'naming who left']) expect(G.never).toContain(n);
  });
});
