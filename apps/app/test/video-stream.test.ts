/** Rule "video-stream" (registers/video.v1.json stream): the app's side. Playing it for real: apps/app/checks/stream.py. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { video } from '@yuhshi/registers/video';
import { playPlan } from '../src/video-data';
import { follower, streamUri } from '../src/video-follow';

const COPIES = { main: { bytes: 9_000_000, height: 1080 }, small: { bytes: 2_000_000, height: 480 } };
const read = (f: string) => readFileSync(join(__dirname, '..', 'src', f), 'utf8');

describe('rule "video-stream"', () => {
  it("never goes above the person's own choice", () => {
    const low = playPlan(COPIES, { quality: 'data-saver', metered: true, lite: false }).limit;
    const high = playPlan(COPIES, { quality: 'high', metered: false, lite: false }).limit;
    expect(low).toBeLessThan(high);
    expect(streamUri('https://x', 'vid_1', low)).toContain(`video.m3u8?most=${low}`);
  });
  it('Listen only asks for the sound alone', () => {
    expect(streamUri('https://x', 'vid_1', 1080, true)).toBe('https://x/v1/videos/vid_1/stream/listen.m3u8');
  });
  it('a browser that can do neither plays the file', () => {
    expect(follower()).toBeNull();
  });
  it('a video that only waits loads its first seconds, never the whole of it', () => {
    expect(video.stream.waitingSeconds).toBeLessThanOrEqual(6);
    expect(read('video-follow.ts')).toMatch(/maxBufferLength: wants\.current \? video\.stream\.aheadSeconds : video\.stream\.waitingSeconds/);
  });
  it('the engine is fetched only when needed, never with the first screen', () => {
    expect(read('video-follow.ts')).toMatch(/import\('hls\.js'\)/);
    expect(read('video-follow.ts')).not.toMatch(/^import (?!type).*'hls\.js'/m);
    expect(video.stream.aheadSeconds).toBeLessThanOrEqual(30);
  });
});
