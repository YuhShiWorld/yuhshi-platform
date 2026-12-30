/** Rule "video-stream" (registers/video.v1.json stream): the app's side. Playing it for real: apps/app/checks/stream.py. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { video } from '@yuhshi/registers/video';
import { playPlan } from '../src/video-data';
import { follower, streamUri, warmStream } from '../src/video-follow';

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
  it('loads only the first seconds of what comes next, never the whole of it', async () => {
    const asked: { url: string; range: string | undefined }[] = [];
    const list = '#EXTM3U\n#EXT-X-MAP:URI="360p.m4s",BYTERANGE="800@0"\n#EXTINF:4,\n#EXT-X-BYTERANGE:5000@800\n360p.m4s\n#EXT-X-BYTERANGE:6000@5800\n360p.m4s\n';
    vi.stubGlobal('fetch', async (url: string, o: { headers?: { range?: string } }) => {
      asked.push({ url, range: o.headers?.range });
      return new Response(url.includes('video.m3u8') ? '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="listen"\n360p.m3u8\n' : list);
    });
    await warmStream('https://x', 'vid_1', 1080);
    vi.unstubAllGlobals();
    const pieces = asked.filter((a) => a.url.endsWith('.m4s'));
    expect(pieces.length).toBe(4);
    expect([...new Set(pieces.map((p) => p.range))]).toEqual(['bytes=0-799', 'bytes=800-5799']);
  });
  it('the engine is fetched only when needed, never with the first screen', () => {
    expect(read('video-follow.ts')).toMatch(/import\('hls\.js'\)/);
    expect(read('video-follow.ts')).not.toMatch(/^import (?!type).*'hls\.js'/m);
    expect(video.stream.aheadSeconds).toBeLessThanOrEqual(30);
  });
});
