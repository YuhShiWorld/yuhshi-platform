import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { joinable, readClip } from '../src/create/video/join';

// Every recording opens the editor (owner, 2026-12-15): camera clips are read on the device so their pictures can be
// copied into one MP4. These fixtures are made like browsers record: WebM with unknown sizes (VP9 and Opus) and MP4.
const fixture = (name: string) => {
  const b = readFileSync(join(__dirname, '..', 'checks', 'fixtures', name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('reading camera clips on the device', () => {
  it('reads a WebM clip with unknown sizes, frame by frame, starting on a key frame', () => {
    const c = readClip(fixture('clip-a.webm'))!;
    expect(c).not.toBeNull();
    expect(c.mux).toBe('vp9');
    expect(c.codec).toMatch(/^vp09\.0[0-3]\.\d\d\.(08|10)$/);
    expect([c.width, c.height]).toEqual([360, 640]);
    expect(c.frames.length).toBeGreaterThanOrEqual(58);
    expect(c.frames[0]!.key).toBe(true);
    expect(c.length / 1e6).toBeCloseTo(2, 1);
    // In time order, never going back.
    expect(c.frames.every((f, i) => i === 0 || f.us >= c.frames[i - 1]!.us)).toBe(true);
  });

  it('reads an MP4 clip with its picture settings', () => {
    const c = readClip(fixture('clip-a.mp4'))!;
    expect(c.mux).toBe('avc');
    expect(c.description?.length).toBeGreaterThan(5);
    expect(c.frames.length).toBe(60);
    expect(c.length / 1e6).toBeCloseTo(2, 1);
  });

  it('joins only clips that can share one picture track', () => {
    const webm = [readClip(fixture('clip-a.webm'))!, readClip(fixture('clip-b.webm'))!];
    const mp4 = [readClip(fixture('clip-a.mp4'))!, readClip(fixture('clip-b.mp4'))!];
    expect(joinable(webm)).toBe(true);
    expect(joinable(mp4)).toBe(true);
    expect(joinable([webm[0]!, mp4[0]!])).toBe(false);
    expect(joinable([])).toBe(false);
  });

  it('refuses what it cannot read rather than guessing', () => {
    expect(readClip(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).buffer)).toBeNull();
    expect(readClip(fixture('still.jpg'))).toBeNull();
  });
});
