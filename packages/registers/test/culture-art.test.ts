/** Culture gifts and patterns (registers/lenses.v1.json culture.kinds): what a pattern's line may be, and one value for every gift. */
import { describe, expect, it } from 'vitest';
import { isCulturePart, PATTERN_MAX, patternOfSvg, patternPath } from '../src/culture-art';
import { gift, giving, rememberCultureGifts } from '../src/gifts';
import { giftSale } from '../src/points';

const ID = 'lns_01JD3Z8K7Q2M4N5P6R7S8T9V0W';
describe('a pattern’s line', () => {
  it('is written again from its own letters and numbers', () => {
    expect(patternPath(' M 10,10 l5.04-5 .5.5 Z\n')).toBe('M10 10l5 -5 0.5 0.5Z');
    expect(patternPath('M0 0a5 5 0 0110 0z')).toBe('M0 0a5 5 0 0 1 10 0z');
  });
  it('is refused when it is broken, too long, or anything else', () => {
    for (const bad of ['', 'L1 1', 'M1', 'M1 1L2', 'M1 1Z5', 'M1 1"/><script>', 'M1e9 1L1 1', 'M999 1L1 1', 'M1 1', null, 7, `M0 0${'L10 10'.repeat(200)}`]) expect(patternPath(bad), String(bad).slice(0, 20)).toBeNull();
    expect(patternPath(`M0 0${'L9 9'.repeat(100)}`)!.length).toBeLessThanOrEqual(PATTERN_MAX);
  });
  it('comes only from a plain drawing on the right sheet', () => {
    const svg = (inner: string, box = '0 0 100 100') => `<?xml version="1.0"?><svg viewBox="${box}">${inner}</svg>`;
    expect(patternOfSvg(svg('<title>x</title><path fill="#000" d="M0 0L9 9 0 9Z"/>'))).toBe('M0 0L9 9 0 9Z');
    for (const bad of [svg('<path d="M0 0L9 9Z"/>', '0 0 24 24'), svg('<path transform="scale(2)" d="M0 0L9 9Z"/>'), svg('<path stroke="#000" d="M0 0L9 9Z"/>'), svg('<foreignObject/><path d="M0 0L9 9Z"/>'), svg('')]) expect(patternOfSvg(bad), bad).toBeNull();
  });
  it('an avatar keeps only which one, and its line', () => {
    expect(isCulturePart({ id: ID })).toBe(true);
    for (const bad of [{ id: 'gold' }, { id: ID, d: '<x>' }, { id: ID, price: 1 }, [], null]) expect(isCulturePart(bad)).toBe(false);
  });
});
describe('culture gifts', () => {
  it('all have the one value, on the ladder, and always a name', () => {
    expect(giving.priceLadder.stepsUsd).toContain(giving.culture.giftValueUsd);
    expect(gift(ID).name).toBe('Culture gift');
    rememberCultureGifts([{ id: ID, name: 'Test basket', meaning: 'A test meaning' }]);
    expect(gift(ID)).toMatchObject({ name: 'Test basket', giftValueUsd: giving.culture.giftValueUsd, recipientShare: giving.split.recipient });
    expect(giftSale(`${ID}:5`)).toEqual({ gift: ID, n: 5 });
    expect(() => gift('goldbar')).toThrow();
  });
});
