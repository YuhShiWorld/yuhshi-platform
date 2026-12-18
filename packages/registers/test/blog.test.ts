import { describe, expect, it } from 'vitest';
import { blocksOf, blog, inline, isOutside, isPublic, postChecks, readingMinutes, safeHref, slugFor } from '../src/blog';

describe('YuhBlog words (B25)', () => {
  it('reads headings, lists, quotes, pictures and YuhShi videos; never HTML or unsafe links', () => {
    const b = blocksOf('## Why It Matters\n\nOne *small* **step**.\n\n- a\n- b\n\n1. one\n\n> said\n\n![A phone](picture:pic_01AB)\n\n::video m4x8wdzk\n\n<script>alert(1)</script> [x](javascript:alert(1))');
    expect(b.map((x) => x.t)).toEqual(['h2', 'p', 'ul', 'ol', 'quote', 'picture', 'video', 'p']);
    expect(b[0]).toEqual({ t: 'h2', text: 'Why It Matters', id: 'why-it-matters' });
    expect(JSON.stringify(b[7])).not.toContain('"link"');
    expect(inline('[Help](/help)')).toEqual([{ t: 'link', text: 'Help', href: '/help' }]);
    expect(safeHref('javascript:alert(1)')).toBe(false);
    expect(isOutside('https://example.com')).toBe(true);
    expect(isOutside('https://help.yuhshi.com/a')).toBe(false);
    expect(slugFor('Día de los Muertos: ¿qué es?')).toBe('dia-de-los-muertos-que-es');
    expect(readingMinutes('word '.repeat(660))).toBe(3);
  });

  it('checks a post in plain words: sentence case, spelling, Yuh names, alt text, heading order', () => {
    const ok = { title: 'Videos now fill the whole screen', summary: 'Every video on YuhShi now fills the screen, and a swipe moves on from anywhere on it.', words: '## What changes\n\nIt works.', cover: { id: 'pic_1', alt: 'A phone playing a video' }, topics: ['product-news'] };
    expect(postChecks(ok).filter((c) => c.blocks)).toEqual([]);
    const ids = (p: Partial<typeof ok>) => postChecks({ ...ok, ...p }).map((c) => c.id);
    expect(ids({ title: 'Videos Now Fill the Whole Screen' })).toContain('sentence-case');
    expect(ids({ words: '## What Changes\n\nIt works.' })).toContain('heading-case-what-changes');
    expect(ids({ words: 'Yuhshi is here.' })).toContain('spelling');
    expect(ids({ words: 'Try Yuhhop today.' })).toContain('yuh-names');
    expect(ids({ words: '### Too deep\n\nx' })).toContain('heading-order-too-deep');
    expect(ids({ words: '![x](picture:pic_9)' })).toContain('alt-pic_9');
    expect(ids({ words: '![x](picture:pic_9)' })).not.toContain('links');
    expect(ids({ topics: ['a', 'b', 'c', 'd'] })).toContain('topics-max');
  });

  it('is public only after its time and any embargo; the register keeps the locked rules', () => {
    const now = new Date('2026-12-02T00:00:00Z');
    expect(isPublic({ status: 'scheduled', publishAt: '2026-12-01T00:00:00Z', embargoUntil: null }, now)).toBe(true);
    expect(isPublic({ status: 'scheduled', publishAt: '2026-12-01T00:00:00Z', embargoUntil: '2026-12-03T00:00:00Z' }, now)).toBe(false);
    expect(isPublic({ status: 'draft', publishAt: null, embargoUntil: null }, now)).toBe(false);
    expect(blog.comments).toBe(false);
    expect(blog.approval).toBe('second-staff-every-post');
    expect(blog.privacy).toMatchObject({ cookiesSignedOut: false, thirdParty: false, trackingTags: false });
  });
});
