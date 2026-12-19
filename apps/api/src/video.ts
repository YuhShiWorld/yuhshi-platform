/**
 * Video turns on YuhShi's server (Master Blueprint L27, Create and Save Framework "Video check"; G10).
 *
 * FFmpeg is used here only, unchanged, as a separate program built without GPL or non-free parts: it reads a
 * video, copies its picture and sound into a clean file (no location, device or other hidden data) and samples
 * frames for YuhShi's own image scan. Turn and comment videos are never encoded on the server; sound files people
 * choose (registers/media.v1.json audioFile) are, once, into small AAC with FFmpeg's own LGPL encoder, the same
 * AAC posted videos use (video.v1.json encoding). Every run has its own private folder,
 * reads only local files (no network or other protocols), has a time limit and is never given a shell.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exchanges } from '@yuhshi/registers';
import { media } from '@yuhshi/registers/media';
import { THUMBNAIL_CANDIDATES, thumbnailScore } from '@yuhshi/registers/video';
import { measure, type Measurement } from '@yuhshi/loudness';
import { SAMPLE_RATE as PRINT_RATE, soundPrint } from '@yuhshi/sound-print';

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

function run(cmd: string, args: string[], maxBuffer = 8 * 1024 * 1024, timeout = LIMIT_MS): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { encoding: 'buffer', timeout, maxBuffer, killSignal: 'SIGKILL', windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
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
/** Even volume: what the server keeps about how loud a file is (registers/video.v1.json loudness). */
export type Loudness = Pick<Measurement, 'integrated' | 'shortTerm' | 'stepSeconds'>;
export type Intake =
  | { ok: true; info: VideoInfo; clean: Uint8Array; loudness: Loudness | null; print: Uint32Array | null }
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
    const r = await intakeFile(src, type, limits, dir);
    if (!r.ok) return r;
    return { ok: true, info: r.info, clean: new Uint8Array(await readFile(r.cleanPath)), loudness: r.loudness, print: r.print };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Time for one program run on a long video: about a minute plus a minute for every 200 MB, at most an hour. */
export function longRunMs(bytes: number): number {
  return Math.min(3_600_000, LIMIT_MS + Math.ceil(bytes / (200 * 1024 * 1024)) * 60_000);
}

export type FileIntake =
  | { ok: true; info: VideoInfo; cleanPath: string; loudness: Loudness | null; print: Uint32Array | null }
  | { ok: false; reason: 'unreadable' | 'too-long' | 'too-small' | 'too-large' };

/**
 * The same as intake, for a video already on disk in `dir` (a long video sent in pieces, YuhSagas up to 2 GB): the
 * clean copy is written beside it and never read into memory here. The caller removes `dir`.
 */
export async function intakeFile(src: string, type: VideoType, limits: IntakeLimits, dir: string, timeout = LIMIT_MS): Promise<FileIntake> {
  let probe: { streams?: { codec_type?: string; width?: number; height?: number; side_data_list?: { rotation?: number }[]; tags?: { rotate?: string } }[]; format?: { duration?: string } };
  try {
    probe = JSON.parse((await run(FFPROBE, [...SAFE_IN, '-f', demuxer(type), '-show_entries', 'stream=codec_type,width,height:stream_side_data=rotation:stream_tags=rotate:format=duration', '-of', 'json', src], 8 * 1024 * 1024, timeout)).toString());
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
    ], 8 * 1024 * 1024, timeout);
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  // Even volume: measured once here from the clean copy, the same way the app measures (ITU-R BS.1770-4).
  const loudness = sound ? await loudnessOf(out, seconds, type === 'video/mp4' ? 'mov' : 'matroska') : null;
  // The copyright check's print of the sound (registers/rights.v1.json), from the same clean copy.
  const print = sound ? await printOf(out, seconds, type === 'video/mp4' ? 'mov' : 'matroska') : null;
  return { ok: true, info: { seconds, width, height, sound }, cleanPath: out, loudness, print };
}

export type Frame = { data: Uint8Array; width: number; height: number };

/** The still a Data Saver viewer sees before choosing to play (registers/video.v1.json withoutSmallCopy): one upright
 * JPEG from the clean copy, a second in (or a third of the way for very short videos), the longer side at most 480 px.
 * Made from the same checked file, so it never shows anything the video doesn't. Null when it can't be made. */
export async function stillFrame(clean: Uint8Array, type: VideoType, info: { width: number; height: number; seconds: number }): Promise<Uint8Array | null> {
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-still-'));
  try {
    const src = join(dir, 'in');
    await writeFile(src, clean, { mode: 0o600 });
    return await stillFrameFile(src, type, info);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The same still, from a video on disk (long videos are never read into memory). */
export async function stillFrameFile(src: string, type: VideoType, info: { width: number; height: number; seconds: number }, opts: { at?: number; side?: number } = {}): Promise<Uint8Array | null> {
  try {
    const scale = Math.min(1, (opts.side ?? 480) / Math.max(info.width, info.height));
    const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
    const at = (opts.at !== undefined ? Math.max(0, Math.min(opts.at, Math.max(0, info.seconds - 0.1))) : Math.min(1, info.seconds / 3)).toFixed(2);
    const out = await run(FFMPEG, ['-nostdin', ...SAFE_IN, '-f', demuxer(type), '-ss', at, '-i', src, '-an', '-frames:v', '1', '-vf', `scale=${even(info.width)}:${even(info.height)}`, '-q:v', '5', '-f', 'mjpeg', 'pipe:1'], 2 * 1024 * 1024);
    return out.length > 100 ? new Uint8Array(out) : null;
  } catch {
    return null;
  }
}

/**
 * A picture's own colour (HOME, owner 2026-12-19): the still shrunk to one pixel, as "#rrggbb", so a card shows the
 * picture's colour before the picture loads. Null where FFmpeg can't read it.
 */
export async function pictureTint(jpeg: Uint8Array): Promise<string | null> {
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-tint-'));
  try {
    const src = join(dir, 'in.jpg');
    await writeFile(src, jpeg, { mode: 0o600 });
    const out = await run(FFMPEG, ['-nostdin', ...SAFE_IN, '-f', 'image2', '-c:v', 'mjpeg', '-i', src, '-vf', 'scale=1:1:flags=area', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], 1024);
    if (out.length < 3) return null;
    return '#' + [out[0]!, out[1]!, out[2]!].map((n) => n.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The time of the best frame for an automatic thumbnail, from a video on disk. */
export async function bestThumbnailTime(src: string, type: VideoType, info: { seconds: number }): Promise<number> {
  let best = { at: Math.min(1, info.seconds / 3), score: -1 };
  for (const share of THUMBNAIL_CANDIDATES) {
    const at = info.seconds * share;
    try {
      const grey = await run(FFMPEG, ['-nostdin', ...SAFE_IN, '-f', demuxer(type), '-ss', at.toFixed(2), '-i', src, '-an', '-frames:v', '1', '-vf', 'scale=64:64,format=gray', '-f', 'rawvideo', 'pipe:1'], 64 * 64 + 1024);
      const score = thumbnailScore(new Uint8Array(grey));
      if (score > best.score) best = { at, score };
    } catch {
      // A frame that can't be read is skipped.
    }
  }
  return best.at;
}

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
    return await sampleFramesFile(src, type, info);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The same frames, from a video on disk; a long video may take longer to read through. */
export async function sampleFramesFile(src: string, type: VideoType, info: { width: number; height: number }, timeout = LIMIT_MS): Promise<Frame[]> {
  const { width, height } = frameSize(info.width, info.height);
  const pick = `isnan(prev_selected_t)+gte(t-prev_selected_t\\,${V.frames.everySeconds})+gt(scene\\,${V.frames.sceneChange})`;
  const raw = await run(
    FFMPEG,
    ['-nostdin', ...SAFE_IN, '-f', demuxer(type), '-i', src, '-an', '-vf', `select='${pick}',scale=${width}:${height}:flags=bilinear,format=rgba`, '-fps_mode', 'vfr', '-frames:v', String(V.frames.maxFrames), '-f', 'rawvideo', 'pipe:1'],
    width * height * 4 * V.frames.maxFrames + 1024,
    timeout,
  );
  const size = width * height * 4;
  const frames: Frame[] = [];
  for (let at = 0; at + size <= raw.length; at += size) frames.push({ data: new Uint8Array(raw.subarray(at, at + size)), width, height });
  return frames;
}

const RATE = 24000;

/** Decodes a file's sound (at most two channels) and measures it; null when there is none or it can't be read. */
async function loudnessOf(path: string, seconds: number, format?: string): Promise<Loudness | null> {
  try {
    const bytes = Math.ceil((seconds + 2) * RATE * 2 * 4);
    const raw = await run(FFMPEG, ['-nostdin', ...SAFE_IN, ...(format ? ['-f', format] : []), '-i', path, '-vn', '-map', '0:a:0', '-ac', '2', '-ar', String(RATE), '-f', 'f32le', 'pipe:1'], bytes + 1024 * 1024, Math.max(LIMIT_MS, seconds * 50));
    const all = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4));
    const n = Math.floor(all.length / 2);
    const left = new Float32Array(n);
    const right = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      left[i] = all[2 * i]!;
      right[i] = all[2 * i + 1]!;
    }
    const m = measure([left, right], RATE);
    return { integrated: m.integrated, shortTerm: m.shortTerm, stepSeconds: m.stepSeconds };
  } catch {
    return null;
  }
}

/**
 * The copyright check's print of a file's sound (registers/rights.v1.json): decoded to one channel at the print's
 * rate and fingerprinted here, on YuhShi's server. Null when there is no sound or it can't be read.
 */
async function printOf(path: string, seconds: number, format?: string): Promise<Uint32Array | null> {
  try {
    const bytes = Math.ceil((seconds + 2) * PRINT_RATE * 4);
    const raw = await run(FFMPEG, ['-nostdin', ...SAFE_IN, ...(format ? ['-f', format] : []), '-i', path, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', String(PRINT_RATE), '-f', 'f32le', 'pipe:1'], bytes + 1024 * 1024, Math.max(LIMIT_MS, seconds * 50));
    const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + Math.floor(raw.length / 4) * 4));
    const p = soundPrint(samples);
    return p.length ? p : null;
  } catch {
    return null;
  }
}

/** Even volume for a sound file that has no video intake (sound files); null when it can't be read. */
export async function audioLoudness(bytes: Uint8Array, type: string, seconds: number): Promise<Loudness | null> {
  // The demuxer is named from the type read from the bytes, never guessed by FFmpeg.
  const format = { 'audio/webm': 'matroska', 'audio/ogg': 'ogg', 'audio/mp4': 'mov' }[type];
  if (!format) return null;
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-sound-'));
  try {
    const src = join(dir, 'in');
    await writeFile(src, bytes, { mode: 0o600 });
    return await loudnessOf(src, seconds, format);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Joins the clips of one camera recording, in order, into one file (＋ Create, owner 2026-12-09). The clips come from
 * the same camera in the same session, so their streams match and are copied, not re-encoded. Null when they can't
 * be joined (different types or streams); the app then asks to record again.
 */
export async function joinClips(parts: ReadonlyArray<{ bytes: Uint8Array; type: VideoType }>): Promise<{ bytes: Uint8Array; type: VideoType } | null> {
  if (!parts.length || parts.some((p) => p.type !== parts[0]!.type)) return null;
  const type = parts[0]!.type;
  if (parts.length === 1) return { bytes: parts[0]!.bytes, type };
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-join-'));
  try {
    const ext = type === 'video/mp4' ? 'mp4' : 'webm';
    const names = await Promise.all(parts.map(async (p, i) => {
      const name = `p${i}.${ext}`;
      await writeFile(join(dir, name), p.bytes, { mode: 0o600 });
      return name;
    }));
    await writeFile(join(dir, 'list.txt'), names.map((n) => `file '${n}'`).join('\n') + '\n', { mode: 0o600 });
    const out = join(dir, `joined.${ext}`);
    try {
      await run(FFMPEG, [
        '-nostdin', '-protocol_whitelist', 'file', '-hide_banner', '-v', 'error',
        '-f', 'concat', '-safe', '1', '-i', join(dir, 'list.txt'),
        '-c', 'copy', '-map_metadata', '-1', '-map_chapters', '-1',
        ...(type === 'video/mp4' ? ['-movflags', '+faststart', '-f', 'mp4'] : ['-f', 'webm']),
        '-y', out,
      ]);
    } catch {
      return null;
    }
    return { bytes: new Uint8Array(await readFile(out)), type };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const A = media.kinds.audioFile;
export type AudioFileType = 'audio/mpeg' | 'audio/aac' | 'audio/mp4' | 'audio/wav' | 'audio/ogg' | 'audio/flac';
const SOUND_DEMUXER: Record<AudioFileType, string> = { 'audio/mpeg': 'mp3', 'audio/aac': 'aac', 'audio/mp4': 'mov', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/flac': 'flac' };

/** A chosen sound file's type from its own bytes (registers/media.v1.json audioFile): MP3, AAC, M4A, WAV, OGG or FLAC. */
export function audioFileType(b: Uint8Array): AudioFileType | null {
  if (b.length < 12) return null;
  if (ascii(b, 0, 3) === 'ID3') return 'audio/mpeg';
  if (ascii(b, 0, 4) === 'fLaC') return 'audio/flac';
  if (ascii(b, 0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return 'audio/wav';
  if (ascii(b, 4, 4) === 'ftyp') return 'audio/mp4';
  // A frame sync: layer bits 00 is ADTS AAC, any other layer is MPEG audio (MP3).
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) return ((b[1]! >> 1) & 3) === 0 ? 'audio/aac' : 'audio/mpeg';
  return null;
}

export type SoundIntake = { ok: true; clean: Uint8Array; seconds: number; loudness: Loudness | null; print: Uint32Array | null } | { ok: false; reason: 'unreadable' | 'too-long' };

/**
 * A chosen sound file, made clean and small: only the first sound stream, encoded once into AAC in MP4 at the kept
 * bitrate, mono or stereo, with no titles, cover art, chapters or any other hidden data. Refuses what can't be read
 * and anything longer than the register allows; measured for even volume.
 */
export async function takeAudioFile(bytes: Uint8Array, type: AudioFileType): Promise<SoundIntake> {
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-sound-'));
  try {
    const src = join(dir, 'in');
    await writeFile(src, bytes, { mode: 0o600 });
    const format = SOUND_DEMUXER[type];
    let probe: { streams?: { codec_type?: string }[]; format?: { duration?: string } };
    try {
      probe = JSON.parse((await run(FFPROBE, [...SAFE_IN, '-f', format, '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', src])).toString());
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
    const seconds = Number(probe.format?.duration);
    if (!probe.streams?.some((s) => s.codec_type === 'audio') || !Number.isFinite(seconds) || seconds <= 0) return { ok: false, reason: 'unreadable' };
    if (seconds > A.maxSeconds + 1) return { ok: false, reason: 'too-long' };
    const out = join(dir, 'clean.m4a');
    try {
      await run(FFMPEG, [
        '-nostdin', ...SAFE_IN, '-f', format, '-i', src,
        '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
        '-af', 'aformat=channel_layouts=mono|stereo:sample_rates=48000|44100|32000|24000|22050|16000',
        '-c:a', 'aac', '-b:a', `${A.keptBitrateKbps}k`,
        '-fflags', '+bitexact', '-flags:a', '+bitexact', '-movflags', '+faststart', '-f', 'mp4', '-y', out,
      ]);
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
    const clean = new Uint8Array(await readFile(out));
    if (!clean.length || clean.length > A.keptMaxBytes) return { ok: false, reason: 'unreadable' };
    return { ok: true, clean, seconds, loudness: await loudnessOf(out, seconds, 'mov'), print: await printOf(out, seconds, 'mov') };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
