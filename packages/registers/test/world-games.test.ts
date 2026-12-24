// Spin the World and the world quiz (registers/world-games.v1.json; Master Blueprint L23).
import { describe, expect, it } from 'vitest';
import places from '../../../registers/places.v1.json';
import { greetingOf, offsetOf, quizRound, spinner, worldGames } from '../src/world-games';

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const place = (code: string) => places.places.find((p) => p.code === code)!;

describe('Spin the World', () => {
  it('lands on every place exactly once before any comes again, and never twice in a row', () => {
    const spin = spinner(seeded(11));
    const all = places.places.map((p) => p.code).sort();
    let last = '';
    for (let round = 0; round < 3; round++) {
      const got = all.map(() => {
        const c = spin();
        expect(c).not.toBe(last);
        return (last = c);
      });
      expect(got.sort()).toEqual(all);
    }
  });
  it('greets only in a language of the place, and says nothing where it has none', () => {
    expect(greetingOf('BR')).toEqual({ lang: 'pt', words: 'Bom dia' });
    expect(greetingOf('JP')).toBeNull();
  });
});

describe('The world quiz', () => {
  it('asks five questions, each with four different answers and only one that is right', () => {
    for (let s = 1; s <= 150; s++) {
      const now = new Date(Date.UTC(2027, s % 12, 1 + (s % 27), s % 24, 30));
      const round = quizRound(now, seeded(s), 'ar');
      expect(round.some((q) => q.kind === 'greeting' && q.answer === 'ar')).toBe(false);
      expect(round).toHaveLength(worldGames.quiz.questions);
      expect(new Set(round.map((q) => q.kind)).size).toBe(4);
      expect(new Set(round.map((q) => q.answer)).size).toBe(5);
      for (const q of round) {
        expect(new Set(q.choices).size).toBe(4);
        expect(q.choices).toContain(q.answer);
        const others = q.choices.filter((c) => c !== q.answer);
        if (q.kind === 'phone') expect(places.places.filter((p) => p.phoneCode === q.ask).map((p) => p.code)).toEqual([q.answer]);
        if (q.kind === 'time') for (const o of others) for (const z of place(o).timeZones) expect(Math.abs(offsetOf(z, now) - offsetOf(q.ask, now))).toBeGreaterThanOrEqual(120);
        if (q.kind === 'flag') for (const o of others) expect(worldGames.quiz.lookAlikeFlags.some((g) => g.includes(o) && g.includes(q.answer))).toBe(false);
      }
    }
  });
  it('promises no score, count or timer', () => {
    for (const n of ['scores', 'streaks', 'counts', 'rankings', 'timers', 'points']) expect(worldGames.never).toContain(n);
  });
});
