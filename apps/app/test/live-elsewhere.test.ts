/** The picture that goes out elsewhere (registers/live-elsewhere.v1.json): where everything sits, tall and wide. */
import { describe, expect, it } from 'vitest';
import { guestBoxes, placeIn } from '../src/live-out/picture';

describe('the outside picture', () => {
  const wide = { x: 0, y: 0, w: 1280, h: 720 };
  it('an upright camera stands whole in a wide frame; a nearly fitting one fills it; a shared screen is never cut', () => {
    const up = placeIn(wide, { width: 720, height: 1280 });
    expect([up.fills, Math.round(up.at.w), up.at.h]).toEqual([false, 405, 720]);
    const near = placeIn(wide, { width: 1280, height: 800 });
    expect([near.fills, near.at.w, near.at.h]).toEqual([true, 1280, 800]);
    expect(placeIn(wide, { width: 1280, height: 800 }, true).at.h).toBe(720);
  });
  it('three guests and a face stay inside both frames without touching', () => {
    for (const [w, h] of [[1280, 720], [720, 1280]] as const) {
      const boxes = guestBoxes(w, h, 3);
      for (const b of boxes) expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h).toBe(true);
      for (let i = 1; i < 3; i++) expect(boxes[i]!.x - boxes[i - 1]!.x >= boxes[0]!.w || boxes[i]!.y - boxes[i - 1]!.y >= boxes[0]!.h).toBe(true);
    }
  });
});
