import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanRebuild, closeReader, decode, fingerprints, hamming, jpegOrientation, matchLists, MemoryFingerprintStore, pdq, scanAwaiting, sizeFor, YuhshiImageScanner } from '../src';
import { contentScores } from '../src/content';
import { photos } from '@yuhshi/registers';
import { imageScan } from '@yuhshi/registers/scan';

const fx = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const ascii = (b: Uint8Array) => Buffer.from(b).toString('latin1');
afterAll(() => closeReader());

describe('PDQ matches Meta’s published hashes', () => {
  // From Meta's ThreatExchange pdq/python/README.md for the same files.
  const expected: Record<string, string> = {
    'shrink-a-lot.jpg': 'd0f8f1ccc0f4a84d0a370a3a228f67f0b36e2ed5b6623e1d33e6339c4e9c9b22',
    'square-128x128.jpg': 'd8f8f1eec0f4a84f0e37022a078f63f0b36e2ed596621e1d33e6239c4e9c9b22',
    'square-256x256.jpg': 'd8f8f0cec4f4a84f0637022a078f67f0b36e2ee5b6621e1d33e6239c4e9c9b22',
  };
  for (const [file, hash] of Object.entries(expected)) {
    it(file, async () => {
      const p = await pdq(await decode(fx(`pdq/${file}`), 'image/jpeg'));
      // JPEG decoders differ by a few bits (Meta's own C++ and Python do too); lists match within 31.
      expect(hamming(p.hash, hash)).toBeLessThanOrEqual(12);
      expect(p.quality).toBeGreaterThanOrEqual(50);
    });
  }
  it('counts differing bits', () => {
    expect(hamming('00', 'ff')).toBe(8);
    expect(hamming('0f0f', '0f0e')).toBe(1);
    expect(hamming('ab', 'ab')).toBe(0);
  });
});

describe('fingerprint lists', () => {
  it('matches exact bytes, near copies by PDQ, and ignores flat pictures', async () => {
    const a = fx('pdq/square-256x256.jpg');
    const fa = await fingerprints(a, await decode(a, 'image/jpeg'));
    const store = new MemoryFingerprintStore();
    const rules = imageScan.fingerprints;
    expect(await matchLists(fa, store, rules)).toBeNull();
    store.add({ list: 'iwf', kind: 'md5', value: fa.md5.toUpperCase() });
    expect((await matchLists(fa, store, rules))?.list).toBe('iwf');
    // A resized copy is different bytes but the same picture.
    const copy = new MemoryFingerprintStore([{ list: 'ncmec', kind: 'pdq', value: fa.pdq }]);
    const b = fx('pdq/square-128x128.jpg');
    const fb = await fingerprints(b, await decode(b, 'image/jpeg'));
    expect(fb.md5).not.toBe(fa.md5);
    expect((await matchLists(fb, copy, rules))?.list).toBe('ncmec');
    expect(await matchLists({ ...fb, pdqQuality: 10 }, copy, rules)).toBeNull();
  });
});

describe('clean rebuild', () => {
  it('turns a sideways phone picture upright and removes its EXIF', async () => {
    const b = fx('sideways.jpg');
    expect(jpegOrientation(b)).toBe(6);
    expect(ascii(b)).toContain('TestPhone');
    const r = await cleanRebuild(b, 'image/jpeg', 'profile');
    expect([r.upright.width, r.upright.height]).toEqual([2, 4]);
    // Rotated a quarter turn clockwise: the red half (left) is now on top.
    expect(r.upright.data[0]! > 200 && r.upright.data[2]! < 60).toBe(true);
    const last = (r.upright.height * r.upright.width - 1) * 4;
    expect(r.upright.data[last + 2]! > 200 && r.upright.data[last]! < 60).toBe(true);
    for (const s of r.sizes) {
      expect(ascii(s.bytes.subarray(0, 4))).toBe('RIFF');
      expect(ascii(s.bytes.subarray(8, 12))).toBe('WEBP');
      expect(ascii(s.bytes)).not.toMatch(/EXIF|XMP |ICCP|TestPhone/);
    }
  });
  it('makes every kept size for a cover, never larger than the picture', async () => {
    const r = await cleanRebuild(fx('cover-with-words.webp'), 'image/webp', 'cover');
    expect(r.sizes.map((s) => s.width)).toEqual([1200, 600]);
    expect(r.sizes[0]!.bytes.length).toBeLessThan(photos.kinds.cover.maxBytes);
    const small = await cleanRebuild(fx('pdq/square-128x128.jpg'), 'image/jpeg', 'profile');
    expect(small.sizes.map((s) => s.width)).toEqual([128, 64]);
  });
  it('picks the stored size to send', () => {
    expect(sizeFor([64, 128, 256, 512], 100)).toBe(128);
    expect(sizeFor([64, 128, 256, 512], 900)).toBe(512);
    expect(sizeFor([600, 1200], undefined)).toBe(1200);
  });
});

describe('YuhShi image scan service', () => {
  const scanner = new YuhshiImageScanner(new MemoryFingerprintStore());
  const input = async (n: string, t: 'image/jpeg' | 'image/webp') => ({ original: fx(n), pixels: (await cleanRebuild(fx(n), t, 'cover')).upright });

  it('passes an ordinary picture', async () => {
    expect(await scanner.scan(await input('cover-with-words.webp', 'image/webp'))).toEqual([]);
    expect(await scanner.scan({ original: fx('pdq/square-256x256.jpg'), pixels: await decode(fx('pdq/square-256x256.jpg'), 'image/jpeg') })).toEqual([]);
  });
  it('reads a phone number written on a cover', async () => {
    expect(await scanner.scan(await input('cover-with-number.jpg', 'image/jpeg'))).toEqual(['contact-details']);
  });
  it('the open content model sees an ordinary photo as ordinary', async () => {
    const s = await contentScores(await decode(fx('pdq/square-256x256.jpg'), 'image/jpeg'));
    expect(Math.max(s.Porn, s.Hentai, s.Sexy)).toBeLessThan(0.2);
  });
  it('stops at a fingerprint list match', async () => {
    const b = fx('pdq/square-256x256.jpg');
    const p = await decode(b, 'image/jpeg');
    const listed = new YuhshiImageScanner(new MemoryFingerprintStore([{ list: 'yuhshi-confirmed', kind: 'pdq', value: (await pdq(p)).hash }]));
    expect(await listed.scan({ original: b, pixels: p })).toEqual(['child-sexual']);
  });
  it('holds copies of the YuhShi emblem for a person', async () => {
    // A copy on a different background, at a different size, shrunk and saved as a low-quality JPEG.
    const b = fx('emblem-copy.jpg');
    expect(await scanner.scan({ original: b, pixels: await decode(b, 'image/jpeg') })).toContain('brand');
  });
  it('says honestly which labels still wait for a model', () => {
    expect(scanAwaiting(scanner).sort()).toEqual(Object.keys(imageScan.awaiting).sort());
  });
});
