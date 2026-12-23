/**
 * Preview copies for YuhMarket (registers/market.v1.json previews): a short clip of a video or a sound, clean and marked,
 * made once from the seller's file by the LGPL FFmpeg (G10) in its own private folder. The original is only read.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { market } from '@yuhshi/registers/market';
import { markSheet } from './mark';

const FFMPEG = process.env.YUHSHI_FFMPEG ?? 'ffmpeg';
const FFPROBE = process.env.YUHSHI_FFPROBE ?? 'ffprobe';
const SAFE = ['-protocol_whitelist', 'file,pipe', '-hide_banner', '-v', 'error'];
const LIMIT_MS = 180_000;
const V = market.previews.byKind.video;
const A = market.previews.byKind.audio;
export const TAG_FILE = fileURLToPath(new URL('../../assets/yuhshi-tag.wav', import.meta.url));

function run(cmd: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { encoding: 'buffer', timeout: LIMIT_MS, maxBuffer: 64 * 1024 * 1024, killSignal: 'SIGKILL' }, (err, out) => (err ? reject(err) : resolve(out)));
  });
}

let h264: Promise<string | null> | null = null;
/** The H.264 encoder this FFmpeg has: OpenH264 (BSD) in YuhShi's LGPL build; none of them means WebM instead. */
function encoder(): Promise<string | null> {
  h264 ??= run(FFMPEG, ['-hide_banner', '-encoders']).then((b) => (['libopenh264', 'libx264'] as const).find((e) => new RegExp(`\\s${e}\\s`).test(b.toString())) ?? null, () => null);
  return h264;
}

export type Clip = { clean: Uint8Array; marked: Uint8Array; type: string; seconds: number; width?: number; height?: number };

/** A sound clip and its copy with the soft spoken tag every few seconds. Null when the file has no sound to read. */
export async function audioClip(src: string, start = 0): Promise<Clip | null> {
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-clip-'));
  try {
    const clean = join(dir, 'clean.m4a');
    const marked = join(dir, 'marked.m4a');
    const cut = ['-ss', String(Math.max(0, start)), '-t', String(A.maxSeconds), '-i', src];
    const small = ['-map_metadata', '-1', '-map_chapters', '-1', '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-f', 'mp4', '-y'];
    await run(FFMPEG, ['-nostdin', ...SAFE, ...cut, '-map', '0:a:0', '-vn', ...small, clean]);
    const seconds = await lengthOf(clean);
    if (!seconds) return null;
    // The tag at 1 s, then every 8 s: the music dips a little under it, as a radio voice does.
    const every = A.tagEverySeconds;
    const at = Array.from({ length: Math.ceil(seconds / every) }, (_, i) => 1 + i * every).filter((t) => t < seconds || t === 1);
    const dip = at.map((t) => `between(t,${(t - 0.1).toFixed(2)},${(t + 0.85).toFixed(2)})`).join('+');
    const tags = at.map((t, i) => `[t${i}]adelay=${Math.round(t * 1000)}:all=1[d${i}]`).join(';');
    const graph = `[0:a]volume=0.45:enable='${dip}'[m];[1:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.8,asplit=${at.length}${at.map((_, i) => `[t${i}]`).join('')};${tags};[m]${at.map((_, i) => `[d${i}]`).join('')}amix=inputs=${at.length + 1}:duration=first:normalize=0,alimiter=limit=0.95[out]`;
    await run(FFMPEG, ['-nostdin', ...SAFE, '-i', clean, '-i', TAG_FILE, '-filter_complex', graph, '-map', '[out]', ...small, marked]);
    return { clean: new Uint8Array(await readFile(clean)), marked: new Uint8Array(await readFile(marked)), type: 'audio/mp4', seconds };
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A video clip at reduced size and its copy with the mark drifting slowly across it. Null when it can't be read. */
export async function videoClip(src: string, username: string, start = 0): Promise<Clip | null> {
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-clip-'));
  try {
    const enc = await encoder();
    const ext = enc ? 'mp4' : 'webm';
    const clean = join(dir, `clean.${ext}`);
    const marked = join(dir, `marked.${ext}`);
    const picture = enc
      ? ['-c:v', enc, ...(enc === 'libx264' ? ['-preset', 'veryfast', '-crf', '24'] : ['-b:v', '1800k', '-maxrate', '2400k']), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-f', 'mp4']
      : ['-c:v', 'libvpx-vp9', '-b:v', '1400k', '-deadline', 'realtime', '-cpu-used', '6', '-c:a', 'libopus', '-b:a', '96k', '-f', 'webm'];
    const plain = ['-map_metadata', '-1', '-map_chapters', '-1', '-ac', '2', '-ar', enc ? '44100' : '48000', '-r', '30'];
    // The shorter side at most 720, both sides even, never enlarged.
    const size = `scale='if(gt(iw,ih),-2,2*trunc(min(${V.maxHeight},iw)/2))':'if(gt(iw,ih),2*trunc(min(${V.maxHeight},ih)/2),-2)'`;
    await run(FFMPEG, ['-nostdin', ...SAFE, '-ss', String(Math.max(0, start)), '-t', String(V.maxSeconds), '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-vf', size, ...plain, ...picture, '-y', clean]);
    const info = JSON.parse((await run(FFPROBE, [...SAFE, '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', clean])).toString()) as { streams: { width: number; height: number }[]; format: { duration: string } };
    const { width, height } = info.streams[0]!;
    const sheet = markSheet(username, width, height);
    const raw = join(dir, 'mark.rgba');
    await writeFile(raw, sheet.data, { mode: 0o600 });
    const seconds = Number(info.format.duration);
    // The sheet is half as large again as the video and slides from corner to corner, so no part stays unmarked.
    const dx = sheet.width - width;
    const dy = sheet.height - height;
    const slide = `overlay=x='-${dx}*(0.5+0.5*sin(t/6))':y='-${dy}*(0.5+0.5*cos(t/7))':format=auto,format=yuv420p`;
    await run(FFMPEG, ['-nostdin', ...SAFE, '-i', clean, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${sheet.width}x${sheet.height}`, '-r', '1', '-i', raw, '-filter_complex', `[0:v][1:v]${slide}[v]`, '-map', '[v]', '-map', '0:a:0?', ...plain, ...picture, '-y', marked]);
    return { clean: new Uint8Array(await readFile(clean)), marked: new Uint8Array(await readFile(marked)), type: enc ? 'video/mp4' : 'video/webm', seconds, width, height };
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function lengthOf(path: string): Promise<number> {
  try {
    const s = Number((await run(FFPROBE, [...SAFE, '-show_entries', 'format=duration', '-of', 'csv=p=0', path])).toString().trim());
    return Number.isFinite(s) ? s : 0;
  } catch {
    return 0;
  }
}
