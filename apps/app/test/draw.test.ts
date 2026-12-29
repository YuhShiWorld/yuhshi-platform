/** Drawing and blurred areas in YuhEdit (registers/create.v1.json editor.draw, editor.video.blur). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { create } from '@yuhshi/registers';
import { fusion } from '@yuhshi/tokens';
import { addPoint, D, fusionAt, lineShows, lineUnder, shapePath, SHAPES, strokesOf, type DrawnLine } from '../src/create/draw';
import { newItem, pinch, sizeMax } from '../src/create/text-layer';
import { isUntouched, startVideoEdit } from '../src/create/video/timeline';

const line = (p: Partial<DrawnLine> = {}): DrawnLine => ({ id: 'd1', at: [0.1, 0.5, 0.5, 0.5, 0.9, 0.5], pen: 'pen', colour: 'pulse', size: 'medium', ...p });
const src = (f: string) => readFileSync(join(process.cwd(), 'src/create', f), 'utf8');

describe('lines', () => {
  it('keeps points inside the picture, leaves out moves too small to matter, and stops at the limit', () => {
    expect(addPoint([], -0.2, 1.4)).toEqual([0, 1]);
    const a = addPoint([], 0.5, 0.5);
    expect(addPoint(a, 0.5 + D.minStep / 3, 0.5)).toBe(a);
    const full = Array.from({ length: D.maxPoints * 2 }, () => 0.5);
    expect(addPoint(full, 0.9, 0.9)).toBe(full);
  });
  it('is the same line at every size: the width follows the picture', () => {
    const [small] = strokesOf(line(), 300, 400), [big] = strokesOf(line(), 900, 1200);
    expect(big!.width / small!.width).toBeCloseTo(3);
  });
  it('a touch without a move is a dot with every pen', () => {
    for (const pen of D.pens as DrawnLine['pen'][]) {
      const s = strokesOf(line({ pen, at: [0.5, 0.5] }), 300, 300);
      expect(s.length).toBeGreaterThan(0);
      for (const x of s) expect(x.d).not.toContain('NaN');
    }
  });
  it('Fusion runs from indigo through violet to teal without a gap', () => {
    expect(fusionAt(0).toLowerCase()).toBe(fusion.indigo.toLowerCase());
    expect(fusionAt(0.5).toLowerCase()).toBe(fusion.violet.toLowerCase());
    const at = Array.from({ length: 80 }, (_, i) => [i / 80, 0.5 + Math.sin(i / 9) / 4]).flat();
    const s = strokesOf(line({ pen: 'fusion', at }), 400, 400);
    expect(s.length).toBe(D.fusionSteps);
    // Each step starts where the one before it ended.
    for (let i = 1; i < s.length; i++) expect(s[i]!.d.match(/^M([-\d.]+ [-\d.]+)/)![1]).toBe(s[i - 1]!.d.match(/L([-\d.]+ [-\d.]+)$/)![1]);
  });
  it('the eraser takes the line on top, and nothing where there is none', () => {
    const under = line(), over = line({ id: 'd2' });
    expect(lineUnder([under, over], 150, 152, 300, 300)).toBe('d2');
    expect(lineUnder([under, over], 150, 20, 300, 300)).toBeNull();
  });
  it('shows only while its own time runs on a video, and always on a photo', () => {
    const l = line({ from: 2, to: 5 });
    expect([1, 2, 4.9, 5].map((t) => lineShows(l, t))).toEqual([false, true, true, false]);
    expect(lineShows(l, null)).toBe(true);
  });
});

describe('in the editors', () => {
  it('photos and videos both draw, and a video with only a line on it is made again, never sent as chosen', () => {
    expect(create.editor.tools).toContain('draw');
    expect(create.editor.video.tools).toEqual(expect.arrayContaining(['draw', 'blur']));
    const e = startVideoEdit(10);
    expect(isUntouched(e, 10)).toBe(true);
    expect(isUntouched({ ...e, lines: [line()] }, 10)).toBe(false);
    expect(isUntouched({ ...e, texts: [newItem('blur')] }, 10)).toBe(false);
  });
  it('shapes need no drawing: they are placed like words, and can be larger', () => {
    for (const s of SHAPES) expect(shapePath(s, 100).d).toMatch(/^M/);
    const from = { distance: 10, angle: 0 }, now = { distance: 1000, angle: 0 };
    expect(pinch({ size: 0.3, angle: 0 }, from, now, sizeMax('shape')).size).toBe(0.9);
    expect(pinch({ size: 0.3, angle: 0 }, from, now).size).toBe(0.4);
  });
  it('a blurred area is painted into the frame before anything is put on top', () => {
    const p = src('video/paint.ts');
    const at = (x: string) => p.indexOf(x, p.indexOf('  paint(source'));
    expect(at('drawBlurItem(')).toBeGreaterThan(at('drawFinish('));
    expect(at('drawBlurItem(')).toBeLessThan(at('drawLines('));
    expect(at('drawLines(')).toBeLessThan(at('drawText('));
  });
  it('on phones, what is drawn and placed is inside what is saved', () => {
    const p = src('Preview.native.tsx');
    const inside = p.slice(p.indexOf('<View ref={shot}'));
    expect(inside).toContain('{children}');
    expect(src('Editor.tsx').replace(/\s+/g, ' ')).toMatch(/<Preview [^]*<DrawLayer [^]*<TextLayer [^]*<\/Preview>/);
  });
});
