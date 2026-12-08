import { describe, expect, it } from 'vitest';
import { create } from '@yuhshi/registers';
import { applyMatrix, editColour, hexToRgb, NO_LIGHT, perceivedLightness } from '../src/create/color';
import { enhanceFor, measurePixels, withEnhance, type Measure } from '../src/create/video/enhance';
import { hlgToScene, isHdr, KNEE, layoutOf, PEAK, pqToNits, REFERENCE_WHITE, rollOff, srgb } from '../src/create/video/hdr';
import { isUntouched, startVideoEdit } from '../src/create/video/timeline';

/** The ten tones of the Monk Skin Tone Scale. */
const MONK = ['#f6ede4', '#f3e7db', '#f7ead0', '#eadaba', '#d7bd96', '#a07e56', '#825c43', '#604134', '#3a312a', '#292420'];
const { skinLightnessShiftMax, skinLightnessSpreadMax } = create.editor.fairness as { skinLightnessShiftMax: number; skinLightnessSpreadMax: number };
const L = create.editor.light;

/** A frame as RGBA pixels: mostly the person's skin, with the rest of an ordinary scene around them. */
function scene(skin: string, light = 1): Uint8ClampedArray {
  const px: [number, number, number][] = [];
  const [r, g, b] = hexToRgb(skin).map((v) => v * 255) as [number, number, number];
  for (let i = 0; i < 700; i++) px.push([r, g, b]);
  for (let i = 0; i < 60; i++) px.push([242, 240, 236]); // a white shirt, a window
  for (let i = 0; i < 60; i++) px.push([14, 12, 12]); // shadows, hair
  for (let i = 0; i < 180; i++) px.push([[60, 120, 170], [190, 90, 60], [90, 150, 80]][i % 3] as [number, number, number]); // the room
  const out = new Uint8ClampedArray(px.length * 4);
  px.forEach(([a, c, d], i) => out.set([a * light, c * light, d * light, 255], i * 4));
  return out;
}

describe('HDR in normal colour (owner, 2026-12-08)', () => {
  it('follows the BT.2100 curves: HLG 75% is reference white, PQ 58% is about 203 nits', () => {
    // HLG at 75% is reference white on a 1000-nit display (system gamma 1.2): 203 nits.
    expect(1000 * hlgToScene(0.75) ** 1.2).toBeCloseTo(REFERENCE_WHITE, -0.5);
    expect(pqToNits(0.58)).toBeGreaterThan(190);
    expect(pqToNits(0.58)).toBeLessThan(215);
    expect(pqToNits(1)).toBeCloseTo(10000, -1);
    expect(hlgToScene(0)).toBe(0);
    expect(hlgToScene(1)).toBeCloseTo(1, 3);
  });

  it('leaves everything below the knee alone and keeps reference white bright', () => {
    for (const x of [0, 0.1, 0.5, KNEE]) expect(rollOff(x)).toBe(x);
    expect(rollOff(1)).toBeGreaterThan(0.94);
    expect(srgb(rollOff(1))).toBeGreaterThan(0.97);
  });

  it('rolls highlights off smoothly up to white at the peak, with no step and nothing going backwards', () => {
    let last = 0;
    for (let x = 0; x <= PEAK + 2; x += 0.01) {
      const y = rollOff(x);
      expect(y).toBeGreaterThanOrEqual(last - 1e-12);
      expect(y).toBeLessThanOrEqual(1 + 1e-12);
      last = y;
    }
    expect(rollOff(PEAK)).toBeCloseTo(1, 6);
    // The same slope on both sides of the knee: no visible band.
    const d = 1e-4;
    expect((rollOff(KNEE + d) - rollOff(KNEE)) / d).toBeCloseTo(1, 2);
  });

  it('knows HDR and the frame layouts it can read, and leaves the rest to the browser', () => {
    expect(isHdr({ transfer: 'hlg' as VideoTransferCharacteristics })).toBe(true);
    expect(isHdr({ transfer: 'pq' as VideoTransferCharacteristics })).toBe(true);
    expect(isHdr({ transfer: 'bt709' })).toBe(false);
    expect(isHdr(null)).toBe(false);
    expect(layoutOf('I420P10')).toEqual({ chromaX: 2, chromaY: 2, tenBit: true, nv12: false });
    expect(layoutOf('NV12')?.nv12).toBe(true);
    expect(layoutOf('RGBA')).toBeNull();
  });
});

describe('Enhance (owner, 2026-12-08)', () => {
  it('is never on by itself, and counts as an edit once turned on', () => {
    const e = startVideoEdit(10);
    expect(e.enhance).toBeNull();
    expect(isUntouched(e, 10)).toBe(true);
    expect(isUntouched({ ...e, enhance: { exposure: 0.25 } }, 10)).toBe(false);
  });

  it('does not brighten a well-lit person, whatever their skin tone', () => {
    for (const tone of MONK) expect(enhanceFor(measurePixels(scene(tone))).exposure, tone).toBeUndefined();
  });

  it('treats every skin tone alike: the same light for the same scene, and skin never lightened past the editor limit', () => {
    const shifts = MONK.map((tone) => {
      const light = withEnhance(NO_LIGHT, enhanceFor(measurePixels(scene(tone))));
      const { matrix } = editColour(light, 'original', 1);
      const [r, g, b] = hexToRgb(tone).map((v) => v * 255) as [number, number, number];
      return perceivedLightness(...applyMatrix(matrix, r, g, b)) - perceivedLightness(r, g, b);
    });
    for (const [i, s] of shifts.entries()) expect(s, MONK[i]).toBeLessThanOrEqual(skinLightnessShiftMax);
    expect(Math.max(...shifts) - Math.min(...shifts)).toBeLessThanOrEqual(skinLightnessSpreadMax);
  });

  it('lifts a genuinely dim video by the same amount for every skin tone', () => {
    const lifts = MONK.map((tone) => enhanceFor(measurePixels(scene(tone, 0.5))).exposure ?? 0);
    for (const x of lifts) expect(x).toBeGreaterThan(0);
    expect(new Set(lifts).size).toBe(1);
  });

  it('never darkens or dulls, stays on the controls own steps and inside their ranges', () => {
    const cases: Measure[] = [
      { high: 0.2, low: 0.01, colour: 0.02 },
      { high: 0.5, low: 0.3, colour: 0.15 },
      { high: 0.99, low: 0, colour: 0.5 },
      { high: 0.84, low: 0.05, colour: 0.08 },
    ];
    for (const m of cases) {
      const x = enhanceFor(m);
      for (const [k, v] of Object.entries(x) as [keyof typeof L, number][]) {
        expect(v, k).toBeGreaterThan(0);
        expect(v, k).toBeLessThanOrEqual(L[k].max);
        expect(Math.abs(v / L[k].step - Math.round(v / L[k].step)), k).toBeLessThan(1e-6);
      }
    }
    // Already bright and colourful: nothing to do.
    expect(enhanceFor({ high: 0.99, low: 0.02, colour: 0.5 })).toEqual({});
  });

  it('adds to the person\'s own light and stays inside each control\'s range', () => {
    const own = { ...NO_LIGHT, exposure: 0.75, saturation: 0.5 };
    const out = withEnhance(own, { exposure: 0.5, saturation: 0.2 });
    expect(out.exposure).toBe(L.exposure.max);
    expect(out.saturation).toBe(L.saturation.max);
    expect(withEnhance(own, null)).toBe(own);
  });
});
