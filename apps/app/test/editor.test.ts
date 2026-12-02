/** The photo editor's core (L27): colour maths, fairness on skin tones, crop and history. */
import { describe, expect, it } from 'vitest';
import { create } from '@yuhshi/registers';
import { applyMatrix, editColour, FILTERS, hexToRgb, perceivedLightness, NO_LIGHT, type FilterId } from '../src/create/color';
import { change, clampSetting, cropRect, historyOf, redo, startEdit, undo } from '../src/create/edits';

/** The ten tones of the Monk Skin Tone Scale. */
const MONK = ['#f6ede4', '#f3e7db', '#f7ead0', '#eadaba', '#d7bd96', '#a07e56', '#825c43', '#604134', '#3a312a', '#292420'];

function filtered(hex: string, id: FilterId): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v * 255) as [number, number, number];
  const { matrix, overlay } = editColour(NO_LIGHT, id, 1);
  let out = applyMatrix(matrix, r, g, b);
  if (overlay) {
    const [fr, fg, fb] = hexToRgb(overlay.from), [tr, tg, tb] = hexToRgb(overlay.to);
    const c = [((fr + tr) / 2) * 255, ((fg + tg) / 2) * 255, ((fb + tb) / 2) * 255];
    out = out.map((v, i) => Math.round(v * (1 - overlay.alpha) + c[i]! * overlay.alpha)) as [number, number, number];
  }
  return out;
}

describe('the photo editor (L27)', () => {
  it('lists exactly the register\'s filters, and the original changes nothing', () => {
    expect(Object.keys(FILTERS)).toEqual(create.editor.filters);
    expect(applyMatrix(editColour(NO_LIGHT, 'original', 1).matrix, 120, 80, 40)).toEqual([120, 80, 40]);
  });

  it('never lightens skin, and treats darker and lighter skin alike, on all ten Monk tones', () => {
    const { skinLightnessShiftMax, skinLightnessSpreadMax } = create.editor.fairness;
    for (const id of Object.keys(FILTERS) as FilterId[]) {
      const shifts = MONK.map((tone) => {
        const [r, g, b] = hexToRgb(tone).map((v) => v * 255) as [number, number, number];
        return perceivedLightness(...filtered(tone, id)) - perceivedLightness(r, g, b);
      });
      for (const [i, s] of shifts.entries()) expect(s, `${id} on ${MONK[i]}`).toBeLessThanOrEqual(skinLightnessShiftMax);
      expect(Math.max(...shifts) - Math.min(...shifts), `${id} spread`).toBeLessThanOrEqual(skinLightnessSpreadMax);
    }
  });

  it('crops to the chosen shape, zooms enough to hide straightened corners, and keeps settings in range', () => {
    const e = { ...startEdit('exchange'), aspect: '1:1' as const };
    expect(cropRect(1200, 900, e)).toEqual({ x: 150, y: 0, w: 900, h: 900 });
    const tilted = cropRect(1200, 900, { ...e, straighten: 10 });
    expect(tilted.w).toBeLessThan(900);
    expect(cropRect(900, 1200, { ...e, rotate: 90 }).w).toBe(900);
    expect(clampSetting('brightness', 0.9)).toBe(0.3);
    expect(clampSetting('straighten', -3.4)).toBe(-3);
  });

  it('undoes and redoes every change', () => {
    let h = historyOf(startEdit('exchange'));
    h = change(h, { ...h.now, filter: 'fusion' });
    h = change(h, { ...h.now, rotate: 90 });
    expect(undo(h).now.rotate).toBe(0);
    expect(redo(undo(h)).now.rotate).toBe(90);
    expect(undo(undo(h)).now.filter).toBe('original');
  });
});
