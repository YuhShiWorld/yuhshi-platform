import { describe, expect, it } from 'vitest';
import { keepPosition, readPositions, RESUME, resumeAt } from '../src/resume';
import { fillFor } from '../src/screens/Discover';

describe('videos fill the screen (owner, 2026-12-17)', () => {
  it('an upright 9:16 video covers a phone edge to edge; a squarer one shows whole on its glow; a wide one never covers', () => {
    expect(fillFor(9 / 16, { width: 390, height: 740 })).toBe('cover');
    expect(fillFor(9 / 16, { width: 360, height: 700 })).toBe('cover');
    expect(fillFor(3 / 4, { width: 390, height: 740 })).toBe('contain');
    expect(fillFor(16 / 9, { width: 390, height: 740 })).toBe('contain');
    expect(fillFor(9 / 16, { width: 1280, height: 800 })).toBe('contain');
    expect(fillFor(9 / 16, { width: 0, height: 0 })).toBe('contain');
  });
});

describe('resume where you left (owner, 2026-12-17)', () => {
  const now = Date.UTC(2026, 11, 17);
  it('carries on in videos over a minute, not near the start or the end', () => {
    let p = keepPosition({}, 'vid_a', 192, 754, now);
    expect(resumeAt(p, 'vid_a', 754)).toBe(192);
    p = keepPosition(p, 'vid_a', 750, 754, now);
    expect(resumeAt(p, 'vid_a', 754)).toBeNull();
    expect(resumeAt(keepPosition({}, 'vid_b', 3, 754, now), 'vid_b', 754)).toBeNull();
    expect(resumeAt(keepPosition({}, 'vid_c', 30, 41, now), 'vid_c', 41)).toBeNull();
  });
  it('keeps the newest 50 for 30 days, and reads nothing from a broken value', () => {
    let p = {};
    for (let i = 0; i < 60; i++) p = keepPosition(p, `vid_${i}`, 100, 600, now + i);
    expect(Object.keys(p)).toHaveLength(RESUME.keep);
    expect(resumeAt(p, 'vid_59', 600)).toBe(100);
    expect(resumeAt(p, 'vid_0', 600)).toBeNull();
    expect(readPositions(JSON.stringify(p), now + 31 * 86_400_000)).toEqual({});
    expect(readPositions('not json', now)).toEqual({});
  });
});
