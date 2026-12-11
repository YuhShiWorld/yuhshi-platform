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
    expect(videoRegister.captions.never).toContain('more than two lines on screen');
    expect(videoRegister.captions.style).toMatch(/pure white with no box/);
  });

  it('the player and the editor draw captions only through CaptionView: pure white, a black shadow, word by word', () => {
    const src = read('screens/captions.tsx');
    expect(src).toMatch(/export function CaptionView/);
    expect(src).toMatch(/return <CaptionView cue=\{cue\}/);
    expect(src).toMatch(/<CaptionView cue=\{showing\}/);
    // No box: the shadow is the background.
    expect(src).not.toMatch(/backgroundColor: captionColors/);
    expect(src).toMatch(/textShadowColor: captionColors\.edge/);
    expect(src).toMatch(/textShadowColor: captionColors\.halo/);
    expect(src).toMatch(/captionColors\.key/);
    // One language, never more than two rows on screen, each word in its place as it is said.
    expect(src).toMatch(/captionTrackFor\(captions, prefs\.captionLanguage \?\? w\.lang, prefs\.originalCaptions\)/);
    expect(src).toMatch(/captionPage\(layout\.rows, starts, time\)/);
    expect(src).toMatch(/wordStarts\(cue\)/);
    expect(src).not.toMatch(/cinema\.scrim/);
    expect(src).not.toMatch(/backdropFilter/);
    // A gentle appearance, and at once with reduced motion.
    expect(src).toMatch(/if \(reduced\) return o\.setValue\(1\)/);
    expect(src).toMatch(/duration: parts\.caption\.wordFadeMs/);
  });

  it('captions stay when the details are hidden', () => {
    const src = read('screens/Discover.tsx');
    expect(src).toMatch(/testID="video-captions-hidden"/);
    expect(src).toMatch(/parts\.caption\.fromBottom/);
  });

  it('burned-in captions use the same rows, colours and key words', () => {
    const src = read('create/video/paint.ts');
    expect(src).toMatch(/captionRows\(cue, chars\)/);
    expect(src).not.toMatch(/captionColors\.backing/);
    expect(src).toMatch(/shadowColor = sh\.color/);
    expect(src).toMatch(/wordStarts\(cue\)/);
    expect(src).toMatch(/captionColors\.key/);
    expect(src).not.toMatch(/cinema\.scrim/);
  });
});
