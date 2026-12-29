/** Your own sounds (NOTICE): what the editor does to a sound, worked out on the device. */
import { describe, expect, it } from 'vitest';
import { measure } from '@yuhshi/loudness';
import { notice } from '@yuhshi/registers/notice';
import { alike, applyTonePreset, beats, cutTo, newTone, joinSounds, renderTone, shape, soundsAlike, TONE_PRESETS, tonePresetOf, wav, wave } from '../src/tones/edit';

const SR = 44100;
const tone = (seconds: number, hz: number, level = 0.3, f: (t: number) => number = () => 1) => [Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => Math.sin((2 * Math.PI * hz * i) / SR) * level * f(i / SR))];
const plain = (seconds: number) => ({ ...newTone(seconds), even: false, fadeOut: false });
const rms = (x: Float32Array, a = 0, b = x.length) => Math.sqrt(x.subarray(a, b).reduce((n, v) => n + v * v, 0) / (b - a));

describe('cutting', () => {
  it('starts with the first part, at most as long as a ring may be', () => {
    expect(newTone(200)).toMatchObject({ start: 0, end: notice.sounds.own.maxSeconds });
    expect(newTone(2)).toMatchObject({ start: 0, end: 2 });
  });
  it('keeps both edges right, whichever is moved', () => {
    const e = newTone(200);
    expect(cutTo(e, 'start', 50, 200)).toMatchObject({ start: 50, end: 50.3 });
    expect(cutTo(e, 'end', 100, 200)).toMatchObject({ start: 70, end: 100 });
    expect(cutTo({ ...e, start: 10, end: 20 }, 'end', 5, 200)).toMatchObject({ start: 4.7, end: 5 });
    expect(cutTo(e, 'start', 999, 200).end).toBeLessThanOrEqual(200);
  });
  it('gives exactly the part that was chosen, and never touches the file', () => {
    const file = tone(3, 440);
    const before = file[0]!.slice();
    expect(renderTone(file, SR, { ...plain(3), start: 1, end: 2.5 })[0]!.length).toBe(1.5 * SR);
    expect(file[0]).toEqual(before);
  });
});

describe('making it ring well', () => {
  it('brings quiet and loud sounds to the same loudness, without crackling', () => {
    for (const level of [0.02, 0.9]) {
      const out = renderTone(tone(4, 1000, level), SR, { ...newTone(4), fadeOut: false });
      expect(measure(out, SR).integrated!).toBeCloseTo(notice.sounds.targetLufs, 0);
    }
    const loud = renderTone(tone(4, 1000, 0.9), SR, { ...newTone(4), volume: 200 })[0]!;
    expect(loud.every((v) => Math.abs(v) <= 1)).toBe(true);
  });
  it('fades, and gets louder step by step', () => {
    const x = renderTone(tone(4, 440), SR, { ...plain(4), fadeIn: true, fadeOut: true })[0]!;
    expect(rms(x, 0, SR / 10)).toBeLessThan(rms(x, 2 * SR, 2.1 * SR) / 4);
    expect(rms(x, 3.9 * SR, 4 * SR)).toBeLessThan(rms(x, 2 * SR, 2.1 * SR) / 4);
    const r = renderTone(tone(4, 440), SR, { ...plain(4), rising: true })[0]!;
    const parts = [0.5, 1.5, 2.5, 3.5].map((t) => rms(r, t * SR, (t + 0.2) * SR));
    expect(parts.every((v, i) => i === 0 || v > parts[i - 1]!)).toBe(true);
  });
  it('takes out silence and turns the room down', () => {
    const gap = tone(3, 440, 0.4, (t) => (t < 1 || t > 2 ? 1 : 0));
    const s = renderTone(gap, SR, { ...plain(3), silence: true })[0]!.length / SR;
    expect(s).toBeGreaterThan(2);
    expect(s).toBeLessThan(2.3);
    const room = tone(3, 440, 0.4, (t) => (t < 1 || t > 2 ? 1 : 0.02));
    const quiet = renderTone(room, SR, { ...plain(3), noise: true })[0]!;
    expect(rms(quiet, 1.4 * SR, 1.8 * SR)).toBeLessThan(rms(room[0]!, 1.4 * SR, 1.8 * SR) / 3);
    expect(rms(quiet, 0.4 * SR, 0.8 * SR)).toBeGreaterThan(rms(room[0]!, 0.4 * SR, 0.8 * SR) * 0.9);
  });
  it('changes deep, middle and high notes only where they are', () => {
    const change = (hz: number, e: object) => rms(renderTone(tone(1, hz), SR, { ...plain(1), ...e })[0]!, SR / 4, SR / 2) / rms(tone(1, hz)[0]!, SR / 4, SR / 2);
    expect(change(60, { bass: 12 })).toBeGreaterThan(3);
    expect(change(8000, { bass: 12 })).toBeCloseTo(1, 1);
    expect(change(1200, { middle: -12 })).toBeLessThan(0.3);
    expect(change(12000, { treble: 6 })).toBeCloseTo(2, 0);
    expect(change(60, { treble: 6 })).toBeCloseTo(1, 1);
  });
  it('plays faster or slower', () => {
    expect(renderTone(tone(2, 440), SR, { ...plain(2), speed: 200 })[0]!.length).toBe(SR);
    expect(renderTone(tone(2, 440), SR, { ...plain(2), speed: 50 })[0]!.length).toBe(4 * SR);
  });
  it('has ready choices that keep the cut, and knows which one is on', () => {
    const e = { ...newTone(20), start: 3, end: 9, repeat: 3 as const };
    for (const p of TONE_PRESETS) {
      const n = applyTonePreset(e, p);
      expect(n).toMatchObject({ start: 3, end: 9, repeat: 3 });
      expect(tonePresetOf(n)).toBe(p);
    }
    expect(tonePresetOf({ ...applyTonePreset(e, 'soft'), bass: 9 })).toBeNull();
  });
  it('survives silence and the shortest sound', () => {
    for (const s of [[new Float32Array(SR)], tone(0.3, 440)]) {
      const e = { ...newTone(s[0]!.length / SR), silence: true, noise: true, rising: true, fadeIn: true };
      const out = renderTone(s, SR, e);
      expect(out[0]!.every((v) => Number.isFinite(v))).toBe(true);
      expect(out[0]!.length).toBeGreaterThan(0);
    }
  });
});

describe('joining two', () => {
  it('puts them one after the other, equally loud, without a click or a change to either', () => {
    const [quiet, loud] = [tone(2, 440, 0.02), tone(1, 880, 0.9)];
    const was = [quiet[0]!.slice(), loud[0]!.slice()];
    const [out] = joinSounds(quiet, loud, SR);
    expect(out!.length).toBe(3 * SR);
    const [a, b] = [rms(out!, SR / 2, SR), rms(out!, 2.25 * SR, 2.75 * SR)];
    expect(a / b).toBeGreaterThan(0.6);
    expect(a / b).toBeLessThan(1.7);
    const seam = Math.max(...Array.from({ length: 40 }, (_, i) => Math.abs(out![2 * SR - 20 + i]!)));
    expect(seam).toBeLessThan(0.05);
    expect(quiet[0]).toEqual(was[0]);
    expect(loud[0]).toEqual(was[1]);
  });
});

describe('the rest', () => {
  it('draws the sound and makes a vibration from its beats', () => {
    const pulses = tone(2, 440, 0.5, (t) => (t % 0.5 < 0.25 ? 1 : 0));
    const w = wave(pulses, 8);
    expect(w).toHaveLength(8);
    expect(Math.max(...w)).toBe(1);
    const b = beats(pulses, SR);
    expect(b.length).toBeGreaterThanOrEqual(5);
    expect(b.reduce((n, x) => n + x, 0)).toBeLessThanOrEqual(2000);
    expect(beats([new Float32Array(SR)], SR)).toEqual([]);
  });
  it('says when two sounds are alike, whatever their volume', () => {
    const bell = (hz: number, l: number) => tone(2, hz, l, (t) => Math.exp(-3 * t));
    expect(soundsAlike(shape(bell(880, 0.5)), shape(bell(880, 0.1)))).toBe(true);
    expect(soundsAlike(shape(bell(880, 0.5)), shape(bell(300, 0.5)))).toBe(false);
    expect(soundsAlike(shape(bell(880, 0.5)), shape(tone(2, 880, 0.5, (t) => (t % 0.5 < 0.25 ? 1 : 0))))).toBe(false);
    expect(alike([], [])).toBe(0);
  });
  it('writes a WAV that says what it holds', () => {
    const v = new DataView(wav([Float32Array.from([0, 1, -1, 2])], SR));
    expect(v.byteLength).toBe(44 + 8);
    expect([v.getUint32(24, true), v.getUint16(22, true), v.getUint32(40, true)]).toEqual([SR, 1, 8]);
    expect([44, 46, 48, 50].map((a) => v.getInt16(a, true))).toEqual([0, 32767, -32767, 32767]);
  });
});
