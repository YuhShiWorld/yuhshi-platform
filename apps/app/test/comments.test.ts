/** Comments in the Facebook style within YuhShi's rules (owner, 2026-12-11). */
import { describe, expect, it } from 'vitest';
import { iconNames } from '@yuhshi/icons';
import { video } from '@yuhshi/registers/video';
import { en } from '@yuhshi/i18n';
import { arrange, mediaBase, shownCount, stickerIcon, topKinds, type Comment } from '../src/components/Comments';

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

describe('what a comment can carry (owner, 2026-12-11)', () => {
  const A = video.comments.attachments;
  it('one photo, sound file, short video, GIF or YuhShi sticker; no voice notes or documents', () => {
    expect(A.kinds).toEqual(['photo', 'audio', 'video', 'sticker', 'gif']);
    expect(A.perComment).toBe(1);
    expect(A.documents).toBe(false);
    expect(mediaBase('vid_1')).toBe('/v1/videos/vid_1/comment-media');
  });
  it('every sticker is drawn in the YuhShi icon set and has a name read aloud', () => {
    expect(A.stickers.length).toBe(199);
    for (const k of A.stickers) {
      expect(iconNames, k).toContain(stickerIcon(k));
      expect((en as Record<string, string>)[`comments.stickerName.${k}`], k).toBeTruthy();
    }
  });
  it('the stickers are grouped by mood or moment, each in exactly one group, opening on YuhShi moments (2026-12-17)', () => {
    const groups = Object.entries(A.stickerGroups) as [string, readonly string[]][];
    expect(groups[0]![0]).toBe('yuhshi');
    expect(groups.flatMap(([, ids]) => ids)).toEqual(A.stickers);
    expect(new Set(A.stickers).size).toBe(A.stickers.length);
    for (const [g] of groups) expect((en as Record<string, string>)[`comments.stickerGroup.${g}`], g).toBeTruthy();
  });
  it('the bar has the camera, Add, emoji and send icons', () => {
    for (const i of ['camera', 'add', 'emoji', 'send', 'sticker', 'photo', 'video', 'audio']) expect(iconNames).toContain(i);
  });
});
