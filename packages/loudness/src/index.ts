/**
 * Even volume (registers/video.v1.json loudness): how loud a sound is, measured the international way (ITU-R
 * BS.1770-4: K-weighting, 400 ms blocks every 100 ms, an absolute gate at -70 LUFS and a relative gate 10 LU under),
 * and the rules every YuhShi player and every saved or shared file follow. Pure, so the server, the web app and
 * phones measure the same sound the same way.
 */
import { video } from '@yuhshi/registers/video';

export const LOUDNESS = video.loudness;

type Biquad = { b: [number, number, number]; a: [number, number] };

/** The two K-weighting filters for a sample rate: a high shelf (the head) and a high-pass (RLB). */
export function kWeighting(sampleRate: number): [Biquad, Biquad] {
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sampleRate);
  const Vh = 10 ** (G / 20);
  const Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q + K * K;
  const shelf: Biquad = {
    b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0],
    a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0],
  };
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / sampleRate);
  a0 = 1 + K / Q + K * K;
  const highPass: Biquad = { b: [1, -2, 1], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  return [shelf, highPass];
}

function filter(x: Float32Array, f: Biquad): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    const o = f.b[0] * v + f.b[1] * x1 + f.b[2] * x2 - f.a[0] * y1 - f.a[1] * y2;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = o;
    y[i] = o;
  }
  return y;
}

const toLufs = (power: number) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity);

export interface Measurement {
  /** Integrated loudness in LUFS, or null for silence. */
  integrated: number | null;
  /** Short-term loudness (3 s window) every `stepSeconds`, rounded to whole LUFS; silence is -70. */
  shortTerm: number[];
  stepSeconds: number;
  /** The highest sample, in dBFS (no oversampling). */
  peakDb: number;
}

/** Measures one sound (one or two channels, the same length). */
export function measure(channels: Float32Array[], sampleRate: number, stepSeconds = LOUDNESS.shortTermStepSeconds): Measurement {
  const [shelf, highPass] = kWeighting(sampleRate);
  const weighted = channels.map((c) => filter(filter(c, shelf), highPass));
  const n = channels[0]?.length ?? 0;
  // Running sums of squares per 100 ms step, from which 400 ms blocks and 3 s windows are built.
  const hop = Math.round(sampleRate * 0.1);
  const steps = Math.floor(n / hop);
  const stepPower: number[] = [];
  for (let s = 0; s < steps; s++) {
    let sum = 0;
    for (const w of weighted) for (let i = s * hop; i < (s + 1) * hop; i++) sum += w[i]! * w[i]!;
    stepPower.push(sum / hop);
  }
  const blockPower = (from: number, count: number) => {
    let sum = 0;
    for (let i = from; i < from + count; i++) sum += stepPower[i]!;
    return sum / count;
  };
  const blocks: number[] = [];
  for (let s = 0; s + 4 <= steps; s++) blocks.push(blockPower(s, 4));
  const loud = blocks.filter((p) => toLufs(p) > LOUDNESS.absoluteGateLufs);
  let integrated: number | null = null;
  if (loud.length) {
    const relative = toLufs(loud.reduce((a, b) => a + b, 0) / loud.length) - 10;
    const kept = loud.filter((p) => toLufs(p) > relative);
    integrated = kept.length ? toLufs(kept.reduce((a, b) => a + b, 0) / kept.length) : null;
  }
  const shortTerm: number[] = [];
  const every = Math.max(1, Math.round(stepSeconds / 0.1));
  for (let s = 0; s < steps; s += every) {
    const from = Math.max(0, s - 29);
    const v = toLufs(blockPower(from, s - from + 1));
    shortTerm.push(Number.isFinite(v) ? Math.max(-70, Math.round(v)) : -70);
  }
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]!));
  return { integrated: integrated === null ? null : Math.round(integrated * 10) / 10, shortTerm, stepSeconds: every * 0.1, peakDb: peak > 0 ? Math.round(20 * Math.log10(peak) * 10) / 10 : -Infinity };
}

/**
 * Playback: the change applied to a sound so everything plays at the same level. Loud sounds are turned down to the
 * target; quieter ones are left as their creator made them (never turned up).
 */
export function playbackGainDb(integrated: number | null): number {
  if (integrated === null) return 0;
  return Math.min(0, Math.round((LOUDNESS.targetLufs - integrated) * 10) / 10);
}

/** A gain in dB as a player volume between 0 and 1. */
export const volumeFor = (gainDb: number) => Math.min(1, Math.max(0, 10 ** (gainDb / 20)));

/**
 * Even volume while playing (on by default, the person can turn it off; never on music): after the turn-down above,
 * moments louder than the target by more than the threshold are gently brought down, so a sudden shout or bang
 * doesn't jump out. Smoothed between steps; never more than the register's largest cut. Returns dB (0 or less).
 */
export function steadyCutDb(t: number, shortTerm: readonly number[], stepSeconds: number, gainDb: number): number {
  if (!shortTerm.length) return 0;
  const E = LOUDNESS.evenVolume;
  const at = (i: number) => {
    const s = shortTerm[Math.max(0, Math.min(shortTerm.length - 1, i))]!;
    const over = s + gainDb - (LOUDNESS.targetLufs + E.thresholdLu);
    return over > 0 ? -Math.min(E.maxCutDb, over * E.ratio) : 0;
  };
  const k = t / stepSeconds;
  const i = Math.floor(k);
  const f = k - i;
  // Look slightly ahead so the cut has started by the time the loud moment arrives.
  return Math.min(at(i), at(i + 1) * f + at(i) * (1 - f), at(i + 1));
}

/**
 * Saving and sharing: the gain applied to the video's own sound in the file (turned down to the target, never up),
 * and the level of YuhShi's audio logo after it: a little under the video, between the register's floor and its
 * mastered level, and at a set level when the video has no sound.
 */
export function exportPlan(videoLufs: number | null, closingLufs: number | null): { videoGainDb: number; closingGainDb: number } {
  const C = LOUDNESS.closing;
  const videoGainDb = playbackGainDb(videoLufs);
  if (closingLufs === null) return { videoGainDb, closingGainDb: 0 };
  const out = videoLufs === null ? null : videoLufs + videoGainDb;
  const want = out === null ? C.silentVideoLufs : Math.min(C.maxLufs, Math.max(C.minLufs, out - C.underVideoLu));
  return { videoGainDb, closingGainDb: Math.min(0, Math.round((want - closingLufs) * 10) / 10) };
}
