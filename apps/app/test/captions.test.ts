/**
 * Rule "captions" (registers/universal.v1.json; owner, 2026-12-11: "Standard Clean Captions with subtle word
 * highlighting", YouTube style): one caption look in the player, the editor and burned-in copies.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import universal from '../../../registers/universal.v1.json';
import videoRegister from '../../../registers/video.v1.json';

const read = (p: string) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

describe('rule "captions"', () => {
  it('is in the universal register and the video register', () => {
    expect(universal.rules.map((r) => r.id)).toContain('captions');
    expect(videoRegister.captions.style).toMatch(/Standard Clean Captions/);
    expect(videoRegister.captions.keyWords).toBe(3);
    expect(videoRegister.captions.never).toContain('flashing or moving words');
  });

  it('the player and the editor draw captions only through CaptionView, in caption colours', () => {
    const src = read('screens/captions.tsx');
    expect(src).toMatch(/export function CaptionView/);
    expect(src).toMatch(/return <CaptionView one=\{one\}/);
    expect(src).toMatch(/<CaptionView one=\{showing\}/);
    expect(src).toMatch(/backgroundColor: captionColors\.backing/);
    expect(src).toMatch(/captionColors\.key/);
    // Rows come from the register's balancing, never a big box of free text.
    expect(src).toMatch(/captionRows\(/);
    expect(src).not.toMatch(/cinema\.scrim/);
    expect(src).not.toMatch(/backdropFilter/);
    // A gentle fade, and none with reduced motion.
    expect(src).toMatch(/if \(reduced\) return fade\.setValue\(1\)/);
    expect(src).toMatch(/duration: parts\.caption\.fadeMs/);
  });

  it('captions stay when the details are hidden', () => {
    const src = read('screens/Discover.tsx');
    expect(src).toMatch(/testID="video-captions-hidden"/);
    expect(src).toMatch(/parts\.caption\.fromBottom/);
  });

  it('burned-in captions use the same rows, colours and key words', () => {
    const src = read('create/video/paint.ts');
    expect(src).toMatch(/captionRows\(cue, chars\)/);
    expect(src).toMatch(/captionColors\.backing/);
    expect(src).toMatch(/captionColors\.key/);
    expect(src).not.toMatch(/cinema\.scrim/);
  });
});
