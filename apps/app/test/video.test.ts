/** W6.4 the video editor's edit model, the moving Orbit Mark and the sound stretch (L27, L22). */
import { describe, expect, it } from 'vitest';
import { create } from '@yuhshi/registers';
import { fitToLimit, isUntouched, movePart, outputTime, playLength, redoVideo, removePart, splitAt, startVideoEdit, trimPart, undoVideo, videoHistoryOf, changeVideo } from '../src/create/video/timeline';
import { glideBounds, orbitPose } from '../src/create/video/orbit';
import { markLayout } from '../src/save/mark';
import { stretch } from '../src/create/video/encode';

describe('the video edit (L27)', () => {
  it('splits, removes, reorders and trims parts without touching the original', () => {
    let e = startVideoEdit(10);
    expect(isUntouched(e, 10)).toBe(true);
    e = splitAt(e, 4);
    e = splitAt(e, 7);
    expect(e.parts.map((p) => [p.start, p.end])).toEqual([[0, 4], [4, 7], [7, 10]]);
    // Never a part shorter than the register's shortest.
    expect(splitAt(e, 4.2)).toBe(e);
    e = removePart(e, e.parts[1]!.id);
    e = movePart(e, e.parts[1]!.id, -1);
    expect(e.parts.map((p) => [p.start, p.end])).toEqual([[7, 10], [0, 4]]);
    e = trimPart(e, e.parts[1]!.id, 'end', -1, 10);
    expect(playLength(e)).toBe(6);
    expect(outputTime(e, 1, 1)).toBe(4);
    expect(outputTime(e, 1, 3.5)).toBeNull();
    expect(playLength({ ...e, speed: 2 })).toBe(3);
    expect(isUntouched(e, 10)).toBe(false);
    // The last part can't be removed: there is always something to send.
    const one = startVideoEdit(5);
    expect(removePart(one, one.parts[0]!.id).parts).toHaveLength(1);
  });

  it('keeps a long video within the longest Yuhshi by shortening its end', () => {
    const e = fitToLimit(startVideoEdit(400));
    expect(playLength(e)).toBe(create.editor.video.maxSeconds);
    expect(playLength(fitToLimit({ ...startVideoEdit(400), speed: 2 }))).toBe(create.editor.video.maxSeconds);
  });

  it('undoes and redoes every change', () => {
    let h = videoHistoryOf(startVideoEdit(8));
    h = changeVideo(h, splitAt(h.now, 3));
    h = changeVideo(h, { ...h.now, speed: 1.5 });
    expect(undoVideo(h).now.speed).toBe(1);
    expect(undoVideo(undoVideo(h)).now.parts).toHaveLength(1);
    expect(redoVideo(undoVideo(h)).now.speed).toBe(1.5);
  });
});

describe('the moving Orbit Mark (L22)', () => {
  const W = 720;
  const H = 1280;
  const L = markLayout(W, H, { withName: true });

  it('keeps the locked timing: a glide every 7 seconds with an 8-degree bank', () => {
    expect(create.mark.motion.glideEverySeconds).toBe(7);
    expect(create.mark.motion.bankDegrees).toBe(8);
    const tilts = Array.from({ length: 200 }, (_, i) => orbitPose(7 + (i / 200) * create.mark.motion.glideSeconds, L, W, H).tilt);
    expect(Math.max(...tilts)).toBeCloseTo(8, 1);
    expect(Math.min(...tilts)).toBeGreaterThanOrEqual(0);
    // Mid-glide it has moved and leaves a trail; well before 7 s it rests where the still mark would be.
    const mid = orbitPose(7.8, L, W, H);
    expect(mid.trail.length).toBeGreaterThan(0);
    const rest = orbitPose(4, L, W, H);
    expect(rest.trail).toHaveLength(0);
    expect(rest.x).toBeCloseTo(L.emblem.x + L.emblem.width / 2);
    expect(Math.abs(rest.scale - 1)).toBeLessThanOrEqual(create.mark.motion.breathScale);
    // Back at rest after the glide.
    const after = orbitPose(7 + create.mark.motion.glideSeconds + 0.01, L, W, H);
    expect(after.x).toBeCloseTo(rest.x);
  });

  it('never leaves the picture during a glide, on every shape and both reading directions', () => {
    for (const [w, h] of [[720, 1280], [1280, 720], [720, 720], [480, 640]] as const) {
      for (const rtl of [false, true]) {
        const lay = markLayout(w, h, { rtl, withName: true });
        const b = glideBounds(lay, w, h);
        expect(b.left).toBeGreaterThanOrEqual(0);
        expect(b.top).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(w);
        expect(b.bottom).toBeLessThanOrEqual(h);
      }
    }
  });

  it('unfolds from nothing, and with reduced motion only fades in and stays still', () => {
    expect(orbitPose(0, L, W, H).opacity).toBe(0);
    expect(orbitPose(create.mark.motion.unfoldSeconds, L, W, H).opacity).toBe(1);
    for (const t of [0.4, 3, 7.8, 14.5]) {
      const p = orbitPose(t, L, W, H, true);
      expect(p.tilt).toBe(0);
      expect(p.scale).toBe(1);
      expect(p.trail).toHaveLength(0);
      expect(p.x).toBeCloseTo(L.emblem.x + L.emblem.width / 2);
    }
  });
});

describe('the sound at other speeds', () => {
  it('changes how long a sound lasts without changing its pitch', () => {
    const sr = 48000;
    const tone = new Float32Array(sr).map((_, i) => Math.sin((2 * Math.PI * 440 * i) / sr));
    const crossings = (x: Float32Array) => {
      let n = 0;
      for (let i = 1; i < x.length; i++) if (x[i - 1]! < 0 && x[i]! >= 0) n++;
      return n / (x.length / sr);
    };
    for (const speed of [0.5, 1.5, 2]) {
      const out = stretch(tone, speed);
      expect(out.length).toBe(Math.round(sr / speed));
      // Still about 440 cycles a second.
      expect(Math.abs(crossings(out.subarray(4096, out.length - 4096)) - 440)).toBeLessThan(25);
    }
  });
});
