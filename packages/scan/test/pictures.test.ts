import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanRebuild, closeReader, closeScenes, decode, fingerprints, hamming, jpegOrientation, labelsForScenes, matchLists, meaningOf, MemoryFingerprintStore, pdq, scanAwaiting, scoresFor, sizeFor, YuhshiImageScanner } from '../src';
import { contentScores } from '../src/content';
import { photos } from '@yuhshi/registers';
import { imageScan } from '@yuhshi/registers/scan';

const fx = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const ascii = (b: Uint8Array) => Buffer.from(b).toString('latin1');
afterAll(async () => {
  await closeReader();
  await closeScenes();
});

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
    expect(imageScan.awaiting).toEqual({});
    // Without the fingerprints of other people's pictures, copies can't be noticed.
    expect(scanAwaiting(scanner).sort()).toEqual([...Object.values(imageScan.copies.uses), ...Object.keys(imageScan.scenes.unproven)].sort());
  });
});

describe('what a picture shows', () => {
  const at = imageScan.scenes.at;
  const none = { weapons: 0, drugs: 0, violence: 0, gore: 0, 'hate-symbol': 0, child: 0 };
  /** A hooked cross on white, drawn here: the plainest picture the check must ask a person about. */
  const hooked = () => {
    const side = 448;
    const data = new Uint8Array(side * side * 4).fill(255);
    const on = (x: number, y: number) => {
      const [u, v] = [(x - side / 2) / 32, (y - side / 2) / 32];
      const arm = (a: number, b: number) => (Math.abs(b) < 0.7 && a >= 0 && a < 4.7) || (Math.abs(a - 4) < 0.7 && b >= 0 && b < 4.7);
      return arm(u, v) || arm(v, -u) || arm(-u, -v) || arm(-v, u);
    };
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) if (on(x, y)) data.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3);
    return { data, width: side, height: side };
  };
  it('reads a real picture with the model YuhShi ships, and only that one', async () => {
    const { createHash } = await import('node:crypto');
    const words = JSON.parse(readFileSync(new URL(`../models/${imageScan.scenes.words}`, import.meta.url), 'utf8')) as { sha256: string; labels: object };
    expect(createHash('sha256').update(readFileSync(new URL(`../models/${imageScan.scenes.file}`, import.meta.url))).digest('hex')).toBe(words.sha256);
    expect(Object.keys(words.labels).sort()).toEqual(Object.keys(at).sort());
    const plain = scoresFor(await meaningOf(await decode(fx('pdq/square-256x256.jpg'), 'image/jpeg')));
    expect(labelsForScenes(plain, { use: 'profile' })).toEqual([]);
    expect(labelsForScenes(scoresFor(await meaningOf(hooked())))).toEqual(['hate-symbol']);
  }, 30_000);
  it('asks about a child only in a profile photo, and is surer about one frame of a video', () => {
    expect(labelsForScenes({ ...none, child: 1 })).toEqual([]);
    expect(labelsForScenes({ ...none, child: 1 }, { use: 'profile' })).toEqual(['child']);
    expect(labelsForScenes({ ...none, weapons: at.weapons })).toEqual(['weapons']);
    expect(labelsForScenes({ ...none, weapons: at.weapons }, { frame: true })).toEqual([]);
    expect(labelsForScenes({ ...none, weapons: imageScan.scenes.frameAt }, { frame: true })).toEqual(['weapons']);
  });
  it('compares with other people’s pictures only where it is told whose they are, and remembers only clean ones', async () => {
    const kept: string[] = [];
    let copied = false;
    const s = new YuhshiImageScanner(Object.assign(new MemoryFingerprintStore(), { prints: { copied: async () => copied, keep: async (a: { id: string }) => void kept.push(a.id) } }));
    expect(scanAwaiting(s).sort()).toEqual(Object.keys(imageScan.scenes.unproven).sort());
    const b = fx('pdq/square-256x256.jpg');
    const input = { original: b, pixels: await decode(b, 'image/jpeg') };
    const about = { use: 'profile', place: 'profile_photos', id: 'pho_1', ownerId: 'usr_1' } as const;
    expect(await s.scan({ ...input, about })).toEqual([]);
    expect(kept).toEqual(['pho_1']);
    copied = true;
    expect(await s.scan({ ...input, about: { ...about, id: 'pho_2' } })).toEqual(['possible-impersonation']);
    expect(await s.scan({ ...input, about: { ...about, use: 'listing', id: 'pho_3' } })).toEqual(['copy']);
    expect(await s.scan(input)).toEqual([]);
    expect(kept).toEqual(['pho_1']);
  }, 30_000);
});
