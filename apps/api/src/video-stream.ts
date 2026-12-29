/**
 * Video that follows the connection (registers/video.v1.json renditions, encoding, stream; Master Blueprint L28): once a
 * video is posted, YuhShi's own server makes its smaller sizes and its sound alone, in pieces of a few seconds, and the
 * player moves between them as the connection changes. One video at a time, with the lowest priority on the machine, so
 * calls and people come first; until its sizes are there a video plays as the phone sent it.
 *
 * Each size is one file and one list of where its pieces are, so nothing is stored in thousands of small files. The picture
 * and the sound are apart: Listen only fetches the sound and nothing else.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, open, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Db } from '@yuhshi/db';
import { video } from '@yuhshi/registers/video';
import { putPath, saveTo } from './large-files';
import type { AppContext } from './server';
import type { VideoType } from './video';

const S = video.stream;
const FFMPEG = process.env.YUHSHI_FFMPEG ?? 'ffmpeg';
const FFPROBE = process.env.YUHSHI_FFPROBE ?? 'ffprobe';
/** What is kept with a video: its sizes, best first, and its sounds. `short` is the shorter side, as people name a size. */
export type StreamSize = { id: string; width: number; height: number; short: number; bandwidth: number; codecs: string; bytes: number };
export type StreamSound = { id: 'listen' | 'full'; bandwidth: number; bytes: number };
export type Made = { sizes: StreamSize[]; sounds: StreamSound[] };

/** Every name a video's stream files can have: the only ones served, and the ones that go with the video. */
const NAMES = [...video.renditions.map((r) => r.id), 'full'];
export const streamKey = (mainKey: string, file: string) => `${mainKey}.stream/${file}`;
export const isStreamFile = (name: string): boolean => NAMES.some((n) => name === `${n}.m3u8` || name === `${n}.m4s`);
export async function dropStream(ctx: Pick<AppContext, 'files'>, mainKey: string): Promise<void> {
  for (const n of NAMES) for (const e of ['m3u8', 'm4s']) await ctx.files.remove(streamKey(mainKey, `${n}.${e}`));
}

const run = (cmd: string, args: string[], timeout: number): Promise<string> =>
  new Promise((resolve, reject) => {
    // Lowest priority: making sizes never slows a call or a page.
    execFile('nice', ['-n', '19', cmd, ...args], { timeout, maxBuffer: 8 * 1024 * 1024, killSignal: 'SIGKILL', windowsHide: true }, (err, out) => (err ? reject(err) : resolve(String(out))));
  });
const SAFE_IN = ['-protocol_whitelist', 'file', '-hide_banner', '-v', 'error'];

let encoder: string[] | null = null;
/** OpenH264 (BSD, inside the FFmpeg build G10 allows). A test machine's own FFmpeg may only have another one. */
async function h264(): Promise<string[] | null> {
  if (encoder) return encoder;
  const has = await run(FFMPEG, ['-hide_banner', '-encoders'], 20_000).catch(() => '');
  if (/\blibopenh264\b/.test(has)) encoder = ['-c:v', 'libopenh264', '-profile:v', 'main', '-allow_skip_frames', '0'];
  else if (process.env.NODE_ENV === 'test' && /\blibx264\b/.test(has)) encoder = ['-c:v', 'libx264', '-preset', 'ultrafast', '-profile:v', 'main'];
  return encoder;
}

type Seen = { codec: string; width: number; height: number; kbps: number; sound: boolean };
async function look(src: string, type: VideoType, seconds: number): Promise<Seen> {
  const p = JSON.parse(await run(FFPROBE, [...SAFE_IN, '-f', type === 'video/mp4' ? 'mov' : 'matroska', '-show_entries', 'stream=codec_type,codec_name,width,height,pix_fmt:stream_side_data=rotation', '-of', 'json', src], 60_000)) as { streams: Array<{ codec_type: string; codec_name: string; width: number; height: number; pix_fmt?: string; side_data_list?: Array<{ rotation?: number }> }> };
  const v = p.streams.find((s) => s.codec_type === 'video')!;
  const turned = Math.abs(Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0)) % 180 === 90;
  const [width, height] = turned ? [v.height, v.width] : [v.width, v.height];
  return { codec: turned || v.pix_fmt !== 'yuv420p' ? 'other' : v.codec_name, width, height, kbps: ((await stat(src)).size * 8) / 1000 / Math.max(1, seconds), sound: p.streams.some((s) => s.codec_type === 'audio') };
}

/** Which sizes to make: those made at first and those people asked for, never larger than the video itself. */
export function sizesFor(width: number, height: number, asked: readonly string[] = []): Array<{ id: string; height: number; kbps: number }> {
  const short = Math.min(width, height);
  const all = video.renditions.flatMap((r) => ('videoKbps' in r && r.videoKbps && r.height && (r.made === 'at-first' || asked.includes(r.id)) ? [{ id: r.id, height: r.height, kbps: r.videoKbps[1]! }] : [])).sort((a, b) => b.height - a.height);
  const fits = all.filter((r) => r.height <= short);
  // A video smaller than the smallest size still has one, as large as it is.
  return fits.length ? fits : [{ ...all.at(-1)!, height: short }];
}
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** The codec's exact name for players, from the picture's own settings at the start of its file (avcC). */
async function codecOf(path: string): Promise<string> {
  const f = await open(path);
  try {
    const { buffer } = await f.read(Buffer.alloc(4096), 0, 4096, 0);
    const at = buffer.indexOf('avcC');
    if (at < 0) throw new Error('no avcC');
    return `avc1.${buffer.subarray(at + 5, at + 8).toString('hex')}`;
  } finally {
    await f.close();
  }
}
/** The most bits a second any piece needs, from its list. */
export function peakOf(list: string): number {
  let [most, length] = [0, 0];
  for (const line of list.split('\n')) {
    const d = /^#EXTINF:([\d.]+)/.exec(line);
    const b = /^#EXT-X-BYTERANGE:(\d+)/.exec(line);
    if (d) length = Number(d[1]);
    if (b && length) most = Math.max(most, (Number(b[1]) * 8) / Math.max(length, 0.5));
  }
  return Math.ceil(most);
}

/** Makes a video's sizes and sounds in `dir`. Null when this machine has no encoder G10 allows. */
export async function makeStream(src: string, type: VideoType, seconds: number, dir: string, asked: readonly string[] = [], had: Made | null = null): Promise<Made | null> {
  const seen = await look(src, type, seconds);
  const enc = await h264();
  if (!enc) return null;
  const from = ['-nostdin', ...SAFE_IN, '-f', type === 'video/mp4' ? 'mov' : 'matroska', '-i', src];
  const pieces = (id: string) => ['-map_metadata', '-1', '-map_chapters', '-1', '-f', 'hls', '-hls_time', String(S.pieceSeconds), '-hls_playlist_type', 'vod', '-hls_segment_type', 'fmp4', '-hls_flags', 'single_file', '-hls_segment_filename', join(dir, `${id}.m4s`), '-y', join(dir, `${id}.m3u8`)];
  const limit = Math.min(S.longestHours * 3_600_000, 120_000 + seconds * 20_000);
  const about = async (id: string) => ({ bandwidth: peakOf(await readFile(join(dir, `${id}.m3u8`), 'utf8')), bytes: (await stat(join(dir, `${id}.m4s`))).size });
  const made: Made = had ? { sizes: [...had.sizes], sounds: had.sounds } : { sizes: [], sounds: [] };
  for (const r of sizesFor(seen.width, seen.height, asked)) {
    if (made.sizes.some((x) => x.id === r.id)) continue;
    const k = r.height / Math.min(seen.width, seen.height);
    const [w, h] = [even(seen.width * k), even(seen.height * k)];
    // Already right (the phone made it so): only cut into pieces, never made again.
    const asIs = seen.codec === 'h264' && k === 1 && seen.kbps <= r.kbps * S.asIsUpTo;
    await run(FFMPEG, [...from, '-map', '0:v:0', '-an', ...(asIs ? ['-c:v', 'copy'] : ['-vf', `scale=${w}:${h}:flags=bicubic,format=yuv420p`, ...enc, '-b:v', `${r.kbps}k`, '-maxrate', `${Math.round(r.kbps * 1.5)}k`, '-bufsize', `${r.kbps * 2}k`, '-fpsmax', String(video.encoding.maxFps), '-force_key_frames', `expr:gte(t,n_forced*${S.pieceSeconds})`]), ...pieces(r.id)], limit);
    made.sizes.push({ id: r.id, width: asIs ? seen.width : w, height: asIs ? seen.height : h, short: r.height, ...(await about(r.id)), codecs: await codecOf(join(dir, `${r.id}.m4s`)) });
  }
  made.sizes.sort((a, b) => b.short - a.short);
  if (seen.sound && !had)
    for (const id of ['full', 'listen'] as const) {
      await run(FFMPEG, [...from, '-map', '0:a:0', '-vn', '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', `${S.soundKbps[id]}k`, ...pieces(id)], limit);
      made.sounds.push({ id, ...(await about(id)) });
    }
  return made;
}

const AAC = 'mp4a.40.2';
/**
 * The list a player starts from. The small sizes go with the light sound, the others with the full one. `most` is the size the
 * person's own choice allows (Data Saver, Balanced, High quality), so the player never goes above it.
 */
export function masterList(m: Made, most = Infinity): string {
  const sound = (id: StreamSound['id']) => m.sounds.find((s) => s.id === id);
  const lines = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-INDEPENDENT-SEGMENTS'];
  for (const s of m.sounds) lines.push(`#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="${s.id}",NAME="Sound",DEFAULT=YES,AUTOSELECT=YES,CHANNELS="2",URI="${s.id}.m3u8"`);
  const allowed = m.sizes.filter((s) => s.short <= most);
  // The size that is right for most connections comes first: some players start with the first one.
  const start = (s: StreamSize) => Math.abs(s.short - S.startHeight);
  for (const s of [...(allowed.length ? allowed : m.sizes.slice(-1))].sort((a, b) => start(a) - start(b))) {
    const a = sound(s.short > S.lightSoundUpTo ? 'full' : 'listen');
    lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${s.bandwidth + (a?.bandwidth ?? 0)},RESOLUTION=${s.width}x${s.height},CODECS="${s.codecs}${a ? `,${AAC}` : ''}"${a ? `,AUDIO="${a.id}"` : ''}`, `${s.id}.m3u8`);
  }
  return `${lines.join('\n')}\n`;
}

type Waiting = { id: string; seconds: number; copies: { main: { key: string; type: VideoType } }; stream: Made | null; stream_more: string[] };
let busy = false;
/**
 * Every minute: the newest posted video without its sizes, or one people asked for in another size, is prepared. One at a
 * time on a server; a second server never takes the same one, and one that fails is tried again later, three times at most.
 */
export async function prepareStreams(ctx: Pick<AppContext, 'db' | 'files' | 'now'>): Promise<{ prepared: string | null }> {
  if (busy || !(await h264())) return { prepared: null };
  busy = true;
  let dir: string | null = null;
  try {
    const now = ctx.now();
    const v = (await ctx.db.query<Waiting>(
      `UPDATE video_posts SET stream_tries = stream_tries + 1, stream_next = $2 WHERE id = (
         SELECT id FROM video_posts WHERE status = 'posted' AND copies ? 'main' AND (stream IS NULL OR cardinality(stream_more) > 0) AND stream_tries < $3 AND (stream_next IS NULL OR stream_next <= $1)
          ORDER BY stream IS NULL DESC, posted_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id, seconds, copies, stream, stream_more`,
      [now.toISOString(), new Date(now.getTime() + S.longestHours * 3_600_000).toISOString(), S.tries],
    ))[0];
    if (!v) return { prepared: null };
    const main = v.copies.main;
    dir = await mkdtemp(join(tmpdir(), 'yuhshi-stream-'));
    const src = join(dir, 'in');
    if (!(await saveTo(ctx.files, main.key, src))) return { prepared: null };
    const made = await makeStream(src, main.type, v.seconds, dir, v.stream_more, v.stream);
    if (!made) return { prepared: null };
    const fresh = [...made.sizes.filter((s) => !v.stream?.sizes.some((x) => x.id === s.id)), ...(v.stream ? [] : made.sounds)];
    for (const x of fresh) {
      await putPath(ctx.files, streamKey(main.key, `${x.id}.m4s`), join(dir, `${x.id}.m4s`), 'video/mp4');
      await putPath(ctx.files, streamKey(main.key, `${x.id}.m3u8`), join(dir, `${x.id}.m3u8`), 'application/vnd.apple.mpegurl');
    }
    const kept = await ctx.db.query("UPDATE video_posts SET stream = $2, stream_more = '{}', stream_tries = 0, stream_next = NULL WHERE id = $1 AND status IN ('posted', 'removed') RETURNING id", [v.id, JSON.stringify(made)]);
    // Deleted while it was being made: nothing of it stays.
    if (!kept.length) await dropStream(ctx, main.key);
    return { prepared: v.id };
  } finally {
    busy = false;
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
/** Someone's player would have used a size that isn't made (video.v1.json onDemandAfterRequests): asked often enough, it is. */
export async function askForSize(db: Db, id: string, size: string): Promise<void> {
  const r = video.renditions.find((x) => x.id === size && x.made === 'on-demand');
  if (!r) return;
  await db.query(
    `UPDATE video_posts SET stream_asked = jsonb_set(stream_asked, ARRAY[$2], to_jsonb(coalesce((stream_asked->>$2)::int, 0) + 1)),
            stream_more = CASE WHEN coalesce((stream_asked->>$2)::int, 0) + 1 >= $3 AND NOT ($2 = ANY(stream_more)) THEN stream_more || $2 ELSE stream_more END
      WHERE id = $1 AND least(width, height) >= $4 AND stream IS NOT NULL AND NOT (stream->'sizes' @> jsonb_build_array(jsonb_build_object('id', $2::text)))`,
    [id, size, video.onDemandAfterRequests, r.height],
  );
}
