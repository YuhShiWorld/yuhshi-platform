/**
 * What a YuhMarket file really is, read from its own bytes, never its name (registers/market.v1.json files). A zip's
 * list of names is read too: locked zips and programs inside are refused, and Office files and ebooks (which are zips)
 * are told apart by what they hold. Nothing here opens or runs the file.
 */
import { open } from 'node:fs/promises';
import { market } from '@yuhshi/registers/market';

const F = market.files;
export type ItemFile = { ok: true; ext: string } | { ok: false; reason: 'unknown' | 'program' | 'locked' | 'broken' };

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const le16 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const le32 = (b: Uint8Array, i: number) => (le16(b, i) | (b[i + 2]! << 16)) + b[i + 3]! * 0x1000000;
const extOf = (name: string) => /\.([a-z0-9]{1,8})$/i.exec(name.trim())?.[1]?.toLowerCase() ?? '';

/** The names in a zip, from the list at its end; null when that list can't be read. */
export function zipNames(tail: Uint8Array, tailStart: number): { names: string[]; locked: boolean } | null {
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) { end = i; break; }
  if (end < 0) return null;
  const count = le16(tail, end + 10);
  let at = le32(tail, end + 16) - tailStart;
  if (at < 0) return null;
  const names: string[] = [];
  let locked = false;
  for (let k = 0; k < count; k++) {
    if (at + 46 > tail.length || le32(tail, at) !== 0x02014b50) return null;
    if (le16(tail, at + 8) & 1) locked = true;
    const [n, extra, note] = [le16(tail, at + 28), le16(tail, at + 30), le16(tail, at + 32)];
    names.push(new TextDecoder().decode(tail.subarray(at + 46, at + 46 + n)));
    at += 46 + n + extra + note;
  }
  return { names, locked };
}

function words(b: Uint8Array): boolean {
  if (b.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, Math.max(0, b.length - 4)));
    return true;
  } catch {
    return false;
  }
}

/** Reads a file on disk and says what it is. */
export async function readItemFile(path: string, name: string): Promise<ItemFile> {
  const f = await open(path, 'r');
  try {
    const { size } = await f.stat();
    const head = new Uint8Array(Math.min(size, 4096));
    await f.read(head, 0, head.length, 0);
    const named = extOf(name);
    if (head.length < 4) return { ok: false, reason: 'broken' };
    // Programs, whatever they are called: Windows, Linux, Mac and scripts that name a program to run them.
    const magic = [head[0]!, head[1]!, head[2]!, head[3]!].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (ascii(head, 0, 2) === 'MZ' || magic === '7f454c46' || ['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe'].includes(magic) || ascii(head, 0, 2) === '#!' || F.neverInside.includes(named)) return { ok: false, reason: 'program' };
    if (ascii(head, 0, 5) === '%PDF-') return { ok: true, ext: 'pdf' };
    if (ascii(head, 0, 2) === 'PK') {
      // The list sits at the end; 4 MB holds it for tens of thousands of names.
      const want = Math.min(size, 4 * 1024 * 1024);
      const tail = new Uint8Array(want);
      await f.read(tail, 0, want, size - want);
      const z = zipNames(tail, size - want);
      if (!z) return { ok: false, reason: 'broken' };
      if (z.locked) return { ok: false, reason: 'locked' };
      if (z.names.some((n) => F.neverInside.includes(extOf(n)) || /vbaProject\.bin$/i.test(n))) return { ok: false, reason: 'program' };
      if (z.names.some((n) => n.startsWith('word/'))) return { ok: true, ext: 'docx' };
      if (z.names.some((n) => n.startsWith('ppt/'))) return { ok: true, ext: 'pptx' };
      if (z.names.some((n) => n.startsWith('xl/'))) return { ok: true, ext: 'xlsx' };
      if (z.names.includes('META-INF/container.xml')) return { ok: true, ext: 'epub' };
      return { ok: true, ext: 'zip' };
    }
    if (magic === '89504e47') return { ok: true, ext: 'png' };
    if (magic.startsWith('ffd8ff')) return { ok: true, ext: 'jpg' };
    if (ascii(head, 0, 4) === 'RIFF') return ascii(head, 8, 4) === 'WEBP' ? { ok: true, ext: 'webp' } : ascii(head, 8, 4) === 'WAVE' ? { ok: true, ext: 'wav' } : { ok: false, reason: 'unknown' };
    if (ascii(head, 0, 4) === 'OggS') return { ok: true, ext: 'ogg' };
    if (ascii(head, 0, 4) === 'fLaC') return { ok: true, ext: 'flac' };
    if (ascii(head, 4, 4) === 'ftyp') return { ok: true, ext: /^M4[AB]/.test(ascii(head, 8, 3)) ? 'm4a' : 'mp4' };
    if (magic === '1a45dfa3') return { ok: true, ext: 'webm' };
    if (ascii(head, 0, 3) === 'ID3' || (head[0] === 0xff && (head[1]! & 0xe6) === 0xe2)) return { ok: true, ext: 'mp3' };
    if (ascii(head, 0, 4) === 'OTTO') return { ok: true, ext: 'otf' };
    if (magic === '00010000') return { ok: true, ext: 'ttf' };
    if (ascii(head, 0, 4) === 'wOF2') return { ok: true, ext: 'woff2' };
    if (['txt', 'md', 'csv'].includes(named) && words(head)) return { ok: true, ext: named };
    return { ok: false, reason: 'unknown' };
  } finally {
    await f.close();
  }
}

/** A file name people can keep: no folders, no odd characters, with the ending its bytes say. */
export function safeName(name: string, ext: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '').replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>:"|?*;]/g, '').replace(/\s+/g, ' ').trim();
  return `${[...(base || 'file')].slice(0, 80).join('')}.${ext}`;
}

/** What it is sent as. Never a type a browser would open as a page. */
export const MIME: Readonly<Record<string, string>> = { pdf: 'application/pdf', epub: 'application/epub+zip', zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm' };
export const mimeOf = (ext: string) => MIME[ext] ?? 'application/octet-stream';
