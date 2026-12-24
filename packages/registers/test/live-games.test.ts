/** The games YuhAssist hosts in a live: true answers, one right one, no repeats, and nothing sent that gives it away. */
import { describe, expect, it } from 'vitest';
import places from '../../../registers/places.v1.json';
import { gameView, isLiveGame, nextRound, type GameRound, type LiveGame } from '../src/live-games';
import { liveMoments as L } from '../src/live-moments';
import { offsetOf } from '../src/world-games';

const now = new Date('2027-01-10T10:00:00.000Z');
/** The same numbers every time, so a failure can be found again. */
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const run = (game: LiveGame, n: number, seed: number) => {
  const random = seeded(seed);
  const out: GameRound[] = [];
  for (let i = 0; i < n; i++) out.push(nextRound(game, out[i - 1]?.used ?? [], now, random));
  return out;
};
const place = (code: string) => places.places.find((p) => p.code === code)!;

describe('games YuhAssist hosts', () => {
  it('guesses a place whose every clue fits only one answer', () => {
    for (const r of run('guess', 40, 7)) {
      expect(new Set(r.options).size).toBe(L.games.choices);
      expect(r.clues.map((c) => c.kind)).toEqual(L.games.clues);
      const right = r.options.filter((c) => place(c).phoneCode === (r.clues[1] as { is: string }).is);
      expect(right).toEqual([r.options[r.answer!]]);
      expect(r.options.filter((c) => offsetOf(place(c).timeZones[0]!, now) === (r.clues[0] as { offset: number }).offset)).toEqual(right);
      expect(r.options.some((c) => place(c).sensitive)).toBe(false);
    }
  });
  it('never asks the same thing twice in one live, and starts afresh when everything has been asked', () => {
    for (const game of ['guess', 'quiz'] as const) {
      const rounds = run(game, 40, 11);
      const answers = rounds.map((r) => r.options[r.answer!]);
      expect(new Set(answers).size).toBe(40);
    }
    const pairs = run('choice', L.games.pairs.length + 3, 5).map((r) => r.about);
    expect(new Set(pairs.slice(0, L.games.pairs.length)).size).toBe(L.games.pairs.length);
    for (let i = 1; i < pairs.length; i++) expect(pairs[i]).not.toBe(pairs[i - 1]);
    expect(run('guess', 260, 3)).toHaveLength(260);
  });
  it('sends the clues that are out and never which answer is right', () => {
    const [r] = run('guess', 1, 9) as [GameRound];
    const v = gameView(r);
    expect(v.clues).toHaveLength(1);
    expect(v.more).toBe(true);
    expect(JSON.stringify(v)).not.toContain('answer');
    expect(JSON.stringify(v)).not.toContain('used');
    expect(gameView({ ...r, out: r.clues.length }).more).toBe(false);
    for (const q of run('quiz', 30, 21)) if (q.about === 'time' || q.about === 'greeting') expect(JSON.stringify(gameView(q))).not.toContain(`"${q.options[q.answer!]}"`);
  });
  it('knows its own games only', () => {
    expect(isLiveGame('quiz')).toBe(true);
    expect(isLiveGame('bingo')).toBe(false);
  });
});
