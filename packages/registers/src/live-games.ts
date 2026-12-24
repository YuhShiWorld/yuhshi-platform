// The light games YuhAssist hosts in a live (registers/live-moments.v1.json `games`; Master Blueprint L23): one question at a
// time, only from YuhShi's own facts and pairs. The server keeps the round; people are sent `gameView`, never the answer.
import { liveMoments as L } from './live-moments';
import { offsetOf, oneQuestion, placeToGuess, type QuizQuestion } from './world-games';

export type LiveGame = 'choice' | 'guess' | 'quiz';
export type Clue = { kind: 'time'; /** Minutes from UTC. */ offset: number } | { kind: 'phone' | 'flag'; is: string };
export type GameRound = { game: LiveGame; /** The pair, or the kind of quiz question. */ about: string; options: string[]; /** Which option is right; null where none is. */ answer: number | null; clues: Clue[]; /** How many clues are out. */ out: number; /** Greeting words, for a greeting question. */ words: string | null; used: string[] };
/** What people in the room are sent: the clues that are out and nothing about which answer is right. */
export type GameView = { game: LiveGame; about: string; clues: Clue[]; words: string | null; more: boolean };

const G = L.games;
export const isLiveGame = (v: unknown): v is LiveGame => (G.list as readonly unknown[]).includes(v);

/** The next round of a game, never repeating what this live has already had; when everything has been asked it starts afresh. */
export function nextRound(game: LiveGame, before: readonly string[], now: Date, random: () => number): GameRound {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  for (let used = [...before], tries = 0; ; tries++) {
    if (tries > 40) used = [];
    const has = new Set(used);
    if (game === 'choice') {
      const left = G.pairs.filter((p) => !has.has(p));
      const last = before[before.length - 1];
      const about = pick(left.length ? left : G.pairs.filter((p) => p !== last));
      return { game, about, options: ['a', 'b'], answer: null, clues: [], out: 0, words: null, used: [...(left.length ? used : used.filter((u) => !(G.pairs as string[]).includes(u))), about] };
    }
    if (game === 'guess') {
      const p = placeToGuess(now, random, has, G.choices);
      if (!p) continue;
      const clue = (kind: string): Clue => (kind === 'time' ? { kind, offset: offsetOf(p.answer.timeZones[0]!, now) } : kind === 'phone' ? { kind, is: p.answer.phoneCode! } : { kind: 'flag', is: p.answer.code });
      return { game, about: 'place', options: p.choices, answer: p.choices.indexOf(p.answer.code), clues: G.clues.map(clue), out: 1, words: null, used: [...used, p.answer.code] };
    }
    const q = oneQuestion(pick(G.quizKinds) as QuizQuestion['kind'], now, random, has);
    if (!q) continue;
    const clues: Clue[] = q.kind === 'time' ? [{ kind: 'time', offset: offsetOf(q.ask, now) }] : q.kind === 'greeting' ? [] : [{ kind: q.kind, is: q.ask }];
    return { game, about: q.kind, options: q.choices, answer: q.choices.indexOf(q.answer), clues, out: clues.length, words: q.kind === 'greeting' ? q.ask : null, used: [...used, q.answer] };
  }
}

export const gameView = (r: GameRound): GameView => ({ game: r.game, about: r.about, clues: r.clues.slice(0, r.out), words: r.words, more: r.out < r.clues.length });
