import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/**
 * Picture codecs for the clean rebuild: Google Squoosh's libwebp, mozjpeg and PNG decoders and its resizer,
 * compiled to WebAssembly and published as @jsquash (Apache 2.0; libwebp and mozjpeg are BSD-style). They run
 * inside Yuhshi's server with no native libraries and nothing fetched at run time (G10).
 */
export interface Pixels {
  /** RGBA, 4 bytes a pixel, rows top to bottom. */
  data: Uint8Array;
  width: number;
  height: number;
}

const require = createRequire(import.meta.url);
const here = (pkg: string) => dirname(require.resolve(`${pkg}/package.json`));

// Node has no ImageData; the codecs only need its shape.
const g = globalThis as { ImageData?: unknown };
g.ImageData ??= class ImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  colorSpace = 'srgb';
  constructor(a: Uint8ClampedArray | number, b: number, c?: number) {
    if (typeof a === 'number') {
      this.width = a;
      this.height = b;
      this.data = new Uint8ClampedArray(a * b * 4);
    } else {
      this.data = a;
      this.width = b;
      this.height = c ?? a.length / 4 / b;
    }
  }
};

type ImageDataLike = { data: Uint8ClampedArray; width: number; height: number };
interface Codecs {
  jpeg: (b: ArrayBuffer) => Promise<ImageDataLike>;
  png: (b: ArrayBuffer) => Promise<ImageDataLike>;
  webp: (b: ArrayBuffer) => Promise<ImageDataLike>;
  encodeWebp: (i: ImageDataLike, o: { quality: number; method: number }) => Promise<ArrayBuffer>;
  encodePng: (i: ImageDataLike) => Promise<ArrayBuffer>;
  encodeJpeg: (i: ImageDataLike, o: { quality: number }) => Promise<ArrayBuffer>;
  resize: (i: ImageDataLike, o: Record<string, unknown>) => Promise<ImageDataLike>;
}
let ready: Promise<Codecs> | null = null;

function load(): Promise<Codecs> {
  ready ??= (async () => {
    const jpegDec = await import('@jsquash/jpeg/decode.js');
    await jpegDec.init({ wasmBinary: readFileSync(join(here('@jsquash/jpeg'), 'codec/dec/mozjpeg_dec.wasm')) } as never);
    const webpDec = await import('@jsquash/webp/decode.js');
    await webpDec.init({ wasmBinary: readFileSync(join(here('@jsquash/webp'), 'codec/dec/webp_dec.wasm')) } as never);
    const webpEnc = await import('@jsquash/webp/encode.js');
    await webpEnc.init({ wasmBinary: readFileSync(join(here('@jsquash/webp'), 'codec/enc/webp_enc_simd.wasm')) } as never);
    const pngDec = await import('@jsquash/png/decode.js');
    await pngDec.init(readFileSync(join(here('@jsquash/png'), 'codec/pkg/squoosh_png_bg.wasm')) as never);
    const pngEnc = await import('@jsquash/png/encode.js');
    const jpegEnc = await import('@jsquash/jpeg/encode.js');
    await jpegEnc.init({ wasmBinary: readFileSync(join(here('@jsquash/jpeg'), 'codec/enc/mozjpeg_enc.wasm')) } as never);
    const rz = await import('@jsquash/resize');
    await rz.initResize(readFileSync(join(here('@jsquash/resize'), 'lib/resize/pkg/squoosh_resize_bg.wasm')) as never);
    return {
      jpeg: (b) => jpegDec.default(b) as Promise<ImageDataLike>,
      png: (b) => pngDec.default(b) as Promise<ImageDataLike>,
      webp: (b) => webpDec.default(b) as Promise<ImageDataLike>,
      encodeWebp: (i, o) => webpEnc.default(i as never, o) as Promise<ArrayBuffer>,
      encodePng: (i) => pngEnc.default(i as never) as Promise<ArrayBuffer>,
      encodeJpeg: (i, o) => jpegEnc.default(i as never, o) as Promise<ArrayBuffer>,
      resize: (i, o) => rz.default(i as never, o as never) as Promise<ImageDataLike>,
    };
  })();
  return ready;
}

const ab = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const px = (i: ImageDataLike): Pixels => ({ data: new Uint8Array(i.data.buffer, i.data.byteOffset, i.data.byteLength), width: i.width, height: i.height });
const imageData = (p: Pixels): ImageDataLike => ({ data: new Uint8ClampedArray(p.data.buffer, p.data.byteOffset, p.data.byteLength), width: p.width, height: p.height });

/** Decodes a PNG, JPEG or WebP (type already read from the bytes) to RGBA, turned upright for JPEG camera rotation. */
export async function decode(bytes: Uint8Array, type: 'image/png' | 'image/jpeg' | 'image/webp'): Promise<Pixels> {
  const c = await load();
  const d = type === 'image/png' ? await c.png(ab(bytes)) : type === 'image/jpeg' ? await c.jpeg(ab(bytes)) : await c.webp(ab(bytes));
  const p = px(d);
  return type === 'image/jpeg' ? orient(p, jpegOrientation(bytes)) : p;
}

/** High-quality shrink (Lanczos in linear light); never enlarges. */
export async function shrink(p: Pixels, width: number): Promise<Pixels> {
  if (width >= p.width) return p;
  const c = await load();
  const height = Math.max(1, Math.round((p.height * width) / p.width));
  return px(await c.resize(imageData(p), { width, height, method: 'lanczos3', fitMethod: 'stretch', premultiply: true, linearRGB: true }));
}

/** A fresh WebP made only from pixels: no metadata, no colour profile, nothing carried over from the upload. */
export async function encodeWebp(p: Pixels, quality = 82): Promise<Uint8Array> {
  const c = await load();
  return new Uint8Array(await c.encodeWebp(imageData(p), { quality, method: 4 }));
}

export async function encodePng(p: Pixels): Promise<Uint8Array> {
  const c = await load();
  return new Uint8Array(await c.encodePng(imageData(p)));
}

/** A JPEG made from pixels (tests and generated pictures; members' photos are always stored as WebP). */
export async function encodeJpeg(p: Pixels, quality = 85): Promise<Uint8Array> {
  const c = await load();
  return new Uint8Array(await c.encodeJpeg(imageData(p), { quality }));
}

/** EXIF orientation (1 to 8) from a JPEG's APP1 segment; 1 when absent or unreadable. */
export function jpegOrientation(b: Uint8Array): number {
  let i = 2;
  while (i + 4 < b.length && b[i] === 0xff) {
    const marker = b[i + 1]!;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (marker === 0xda) break;
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      const t = i + 10;
      const le = b[t] === 0x49;
      const u16 = (o: number) => (le ? b[o]! | (b[o + 1]! << 8) : (b[o]! << 8) | b[o + 1]!);
      const u32 = (o: number) => (le ? (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16)) + b[o + 3]! * 2 ** 24 : b[o]! * 2 ** 24 + ((b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!));
      const ifd = t + u32(t + 4);
      if (ifd + 2 > b.length) return 1;
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (e + 10 > b.length) return 1;
        if (u16(e) === 0x0112) {
          const v = u16(e + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
}

/** Turns pixels upright for an EXIF orientation. */
export function orient(p: Pixels, o: number): Pixels {
  if (o <= 1 || o > 8) return p;
  const swap = o >= 5;
  const w = swap ? p.height : p.width;
  const h = swap ? p.width : p.height;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      let nx = x;
      let ny = y;
      switch (o) {
        case 2: nx = p.width - 1 - x; break;
        case 3: nx = p.width - 1 - x; ny = p.height - 1 - y; break;
        case 4: ny = p.height - 1 - y; break;
        case 5: nx = y; ny = x; break;
        case 6: nx = p.height - 1 - y; ny = x; break;
        case 7: nx = p.height - 1 - y; ny = p.width - 1 - x; break;
        case 8: nx = y; ny = p.width - 1 - x; break;
      }
      out.set(p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4), (ny * w + nx) * 4);
    }
  }
  return { data: out, width: w, height: h };
}

/** Flattens transparency onto white and drops alpha: RGB, 3 bytes a pixel (for fingerprints and models). */
export function rgb(p: Pixels): Uint8Array {
  const out = new Uint8Array(p.width * p.height * 3);
  for (let i = 0, j = 0; i < p.data.length; i += 4, j += 3) {
    const a = p.data[i + 3]! / 255;
    out[j] = Math.round(p.data[i]! * a + 255 * (1 - a));
    out[j + 1] = Math.round(p.data[i + 1]! * a + 255 * (1 - a));
    out[j + 2] = Math.round(p.data[i + 2]! * a + 255 * (1 - a));
  }
  return out;
}
