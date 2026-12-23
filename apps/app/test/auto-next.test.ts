// Replay and play next (owner, 2026-12-23; rule "auto-next"): the rules for the end of a video and "Still watching?".
import { beforeEach, describe, expect, it } from 'vitest';
import { video } from '@yuhshi/registers/video';
import { afterEnd, askNow, idle, movedOn, played, replaysFor, stillHere } from '../src/auto-next';

const A = video.playback.autoNext;
const base = { inSet: false, bits: false, careful: false, off: false };

describe('the end of a video', () => {
  it('a video on its own replays twice up to a minute, once up to three, never above', () => {
    expect([30, 60, 61, 180, 181, 1800].map(replaysFor)).toEqual([2, 2, 1, 1, 0, 0]);
  });
  it('a short video on its own plays three times, then the next one starts', () => {
    expect([1, 2, 3].map((plays) => afterEnd({ ...base, seconds: 40, plays }))).toEqual(['replay', 'replay', 'next']);
    expect([1, 2].map((plays) => afterEnd({ ...base, seconds: 120, plays }))).toEqual(['replay', 'next']);
  });
  it('a long video on its own gives a moment to stop before the next one', () => {
    expect(afterEnd({ ...base, seconds: 600, plays: 1 })).toBe('next-up');
    expect(A.nextUp.countdownSeconds).toBe(5);
  });
  it('in a set, and with YuhBits, a video plays once and moves on (the next set starts the same way)', () => {
    expect(afterEnd({ ...base, inSet: true, seconds: 20, plays: 1 })).toBe('next');
    expect(afterEnd({ ...base, bits: true, seconds: 20, plays: 1 })).toBe('next');
    expect(afterEnd({ ...base, inSet: true, seconds: 900, plays: 1 })).toBe('next');
  });
  it('nothing replays on a low battery, and nothing happens by itself when it is off', () => {
    expect(afterEnd({ ...base, careful: true, seconds: 20, plays: 1 })).toBe('next');
    expect(afterEnd({ ...base, off: true, seconds: 20, plays: 1 })).toBe('stay');
    expect(afterEnd({ ...base, off: true, inSet: true, seconds: 20, plays: 1 })).toBe('stay');
    expect(A.never.map((n) => n.id)).toEqual(['screen-reader', 'busy', 'lite', 'choice', 'yuhyarns', 'own']);
  });
});

describe('Still watching?', () => {
  const S = A.stillWatching;
  const quiet = { careful: false, seconds: 30, atEnd: false };
  it('asks after ten minutes untouched, or five videos that moved on by themselves, whichever comes first', () => {
    expect(askNow({ ...quiet, idleSeconds: S.idleSeconds - 1, moves: 0 })).toBe(false);
    expect(askNow({ ...quiet, idleSeconds: S.idleSeconds, moves: 0 })).toBe(true);
    expect(askNow({ ...quiet, idleSeconds: 10, moves: S.moves - 1 })).toBe(false);
    expect(askNow({ ...quiet, idleSeconds: 10, moves: S.moves })).toBe(true);
    expect([S.idleSeconds, S.moves, S.unansweredSeconds]).toEqual([600, 5, 120]);
  });
  it('asks sooner on mobile data, Data Saver or a low battery', () => {
    expect(askNow({ ...quiet, careful: true, idleSeconds: S.idleSecondsCareful, moves: 0 })).toBe(true);
    expect(askNow({ ...quiet, careful: false, idleSeconds: S.idleSecondsCareful, moves: 0 })).toBe(false);
  });
  it('never interrupts a long video in the middle: it asks when that video ends', () => {
    expect(askNow({ careful: false, seconds: 1800, atEnd: false, idleSeconds: 900, moves: 0 })).toBe(false);
    expect(askNow({ careful: false, seconds: 1800, atEnd: true, idleSeconds: 900, moves: 0 })).toBe(true);
  });
});

describe('the activity clock', () => {
  beforeEach(stillHere);
  it('counts only playing time and moves, and any touch starts it again', () => {
    played(4000);
    movedOn();
    movedOn();
    expect(idle()).toEqual({ idleSeconds: 4, moves: 2 });
    stillHere();
    expect(idle()).toEqual({ idleSeconds: 0, moves: 0 });
  });
});
