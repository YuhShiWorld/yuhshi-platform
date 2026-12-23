import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(__dirname, '..', 'src', 'screens', 'Discover.tsx'), 'utf8');

describe('teaching the gestures (owner, 2026-12-23)', () => {
  it('never covers a video: one short line at a time, the whole list only in a sheet from More', () => {
    expect(src).not.toContain('viewer-guide');
    expect(src).toContain('video-how-to-watch');
  });
  it('teaches nothing on a wide video, with a mouse or with a screen reader', () => {
    const teach = /const teach = (.*);/.exec(src)![1]!;
    for (const x of ['!wide', '!input.buttons', '!reader', 'playing.playing', 'sheet === null']) expect(teach).toContain(x);
  });
});
