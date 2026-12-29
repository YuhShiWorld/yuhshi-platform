/**
 * The copyright check in the app (owner, 2026-12-10; registers/rights.v1.json): the editor's fixes for a section of the
 * sound that matched a registered song (Mute, Replace, Cut and Replace the whole sound), how each section stands, and the
 * post screen holding a video until every section is fixed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '@yuhshi/i18n';
import { blocking, rights, type SoundSection } from '@yuhshi/registers/rights';
import { cutRange, isQuiet, isUntouched, quietGain, quietRange, startVideoEdit } from '../src/create/video/timeline';
import { sectionFix } from '../src/create/video/SoundCheck';

const mark = (from: number, to: number, kind: SoundSection['kind'] = 'registered'): SoundSection => ({ from, to, song: 'sng_1', title: 'Sunlight', artist: 'Ama K', kind });

describe('copyright check fixes in the editor', () => {
  it('mutes a part with a short fade, and the part reads as fixed', () => {
    const e = quietRange(startVideoEdit(30), 10, 25);
    expect(isQuiet(e, 12)).toBe(true);
    expect(isQuiet(e, 9)).toBe(false);
    expect(isUntouched(e, 30)).toBe(false);
    const fade = rights.fixes.fadeSeconds;
    expect(quietGain(e.quiet!, 15, fade)).toBe(0);
    expect(quietGain(e.quiet!, 5, fade)).toBe(1);
    expect(quietGain(e.quiet!, 10 - fade / 2, fade)).toBeCloseTo(0.5, 5);
    expect(sectionFix(e, mark(10, 25))).toBe('muted');
    expect(sectionFix(startVideoEdit(30), mark(10, 25))).toBe('open');
  });

  it('replaces a part: silent there, with a library track added', () => {
    const e = { ...quietRange(startVideoEdit(30), 10, 25), added: { kind: 'library' as const, id: 'golden-hour', name: 'golden-hour', seconds: 30, volume: 1 } };
    expect(sectionFix(e, mark(10, 25))).toBe('replaced');
  });

  it('cuts a part out of the video and keeps what is either side', () => {
    const e = cutRange(startVideoEdit(30), 10, 25);
    expect(e.parts.map((p) => [p.start, p.end])).toEqual([[0, 10], [25, 30]]);
    expect(sectionFix(e, mark(10, 25))).toBe('cut');
    // Something always stays.
    expect(cutRange(startVideoEdit(5), 0, 5).parts).toHaveLength(1);
  });

  it('replacing the whole sound fixes every section', () => {
    const e = { ...startVideoEdit(30), sound: false };
    expect(sectionFix(e, mark(10, 25))).toBe('muted');
  });

  it('only registered and reported songs block; YuhShi library songs are cleared', () => {
    expect(blocking([mark(0, 10, 'library'), mark(12, 20, 'reported')]).map((s) => s.kind)).toEqual(['reported']);
  });

  it('the post screen holds a video with open sections and opens the editor with them marked', () => {
    const src = readFileSync(resolve(__dirname, '../src/screens/Discover.tsx'), 'utf8');
    expect(src).toMatch(/blocking\(up\.data\.sound/);
    expect(src).toMatch(/need\(!soundMarks\.length, /);
    expect(src).toMatch(/editVideo\(whole, \{ marks: soundMarks \}\)/);
    expect(en['video.soundFix']).toBe('Fix the sound');
  });
});
