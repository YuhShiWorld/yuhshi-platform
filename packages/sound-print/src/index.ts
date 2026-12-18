import { rights, type RightsKind, type SoundSection } from '@yuhshi/registers/rights';
import libraryRegister from '../../../registers/rights-library.v1.json';

/**
 * The copyright check's fingerprints (owner, 2026-12-10; registers/rights.v1.json). Chromaprint's method, its default
 * algorithm, written in YuhShi's own code so nothing outside runs on a member's sound: the sound at 11,025 samples a
 * second in one channel is cut into frames, each frame's energy is folded into 12 chroma bands (the notes of the
 * scale), smoothed and normalised, and 16 classifiers over a moving window of the chroma image give 32 bits per step.
 * Two prints of the same music line up with few differing bits even after re-encoding, a change of volume or another
 * sound over it. Runs only on YuhShi's servers.
 */
const P = rights.print;
const M = rights.match;
export const SAMPLE_RATE = P.sampleRate;
/** Seconds between two steps of a print. */
export const STEP_SECONDS = P.frameStep / P.sampleRate;
const BANDS = 12;

/** Chromaprint's default classifiers: [filter type, first band, bands, steps] and the three quantizer thresholds. */
const CLASSIFIERS: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
  [0, 4, 3, 15, 1.98215, 2.35817, 2.63523],
  [4, 4, 6, 15, -1.03809, -0.651211, -0.282167],
  [1, 0, 4, 16, -0.298702, 0.119262, 0.558497],
  [3, 8, 2, 12, -0.105439, 0.0153946, 0.135898],
  [3, 4, 4, 8, -0.142891, 0.0258736, 0.200632],
  [4, 0, 3, 5, -0.826319, -0.590612, -0.368214],
  [1, 2, 2, 9, -0.557409, -0.233035, 0.0534525],
  [2, 7, 3, 4, -0.0646826, 0.00620476, 0.0784847],
  [2, 6, 2, 16, -0.192387, -0.029699, 0.215855],
  [2, 1, 3, 2, -0.0397818, -0.00568076, 0.0292026],
  [5, 10, 1, 15, -0.53823, -0.369934, -0.190235],
  [3, 6, 2, 10, -0.124877, 0.0296483, 0.139239],
  [2, 1, 1, 14, -0.101475, 0.0225617, 0.231971],
  [3, 5, 6, 4, -0.0799915, -0.00729616, 0.063262],
  [1, 9, 2, 12, -0.272556, 0.019424, 0.302559],
  [3, 4, 2, 14, -0.164292, -0.0321188, 0.0846339],
];
const WIDEST = Math.max(...CLASSIFIERS.map((c) => c[3]));
const CHROMA_FILTER = [0.25, 0.75, 1, 0.75, 0.25];
const GRAY = [0, 1, 3, 2];

/** In-place radix-2 FFT of a power-of-two length. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** The chroma image: one normalised 12-band row per frame, smoothed over five frames as Chromaprint does. */
export function chroma(samples: Float32Array): Float64Array[] {
  const N = P.frameSize;
  const window = new Float64Array(N).map((_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (N - 1)));
  const note = new Int8Array(N / 2).fill(-1);
  for (let i = 0; i < N / 2; i++) {
    const freq = (i * P.sampleRate) / N;
    if (freq < P.minFreq || freq > P.maxFreq) continue;
    const octave = Math.log2(freq / (440 / 16));
    note[i] = Math.floor(BANDS * (octave - Math.floor(octave)));
  }
  const raw: Float64Array[] = [];
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let at = 0; at + N <= samples.length; at += P.frameStep) {
    for (let i = 0; i < N; i++) {
      re[i] = samples[at + i]! * window[i]!;
      im[i] = 0;
    }
    fft(re, im);
    const row = new Float64Array(BANDS);
    for (let i = 0; i < N / 2; i++) if (note[i]! >= 0) row[note[i]!] = row[note[i]!]! + re[i]! * re[i]! + im[i]! * im[i]!;
    raw.push(row);
  }
  const out: Float64Array[] = [];
  const reach = CHROMA_FILTER.length;
  for (let r = 0; r + reach <= raw.length; r++) {
    const row = new Float64Array(BANDS);
    for (let k = 0; k < reach; k++) for (let b = 0; b < BANDS; b++) row[b] = row[b]! + raw[r + k]![b]! * CHROMA_FILTER[k]!;
    const norm = Math.sqrt(row.reduce((n, v) => n + v * v, 0));
    if (norm < 0.01) row.fill(0);
    else for (let b = 0; b < BANDS; b++) row[b] = row[b]! / norm;
    out.push(row);
  }
  return out;
}

/** A sound's print: 32 bits per step. `samples` are at `SAMPLE_RATE` in one channel. */
export function soundPrint(samples: Float32Array): Uint32Array {
  const rows = chroma(samples);
  if (rows.length < WIDEST) return new Uint32Array(0);
  // Integral image: I[r][b] = sum of rows < r and bands < b.
  const W = BANDS + 1;
  const I = new Float64Array((rows.length + 1) * W);
  for (let r = 0; r < rows.length; r++) {
    let line = 0;
    for (let b = 0; b < BANDS; b++) {
      line += rows[r]![b]!;
      I[(r + 1) * W + b + 1] = I[r * W + b + 1]! + line;
    }
  }
  // Rows from x to x2 (steps), bands from y to y2.
  const area = (x: number, y: number, x2: number, y2: number) => I[x2 * W + y2]! - I[x * W + y2]! - I[x2 * W + y]! + I[x * W + y]!;
  const cmp = (a: number, b: number) => Math.log((1 + a) / (1 + b));
  const filter = (type: number, x: number, y: number, w: number, h: number): number => {
    const h2 = Math.floor(h / 2);
    const w2 = Math.floor(w / 2);
    const h3 = Math.floor(h / 3);
    const w3 = Math.floor(w / 3);
    switch (type) {
      case 0:
        return cmp(area(x, y, x + w, y + h), 0);
      case 1:
        return cmp(area(x, y + h2, x + w, y + h), area(x, y, x + w, y + h2));
      case 2:
        return cmp(area(x + w2, y, x + w, y + h), area(x, y, x + w2, y + h));
      case 3:
        return cmp(area(x, y + h2, x + w2, y + h) + area(x + w2, y, x + w, y + h2), area(x, y, x + w2, y + h2) + area(x + w2, y + h2, x + w, y + h));
      case 4:
        return cmp(area(x, y + h3, x + w, y + 2 * h3), area(x, y, x + w, y + h3) + area(x, y + 2 * h3, x + w, y + h));
      default:
        return cmp(area(x + w3, y, x + 2 * w3, y + h), area(x, y, x + w3, y + h) + area(x + 2 * w3, y, x + w, y + h));
    }
  };
  const out = new Uint32Array(rows.length - WIDEST + 1);
  for (let x = 0; x < out.length; x++) {
    let bits = 0;
    for (const [type, y, h, w, t0, t1, t2] of CLASSIFIERS) {
      const v = filter(type, x, y, w, h);
      const q = v < t1 ? (v < t0 ? 0 : 1) : v < t2 ? 2 : 3;
      bits = ((bits << 2) | GRAY[q]!) >>> 0;
    }
    out[x] = bits;
  }
  return out;
}

const popcount = (v: number) => {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};

/** A song in the registry, as the matcher reads it. */
export interface RegistrySong {
  id: string;
  title: string;
  artist: string;
  kind: RightsKind;
  print: Uint32Array;
}

/**
 * The sections of `clip` that match `song`, in the clip's seconds. Candidate alignments come from votes of equal
 * print keys (the top bits of each step); at each of the best few, steps whose differing bits, averaged over a short
 * window, stay at or under the limit form a section if it lasts long enough. Sections close together join.
 */
export function matchSong(clip: Uint32Array, song: RegistrySong): SoundSection[] {
  if (!clip.length || !song.print.length) return [];
  const shift = 32 - M.keyBits;
  const at = new Map<number, number[]>();
  song.print.forEach((v, j) => {
    const k = v >>> shift;
    const list = at.get(k);
    if (list) list.push(j);
    else at.set(k, [j]);
  });
  const votes = new Map<number, number>();
  clip.forEach((v, i) => {
    for (const j of at.get(v >>> shift) ?? []) votes.set(j - i, (votes.get(j - i) ?? 0) + 1);
  });
  // Offsets a step apart are one alignment: keep the strongest of each neighbourhood.
  const best = [...votes.entries()].filter(([, n]) => n >= M.minVotes).sort((a, b) => b[1] - a[1]);
  const offsets: number[] = [];
  for (const [o] of best) {
    if (offsets.length >= M.offsetsPerSong) break;
    if (offsets.every((k) => Math.abs(k - o) > 2)) offsets.push(o);
  }
  const ranges: Array<[number, number]> = [];
  const win = M.windowSteps;
  for (const o of offsets) {
    const errors = new Float64Array(clip.length).fill(32);
    for (let i = 0; i < clip.length; i++) {
      const j = i + o;
      if (j >= 0 && j < song.print.length) errors[i] = popcount((clip[i]! ^ song.print[j]!) >>> 0);
    }
    let run = -1;
    let sum = 0;
    for (let i = 0; i <= clip.length; i++) {
      if (i < clip.length) sum += errors[i]!;
      if (i >= win) sum -= errors[i - win]!;
      const n = Math.min(i + 1, win);
      const ok = i < clip.length && i >= win - 1 && sum / n <= M.maxBitErrors;
      if (ok && run < 0) run = i - win + 1;
      if (!ok && run >= 0) {
        // The window blurs the edges: start and end at the first and last step that match on their own.
        let a = run;
        let b = i - 1;
        while (a < b && errors[a]! > M.maxBitErrors) a++;
        while (b > a && errors[b]! > M.maxBitErrors) b--;
        ranges.push([a, b]);
        run = -1;
      }
    }
  }
  return sectionsOf(ranges, clip.length).map(([from, to]) => ({ from, to, song: song.id, title: song.title, artist: song.artist, kind: song.kind }));
}

/** Step ranges to seconds: sorted, joined where close, kept where long enough. */
function sectionsOf(ranges: Array<[number, number]>, steps: number): Array<[number, number]> {
  // A step's bits come mostly from the start of its window: it stands for the middle of its first smoothed frame
  // (measured on known clips to within half a second).
  const time = (x: number) => (x + (CHROMA_FILTER.length - 1) / 2) * STEP_SECONDS + P.frameSize / 2 / P.sampleRate;
  const end = time(steps + WIDEST);
  const secs = ranges
    .map(([a, b]) => [Math.max(0, time(a)), Math.min(end, time(b))] as [number, number])
    .sort((x, y) => x[0] - y[0]);
  const joined: Array<[number, number]> = [];
  for (const s of secs) {
    const last = joined[joined.length - 1];
    if (last && s[0] - last[1] <= M.joinGapSeconds) last[1] = Math.max(last[1], s[1]);
    else joined.push([s[0], s[1]]);
  }
  return joined.filter(([a, b]) => b - a >= M.minSeconds).map(([a, b]) => [Math.round(a * 10) / 10, Math.round(b * 10) / 10]);
}

/** Every section of `clip` matching any song, earliest first; where songs overlap, each keeps its own section. */
export function matchSections(clip: Uint32Array, songs: Iterable<RegistrySong>): SoundSection[] {
  const out: SoundSection[] = [];
  for (const s of songs) out.push(...matchSong(clip, s));
  return out.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** Prints are kept as bytes (little-endian 32-bit words). */
export const printBytes = (p: Uint32Array): Uint8Array => {
  const b = new Uint8Array(p.length * 4);
  const dv = new DataView(b.buffer);
  p.forEach((v, i) => dv.setUint32(i * 4, v, true));
  return b;
};
export const printFrom = (b: Uint8Array): Uint32Array => {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = new Uint32Array(Math.floor(b.byteLength / 4));
  for (let i = 0; i < out.length; i++) out[i] = dv.getUint32(i * 4, true);
  return out;
};


/** YuhShi's own music library as cleared registry songs (registers/rights-library.v1.json). */
export function librarySongs(): RegistrySong[] {
  return libraryRegister.songs.map((s) => {
    const bin = atob(s.print);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { id: `library:${s.id}`, title: s.id, artist: 'YuhShi', kind: 'library' as const, print: printFrom(bytes) };
  });
}
