/**
 * Making a sound of your own ring well (NOTICE; registers/notice.v1.json sounds.own): everything the editor does, as
 * plain sums on the sound itself. It runs on the device, never on YuhShi's server, and the chosen file never changes:
 * an edit is a list of choices, worked out again each time. Loudness is measured by the one measure (`@yuhshi/loudness`)
 * and peaks are held by YuhEdit's own limiter, so nothing crackles.
 */
import { measure } from '@yuhshi/loudness';
import { notice } from '@yuhshi/registers/notice';
import { softLimit } from '../create/video/timeline';

const OWN = notice.sounds.own;
export type TonePreset = 'clear' | 'soft' | 'noisy' | 'night' | 'speaker' | 'headphones';
export const TONE_PRESETS = notice.sounds.presets as TonePreset[];
export interface ToneEdit {
  /** Seconds in the chosen file. */
  start: number;
  end: number;
  /** 0 to 200, 100 as it is. */
  volume: number;
  fadeIn: boolean;
  fadeOut: boolean;
  rising: boolean;
  even: boolean;
  silence: boolean;
  noise: boolean;
  /** Decibels, -12 to 12. */
  bass: number;
  middle: number;
  treble: number;
  /** 50 to 200 percent. */
  speed: number;
  /** Times it plays; 0 is until answered, for calls. */
  repeat: 0 | 1 | 3;
  vibrate: boolean;
}
const PLAIN = { volume: 100, fadeIn: false, fadeOut: true, rising: false, even: true, silence: false, noise: false, bass: 0, middle: 0, treble: 0, speed: 100, repeat: 1 as const, vibrate: true };
/** How a new sound begins: its first part, at an even loudness. */
export const newTone = (seconds: number): ToneEdit => ({ ...PLAIN, start: 0, end: Math.min(seconds, OWN.maxSeconds) });

const PRESETS: Record<TonePreset, Partial<ToneEdit>> = {
  clear: { ...PLAIN, bass: -3, middle: 2, treble: 4, noise: true },
  soft: { ...PLAIN, volume: 60, fadeIn: true, treble: -5 },
  noisy: { ...PLAIN, volume: 170, bass: -4, middle: 5, treble: 2 },
  night: { ...PLAIN, volume: 45, rising: true, treble: -6 },
  // A small speaker plays no deep notes; the room they take goes to what can be heard.
  speaker: { ...PLAIN, volume: 130, bass: -8, middle: 3 },
  headphones: { ...PLAIN, volume: 55, fadeIn: true },
};
/** A ready choice changes how it sounds, never which part was cut or how often it plays. */
export const applyTonePreset = (e: ToneEdit, p: TonePreset): ToneEdit => ({ ...e, ...PRESETS[p], start: e.start, end: e.end, speed: e.speed, repeat: e.repeat, vibrate: e.vibrate, silence: e.silence });
export const tonePresetOf = (e: ToneEdit): TonePreset | null => TONE_PRESETS.find((p) => JSON.stringify(applyTonePreset(e, p)) === JSON.stringify(e)) ?? null;

/** The same sound, stronger where small speakers and ears are best (point 30); null when there is nothing left to raise. */
export const louder = (e: ToneEdit): ToneEdit | null => (e.volume >= PRESETS.noisy.volume! && e.middle >= PRESETS.noisy.middle! ? null : { ...applyTonePreset(e, 'noisy'), noise: e.noise, volume: Math.max(e.volume, PRESETS.noisy.volume!) });

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Moves an edge: never under the shortest or over the longest a ring may be; the other edge gives way at the longest. */
export function cutTo(e: ToneEdit, side: 'start' | 'end', to: number, seconds: number): ToneEdit {
  const round = (v: number) => Math.round(v * 100) / 100;
  if (side === 'start') {
    const start = round(clamp(to, 0, Math.max(0, seconds - OWN.minSeconds)));
    return { ...e, start, end: round(clamp(e.end, start + OWN.minSeconds, Math.min(seconds, start + OWN.maxSeconds))) };
  }
  const end = round(clamp(to, OWN.minSeconds, seconds));
  return { ...e, end, start: round(clamp(e.start, Math.max(0, end - OWN.maxSeconds), end - OWN.minSeconds)) };
}

type Sound = Float32Array[];
const eachOf = (s: Sound, f: (x: Float32Array) => Float32Array) => s.map(f);
const db = (x: number) => 10 ** (x / 20);

/** Faster is higher, slower is deeper, as on a tape. */
function atSpeed(x: Float32Array, percent: number): Float32Array {
  const r = percent / 100;
  if (r === 1) return x;
  const out = new Float32Array(Math.max(1, Math.floor(x.length / r)));
  for (let i = 0; i < out.length; i++) {
    const at = i * r;
    const a = Math.floor(at);
    out[i] = x[a]! + ((x[a + 1] ?? x[a]!) - x[a]!) * (at - a);
  }
  return out;
}

/** The level of every 10 ms, over all channels. */
function levels(s: Sound, sr: number): { win: number; of: Float32Array } {
  const win = Math.max(1, Math.round(sr / 100));
  const of = new Float32Array(Math.ceil(s[0]!.length / win));
  for (let w = 0; w < of.length; w++) {
    let sum = 0;
    const from = w * win;
    const to = Math.min(s[0]!.length, from + win);
    for (const x of s) for (let i = from; i < to; i++) sum += x[i]! * x[i]!;
    of[w] = Math.sqrt(sum / (Math.max(1, to - from) * s.length));
  }
  return { win, of };
}

/** Turns down what lies under the sound itself: the quietest tenth is the room, and 8 dB above it is still room. */
function lessNoise(s: Sound, sr: number): Sound {
  const { win, of } = levels(s, sr);
  const sorted = Float32Array.from(of).sort();
  const loud = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const gate = Math.min((sorted[Math.floor(sorted.length * 0.1)] ?? 0) * db(8), loud * db(-20));
  if (gate <= 0) return s;
  let g = 1;
  const gains = Float32Array.from(of, (l) => (g += ((l > gate ? 1 : 0.1) - g) * (l > gate ? 0.6 : 0.15)));
  return eachOf(s, (x) => Float32Array.from(x, (v, i) => {
    const at = i / win;
    const w = Math.floor(at);
    const a = gains[w]!;
    return v * (a + ((gains[w + 1] ?? a) - a) * (at - w));
  }));
}

/** Takes out silence longer than a breath (150 ms), and all of it at the two ends. */
function noSilence(s: Sound, sr: number): Sound {
  const { win, of } = levels(s, sr);
  const top = of.reduce((m, l) => Math.max(m, l), 0);
  if (top === 0) return s;
  const quiet = top * db(-45);
  const keep: number[] = [];
  let run = 0;
  let begun = false;
  let last = of.length - 1;
  while (last > 0 && of[last]! <= quiet) last--;
  for (let w = 0; w <= last; w++) {
    run = of[w]! <= quiet ? run + 1 : 0;
    begun ||= run === 0;
    if (begun && run <= 15) keep.push(w);
  }
  return eachOf(s, (x) => {
    const out = new Float32Array(keep.length * win);
    keep.forEach((w, i) => out.set(x.subarray(w * win, Math.min(x.length, (w + 1) * win)), i * win));
    return out;
  });
}

/** One step of an equaliser (the well-known Audio EQ Cookbook sums): deep, middle or high notes up or down. */
function eq(x: Float32Array, sr: number, kind: 'low' | 'mid' | 'high', gain: number): Float32Array {
  if (gain === 0) return x;
  const f = { low: 200, mid: 1200, high: 4000 }[kind];
  const A = 10 ** (gain / 40);
  const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * (kind === 'mid' ? 0.8 : Math.SQRT1_2));
  const q = 2 * Math.sqrt(A) * al;
  let b: number[];
  let a: number[];
  if (kind === 'mid') [b, a] = [[1 + al * A, -2 * c, 1 - al * A], [1 + al / A, -2 * c, 1 - al / A]];
  else {
    const s = kind === 'low' ? 1 : -1;
    b = [A * (A + 1 - s * (A - 1) * c + q), s * 2 * A * (A - 1 - s * (A + 1) * c), A * (A + 1 - s * (A - 1) * c - q)];
    a = [A + 1 + s * (A - 1) * c + q, s * -2 * (A - 1 + s * (A + 1) * c), A + 1 + s * (A - 1) * c - q];
  }
  const [b0, b1, b2, a1, a2] = [b[0]! / a[0]!, b[1]! / a[0]!, b[2]! / a[0]!, a[1]! / a[0]!, a[2]! / a[0]!];
  const out = new Float32Array(x.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i]! + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x[i]!, y1, y];
    out[i] = y;
  }
  return out;
}

/** The finished sound, once through. `sound` stays as it was. */
export function renderTone(sound: Sound, sr: number, e: ToneEdit): Sound {
  let s = eachOf(sound, (x) => x.slice(Math.round(e.start * sr), Math.max(Math.round(e.start * sr) + 1, Math.round(e.end * sr))));
  if (e.noise) s = lessNoise(s, sr);
  if (e.silence) s = noSilence(s, sr);
  s = eachOf(s, (x) => eq(eq(eq(atSpeed(x, e.speed), sr, 'low', e.bass), sr, 'mid', e.middle), sr, 'high', e.treble));
  let gain = e.volume / 100;
  if (e.even) {
    // Very short sounds have no loudness of their own to measure: their highest point stands in.
    const m = measure(s, sr);
    const by = m.integrated !== null ? notice.sounds.targetLufs - m.integrated : Number.isFinite(m.peakDb) ? -3 - m.peakDb : 0;
    gain *= db(clamp(by, -40, 30));
  }
  const n = s[0]!.length;
  const edge = Math.min(n / 3, sr * 0.8);
  // Even without a fade the ends never click.
  const tiny = Math.min(n / 4, sr * 0.005);
  return eachOf(s, (x) => softLimit(Float32Array.from(x, (v, i) => {
    const step = e.rising ? 0.25 + 0.25 * Math.min(3, Math.floor((i / n) * 4)) : 1;
    const inn = Math.min(1, i / (e.fadeIn ? edge : tiny));
    const out = Math.min(1, (n - 1 - i) / (e.fadeOut ? edge : tiny));
    return v * gain * step * inn * out;
  })));
}

/**
 * Two sounds as one (point 25), such as a spoken name before a bell: each at the same loudness, with no click where they
 * meet. The two that were joined stay as they were.
 */
export function joinSounds(first: Sound, second: Sound, sr: number): Sound {
  const [a, b] = [first, second].map((s) => {
    const n = s[0]!.length;
    return renderTone(s, sr, { ...PLAIN, start: 0, end: n / sr, fadeOut: false })[0]!;
  }) as [Float32Array, Float32Array];
  const out = new Float32Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return [out];
}

/** The picture of the sound: the highest point of each part, 0 to 1. */
export function wave(sound: Sound, bars: number): number[] {
  const n = sound[0]?.length ?? 0;
  const out = Array.from({ length: bars }, (_, b) => {
    let top = 0;
    const to = Math.floor(((b + 1) * n) / bars);
    for (const x of sound) for (let i = Math.floor((b * n) / bars); i < to; i++) top = Math.max(top, Math.abs(x[i]!));
    return top;
  });
  const most = Math.max(...out, 1e-6);
  return out.map((v) => v / most);
}

/** Vibration that follows the sound's own beats: on and off in milliseconds, at most 10 seconds. */
export function beats(sound: Sound, sr: number): number[] {
  const { of } = levels(sound, sr);
  const top = of.reduce((m, l) => Math.max(m, l), 0);
  if (top === 0) return [];
  const out: number[] = [];
  let on = true;
  let len = 0;
  for (let w = 0; w < Math.min(of.length, 1000); w += 5) {
    const strong = of.subarray(w, w + 5).some((l) => l > top * 0.35);
    if (strong !== on && len >= 50) {
      out.push(len);
      on = strong;
      len = 0;
    }
    len += 50;
  }
  if (on) out.push(len);
  return out;
}

/** A sound's shape: how its loudness and its height move, whatever its volume or length. For "These two sound alike". */
export function shape(sound: Sound): number[] {
  const x = sound[0]!;
  const parts = 32;
  const loud: number[] = [];
  const high: number[] = [];
  for (let p = 0; p < parts; p++) {
    const from = Math.floor((p * x.length) / parts);
    const to = Math.max(from + 1, Math.floor(((p + 1) * x.length) / parts));
    let sum = 0;
    let turns = 0;
    for (let i = from; i < to; i++) {
      sum += x[i]! * x[i]!;
      if (i > from && x[i]! >= 0 !== x[i - 1]! >= 0) turns++;
    }
    loud.push(Math.sqrt(sum / (to - from)));
    high.push(turns / (to - from));
  }
  const top = Math.max(...loud, 1e-9);
  return [...loud.map((l) => l / top), ...high.map((h) => Math.log2(1 + h * 200) / 8)];
}
export function alike(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || !a.length) return 0;
  const half = a.length / 2;
  const away = (from: number) => a.slice(from, from + half).reduce((n, v, i) => n + Math.abs(v - b[from + i]!), 0) / half;
  return Math.max(0, 1 - away(0)) * Math.max(0, 1 - 4 * away(half));
}
export const soundsAlike = (a: readonly number[], b: readonly number[]): boolean => alike(a, b) >= OWN.alikeFrom;

/** A plain WAV file, which every phone and browser plays. */
export function wav(sound: Sound, sr: number): ArrayBuffer {
  const ch = sound.length;
  const n = sound[0]!.length;
  const buf = new ArrayBuffer(44 + n * ch * 2);
  const v = new DataView(buf);
  const word = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  v.setUint32(4, 36 + n * ch * 2, true);
  word(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  word(36, 'data');
  v.setUint32(40, n * ch * 2, true);
  for (let i = 0, at = 44; i < n; i++) for (const x of sound) {
    v.setInt16(at, Math.round(clamp(x[i]!, -1, 1) * 32767), true);
    at += 2;
  }
  return buf;
}
