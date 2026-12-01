import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { giving } from '@yuhshi/registers/gifts';
import { giftArtFor, giftArtPath, giftSound, soundPaths, type SoundName } from '../src/index';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(join(root, p));

describe('gift assets', () => {
  it('every committed picture matches the approved set byte for byte', () => {
    const manifest = read('assets/manifest-art.sha256').toString().trim().split('\n').map((l) => l.split(/\s+/));
    expect(manifest).toHaveLength(114);
    for (const [hash, file] of manifest) {
      expect(createHash('sha256').update(read(`assets/art/${file}`)).digest('hex'), file).toBe(hash);
    }
    expect(readdirSync(join(root, 'assets/art')).sort()).toEqual(manifest.map(([, f]) => f).sort());
  });

  it('every gift in the register has its six pictures here', () => {
    for (const g of giving.gifts) {
      for (const file of Object.values(g.art)) expect(existsSync(join(root, 'assets/art', file)), file).toBe(true);
    }
  });

  it('every sound in the register exists in both formats', () => {
    for (const name of Object.keys(giving.sounds) as SoundName[]) {
      const { aac, opus } = soundPaths(name);
      expect(read(aac).length).toBeGreaterThan(1000);
      expect(read(opus).length).toBeGreaterThan(1000);
    }
  });

  it('lists show stills, moments play only when allowed, Lite shows the Lite still', () => {
    expect(giftArtFor('wingspark', { theme: 'dark', place: 'list' })).toBe('assets/art/wingspark-still-dark.svg');
    expect(giftArtFor('wingspark', { theme: 'light', place: 'moment' })).toBe('assets/art/wingspark-light.svg');
    expect(giftArtFor('wingspark', { theme: 'light', place: 'moment', reducedMotion: true })).toBe('assets/art/wingspark-still-light.svg');
    expect(giftArtFor('wingspark', { theme: 'light', place: 'moment', lite: true })).toBe('assets/art/wingspark-lite-light.svg');
    expect(giftArtPath('thanks', 'dark', 'lite')).toBe('assets/art/thanks-lite-dark.svg');
    expect(giftSound('worldlet').opus).toBe('assets/sounds/gift-rare-worlds.ogg');
    expect(() => giftArtPath('nope', 'dark', 'still')).toThrow();
  });
});
