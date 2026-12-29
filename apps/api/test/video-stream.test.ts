/** Video that follows the connection (registers/video.v1.json stream): its sizes, its sound alone, who gets them, and nothing left behind. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { makeStream, masterList, peakOf, sizesFor, type Made } from '../src/video-stream';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let dir: string;
let files: MemoryFileStore;
beforeEach(async () => {
  clock = new Date('2026-12-29T10:00:00.000Z');
  dir = mkdtempSync(join(tmpdir(), 'stream-test-'));
  files = new MemoryFileStore();
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, files, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock });
});
afterEach(async () => {
  await app.close();
  await db.close();
  rmSync(dir, { recursive: true, force: true });
});
const clip = (size: string, seconds = 9, sound = true) => {
  const out = join(dir, `clip-${size}-${seconds}.mp4`);
  execFileSync(process.env.YUHSHI_FFMPEG ?? 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=s=${size}:r=30:d=${seconds}`, ...(sound ? ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-c:a', 'aac'] : []), '-pix_fmt', 'yuv420p', '-y', out]);
  return out;
};
async function member(email: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET age_checked_at = $2 WHERE id = $1', [r.userId, clock.toISOString()]);
  return { id: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
async function posted(owner: string, path: string, [width, height]: [number, number], more = '') {
  const id = newId('video');
  await files.put(`v/${id}`, readFileSync(path), 'video/mp4');
  await db.query(
    `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glints', 'posted', $7, 'everyone', 9, $3, $4, $5, $6, $6)`,
    [id, owner, width, height, JSON.stringify({ main: { key: `v/${id}`, bytes: 1000, width, height, type: 'video/mp4' } }), clock.toISOString(), more || 'everyone'],
  );
  return id;
}

describe('the sizes', () => {
  it('are those made at first and those asked for, never larger than the video', () => {
    expect(sizesFor(720, 1280).map((s) => s.id)).toEqual(['720p', '360p', '240p']);
    expect(sizesFor(1920, 1080, ['1080p', '144p']).map((s) => s.id)).toEqual(['1080p', '720p', '360p', '240p', '144p']);
    expect(sizesFor(480, 270).map((s) => s.id)).toEqual(['240p']);
    // A tiny video keeps its own size.
    expect(sizesFor(200, 180)).toMatchObject([{ id: '240p', height: 180 }]);
  });
  it('cuts a video into pieces every few seconds, with the picture and the sound apart', async () => {
    const made = (await makeStream(clip('406x720'), 'video/mp4', 9, dir))!;
    expect(made.sizes.map((s) => [s.id, s.width, s.height, s.short])).toEqual([['360p', 360, 638, 360], ['240p', 240, 426, 240]]);
    expect(made.sounds.map((s) => s.id)).toEqual(['full', 'listen']);
    expect(made.sounds[1]!.bytes).toBeLessThan(made.sizes.at(-1)!.bytes);
    const list = readFileSync(join(dir, '240p.m3u8'), 'utf8');
    expect(list.match(/#EXTINF/g)!.length).toBe(3);
    expect(made.sizes.every((s) => /^avc1\.[0-9a-f]{6}$/.test(s.codecs) && s.bandwidth > 0)).toBe(true);
    // Every piece starts with a whole picture, so the player can change size at any of them.
    const probe = execFileSync(process.env.YUHSHI_FFPROBE ?? 'ffprobe', ['-v', 'error', '-skip_frame', 'nokey', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', join(dir, '240p.m3u8')]).toString();
    for (const at of [0, 4, 8]) expect(probe.split('\n').some((x) => x && Math.abs(Number.parseFloat(x) - at) < 0.1), String(at)).toBe(true);
  }, 60_000);
  it('gives the player one list, no higher than the person chose', () => {
    const size = (id: string, short: number) => ({ id, width: short, height: Math.round(short * 1.78), short, bandwidth: short * 2000, codecs: 'avc1.4d401f', bytes: 1 });
    const made: Made = { sizes: [size('720p', 720), size('360p', 360), size('240p', 240)], sounds: [{ id: 'full', bandwidth: 128000, bytes: 1 }, { id: 'listen', bandwidth: 48000, bytes: 1 }] };
    const all = masterList(made);
    expect(all.split('\n').filter((l) => /^\d+p/.test(l))).toEqual(['360p.m3u8', '240p.m3u8', '720p.m3u8']);
    expect(all).toContain('RESOLUTION=720x1282,CODECS="avc1.4d401f,mp4a.40.2",AUDIO="full"');
    expect(masterList(made, 360)).not.toContain('720p');
    // Less than the smallest there is still plays the smallest.
    expect(masterList(made, 100)).toContain('240p.m3u8');
    expect(masterList({ ...made, sounds: [] })).not.toContain('AUDIO');
    expect(peakOf('#EXTINF:4.0,\n#EXT-X-BYTERANGE:5000@0\nx\n#EXTINF:2.0,\n#EXT-X-BYTERANGE:4000@5000\nx')).toBe(16000);
  });
});

describe('on the server', () => {
  it('prepares the newest first, serves it only to people who may watch, and leaves nothing when the video goes', async () => {
    const [ama, kofi] = [await member('ama@x.com'), await member('kofi@x.com')];
    const id = await posted(ama.id, clip('480x270'), [480, 270], 'only-me');
    const get = (u: { h: object }, f: string, range?: string) => app.inject({ url: `/v1/videos/${id}/stream/${f}`, headers: { ...u.h, ...(range ? { range } : {}) } });
    expect((await get(ama, 'video.m3u8')).statusCode).toBe(404);
    expect(await app.jobs.prepareStreams()).toEqual({ prepared: id });
    expect(await app.jobs.prepareStreams()).toEqual({ prepared: null });
    const list = await get(ama, 'video.m3u8');
    expect(list.headers['content-type']).toBe('application/vnd.apple.mpegurl');
    expect(list.body).toContain('240p.m3u8');
    expect((await get(ama, '240p.m3u8')).body).toContain('#EXT-X-MAP');
    expect(await get(ama, '240p.m4s', 'bytes=0-9')).toMatchObject({ statusCode: 206 });
    for (const f of ['video.m3u8', '240p.m3u8', '240p.m4s', 'listen.m4s']) expect((await get(kofi, f)).statusCode, f).toBe(404);
    for (const f of ['720p.m4s', '..%2F..%2Fx', '240p.txt']) expect((await get(ama, f)).statusCode, f).toBe(404);
    // The creator deletes it: every piece goes too.
    const key = `v/${id}.stream/240p.m4s`;
    expect(await files.has(key)).toBe(true);
    await app.inject({ method: 'POST', url: '/v1/ops', headers: ama.h, payload: { ops: [{ opId: newId('operation'), type: 'video.deleted', subject: id, occurredAt: clock.toISOString(), payload: {} }] } });
    expect(await files.has(key)).toBe(false);
  }, 60_000);
  it('makes another size once it was asked for often enough, and only that one', async () => {
    const ama = await member('ama@x.com');
    const id = await posted(ama.id, clip('480x270'), [480, 270]);
    await app.jobs.prepareStreams();
    const ask = (want: string) => app.inject({ url: `/v1/videos/${id}/stream/video.m3u8?want=${want}`, headers: ama.h });
    await ask('144p');
    await ask('1080p');
    await ask('144p');
    expect(await app.jobs.prepareStreams()).toEqual({ prepared: null });
    await ask('144p');
    expect(await app.jobs.prepareStreams()).toEqual({ prepared: id });
    expect((await ask('144p')).body).toContain('144p.m3u8');
    expect((await ask('720p')).body).toContain('240p.m3u8');
    // Larger than the video itself is never made.
    expect((await db.query<{ stream_more: string[]; stream_asked: object }>('SELECT stream_more, stream_asked FROM video_posts WHERE id = $1', [id]))[0]).toEqual({ stream_more: [], stream_asked: { '144p': 3 } });
  }, 60_000);
  it('tries a broken video three times, never at once again, and lets the next one through', async () => {
    const ama = await member('ama@x.com');
    const good = await posted(ama.id, clip('480x270', 9, false), [480, 270]);
    clock = new Date(clock.getTime() + 1000);
    const bad = await posted(ama.id, clip('480x270'), [480, 270]);
    await files.put(`v/${bad}`, new Uint8Array(500), 'video/mp4');
    await expect(app.jobs.prepareStreams()).rejects.toThrow();
    expect(await app.jobs.prepareStreams()).toEqual({ prepared: good });
    for (let i = 0; i < 2; i++) {
      clock = new Date(clock.getTime() + 4 * 3_600_000);
      await expect(app.jobs.prepareStreams()).rejects.toThrow();
    }
    clock = new Date(clock.getTime() + 4 * 3_600_000);
    expect(await app.jobs.prepareStreams()).toEqual({ prepared: null });
    expect(readdirSync(tmpdir()).filter((f) => f.startsWith('yuhshi-stream-'))).toEqual([]);
  }, 60_000);
});
