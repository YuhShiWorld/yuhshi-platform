import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import type { PictureAbout } from '@yuhshi/providers';
import type { Pixels } from './codecs';
import { rgb } from './codecs';

/**
 * Picture fingerprints (Image Upload Criteria Framework, check 9): exact MD5 and SHA-1 of the bytes as received,
 * and PDQ, Meta's open perceptual hash (BSD), which survives resizing and re-encoding. These are the formats
 * child-protection bodies share their lists in (for example NCMEC and IWF). Fingerprints are compared on
 * YuhShi's servers; no picture and no fingerprint of a member's picture is sent anywhere.
 */
export interface Fingerprints {
  md5: string;
  sha1: string;
  /** 64 hex characters in Meta's order (highest 16-bit word first), so it compares with shared lists. */
  pdq: string;
  /** PDQ's own quality score, 0 to 100. Below 50 the hash is too flat to match reliably. */
  pdqQuality: number;
}

const require = createRequire(import.meta.url);
type PdqApi = {
  init(): Promise<void>;
  hash(i: { data: Uint8Array; width: number; height: number; channels: 3 | 1 }): { hash: Uint8Array; quality: number };
  toHex(h: Uint8Array): string;
  disableLogging(): unknown;
};
// pdq-wasm's ES module build cannot load its WebAssembly in Node; its CommonJS build can.
const { PDQ } = require('pdq-wasm') as { PDQ: PdqApi };
let ready: Promise<void> | null = null;

/** PDQ of upright pixels. The library writes the 16-bit words lowest first; Meta's lists write them highest first. */
export async function pdq(p: Pixels): Promise<{ hash: string; quality: number }> {
  ready ??= (async () => {
    PDQ.disableLogging();
    await PDQ.init();
  })();
  await ready;
  const r = PDQ.hash({ data: rgb(p), width: p.width, height: p.height, channels: 3 });
  return { hash: PDQ.toHex(r.hash).match(/.{4}/g)!.reverse().join(''), quality: r.quality };
}

export async function fingerprints(original: Uint8Array, upright: Pixels): Promise<Fingerprints> {
  const p = await pdq(upright);
  return {
    md5: createHash('md5').update(original).digest('hex'),
    sha1: createHash('sha1').update(original).digest('hex'),
    pdq: p.hash,
    pdqQuality: p.quality,
  };
}

const POP = Array.from({ length: 16 }, (_, i) => (i & 1) + ((i >> 1) & 1) + ((i >> 2) & 1) + ((i >> 3) & 1));
/** Number of differing bits between two hex hashes of the same length. */
export function hamming(a: string, b: string): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += POP[parseInt(a[i]!, 16) ^ parseInt(b[i]!, 16)]!;
  return d;
}

/** One entry on a fingerprint list. Lists hold fingerprints only, never pictures. */
export interface ListedFingerprint {
  list: string;
  kind: 'md5' | 'sha1' | 'pdq';
  value: string;
}

/** Where fingerprint lists are kept (the database in the API, memory in tests). */
export interface FingerprintStore {
  /** Entries whose exact value matches, or every PDQ entry to compare (a match index can replace this as lists grow). */
  exact(kind: 'md5' | 'sha1', value: string): Promise<ListedFingerprint[]>;
  pdqEntries(): Promise<ListedFingerprint[]>;
  /** The fingerprints of pictures people see, where they are kept. */
  prints?: PrintStore;
}

export class MemoryFingerprintStore implements FingerprintStore {
  constructor(private readonly entries: ListedFingerprint[] = []) {}
  add(e: ListedFingerprint) {
    this.entries.push({ ...e, value: e.value.toLowerCase() });
  }
  async exact(kind: 'md5' | 'sha1', value: string) {
    return this.entries.filter((e) => e.kind === kind && e.value === value.toLowerCase());
  }
  async pdqEntries() {
    return this.entries.filter((e) => e.kind === 'pdq');
  }
}

/** The first list a picture matches: exact bytes first, then PDQ within the distance (when the hash is good enough). */
export async function matchLists(
  fp: Fingerprints,
  store: FingerprintStore,
  rules: { pdqMaxDistance: number; pdqMinQuality: number },
  extra: readonly ListedFingerprint[] = [],
): Promise<ListedFingerprint | null> {
  for (const kind of ['md5', 'sha1'] as const) {
    const hit = (await store.exact(kind, fp[kind]))[0] ?? extra.find((e) => e.kind === kind && e.value === fp[kind]);
    if (hit) return hit;
  }
  if (fp.pdqQuality < rules.pdqMinQuality) return null;
  for (const e of [...(await store.pdqEntries()), ...extra.filter((x) => x.kind === 'pdq')]) {
    if (hamming(e.value, fp.pdq) <= rules.pdqMaxDistance) return e;
  }
  return null;
}

/**
 * The drawn part of a picture: the box around everything that differs from the corner colour. Used for brand
 * checks so a copied emblem matches at any size or position and on any plain background. Pictures with no
 * plain surround (ordinary photos) come back unchanged.
 */
export function contentBox(p: Pixels, tolerance = 28): Pixels {
  const at = (x: number, y: number) => (y * p.width + x) * 4;
  const corners = [at(0, 0), at(p.width - 1, 0), at(0, p.height - 1), at(p.width - 1, p.height - 1)].map((i) => [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!]);
  const bg = [0, 1, 2].map((k) => corners.map((c) => c[k]!).sort((a, b) => a - b)[1]!);
  let x0 = p.width;
  let y0 = p.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const i = at(x, y);
      if (Math.abs(p.data[i]! - bg[0]!) > tolerance || Math.abs(p.data[i + 1]! - bg[1]!) > tolerance || Math.abs(p.data[i + 2]! - bg[2]!) > tolerance) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  if (x1 < 0 || w * h < p.width * p.height * 0.01 || w * h > p.width * p.height * 0.9) return p;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) out.set(p.data.subarray(at(x0, y0 + y), at(x0, y0 + y) + w * 4), y * w * 4);
  return { data: out, width: w, height: h };
}

/**
 * The parts a fingerprint is found by. Two PDQ fingerprints within 31 bits share at least one of their 16 words but for
 * one bit at most, so looking for every word and each of its 16 near ones misses none of them.
 */
export function wordsOf(pdqHex: string): number[] {
  return Array.from({ length: 16 }, (_, i) => i * 65_536 + parseInt(pdqHex.slice(i * 4, i * 4 + 4), 16));
}
export const nearWords = (pdqHex: string): number[] => wordsOf(pdqHex).flatMap((w) => [w, ...Array.from({ length: 16 }, (_, b) => w ^ (1 << b))]);

/** The fingerprints of pictures people see, so a copy of one is noticed (registers/image-scan.v1.json copies). */
export interface PrintStore {
  /** Whether someone else already shows this picture in the same kind of place. */
  copied(about: PictureAbout, pdqHex: string): Promise<boolean>;
  /** Remembers a picture that is about to be shown. */
  keep(about: PictureAbout, pdqHex: string): Promise<void>;
}
