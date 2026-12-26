import { describe, expect, it } from 'vitest';
import { mayLook, pieceProblem, portfolioPath, portfolios } from '../src/portfolios';

const piece = { title: 'Labels for a honey maker', about: '', part: '', year: null };

describe('portfolios', () => {
  it('starts seen by nobody else, and off yuhshi.com and search engines', () => {
    expect(portfolios.start).toEqual({ audience: 'me', onSite: false });
    expect(portfolios.onSite.indexed).toBe(false);
    expect(portfolioPath('ama.mensah')).toBe('/@ama.mensah/portfolio');
  });
  it('lets in only who its owner chose', () => {
    const stranger = { owner: false, connected: false };
    const keepUp = { owner: false, connected: true };
    expect([mayLook('me', { owner: true, connected: false }), mayLook('me', keepUp), mayLook('connected', keepUp), mayLook('connected', stranger), mayLook('everyone', stranger)]).toEqual([true, false, true, false, true]);
  });
  it('says what is wrong with a piece, counting letters as people do', () => {
    expect(pieceProblem(piece, 2026)).toBeNull();
    expect(pieceProblem({ ...piece, title: 'A' }, 2026)).toEqual({ field: 'title', why: 'short' });
    expect(pieceProblem({ ...piece, title: '🐝'.repeat(80) }, 2026)).toBeNull();
    expect(pieceProblem({ ...piece, part: 'x'.repeat(81) }, 2026)).toEqual({ field: 'part', why: 'long' });
    for (const year of [1949, 2027, 2025.5]) expect(pieceProblem({ ...piece, year }, 2026)?.field).toBe('year');
  });
});
