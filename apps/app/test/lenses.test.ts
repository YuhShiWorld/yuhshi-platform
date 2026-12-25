/** Lenses in the app (registers/lenses.v1.json): YuhShi's own colours and words, drawn by one painter, never near a face. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { words, type WordKey } from '@yuhshi/i18n';
import { create } from '@yuhshi/registers';
import { LENS_COLOURS, lenses } from '@yuhshi/registers/lenses';
import { brand, fusion } from '@yuhshi/tokens';
import { isUntouched, startVideoEdit } from '../src/create/video/timeline';

const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');

describe('lenses', () => {
  it('uses YuhShi’s own colours', () => {
    expect(LENS_COLOURS).toEqual({ indigo: fusion.indigo, violet: fusion.violet, teal: fusion.teal, horizon: brand.horizon, pulse: brand.pulse });
  });
  it('has a name for each of its own lenses in every language', () => {
    for (const lang of ['en', 'ar'] as const) for (const id of lenses.own) expect(words(lang).t(`lens.own.${id}` as WordKey), id).not.toMatch(/lens\.own/);
  });
  it('makes the video again when a lens is on, and sends it as chosen when none is', () => {
    const plain = startVideoEdit(10);
    expect(isUntouched(plain, 10)).toBe(true);
    expect(isUntouched({ ...plain, lens: { id: 'orbit' } }, 10)).toBe(false);
    expect(isUntouched({ ...plain, lens: null }, 10)).toBe(true);
  });
  it('is in both editors', () => {
    expect(create.editor.tools).toContain('lens');
    expect(create.editor.video.tools).toContain('lens');
  });
  it('never looks for a face: nothing that draws a lens in front of a person uses a model or reads the picture', () => {
    const files = ['src/create/lens.ts', 'src/components/LensLayer.tsx', 'src/components/LensPanel.tsx', 'src/components/LensSvg.tsx', '../../packages/registers/src/lenses.ts'];
    for (const f of files) expect(read(f), f).not.toMatch(/onnx|FaceDetector|mediapipe|getImageData|landmarks?\(/i);
    expect(readdirSync(join(__dirname, '../src/components')).filter((f) => f.startsWith('Lens')).sort()).toEqual(['LensLayer.tsx', 'LensPanel.tsx', 'LensSvg.tsx']);
  });
});
