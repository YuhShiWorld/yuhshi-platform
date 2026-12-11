/** Comments in the Facebook style within YuhShi's rules (owner, 2026-12-11). */
import { describe, expect, it } from 'vitest';
import { arrange, shownCount, topKinds, type Comment } from '../src/components/Comments';

const c = (id: string, at: string, extra: Partial<Comment> = {}): Comment => ({ id, words: id, status: 'shown', at, person: null, mine: false, ...extra });

describe('comments order', () => {
  it('puts the newest comments at the top and reads each thread in the order written', () => {
    const list = [
      c('old', '2026-12-11T08:00:00Z'),
      c('new', '2026-12-11T10:00:00Z'),
      c('r2', '2026-12-11T11:00:00Z', { parentId: 'old' }),
      c('r1', '2026-12-11T09:00:00Z', { parentId: 'old' }),
    ];
    expect(arrange(list).map((t) => [t.top.id, t.replies.map((r) => r.id)])).toEqual([['new', []], ['old', ['r1', 'r2']]]);
  });

  it('counts the comments people can read, replies included, never held or removed ones', () => {
    expect(shownCount([c('a', '2026-12-11T08:00:00Z'), c('b', '2026-12-11T08:00:00Z', { parentId: 'a' }), c('w', '2026-12-11T08:00:00Z', { status: 'waiting' }), c('x', '2026-12-11T08:00:00Z', { status: 'removed' })])).toBe(2);
  });
});

describe('private reactions on comments (owner, 2026-12-11; L23)', () => {
  it('shows the writer the kinds given most, at most three, and nothing below 5', () => {
    expect(topKinds({ kinds: { 'thank-you': 3, wow: 1, 'learned-something': 2, brave: 1 } })).toEqual(['thank-you', 'learned-something', 'wow']);
    expect(topKinds(null)).toEqual([]);
  });
});
