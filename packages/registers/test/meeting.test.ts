import { describe, expect, it } from 'vitest';
import { comfortFits, comfortOf, NO_COMFORT, videoStep } from '../src/meeting';

const one = { comfort: NO_COMFORT, gender: null as string | null, on: true, prompt: null as string | null };
describe('first meetings', () => {
  it('video: never while one is new, then both must say yes, and none of it between people who know each other', () => {
    const p = { connected: false, finished: [3, 3] as const, mine: false, theirs: false };
    expect(videoStep({ ...p, finished: [3, 2], mine: true, theirs: true })).toBe('new');
    expect(videoStep(p)).toBe('ask');
    expect(videoStep({ ...p, mine: true })).toBe('waiting');
    expect(videoStep({ ...p, theirs: true })).toBe('asked');
    expect(videoStep({ ...p, mine: true, theirs: true })).toBe('open');
    expect(videoStep({ ...p, connected: true, finished: [0, 0] })).toBe('open');
  });
  it('same gender must fit both, and counts only where it is open', () => {
    const wants = { ...one, comfort: { ...NO_COMFORT, sameGender: true }, gender: 'woman' };
    expect(comfortFits(wants, { ...one, gender: 'woman' })).toBe(true);
    expect(comfortFits(wants, { ...one, gender: 'man' })).toBe(false);
    expect(comfortFits({ ...one, gender: null }, wants)).toBe(false);
    expect(comfortFits({ ...wants, gender: 'prefer-not-to-say' }, { ...one, gender: 'prefer-not-to-say' })).toBe(false);
    expect(comfortFits({ ...wants, on: false }, { ...one, gender: 'man' })).toBe(true);
  });
  it('a skipped subject is never met, whoever asked it', () => {
    const skips = { ...one, comfort: { ...NO_COMFORT, skip: ['food'] } };
    expect(comfortFits(skips, { ...one, prompt: 'food' })).toBe(false);
    expect(comfortFits({ ...one, prompt: 'food' }, skips)).toBe(false);
    expect(comfortFits(skips, { ...one, prompt: 'word' })).toBe(true);
  });
  it('reads what was kept, whatever is missing', () => {
    expect(comfortOf(null)).toEqual(NO_COMFORT);
    expect(comfortOf('{"cover":true,"skip":[1,"food"]}')).toEqual({ ...NO_COMFORT, cover: true, skip: ['food'] });
  });
});
