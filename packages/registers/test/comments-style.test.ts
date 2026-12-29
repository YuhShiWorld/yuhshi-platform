/** YuhComments in the YouTube style (owner, 2026-12-17): thread order, time links and the Kind Words nudge. */
import { describe, expect, it } from 'vitest';
import { mayLandHard } from '../src/kind-words';
import { commentTimes, isCommentOrder, orderThreads, video } from '../src/video';


const c = (id: string, min: number, extra: Partial<{ parentId: string | null; authorId: string; replyToId: string | null; mentionsMe: boolean }> = {}) => ({ id, at: new Date(Date.UTC(2026, 11, 17, 10, min)).toISOString(), parentId: null, ...extra });

describe('orderThreads', () => {
  const list = [
    c('a', 1, { authorId: 'kofi' }),
    c('b', 2, { authorId: 'ama' }),
    c('c', 3, { authorId: 'lin' }),
    c('r2', 6, { parentId: 'a', authorId: 'lin' }),
    c('r1', 5, { parentId: 'a', authorId: 'ama', replyToId: 'kofi' }),
  ];
  const tops = (o: Parameters<typeof orderThreads>[1]) => orderThreads(list, o).map((t) => t.top.id);
  it('reads newest first, replies in the order written', () => {
    expect(tops({})).toEqual(['c', 'b', 'a']);
    expect(orderThreads(list)[2]!.replies.map((r) => r.id)).toEqual(['r1', 'r2']);
  });
  it("puts the creator's first, or the threads that answer you", () => {
    expect(tops({ order: 'creator', creatorId: 'ama' })).toEqual(['b', 'c', 'a']);
    expect(tops({ order: 'toYou', me: 'kofi' })).toEqual(['a', 'c', 'b']);
    expect(tops({ order: 'toYou', me: 'lin' })).toEqual(['c', 'b', 'a']);
  });
  it('always leads with the pinned one', () => {
    expect(tops({ order: 'creator', creatorId: 'ama', pinnedId: 'a' })).toEqual(['a', 'b', 'c']);
  });
  it('opens on Top, the server\'s place in the order, with Newest one tap away (NEW UPDATE, owner 2026-12-18)', () => {
    expect(video.comments.order.choices).toEqual(['top', 'newest', 'creator', 'toYou']);
    expect(video.comments.order.default).toBe('top');
    expect(isCommentOrder('top')).toBe(true);
    const at = (h: number) => `2026-12-18T${String(h).padStart(2, '0')}:00:00.000Z`;
    const list = [
      { id: 'a', at: at(1), parentId: null, rank: 1 },
      { id: 'b', at: at(3), parentId: null, rank: 0 },
      { id: 'c', at: at(2), parentId: null, rank: null },
      { id: 'r', at: at(4), parentId: 'a' },
    ];
    expect(orderThreads(list, { order: 'top' }).map((t) => t.top.id)).toEqual(['b', 'a', 'c']);
    expect(orderThreads(list, { order: 'newest' }).map((t) => t.top.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('commentTimes', () => {
  it('finds times inside the video only', () => {
    expect(commentTimes('Look at 0:42 and 1:05, not 9:99 or 12:00', 80).map((t) => t.at)).toEqual([42, 65]);
    expect(commentTimes('1:02:03 in', 4000)).toEqual([{ start: 0, end: 7, at: 3723 }]);
    expect(commentTimes('version 2:30pm', 600)).toEqual([]);
    expect(commentTimes('score 3-1', 600)).toEqual([]);
  });
});

describe('Kind Words nudge', () => {
  it('asks once before words that may land hard, by whole words only', () => {
    expect(mayLandHard('You are so STUPID')).toBe(true);
    expect(mayLandHard('shut up, honestly')).toBe(true);
    expect(mayLandHard('Stupendous jollof')).toBe(false);
    expect(mayLandHard('Lovely video')).toBe(false);
    expect(video.comments.kindWords.blocks).toBe(false);
  });
});
