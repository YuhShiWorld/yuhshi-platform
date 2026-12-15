import { createFile, DataStream, Endianness, MP4BoxBuffer, type Movie } from 'mp4box';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { audioEncoderConfig, canEditVideo } from './encode';

/**
 * Every recording opens the editor (owner, 2026-12-15: "Do what is best for better UX with all features"). The ＋ camera
 * records in clips, and browsers without MP4 recording record WebM; the editor reads one MP4. So before it opens, the
 * clips are joined into one MP4 on the device: the picture is copied across as it is (no re-encoding, so it is quick and
 * loses nothing), and the sound of every clip is joined into one track. It works offline. Clips whose pictures can't be
 * copied into one track (different codecs or sizes, VP8) return null, and the video is joined on YuhShi's server as
 * before.
 */

interface Frame {
  data: Uint8Array;
  key: boolean;
  /** Presentation time in microseconds from the clip's start. */
  us: number;
  /** Microseconds until the next frame. */
  dur: number;
}

interface Clip {
  mux: 'avc' | 'hevc' | 'vp9' | 'av1';
  codec: string;
  width: number;
  height: number;
  description?: Uint8Array;
  frames: Frame[];
  /** Microseconds. */
  length: number;
}

const COLOUR: VideoColorSpaceInit = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };

/* MP4 and phone MOV ------------------------------------------------------------------------------------------- */

function mp4Clip(bytes: ArrayBuffer): Clip | null {
  const file = createFile();
  let movie: Movie | null = null;
  const samples: { data?: Uint8Array; cts: number; dts: number; duration: number; is_sync: boolean }[] = [];
  let vid = -1;
  try {
    file.onReady = (m: Movie) => {
      movie = m;
      const vt = m.videoTracks[0];
      if (!vt) return;
      vid = vt.id;
      file.setExtractionOptions(vt.id, null, { nbSamples: vt.nb_samples });
      file.start();
    };
    file.onSamples = (id: number, _u: unknown, list: typeof samples) => {
      if (id === vid) samples.push(...list);
    };
    file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(bytes, 0));
    file.flush();
  } catch {
    return null;
  }
  const m = movie as Movie | null;
  const vt = m?.videoTracks[0];
  if (!vt?.video || !samples.length) return null;
  // A turned phone recording keeps its turn in the track's matrix, which a joined track can't carry clip by clip.
  const mx = (vt as unknown as { matrix?: number[] }).matrix;
  if (mx && (mx[1] !== 0 || mx[0]! < 0)) return null;
  const c = vt.codec;
  const mux = c.startsWith('avc') ? 'avc' : c.startsWith('hvc') || c.startsWith('hev') ? 'hevc' : c.startsWith('vp09') ? 'vp9' : c.startsWith('av01') ? 'av1' : null;
  if (!mux) return null;
  let description: Uint8Array | undefined;
  for (const entry of file.getTrackById(vt.id).mdia.minf.stbl.stsd.entries) {
    const box = entry as unknown as Record<string, { write(s: DataStream): void } | undefined>;
    const conf = box.avcC ?? box.hvcC ?? box.vpcC ?? box.av1C;
    if (conf) {
      const s = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
      conf.write(s);
      description = new Uint8Array(s.buffer, 8);
    }
  }
  const ts = vt.timescale;
  const first = Math.min(...samples.map((s) => s.cts));
  const frames = samples.map((s) => ({ data: s.data!, key: s.is_sync, us: Math.round(((s.cts - first) * 1e6) / ts), dur: Math.round((s.duration * 1e6) / ts) }));
  const length = Math.max(...frames.map((f) => f.us + f.dur));
  return { mux, codec: c, width: vt.video.width, height: vt.video.height, ...(description ? { description } : {}), frames, length };
}

/* WebM (MediaRecorder) ----------------------------------------------------------------------------------------- */

const ID = {
  segment: 0x18538067,
  info: 0x1549a966,
  timecodeScale: 0x2ad7b1,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackNumber: 0xd7,
  trackType: 0x83,
  codecId: 0x86,
  video: 0xe0,
  pixelWidth: 0xb0,
  pixelHeight: 0xba,
  cluster: 0x1f43b675,
  timecode: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
  referenceBlock: 0xfb,
} as const;
/** Masters read through (their children are scanned in place, so an unknown size does not matter). */
const THROUGH = new Set<number>([ID.segment, ID.info, ID.tracks, ID.trackEntry, ID.video, ID.cluster, ID.blockGroup]);

function vint(b: Uint8Array, at: number, keepMarker: boolean): { value: number; len: number; unknown: boolean } | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8 || at + len > b.length) return null;
  let value = keepMarker ? first : first & (0xff >> len);
  let ones = value === (0xff >> len);
  for (let i = 1; i < len; i++) {
    value = value * 256 + b[at + i]!;
    if (b[at + i] !== 0xff) ones = false;
  }
  return { value, len, unknown: !keepMarker && ones };
}

const uint = (b: Uint8Array, at: number, n: number) => {
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 256 + b[at + i]!;
  return v;
};

/** The VP9 profile from a key frame's first byte (8-bit profile 0 for MediaRecorder; 10-bit only from profile 2). */
function vp9Codec(key: Uint8Array | undefined, width: number, height: number): string {
  const byte = key?.[0] ?? 0;
  const profile = ((byte >> 5) & 1) | (((byte >> 4) & 1) << 1);
  const level = width * height > 1280 * 720 ? 41 : 31;
  return `vp09.0${profile}.${level}.${profile >= 2 ? '10' : '08'}`;
}

function webmClip(bytes: ArrayBuffer): Clip | null {
  const b = new Uint8Array(bytes);
  let scale = 1_000_000; // nanoseconds per timecode tick
  let cluster = 0;
  let videoTrack = -1;
  let codecId = '';
  let width = 0;
  let height = 0;
  let entry: { n: number; type: number; codec: string; w: number; h: number } | null = null;
  const raw: { data: Uint8Array; key: boolean; tick: number }[] = [];
  let lastGroupBlock: { key: boolean } | null = null;
  const closeEntry = () => {
    if (entry && entry.type === 1 && videoTrack < 0) {
      videoTrack = entry.n;
      codecId = entry.codec;
      width = entry.w;
      height = entry.h;
    }
    entry = null;
  };
  let at = 0;
  while (at < b.length) {
    const id = vint(b, at, true);
    if (!id) break;
    const size = vint(b, at + id.len, false);
    if (!size) break;
    const body = at + id.len + size.len;
    const end = size.unknown ? b.length : body + size.value;
    if (end > b.length && !size.unknown) {
      // A recording cut short: keep what was read.
      if (id.value !== ID.cluster) break;
    }
    if (id.value === ID.trackEntry) {
      closeEntry();
      entry = { n: -1, type: 0, codec: '', w: 0, h: 0 };
    }
    if (id.value === ID.cluster || id.value === ID.tracks) closeEntry();
    // A new group starts with no block of its own yet.
    if (id.value === ID.blockGroup) lastGroupBlock = null;
    if (THROUGH.has(id.value)) {
      at = body;
      continue;
    }
    switch (id.value) {
      case ID.timecodeScale:
        scale = uint(b, body, size.value);
        break;
      case ID.trackNumber:
        if (entry) entry.n = uint(b, body, size.value);
        break;
      case ID.trackType:
        if (entry) entry.type = uint(b, body, size.value);
        break;
      case ID.codecId:
        if (entry) entry.codec = new TextDecoder().decode(b.subarray(body, end)).replace(/\0+$/, '');
        break;
      case ID.pixelWidth:
        if (entry) entry.w = uint(b, body, size.value);
        break;
      case ID.pixelHeight:
        if (entry) entry.h = uint(b, body, size.value);
        break;
      case ID.timecode:
        cluster = uint(b, body, size.value);
        break;
      case ID.simpleBlock:
      case ID.block: {
        const tn = vint(b, body, false);
        if (!tn) return null;
        if (tn.value === videoTrack) {
          const rel = ((b[body + tn.len]! << 8) | b[body + tn.len + 1]!) << 16 >> 16;
          const flags = b[body + tn.len + 2]!;
          if (flags & 0x06) return null; // laced video frames: not made by MediaRecorder
          const frame = { data: b.slice(body + tn.len + 3, Math.min(end, b.length)), key: id.value === ID.simpleBlock ? (flags & 0x80) !== 0 : true, tick: cluster + rel };
          raw.push(frame);
          if (id.value === ID.block) lastGroupBlock = frame;
        }
        break;
      }
      case ID.referenceBlock:
        if (lastGroupBlock) lastGroupBlock.key = false;
        break;
      default:
        break;
    }
    at = size.unknown ? body : end;
  }
  closeEntry();
  if (videoTrack < 0 || !raw.length || !width || !height) return null;
  const mux = codecId === 'V_VP9' ? 'vp9' : codecId === 'V_AV1' ? 'av1' : null;
  if (!mux) return null;
  raw.sort((p, q) => p.tick - q.tick);
  const t0 = raw[0]!.tick;
  const us = (tick: number) => Math.round(((tick - t0) * scale) / 1000);
  const frames: Frame[] = raw.map((f, i) => {
    const next = raw[i + 1];
    const gap = next ? us(next.tick) - us(f.tick) : 0;
    return { data: f.data, key: f.key, us: us(f.tick), dur: Math.max(0, gap) };
  });
  // The last frame lasts as long as the one before it.
  if (frames.length > 1) frames[frames.length - 1]!.dur = frames[frames.length - 2]!.dur || 33_333;
  else frames[0]!.dur = 33_333;
  const last = frames[frames.length - 1]!;
  const codec = mux === 'vp9' ? vp9Codec(frames.find((f) => f.key)?.data, width, height) : 'av01.0.04M.08';
  return { mux, codec, width, height, frames, length: last.us + last.dur };
}

/** Reads one clip of either kind; null if its picture can't be copied. */
export function readClip(bytes: ArrayBuffer): Clip | null {
  const head = new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength));
  if (String.fromCharCode(...head.subarray(4, 8)) === 'ftyp') return mp4Clip(bytes);
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return webmClip(bytes);
  return null;
}

const same = (a?: Uint8Array, z?: Uint8Array) => (!a && !z) || (!!a && !!z && a.length === z.length && a.every((v, i) => v === z[i]));

/** Whether these clips can share one picture track. */
export function joinable(clips: Clip[]): boolean {
  const a = clips[0];
  return !!a && clips.every((c) => c.mux === a.mux && c.width === a.width && c.height === a.height && same(c.description, a.description) && c.frames[0]?.key === true);
}

/**
 * One MP4 from the clips, in order, on the device. Null when the pictures can't share a track or the browser can't
 * write the sound; then the clips go to YuhShi's server to be joined, as before.
 */
export async function joinOnDevice(blobs: Blob[]): Promise<{ blob: Blob; seconds: number } | null> {
  if (!blobs.length || !canEditVideo()) return null;
  const bytes = await Promise.all(blobs.map((b) => b.arrayBuffer()));
  const clips = bytes.map(readClip);
  if (clips.some((c) => !c)) return null;
  const list = clips as Clip[];
  if (!joinable(list)) return null;
  const first = list[0]!;

  // The sound of each clip, at one rate, each lasting exactly as long as its picture (silence where a clip has none).
  const sr = 48000;
  const parts: AudioBuffer[] = [];
  for (const raw of bytes) {
    try {
      parts.push(await new OfflineAudioContext(2, 1, sr).decodeAudioData(raw.slice(0)));
    } catch {
      parts.push(new AudioBuffer({ length: 1, numberOfChannels: 1, sampleRate: sr }));
    }
  }
  const channels = Math.max(1, ...parts.map((p) => p.numberOfChannels));
  const lengths = list.map((c) => Math.round((c.length / 1e6) * sr));
  const total = lengths.reduce((n, l) => n + l, 0);
  const hasSound = parts.some((p) => p.length > 1);
  const sound = hasSound ? Array.from({ length: Math.min(2, channels) }, () => new Float32Array(total)) : null;
  if (sound) {
    let off = 0;
    parts.forEach((p, i) => {
      for (let c = 0; c < sound.length; c++) {
        const src = p.getChannelData(Math.min(c, p.numberOfChannels - 1));
        sound[c]!.set(src.subarray(0, Math.min(src.length, lengths[i]!)), off);
      }
      off += lengths[i]!;
    });
  }
  const aenc = sound ? await audioEncoderConfig(sound.length, sr) : null;
  if (sound && !aenc) return null;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: first.mux, width: first.width, height: first.height },
    ...(aenc ? { audio: { codec: aenc.mux, numberOfChannels: sound!.length, sampleRate: sr } } : {}),
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  const decoderConfig: VideoDecoderConfig = {
    codec: first.codec,
    codedWidth: first.width,
    codedHeight: first.height,
    colorSpace: COLOUR,
    ...(first.description ? { description: first.description } : {}),
  };
  let offset = 0;
  let firstChunk = true;
  for (const clip of list) {
    for (const f of clip.frames) {
      muxer.addVideoChunkRaw(f.data, f.key ? 'key' : 'delta', offset + f.us, f.dur, firstChunk ? { decoderConfig } : undefined);
      firstChunk = false;
    }
    offset += clip.length;
  }
  if (aenc && sound) {
    let failed = false;
    const enc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: () => (failed = true) });
    enc.configure(aenc.config);
    const block = 1024;
    for (let at = 0; at < total && !failed; at += block) {
      const n = Math.min(block, total - at);
      const planar = new Float32Array(n * sound.length);
      sound.forEach((ch, c) => planar.set(ch.subarray(at, at + n), c * n));
      const data = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: sound.length, timestamp: Math.round((at / sr) * 1e6), data: planar });
      enc.encode(data);
      data.close();
      if (enc.encodeQueueSize > 20) await new Promise((r) => setTimeout(r, 0));
    }
    await enc.flush().catch(() => (failed = true));
    enc.close();
    if (failed) return null;
  }
  muxer.finalize();
  return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), seconds: offset / 1e6 };
}
