/**
 * Picture intake checks 1, 2, 3 and 5 of the Yuhshi Image Upload Criteria Framework (section 4), on Yuhshi's
 * own server: the type from the file's own bytes (never its name), nothing hidden inside (no moving pictures,
 * no data after the picture), the size and shape for its kind, and private data removed. Checks 4 and 6 to 9
 * (clean rebuild, content, text, brand, copy) run in Yuhshi's image scan service.
 */
import { photos } from '@yuhshi/registers';

export type PictureType = 'image/png' | 'image/jpeg' | 'image/webp';
type Kind = keyof typeof photos.kinds;

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const be32 = (b: Uint8Array, i: number) => ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!;
const le32 = (b: Uint8Array, i: number) => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16)) + b[i + 3]! * 0x1000000;
const le24 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);

/** Check 1: the type from the file's own header. Anything else (SVG, GIF, HEIC, programs) is null. */
export function sniffType(b: Uint8Array): PictureType | null {
  if (b.length > 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 16 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  return null;
}

export type Inspection =
  | { ok: true; type: PictureType; width: number; height: number }
  | { ok: false; reason: 'not-a-picture' | 'moving' | 'hidden-data' | 'broken' };

/** Check 2: walks the whole file. Refuses moving pictures, data after the picture and broken structure. */
export function inspect(b: Uint8Array): Inspection {
  const type = sniffType(b);
  if (!type) return { ok: false, reason: 'not-a-picture' };
  if (type === 'image/png') {
    let i = 8;
    let w = 0;
    let h = 0;
    while (i + 12 <= b.length) {
      const len = be32(b, i);
      const id = ascii(b, i + 4, 4);
      const end = i + 12 + len;
      if (end > b.length) return { ok: false, reason: 'broken' };
      if (id === 'IHDR') {
        w = be32(b, i + 8);
        h = be32(b, i + 12);
      }
      if (id === 'acTL' || id === 'fcTL') return { ok: false, reason: 'moving' };
      if (id === 'IEND') return end === b.length ? (w && h ? { ok: true, type, width: w, height: h } : { ok: false, reason: 'broken' }) : { ok: false, reason: 'hidden-data' };
      i = end;
    }
    return { ok: false, reason: 'broken' };
  }
  if (type === 'image/jpeg') {
    let i = 2;
    let w = 0;
    let h = 0;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return { ok: false, reason: 'broken' };
      const m = b[i + 1]!;
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      // Frame headers (SOF0 to SOF15, not DHT, JPG or DAC) carry the size.
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        h = (b[i + 5]! << 8) | b[i + 6]!;
        w = (b[i + 7]! << 8) | b[i + 8]!;
      }
      if (m === 0xda) {
        // The scan runs to the end-of-image marker; anything after it is hidden data.
        let j = i + 2 + len;
        while (j + 1 < b.length && !(b[j] === 0xff && b[j + 1] === 0xd9)) j++;
        if (j + 1 >= b.length) return { ok: false, reason: 'broken' };
        if (j + 2 !== b.length) return { ok: false, reason: 'hidden-data' };
        return w && h ? { ok: true, type, width: w, height: h } : { ok: false, reason: 'broken' };
      }
      if (len < 2 || i + 2 + len > b.length) return { ok: false, reason: 'broken' };
      i += 2 + len;
    }
    return { ok: false, reason: 'broken' };
  }
  // WebP: the RIFF size must match the file exactly; animation chunks mean a moving picture.
  if (le32(b, 4) + 8 !== b.length) return { ok: false, reason: le32(b, 4) + 8 < b.length ? 'hidden-data' : 'broken' };
  let i = 12;
  let w = 0;
  let h = 0;
  while (i + 8 <= b.length) {
    const id = ascii(b, i, 4);
    const size = le32(b, i + 4);
    const end = i + 8 + size + (size % 2);
    if (end > b.length) return { ok: false, reason: 'broken' };
    const d = i + 8;
    if (id === 'ANIM' || id === 'ANMF') return { ok: false, reason: 'moving' };
    if (id === 'VP8X' && size >= 10) {
      if (b[d]! & 0x02) return { ok: false, reason: 'moving' };
      w = le24(b, d + 4) + 1;
      h = le24(b, d + 7) + 1;
    } else if (id === 'VP8 ' && size >= 10 && !w) {
      w = (b[d + 6]! | (b[d + 7]! << 8)) & 0x3fff;
      h = (b[d + 8]! | (b[d + 9]! << 8)) & 0x3fff;
    } else if (id === 'VP8L' && size >= 5 && !w) {
      const bits = b[d + 1]! | (b[d + 2]! << 8) | (b[d + 3]! << 16) | (b[d + 4]! << 24);
      w = (bits & 0x3fff) + 1;
      h = ((bits >>> 14) & 0x3fff) + 1;
    }
    i = end;
  }
  return w && h ? { ok: true, type, width: w, height: h } : { ok: false, reason: 'broken' };
}

export type SizeProblem = { reason: 'too-small' | 'too-large' | 'too-many-pixels' | 'wrong-shape' | 'file-too-large'; limit: number | string };

/** Check 3: size and shape for the kind, with the exact limit to tell the person. */
export function sizeProblem(kind: Kind, width: number, height: number, bytes: number): SizeProblem | null {
  const k = photos.kinds[kind];
  if (bytes > k.maxBytes) return { reason: 'file-too-large', limit: k.maxBytes };
  if (width * height > photos.accepted.maxMegapixels * 1_000_000) return { reason: 'too-many-pixels', limit: photos.accepted.maxMegapixels };
  const [aw, ah] = k.aspect.split(':').map(Number) as [number, number];
  // The smallest side is measured on the side the shape fixes: the width for wide covers, the shorter side otherwise.
  const small = aw > ah ? width : Math.min(width, height);
  if (small < k.minSidePx) return { reason: 'too-small', limit: k.minSidePx };
  if (Math.max(width, height) > k.maxSidePx) return { reason: 'too-large', limit: k.maxSidePx };
  const ratio = width / height;
  const want = aw / ah;
  const widest = 'maxWideAspect' in k ? (k as { maxWideAspect: number }).maxWideAspect : want;
  if (ratio < want * 0.98 || ratio > widest * 1.02) return { reason: 'wrong-shape', limit: k.aspect };
  return null;
}

/**
 * Check 5: removes private data the phone may have missed. JPEG: APP1 to APP15 (Exif with location, XMP,
 * colour-profile names, maker notes) and comments. PNG: text, Exif, time and colour-profile chunks. WebP:
 * EXIF and XMP chunks, with their flags cleared. Call after `inspect` has passed.
 */
export function stripMetadata(b: Uint8Array, type: PictureType): Uint8Array {
  if (type === 'image/jpeg') {
    const out: number[] = [0xff, 0xd8];
    let i = 2;
    while (i + 4 <= b.length) {
      const m = b[i + 1]!;
      if (m === 0xda) {
        for (let j = i; j < b.length; j++) out.push(b[j]!);
        break;
      }
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      if (!((m >= 0xe1 && m <= 0xef) || m === 0xfe)) for (let j = i; j < i + 2 + len; j++) out.push(b[j]!);
      i += 2 + len;
    }
    return Uint8Array.from(out);
  }
  if (type === 'image/png') {
    const drop = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME', 'iCCP']);
    const parts: Uint8Array[] = [b.subarray(0, 8)];
    let i = 8;
    while (i + 12 <= b.length) {
      const end = i + 12 + be32(b, i);
      if (!drop.has(ascii(b, i + 4, 4))) parts.push(b.subarray(i, end));
      i = end;
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
  const chunks: Uint8Array[] = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const id = ascii(b, i, 4);
    const size = le32(b, i + 4);
    const end = Math.min(i + 8 + size + (size % 2), b.length);
    if (id !== 'EXIF' && id !== 'XMP ') {
      const c = b.slice(i, end);
      if (id === 'VP8X' && c.length > 8) c[8] = c[8]! & ~0x0c;
      chunks.push(c);
    }
    i = end;
  }
  const body = chunks.reduce((n, c) => n + c.length, 0) + 4;
  const out = new Uint8Array(8 + body);
  out.set([0x52, 0x49, 0x46, 0x46, body & 0xff, (body >> 8) & 0xff, (body >> 16) & 0xff, (body >>> 24) & 0xff, 0x57, 0x45, 0x42, 0x50]);
  let o = 12;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
