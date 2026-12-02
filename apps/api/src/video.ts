/**
 * Video turns on Yuhshi's server (Master Blueprint L27, Create and Save Framework "Video check"; G10).
 *
 * FFmpeg is used here only, unchanged, as a separate program built without GPL or non-free parts: it reads a
 * video, copies its picture and sound into a clean file (no location, device or other hidden data) and samples
 * frames for Yuhshi's own image scan. Nothing is encoded on the server. Every run has its own private folder,
 * reads only local files (no network or other protocols), has a time limit and is never given a shell.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exchanges } from '@yuhshi/registers';

const V = exchanges.video;
export type VideoType = 'video/mp4' | 'video/webm';

const FFMPEG = process.env.YUHSHI_FFMPEG ?? 'ffmpeg';
const FFPROBE = process.env.YUHSHI_FFPROBE ?? 'ffprobe';
const LIMIT_MS = 60_000;
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/** The type from the file's own bytes: MP4 (ISO base media, "ftyp" box first) or WebM (EBML). Anything else is null. */
export function videoType(b: Uint8Array): VideoType | null {
  if (b.length < 16) return null;
  if (ascii(b, 4, 4) === 'ftyp') return 'video/mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  return null;
}

function run(cmd: string, args: string[], maxBuffer = 8 * 1024 * 1024): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { encoding: 'buffer', timeout: LIMIT_MS, maxBuffer, killSignal: 'SIGKILL', windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

/** Whether FFmpeg is here, and whether its build is one G10 allows (no GPL or non-free parts). */
export async function ffmpegBuild(): Promise<{ available: boolean; allowed: boolean; refused: string[] }> {
  try {
    const out = (await run(FFMPEG, ['-hide_banner', '-version'])).toString();
    const refused = V.ffmpeg.refusedBuildFlags.filter((f) => out.includes(f));
    return { available: true, allowed: refused.length === 0, refused };
  } catch {
    return { available: false, allowed: false, refused: [] };
  }
}

const demuxer = (t: VideoType) => (t === 'video/mp4' ? 'mov' : 'matroska');
// Only local files: no network, no other protocols, no references to other files.
const SAFE_IN = ['-protocol_whitelist', 'file', '-hide_banner', '-v', 'error'];

export type VideoInfo = { seconds: number; width: number; height: number; sound: boolean };
export type Intake =
  | { ok: true; info: VideoInfo; clean: Uint8Array }
  | { ok: false; reason: 'unreadable' | 'too-long' | 'too-small' | 'too-large' };

/**
 * Reads a video and copies it into a clean file: only the first picture and sound streams, no titles, tags,
 * chapters, location, device or encoder names (rotation is kept so it plays upright). Refuses what can't be
 * read and what is longer or larger than the register allows.
 */
export type IntakeLimits = { maxSeconds: number; minSidePx: number; maxSidePx: number };

export async function intake(bytes: Uint8Array, type: VideoType, limits: IntakeLimits = V): Promise<Intake> {
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-video-'));
  try {
    const src = join(dir, 'in');
    await writeFile(src, bytes, { mode: 0o600 });
    let probe: { streams?: { codec_type?: string; width?: number; height?: number; side_data_list?: { rotation?: number }[]; tags?: { rotate?: string } }[]; format?: { duration?: string } };
    try {
      probe = JSON.parse((await run(FFPROBE, [...SAFE_IN, '-f', demuxer(type), '-show_entries', 'stream=codec_type,width,height:stream_side_data=rotation:stream_tags=rotate:format=duration', '-of', 'json', src])).toString());
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
    const video = probe.streams?.find((s) => s.codec_type === 'video');
    const seconds = Number(probe.format?.duration);
    if (!video?.width || !video.height || !Number.isFinite(seconds) || seconds <= 0) return { ok: false, reason: 'unreadable' };
    // Phones store portrait video as landscape with a quarter turn; the size that counts is the upright one.
    const turn = Math.abs(Number(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0)) % 180 === 90;
    const [width, height] = turn ? [video.height, video.width] : [video.width, video.height];
    if (seconds > limits.maxSeconds + 1) return { ok: false, reason: 'too-long' };
    if (Math.min(width, height) < limits.minSidePx) return { ok: false, reason: 'too-small' };
    if (Math.max(width, height) > limits.maxSidePx) return { ok: false, reason: 'too-large' };
    const sound = !!probe.streams?.some((s) => s.codec_type === 'audio');
    const out = join(dir, type === 'video/mp4' ? 'clean.mp4' : 'clean.webm');
    try {
      await run(FFMPEG, [
        '-nostdin', ...SAFE_IN, '-f', demuxer(type), '-i', src,
        '-map', '0:v:0', ...(sound ? ['-map', '0:a:0'] : []),
        '-c', 'copy', '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact',
        ...(type === 'video/mp4' ? ['-movflags', '+faststart', '-f', 'mp4'] : ['-f', 'webm']),
        '-y', out,
      ]);
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
    return { ok: true, info: { seconds, width, height, sound }, clean: new Uint8Array(await readFile(out)) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export type Frame = { data: Uint8Array; width: number; height: number };

/** The scan size: the longer side at most `frames.sidePx`, both sides even, upright. */
export function frameSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, V.frames.sidePx / Math.max(width, height));
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/**
 * Samples frames for the scan: the first frame, then one a second and every scene change, at most
 * `frames.maxFrames`, as upright RGBA pixels.
 */
export async function sampleFrames(clean: Uint8Array, type: VideoType, info: { width: number; height: number }): Promise<Frame[]> {
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-frames-'));
  try {
    const src = join(dir, 'in');
    await writeFile(src, clean, { mode: 0o600 });
    const { width, height } = frameSize(info.width, info.height);
    const pick = `isnan(prev_selected_t)+gte(t-prev_selected_t\\,${V.frames.everySeconds})+gt(scene\\,${V.frames.sceneChange})`;
    const raw = await run(
      FFMPEG,
      ['-nostdin', ...SAFE_IN, '-f', demuxer(type), '-i', src, '-an', '-vf', `select='${pick}',scale=${width}:${height}:flags=bilinear,format=rgba`, '-fps_mode', 'vfr', '-frames:v', String(V.frames.maxFrames), '-f', 'rawvideo', 'pipe:1'],
      width * height * 4 * V.frames.maxFrames + 1024,
    );
    const size = width * height * 4;
    const frames: Frame[] = [];
    for (let at = 0; at + size <= raw.length; at += size) frames.push({ data: new Uint8Array(raw.subarray(at, at + size)), width, height });
    return frames;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
