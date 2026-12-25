/** The moving mark steps aside from faces in its middle places (registers/create.v1.json mark.signature.faces). */
import { describe, expect, it } from 'vitest';
import { faceSits, middleBox } from '../src/save/faces';
import { signaturePose } from '../src/create/video/signature';

const SIDE = 100;
/** A person: a round head with its middle at (x, y) and this radius, and shoulders and a body under it. */
const person = (x: number, y: number, r: number, aspect: number) => {
  const m = new Float32Array(SIDE * SIDE);
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    const [dx, dy] = [((i / SIDE - x) * aspect), j / SIDE - y];
    if (Math.hypot(dx, dy / 1.25) < r || (dy > r * 1.1 && Math.abs(dx) < r * 2.2)) m[j * SIDE + i] = 1;
  }
  return m;
};
const [left, right] = [middleBox('middle-left'), middleBox('middle-right')];

describe('the mark and faces', () => {
  it('a close face in the middle takes both middle places of an upright video', () => {
    const m = person(0.5, 0.45, 0.2, 9 / 16);
    expect(faceSits(m, SIDE, left, 9 / 16)).toBe(true);
    expect(faceSits(m, SIDE, right, 9 / 16)).toBe(true);
  });
  it('a face on one side takes only that place', () => {
    const m = person(0.28, 0.5, 0.1, 16 / 9);
    expect(faceSits(m, SIDE, left, 16 / 9)).toBe(true);
    expect(faceSits(m, SIDE, right, 16 / 9)).toBe(false);
  });
  it('a chest or legs under the mark never count: the face is higher up', () => {
    const m = person(0.5, 0.18, 0.06, 9 / 16);
    expect(faceSits(m, SIDE, left, 9 / 16)).toBe(false);
    expect(faceSits(m, SIDE, right, 9 / 16)).toBe(false);
  });
  it('nobody there: nothing to step aside from', () => {
    expect(faceSits(new Float32Array(SIDE * SIDE), SIDE, left, 1)).toBe(false);
  });
  it('goes where it is told, else to its usual places', () => {
    const b = { width: 720, height: 1280, block: { width: 200, height: 80 }, seconds: 30 };
    expect(signaturePose(20, b).y).toBe(640);
    expect(signaturePose(20, { ...b, places: ['bottom-left', 'top-right'] }).y).toBeLessThan(200);
  });
});
