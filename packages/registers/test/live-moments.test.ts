/** Asking the room (registers/live-moments.v1.json): a poll ends in words, and one clock moves everyone's video. */
import { describe, expect, it } from 'vitest';
import { liveMoments as L, outcomeOf, partyAt } from '../src/live-moments';

describe('live moments', () => {
  it('says how a poll went in words, only from enough answers, and never as a number', () => {
    expect(outcomeOf([0, 0, 0, 0], 2)).toBeNull();
    expect(outcomeOf([0, 1, 0, 1, 0], 2)).toEqual({ kind: 'most', option: 0 });
    expect(outcomeOf([0, 1, 0, 1, 2], 3)).toEqual({ kind: 'split' });
    expect(L.outcomeFrom).toBeGreaterThanOrEqual(5);
    for (const never of ['scores', 'counts', 'betting', 'timers']) expect(L.never).toContain(never);
  });
  it('moves a watch party on by the clock while it plays, and stops at the video’s end', () => {
    const p = { playing: true, at: 10, since: 1_000 };
    expect(partyAt(p, 6_000)).toBe(15);
    expect(partyAt(p, 600_000, 60)).toBe(60);
    expect(partyAt({ ...p, playing: false }, 6_000)).toBe(10);
    expect(partyAt(p, 0)).toBe(10);
  });
});
