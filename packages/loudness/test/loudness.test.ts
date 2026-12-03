/** Even volume: BS.1770-4 measured correctly, and the playback, Even volume and export rules (registers/video.v1.json). */
import { describe, expect, it } from 'vitest';
import { exportPlan, LOUDNESS, measure, playbackGainDb, steadyCutDb, volumeFor } from '../src/index';

const sr = 48000;
const sine = (dbfs: number, seconds: number, freq = 997) => Float32Array.from({ length: sr * seconds }, (_, i) => 10 ** (dbfs / 20) * Math.sin((2 * Math.PI * freq * i) / sr));

describe('loudness to ITU-R BS.1770-4', () => {
  it('reads the standard reference: a 997 Hz sine at -20 dBFS in one channel is -23.0 LUFS, in both -20.0', () => {
    const tone = sine(-20, 5);
    expect(measure([tone, new Float32Array(tone.length)], sr).integrated).toBeCloseTo(-23.0, 0);
    expect(Math.abs(measure([tone, tone], sr).integrated! - -20.0)).toBeLessThanOrEqual(0.15);
    expect(Math.abs(measure([tone], sr).integrated! - -23.0)).toBeLessThanOrEqual(0.15);
  });
  it('gates out silence and quiet stretches, and calls pure silence silent', () => {
    const half = sine(-20, 5);
    const withGap = new Float32Array(sr * 10);
    withGap.set(half, 0);
    expect(Math.abs(measure([withGap], sr).integrated! - -23.0)).toBeLessThanOrEqual(0.2);
    expect(measure([new Float32Array(sr * 3)], sr).integrated).toBeNull();
  });
  it('works at the other sample rates phones and browsers use', () => {
    for (const rate of [44100, 24000, 16000]) {
      const t = Float32Array.from({ length: rate * 4 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 997 * i) / rate));
      expect(Math.abs(measure([t], rate).integrated! - -23.0)).toBeLessThanOrEqual(0.3);
    }
  });
});

describe('Even volume rules', () => {
  it('turns loud sounds down to -14 LUFS and never turns quiet ones up', () => {
    expect(LOUDNESS.targetLufs).toBe(-14);
    expect(playbackGainDb(-8)).toBe(-6);
    expect(playbackGainDb(-14)).toBe(0);
    expect(playbackGainDb(-22)).toBe(0);
    expect(playbackGainDb(null)).toBe(0);
    expect(volumeFor(-6)).toBeCloseTo(0.501, 2);
    expect(volumeFor(3)).toBe(1);
  });
  it('brings sudden loud moments down gently, never more than the largest cut, never up', () => {
    const shortTerm = [-16, -16, -6, -6, -16];
    expect(steadyCutDb(0, shortTerm, 0.5, 0)).toBe(0);
    expect(steadyCutDb(1.0, shortTerm, 0.5, 0)).toBeCloseTo(-(-6 - (-14 + 3)) * 0.6);
    // It starts before the loud moment arrives.
    expect(steadyCutDb(0.75, shortTerm, 0.5, 0)).toBeLessThan(0);
    expect(steadyCutDb(1, [0, 0], 0.5, 0)).toBeCloseTo(-6.6);
    expect(steadyCutDb(1, [20, 20], 0.5, 0)).toBe(-LOUDNESS.evenVolume.maxCutDb);
    for (const t of [0, 0.3, 1.1, 2]) expect(steadyCutDb(t, shortTerm, 0.5, 0)).toBeLessThanOrEqual(0);
  });
  it('sets the closing sound a little under the video, within its floor and mastered level', () => {
    const C = LOUDNESS.closing;
    // A loud video is turned down to -14; the closing then sits 2 LU under it, capped at its mastered -17.
    expect(exportPlan(-8, -17)).toEqual({ videoGainDb: -6, closingGainDb: 0 });
    // A quiet video stays quiet, and the closing follows it down.
    expect(exportPlan(-22, -17)).toEqual({ videoGainDb: 0, closingGainDb: -7 });
    // Very quiet: never below the floor. No sound in the video: the set level.
    expect(exportPlan(-40, -17).closingGainDb).toBe(C.minLufs - -17);
    expect(exportPlan(null, -17).closingGainDb).toBe(Math.min(0, C.silentVideoLufs - -17));
  });
});
