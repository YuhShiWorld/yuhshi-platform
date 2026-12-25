import { createFile, DataStream, Endianness, MP4BoxBuffer, type Movie, type Sample } from 'mp4box';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { create } from '@yuhshi/registers';
import { openBackdrop } from '../backdrop';
import { FramePainter, loadFlags, loadLogos, loadPicture, outputSize, type BurnCaptions, type Layout, type MarkDraw } from './paint';
import { measure, exportPlan } from '@yuhshi/loudness';
import { HdrToSdr, isHdr } from './hdr';
import { measurePixels, type Measure } from './enhance';

// The editor reaches the painter through this module, so the whole engine loads as one piece, only when needed.
export { FramePainter, outputSize, HdrToSdr };
import { croppedSize, mixSound, playLength, quietGain, startVideoEdit, turnedView, type VideoEdit } from './timeline';
import { rights } from '@yuhshi/registers/rights';

/**
 * Makes the finished video in the browser (L27, W6.4): reads the original with mp4box.js, decodes each kept part with
 * WebCodecs, paints every frame through the one painter (colour, text and, when saving, the moving Orbit Mark),
 * encodes H.264 (or VP9 or AV1 where H.264 is missing) and writes a fresh MP4 with mp4-muxer. Nothing from the
 * original file is copied over: no location, device or other data can survive. Sound is trimmed, sped or slowed
 * with its pitch kept, or left out.
 */
const OUT = create.editor.video.output;

export type Progress = (done: number) => void;
export interface Original {
  seconds: number;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  /** Recorded in HDR (HLG or PQ): always made again in normal colour, even when nothing else changes. */
  hdr: boolean;
}
export type Problem = 'unsupported' | 'unreadable' | 'failed';

interface Read {
  info: Original;
  video: { samples: Sample[]; timescale: number; config: VideoDecoderConfig };
  audio: AudioBuffer | null;
}

/** Whether this browser can edit and save videos (WebCodecs and WebGL). */
export function canEditVideo(): boolean {
  return typeof window !== 'undefined' && 'VideoDecoder' in window && 'VideoEncoder' in window && !!document.createElement('canvas').getContext('webgl');
}

function description(file: ReturnType<typeof createFile>, id: number): Uint8Array | undefined {
  const trak = file.getTrackById(id);
  for (const entry of trak.mdia.minf.stbl.stsd.entries) {
    const box = (entry as unknown as Record<string, { write(s: DataStream): void } | undefined>);
    const config = box.avcC ?? box.hvcC ?? box.vpcC ?? box.av1C;
    if (config) {
      const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
      config.write(stream);
      return new Uint8Array(stream.buffer, 8);
    }
  }
  return undefined;
}

/** Reads an MP4 (or iPhone MOV) original: its picture track, upright size and length, and its sound. */
export async function readOriginal(blob: Blob): Promise<Read | Problem> {
  if (!canEditVideo()) return 'unsupported';
  const bytes = await blob.arrayBuffer();
  // Only MP4 and phone MOV files (an "ftyp" box first) can be read here; WebM is sent as chosen.
  const head = new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength));
  if (String.fromCharCode(...head.subarray(4, 8)) !== 'ftyp') return 'unsupported';
  const file = createFile();
  const samples = new Map<number, Sample[]>();
  let movie: Movie | null = null;
  try {
    file.onReady = (m: Movie) => {
      movie = m;
      for (const t of m.tracks) file.setExtractionOptions(t.id, null, { nbSamples: t.nb_samples });
      file.start();
    };
    file.onSamples = (id: number, _u: unknown, list: Sample[]) => samples.set(id, [...(samples.get(id) ?? []), ...list]);
    file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(bytes, 0));
    file.flush();
  } catch {
    return 'unreadable';
  }
  const m = movie as Movie | null;
  const vt = m?.videoTracks[0];
  if (!m || !vt?.video) return 'unreadable';
  const codec = vt.codec.startsWith('vp08') ? 'vp8' : vt.codec;
  const config: VideoDecoderConfig = { codec, codedWidth: vt.video.width, codedHeight: vt.video.height, ...(description(file, vt.id) ? { description: description(file, vt.id) } : {}) };
  try {
    if (!(await VideoDecoder.isConfigSupported(config)).supported) return 'unsupported';
  } catch {
    return 'unsupported';
  }
  // The track's matrix says how far the phone turned the picture (16.16 fixed point).
  const mx = (vt as unknown as { matrix?: number[] }).matrix ?? [65536, 0, 0, 0, 65536, 0];
  const deg = ((Math.round((Math.atan2(mx[1]!, mx[0]!) * 180) / Math.PI / 90) * 90) % 360 + 360) % 360;
  const rotation = deg as Original['rotation'];
  const turned = rotation % 180 === 90;
  let audio: AudioBuffer | null = null;
  if (m.audioTracks.length) {
    try {
      audio = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes.slice(0));
    } catch {
      audio = null;
    }
  }
  const hdr = await firstFrameIsHdr(config, samples.get(vt.id) ?? [], vt.timescale);
  return {
    info: { seconds: vt.duration / vt.timescale, width: turned ? vt.video.height : vt.video.width, height: turned ? vt.video.width : vt.video.height, rotation, hdr },
    video: { samples: samples.get(vt.id) ?? [], timescale: vt.timescale, config },
    audio,
  };
}

/** Decodes the first key frame to read its colours: the file's own description is not always there. */
async function firstFrameIsHdr(config: VideoDecoderConfig, samples: Sample[], timescale: number): Promise<boolean> {
  const first = samples.find((s) => s.is_sync && s.data);
  if (!first) return false;
  return new Promise<boolean>((resolve) => {
    let answered = false;
    const answer = (v: boolean) => {
      if (answered) return;
      answered = true;
      resolve(v);
    };
    try {
      const d = new VideoDecoder({
        output: (frame) => {
          answer(isHdr(frame.colorSpace));
          frame.close();
        },
        error: () => answer(false),
      });
      d.configure(config);
      d.decode(new EncodedVideoChunk({ type: 'key', timestamp: Math.round((first.cts * 1e6) / timescale), data: first.data! }));
      void d.flush().catch(() => answer(false)).finally(() => {
        answer(false);
        if (d.state !== 'closed') d.close();
      });
    } catch {
      answer(false);
    }
  });
}

const CODECS: { codec: string; mux: 'avc' | 'vp9' | 'av1' }[] = [
  { codec: 'avc1.4d0028', mux: 'avc' },
  { codec: 'avc1.42001f', mux: 'avc' },
  { codec: 'vp09.00.31.08', mux: 'vp9' },
  { codec: 'av01.0.04M.08', mux: 'av1' },
];

async function videoEncoderConfig(width: number, height: number, bitrate: number) {
  for (const c of CODECS) {
    const config: VideoEncoderConfig = { codec: c.codec, width, height, bitrate, framerate: OUT.fps, latencyMode: 'quality', ...(c.mux === 'avc' ? { avc: { format: 'avc' as const } } : {}) };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, mux: c.mux };
    } catch {
      // Try the next codec.
    }
  }
  return null;
}

export async function audioEncoderConfig(channels: number, sampleRate: number) {
  for (const c of [{ codec: 'mp4a.40.2', mux: 'aac' as const }, { codec: 'opus', mux: 'opus' as const }]) {
    const config: AudioEncoderConfig = { codec: c.codec, numberOfChannels: channels, sampleRate, bitrate: OUT.audioKbps * 1000 };
    try {
      if ((await AudioEncoder.isConfigSupported(config)).supported) return { config, mux: c.mux };
    } catch {
      // Try the next codec.
    }
  }
  return null;
}

/**
 * Changes how long a sound lasts without changing its pitch (overlap-add with soft windows), for 0.5× to 2×.
 * Good enough for voices and street sounds; music is never exported unless cleared (L22).
 */
export function stretch(input: Float32Array, speed: number): Float32Array {
  if (speed === 1) return input;
  const size = 2048;
  const hopOut = size / 2;
  const hopIn = Math.round(hopOut * speed);
  const frames = Math.max(1, Math.ceil((input.length - size) / hopIn) + 1);
  const out = new Float32Array(frames * hopOut + size);
  const weight = new Float32Array(out.length);
  const win = new Float32Array(size).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)));
  for (let f = 0; f < frames; f++) {
    const a = f * hopIn;
    const b = f * hopOut;
    for (let i = 0; i < size; i++) {
      const v = input[a + i] ?? 0;
      out[b + i] = out[b + i]! + v * win[i]!;
      weight[b + i] = weight[b + i]! + win[i]!;
    }
  }
  const length = Math.round(input.length / speed);
  const result = new Float32Array(length);
  for (let i = 0; i < length; i++) result[i] = weight[i]! > 1e-3 ? out[i]! / weight[i]! : 0;
  return result;
}

/** The kept sound, part by part, at the chosen speed, with silence for the end card. */
export function editedSound(audio: AudioBuffer, e: VideoEdit, tailSeconds: number): Float32Array[] {
  const sr = audio.sampleRate;
  const channels = Math.min(2, audio.numberOfChannels);
  const out: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) {
    const data = audio.getChannelData(ch);
    // Silenced ranges (the copyright check's fixes) are taken out of the original before it is cut into parts.
    const quiet = e.quiet ?? [];
    const own = quiet.length ? data.map((v, i) => v * quietGain(quiet, i / sr, rights.fixes.fadeSeconds)) : data;
    const pieces = e.parts.map((p) => stretch(own.subarray(Math.floor(p.start * sr), Math.min(own.length, Math.ceil(p.end * sr))), e.speed));
    const total = pieces.reduce((n, x) => n + x.length, 0) + Math.round(tailSeconds * sr);
    const joined = new Float32Array(total);
    let at = 0;
    for (const x of pieces) {
      joined.set(x, at);
      at += x.length;
    }
    out.push(joined);
  }
  return out;
}

const wait = () => new Promise((r) => setTimeout(r, 0));

/**
 * Even volume for a saved or shared file (registers/video.v1.json loudness): the video's own sound turned down to
 * -14 LUFS when it is louder (never up), and YuhShi's audio logo set a little under it (owner 2026-12-03). Both are
 * measured to ITU-R BS.1770-4, the same measure the server and every player use. Linear gains.
 */
export function exportGains(sound: Float32Array[] | null, closing: Float32Array, sr: number, seconds: number): { video: number; closing: number } {
  const end = Math.round(seconds * sr);
  const own = measure([closing], sr).integrated;
  const video = sound ? measure(sound.map((c) => c.subarray(0, Math.min(end, c.length))), sr).integrated : null;
  const plan = exportPlan(video, own);
  return { video: 10 ** (plan.videoGainDb / 20), closing: 10 ** (plan.closingGainDb / 20) };
}

/**
 * An added sound (library track, a file from the phone or a recorded voice) decoded at the video's sample rate, cut
 * to `maxSeconds`. Null when it can't be read.
 */
export async function decodeSound(blob: Blob, sampleRate: number, maxSeconds = create.editor.video.maxSeconds): Promise<Float32Array[] | null> {
  try {
    const ctx = new OfflineAudioContext(2, 1, sampleRate);
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const n = Math.min(buf.length, Math.round(maxSeconds * sampleRate));
    return Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, ch) => buf.getChannelData(ch).slice(0, n));
  } catch {
    return null;
  }
}

/** The closing card's sound, decoded at the video's sample rate (mono), or null when it can't be loaded. */
async function closingSound(sampleRate: number): Promise<Float32Array | null> {
  try {
    const res = await fetch(create.mark.endCard.sound.web);
    if (!res.ok) return null;
    const ctx = new OfflineAudioContext(1, 1, sampleRate);
    const buf = await ctx.decodeAudioData(await res.arrayBuffer());
    return buf.getChannelData(0).slice();
  } catch {
    return null;
  }
}

/**
 * Renders the edit to a fresh MP4. With `mark`, the moving Orbit Mark is drawn on every frame and the end card is
 * added (saving, L22); without it the video is clean (sending: in-app playback never shows the mark).
 */
export async function renderVideo(
  src: Read,
  e: VideoEdit,
  opts: { lite: boolean; added?: Blob | null; mark?: (MarkDraw & { address?: boolean }) | null; onProgress?: Progress; out?: { width: number; height: number }; layout?: Layout; captions?: BurnCaptions | null; kbps?: number; signal?: AbortSignal },
): Promise<{ blob: Blob; seconds: number } | Problem> {
  const { info, video } = src;
  // Stopped by the person (a second tap on Save, owner 2026-12-11): the work ends at the next frame and nothing is made.
  const stopped = () => opts.signal?.aborted === true;
  // A crop makes the result the kept part's shape; Share Out's own shapes (`out`, `layout`) never crop again.
  const crop = !opts.out && !opts.layout ? e.crop : null;
  // The person's own turn (owner, 2026-12-15) on top of the phone's.
  const view = turnedView(info, e);
  const kept = croppedSize(view.width, view.height, crop);
  const size = opts.out ?? outputSize(kept.width, kept.height, OUT.shortSidePx);
  const kbps = opts.kbps ?? (opts.lite ? OUT.videoKbpsLite : OUT.videoKbps);
  const venc = await videoEncoderConfig(size.width, size.height, kbps * 1000);
  if (!venc) return 'unsupported';
  const tail = opts.mark ? create.mark.endCard.seconds : 0;
  const sr = src.audio?.sampleRate ?? 48000;
  // The video's own sound (muted, or at its volume) and the added sound mixed in, over the video and its end card.
  const own = e.sound && src.audio && e.volume > 0 ? editedSound(src.audio, e, tail) : null;
  const extra = e.added && opts.added && e.added.volume > 0 ? await decodeSound(opts.added, sr) : null;
  let sound = own && !extra && e.volume === 1 ? own : mixSound(own, e.volume, extra, e.added?.volume ?? 0, Math.round((playLength(e) + tail) * sr), e.added?.kind === 'library', { sampleRate: sr, fadeIn: e.added?.fadeIn, fadeOut: e.added?.fadeOut, duck: e.added?.duck });
  // The closing card's sound (YuhShi's sonic stamp, and the spoken name once it is recorded) plays over it, also
  // when the video itself has no sound.
  if (opts.mark) {
    const closing = await closingSound(sr);
    if (closing) {
      const length = Math.round((playLength(e) + tail) * sr);
      const gains = exportGains(sound, closing, sr, playLength(e));
      if (sound && gains.video < 1) for (const ch of sound) for (let i = 0; i < ch.length; i++) ch[i]! *= gains.video;
      const gain = gains.closing;
      if (!sound) sound = [new Float32Array(length)];
      const at = Math.round((playLength(e) + create.mark.endCard.sound.startSeconds) * sr);
      for (const ch of sound) {
        for (let i = 0; i < closing.length && at + i < ch.length; i++) ch[at + i] = Math.max(-1, Math.min(1, ch[at + i]! + closing[i]! * gain));
      }
    }
  }
  const aenc = sound ? await audioEncoderConfig(sound.length, sr) : null;
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: venc.mux, width: size.width, height: size.height },
    ...(aenc ? { audio: { codec: aenc.mux, numberOfChannels: sound!.length, sampleRate: sr } } : {}),
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let failed = false;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: () => (failed = true) });
  encoder.configure(venc.config);
  const painter = new FramePainter(size.width, size.height, opts.layout, crop);
  if (opts.captions) painter.burnCaptions(opts.captions);
  // The logo, the flags (both people's, on a YuhShi only) and the
  // saver's own profile picture for the Creator Label.
  const images = opts.mark
    ? await (async () => {
        const picture = await loadPicture(opts.mark!.pictureUri);
        return {
          ...(await loadLogos()),
          flags: await loadFlags(opts.mark!.codes ?? []),
          ...(picture ? { picture } : {}),
        };
      })()
    : undefined;
  // Another background: every frame goes through the one painter first, in order (registers/lenses.v1.json `backs`).
  const back = await openBackdrop(e.lens, true);
  if (back === 'unavailable') return encoder.close(), 'failed';
  const total = playLength(e) + tail;
  const step = 1 / OUT.fps;
  let next = 0;
  let count = 0;
  // HDR frames (HLG or PQ) go through YuhShi's own conversion to normal colour, in order, before painting.
  let hdr: HdrToSdr | null = null;
  let chain: Promise<void> = Promise.resolve();
  let inFlight = 0;
  const encode = (canvas: HTMLCanvasElement, t: number) => {
    const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6), duration: Math.round(step * 1e6) });
    encoder.encode(frame, { keyFrame: count % (OUT.fps * 2) === 0 });
    frame.close();
    count += 1;
  };

  // Each part in the order chosen: decode from the key frame before it, paint the frames inside it.
  for (let index = 0; index < e.parts.length && !failed && !stopped(); index++) {
    const part = e.parts[index]!;
    const before = e.parts.slice(0, index).reduce((n, q) => n + (q.end - q.start), 0);
    const ts = video.timescale;
    let startAt = 0;
    video.samples.forEach((s, i) => {
      if (s.is_sync && s.cts / ts <= part.start + 1e-6) startAt = i;
    });
    const decoder = new VideoDecoder({
      output: (frame) => {
        const t = frame.timestamp / 1e6;
        if (!stopped() && t >= part.start - 1e-6 && t < part.end - 1e-6) {
          const out = (before + (t - part.start)) / e.speed;
          // At most 30 frames a second: faster speeds skip frames, slower ones hold them longer.
          if (out >= next - step / 4) {
            next = Math.max(next, out - step / 4) + step;
            const draw = (source: TexImageSource, rotation: number = view.rotation) => {
              encode(painter.paint(source, rotation, e, out, opts.mark ? { ...opts.mark, seconds: playLength(e) } : null, images), out);
              opts.onProgress?.(Math.min(0.99, out / total));
            };
            const bright = isHdr(frame.colorSpace);
            if (!bright && !back) {
              draw(frame);
              frame.close();
            } else {
              inFlight += 1;
              chain = chain.then(async () => {
                try {
                  if (bright) hdr ??= new HdrToSdr();
                  const seen = (bright ? await hdr!.convert(frame) : null) ?? frame;
                  if (back) {
                    // The part of the frame that is shown, upright.
                    const own = seen === frame;
                    const from = { x: 0, y: 0, w: own ? frame.displayWidth : (seen as HTMLCanvasElement).width, h: own ? frame.displayHeight : (seen as HTMLCanvasElement).height };
                    const k = Math.min(1, (Math.min(size.width, size.height) * (crop ? 1 / Math.min(crop.w, crop.h) : 1)) / Math.min(from.w, from.h));
                    const turned = view.rotation % 180 !== 0;
                    await back.painter.paint(seen as CanvasImageSource, back.behind, { from, w: Math.round((turned ? from.h : from.w) * k), h: Math.round((turned ? from.w : from.h) * k), turn: view.rotation });
                    draw(back.painter.canvas, 0);
                  } else draw(seen);
                } catch {
                  failed = true;
                } finally {
                  frame.close();
                  inFlight -= 1;
                }
              });
            }
            return;
          }
        }
        frame.close();
      },
      error: () => (failed = true),
    });
    decoder.configure(video.config);
    for (let i = startAt; i < video.samples.length && !failed && !stopped(); i++) {
      const s = video.samples[i]!;
      if (s.cts / ts > part.end + 0.5 && s.is_sync) break;
      decoder.decode(new EncodedVideoChunk({ type: s.is_sync ? 'key' : 'delta', timestamp: Math.round((s.cts * 1e6) / ts), duration: Math.round((s.duration * 1e6) / ts), data: s.data! }));
      while (decoder.decodeQueueSize > 6 || encoder.encodeQueueSize > 6 || inFlight > 4) await wait();
    }
    await decoder.flush().catch(() => (failed = true));
    await chain;
    decoder.close();
  }
  // The end card (saving only).
  if (opts.mark && images && !failed) {
    const start = playLength(e);
    for (let t = 0; t < tail && !stopped(); t += step) {
      encode(painter.endCard(t / tail, opts.mark, images), start + t);
      opts.onProgress?.(Math.min(0.99, (start + t) / total));
      while (encoder.encodeQueueSize > 6) await wait();
    }
  }
  if (stopped()) {
    encoder.close();
    return 'failed';
  }
  await encoder.flush().catch(() => (failed = true));
  encoder.close();

  if (aenc && sound && !failed) {
    const audioEncoder = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: () => (failed = true) });
    audioEncoder.configure(aenc.config);
    const block = 1024;
    for (let at = 0; at < sound[0]!.length && !failed && !stopped(); at += block) {
      const n = Math.min(block, sound[0]!.length - at);
      const planar = new Float32Array(n * sound.length);
      sound.forEach((ch, c) => planar.set(ch.subarray(at, at + n), c * n));
      const data = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: sound.length, timestamp: Math.round((at / sr) * 1e6), data: planar });
      audioEncoder.encode(data);
      data.close();
      if (audioEncoder.encodeQueueSize > 20) await wait();
    }
    await audioEncoder.flush().catch(() => (failed = true));
    audioEncoder.close();
  }
  if (failed || stopped() || count === 0) return 'failed';
  muxer.finalize();
  opts.onProgress?.(1);
  return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), seconds: total };
}

/**
 * Measures a few frames for Enhance (the times are seconds into the original), on a hidden player of its own so
 * the preview keeps playing. HDR frames are measured after YuhShi's conversion, as they will look.
 */
export async function measureForEnhance(url: string, times: number[], hdr: boolean, shortSide: number): Promise<Measure | null> {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.src = url;
  const conv = hdr ? new HdrToSdr() : null;
  try {
    await new Promise<void>((ok, no) => {
      v.onloadeddata = () => ok();
      v.onerror = () => no(new Error('load'));
    });
    const size = outputSize(v.videoWidth, v.videoHeight, shortSide);
    const c = document.createElement('canvas');
    c.width = size.width;
    c.height = size.height;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const all = new Uint8ClampedArray(size.width * size.height * 4 * times.length);
    for (const [i, t] of times.entries()) {
      v.currentTime = t;
      await new Promise<void>((ok) => (v.onseeked = () => ok()));
      let source: CanvasImageSource = v;
      let frame: VideoFrame | null = null;
      if (conv) {
        frame = new VideoFrame(v);
        source = (await conv.convert(frame)) ?? v;
      }
      ctx.drawImage(source, 0, 0, size.width, size.height);
      frame?.close();
      all.set(ctx.getImageData(0, 0, size.width, size.height).data, i * size.width * size.height * 4);
    }
    return measurePixels(all);
  } catch {
    return null;
  } finally {
    v.removeAttribute('src');
    v.load();
  }
}

/**
 * The light copy for Data Saver viewers (360p), made from the finished video: same picture, same length, smaller.
 * Null when this browser can't make it (the post then goes without one, as before).
 */
export async function makeSmallCopy(video: Blob): Promise<{ blob: Blob; width: number; height: number } | null> {
  const read = await readOriginal(video);
  if (typeof read === 'string') return null;
  const small = OUT.smallCopy;
  const size = outputSize(read.info.width, read.info.height, small.shortSidePx);
  const out = await renderVideo(read, startVideoEdit(read.info.seconds), { lite: false, out: size, kbps: small.videoKbps });
  return typeof out === 'string' ? null : { blob: out.blob, ...size };
}
