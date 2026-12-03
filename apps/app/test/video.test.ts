/** W6.4 the video editor's edit model, the moving Orbit Mark and the sound stretch (L27, L22). */
import { describe, expect, it } from 'vitest';
import { create } from '@yuhshi/registers';
import { fitToLimit, isUntouched, movePart, outputTime, playLength, redoVideo, removePart, splitAt, startVideoEdit, trimPart, undoVideo, videoHistoryOf, changeVideo } from '../src/create/video/timeline';
import { places, signatureBounds, signaturePose, slots } from '../src/create/video/signature';
import { exportGains } from '../src/create/video/encode';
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

describe('the Yuhshi Sequential Signature V2.0 (owner 2026-12-02 and 2026-12-03)', () => {
  const W = 720;
  const H = 1280;
  const box = (seconds: number) => ({ width: W, height: H, block: { width: 187, height: 90 }, seconds });

  it('uses 2 places up to 30 s, 3 up to a minute, then 3 a minute plus 2 or 3 for the rest (owner 2026-12-03)', () => {
    const count = (s: number) => places(s).length;
    expect([count(5), count(15), count(30), count(31), count(45), count(60)]).toEqual([2, 2, 2, 3, 3, 3]);
    expect([count(75), count(90), count(91), count(120), count(135), count(150), count(151), count(180), count(600)]).toEqual([5, 5, 6, 6, 8, 8, 9, 9, 30]);
    expect(places(120)).toEqual(['bottom-left', 'middle-right', 'top-right', 'top-left', 'middle-left', 'bottom-right']);
    // The order keeps going round the six.
    expect(places(150).slice(6)).toEqual(['bottom-left', 'middle-right']);
    expect(places(90)).toEqual(['bottom-left', 'middle-right', 'top-right', 'top-left', 'middle-left']);
    // The video's time is shared equally: from 30 s up, never less than 10 s a place nor more than 20 s.
    expect(slots(90).map((x) => x.end - x.start)).toEqual([18, 18, 18, 18, 18]);
    expect(slots(8).map((x) => x.end - x.start)).toEqual([4, 4]);
    for (let s = 30; s <= 600; s += 1) {
      const each = s / count(s);
      expect(each).toBeGreaterThanOrEqual(10);
      expect(each).toBeLessThanOrEqual(20 + 1e-9);
    }
  });

  it('is at bottom left, then middle right, then top right', () => {
    const b = box(60);
    const one = signaturePose(10, b);
    const two = signaturePose(30, b);
    const three = signaturePose(50, b);
    expect(one.x).toBeLessThan(W / 2);
    expect(one.y).toBeGreaterThan(H * 0.8);
    expect(two.x).toBeGreaterThan(W / 2);
    expect(two.y).toBe(H / 2);
    expect(three.x).toBe(two.x);
    expect(three.y).toBeLessThan(H * 0.2);
    // A 2 minute video carries on round: top left, middle left, bottom right.
    const later = [70, 90, 110].map((x) => signaturePose(x, box(120)));
    expect(later[0]!.x).toBeLessThan(W / 2);
    expect(later[2]!.x).toBeGreaterThan(W / 2);
    expect(later[2]!.y).toBeGreaterThan(H * 0.8);
  });

  it('fades out over 400 ms, is invisible for 150 ms and fades in over 500 ms, never sliding', () => {
    // 20 s: two places of 10 s, so the change is at 10 s.
    const b = box(20);
    expect(signaturePose(0, b).opacity).toBe(0);
    expect(signaturePose(0.25, b).opacity).toBeCloseTo(0.5);
    expect(signaturePose(9.5, b).opacity).toBe(1);
    expect(signaturePose(9.8, b).opacity).toBeCloseTo(0.5);
    expect(signaturePose(10.05, b).opacity).toBe(0);
    expect(signaturePose(10.4, b).opacity).toBeCloseTo(0.5);
    expect(signaturePose(10.65, b).opacity).toBe(1);
    // While fading it never moves: the place changes only while it is invisible.
    expect(signaturePose(9.8, b).x).toBe(signaturePose(5, b).x);
    expect(signaturePose(10.4, b).x).toBe(signaturePose(15, b).x);
    // No fade out at the end of the last place: the closing card follows.
    expect(signaturePose(19.9, b).opacity).toBe(1);
  });

  it('stays inside the picture on every shape', () => {
    for (const [w, h] of [[720, 1280], [1280, 720], [720, 720], [480, 640]] as const) {
      const r = signatureBounds({ width: w, height: h, block: { width: Math.max(96, Math.min(w, h) * 0.26), height: 80 }, seconds: 30 });
      expect(r.left).toBeGreaterThanOrEqual(0);
      expect(r.top).toBeGreaterThanOrEqual(0);
      expect(r.right).toBeLessThanOrEqual(w);
      expect(r.bottom).toBeLessThanOrEqual(h);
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

describe('Even volume in saved files, and the closing sound matched to the video (owner 2026-12-03)', () => {
  const sr = 16000;
  const tone = (amp: number, seconds: number) => Float32Array.from({ length: sr * seconds }, (_, i) => amp * Math.sin((2 * Math.PI * 997 * i) / sr));
  const db = (g: number) => Math.round(20 * Math.log10(g) * 10) / 10;
  it('turns a loud video down to -14 LUFS, never a quiet one up, and sets the closing 2 LU under it within its limits', () => {
    // A 0.1 sine is -23 LUFS and is left alone; the closing (a 0.5 sine, -9 LUFS) follows it down to -25.
    const closing = tone(0.5, 2);
    const quiet = exportGains([tone(0.1, 10)], closing, sr, 10);
    expect(quiet.video).toBe(1);
    expect(db(quiet.closing)).toBeCloseTo(-16, 0);
    // A loud video (about -9 LUFS) is turned down 5 dB; the closing sits at its mastered ceiling, -17.
    const loud = exportGains([tone(0.5, 10)], closing, sr, 10);
    expect(db(loud.video)).toBeCloseTo(-5, 0);
    expect(db(loud.closing)).toBeCloseTo(-8, 0);
    // No sound in the video: the set level.
    expect(db(exportGains(null, closing, sr, 10).closing)).toBeCloseTo(-8, 0);
    expect(db(exportGains([new Float32Array(sr * 10)], closing, sr, 10).closing)).toBeCloseTo(-8, 0);
    // Never quieter than -26 LUFS, even after a whisper-quiet video.
    expect(db(exportGains([tone(0.005, 10)], closing, sr, 10).closing)).toBeCloseTo(-17, 0);
  });
});
