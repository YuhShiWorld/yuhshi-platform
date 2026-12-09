/** Replies in comment threads and @mentions (owner, 2026-12-08 and 2026-12-09). */
import { describe, expect, it } from 'vitest';
import { mayMention, mentionsIn, video } from '../src/video';

describe('replies and mentions', () => {
  it('finds @usernames once each, not e-mail addresses', () => {
    expect(mentionsIn('@kofi.b thanks! cc @Ana_S and @kofi.b.')).toEqual(['kofi.b', 'ana_s']);
    expect(mentionsIn('write to ama@example.com')).toEqual([]);
  });

  it('a reply to someone you do not keep up with works', () => {
    expect(mayMention({ blocked: false, repliedTo: true, keepUpEitherWay: false })).toBe(true);
  });

  it('a new @ to someone you do not keep up with is refused', () => {
    expect(mayMention({ blocked: false, repliedTo: false, keepUpEitherWay: false })).toBe(false);
    expect(mayMention({ blocked: false, repliedTo: false, keepUpEitherWay: true })).toBe(true);
  });

  it('blocked people are always refused, even in a reply', () => {
    expect(mayMention({ blocked: true, repliedTo: true, keepUpEitherWay: true })).toBe(false);
  });

  it('threads are one level deep and folded at first', () => {
    expect(video.comments.threads.depth).toBe(1);
    expect(video.comments.threads.folded).toBe(true);
    expect(video.comments.replies.removedKeepsReplies).toBe(true);
  });
});
