/** Can you hear it from the next room? (NOTICE, point 30.) */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notice, YUHSHI_SOUNDS } from '@yuhshi/registers/notice';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

const heard: { source: unknown; loop: boolean; at: number }[] = [];
vi.mock('expo-audio', async (was) => ({ ...(await was<object>()), createAudioPlayer: (source: unknown) => {
  const p = { source, loop: false, at: 0, play: () => heard.push({ source, loop: p.loop, at: Date.now() }), remove: () => undefined, addListener: () => ({ remove: () => undefined }), seekTo: async () => undefined };
  return p;
} }));
vi.mock('../src/alert-sounds', () => ({ SOUND_FILES: Object.fromEntries(['live', 'video', 'event', 'message', 'tine', 'breath', 'bell', 'drum'].map((k) => [k, () => k])), stopSound: () => undefined, hearSound: () => undefined }));
const { ringRoom, stopTone, hearTone } = await import('../src/tones/play');
const { louder, newTone, renderTone, applyTonePreset } = await import('../src/tones/edit');
const R = notice.sounds.room;

beforeEach(() => void (heard.length = 0));
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  stopTone();
});

describe('which sound carries furthest', () => {
  /** What an ear hears (A-weighting) of the loudest 0.4 seconds, after a small speaker and a light wall. */
  const through = (name: string) => {
    const b = readFileSync(`src/sounds/yuhshi_${name}.wav`);
    const sr = b.readUInt32LE(24);
    const at = b.indexOf('data') + 8;
    const x = Float64Array.from({ length: (b.length - at) >> 1 }, (_, i) => b.readInt16LE(at + i * 2) / 32768);
    const n = Math.round(0.4 * sr);
    let from = 0;
    let most = -1;
    for (let s = 0; s + n <= x.length; s += n >> 3) {
      const e = x.subarray(s, s + n).reduce((m, v) => m + v * v, 0);
      if (e > most) [most, from] = [e, s];
    }
    let sum = 0;
    for (let k = 40; k * (sr / n) < 5000; k++) {
      const f = k * (sr / n);
      const c = 2 * Math.cos((2 * Math.PI * k) / n);
      let [p, q] = [0, 0];
      for (let i = 0; i < n; i++) [p, q] = [x[from + i]! + c * p - q, p];
      const f2 = f * f;
      const a = (1.2589 * 12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
      sum += (p * p + q * q - c * p * q) * a * a * (1 / (1 + (500 / f) ** 4)) * 10 ** (-(20 + 4 * Math.log2(f / 125)) / 10);
    }
    return sum;
  };
  it('is the order in the register, measured from the files', () => {
    const by = new Map(YUHSHI_SOUNDS.map((s) => [s as string, through(s)]));
    expect([...by.keys()].sort((a, b) => by.get(b)! - by.get(a)!)).toEqual(R.furthest);
  });
});

describe('making a sound of one’s own louder', () => {
  const x = [Float32Array.from({ length: 44100 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / 44100) * 0.2)];
  const power = (s: Float32Array[]) => s[0]!.reduce((n, v) => n + v * v, 0) / s[0]!.length;
  it('is really louder from any ready choice, never crackles, and ends', () => {
    for (const p of notice.sounds.presets.filter((v) => v !== 'noisy')) {
      const e = applyTonePreset({ ...newTone(1), start: 0.1, end: 0.9, repeat: 3 }, p as 'soft');
      const up = louder(e)!;
      expect(up).toMatchObject({ start: 0.1, end: 0.9, repeat: 3 });
      const made = renderTone(x, 44100, up);
      expect(power(made), p).toBeGreaterThan(power(renderTone(x, 44100, e)) * 1.2);
      expect(made[0]!.every((v) => Math.abs(v) <= 1)).toBe(true);
      expect(louder(up)).toBeNull();
    }
    expect(louder({ ...newTone(1), volume: 200 })!.volume).toBe(200);
  });
});

describe('ringing for the next room', () => {
  it('rings three times with a pause, a call once for longer', async () => {
    vi.useFakeTimers();
    const over = vi.fn();
    void ringRoom('usr_1', { tone: 'bell' }, false, over);
    await vi.advanceTimersByTimeAsync(3 * 2000 + 2 * R.pauseSeconds * 1000 + 50);
    expect(heard.map((h) => h.source)).toEqual(['bell', 'bell', 'bell']);
    expect(over.mock.calls).toEqual([[true]]);
    heard.length = 0;
    void ringRoom('usr_1', { tone: 'bell' }, true, over);
    await vi.advanceTimersByTimeAsync(R.callSeconds * 1000 + 50);
    expect(heard).toHaveLength(1);
    expect(over).toHaveBeenLastCalledWith(true);
  });
  it('gives way at once when something else rings, and never cuts it off', async () => {
    vi.useFakeTimers();
    const over = vi.fn();
    void ringRoom('usr_1', { tone: 'bell' }, false, over);
    await vi.advanceTimersByTimeAsync(500);
    await hearTone('usr_1', { tone: 'tine' });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(heard.map((h) => h.source)).toEqual(['bell', 'tine']);
    expect(over.mock.calls).toEqual([[false]]);
  });
});

describe('the test on the Sounds screen', () => {
  const open = async (push?: object) => {
    const api = fakeApi();
    api.signedIn = true;
    const device = fakeDevice(api, { path: '/settings/notifications/sounds', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
    const was = device.fetch;
    const sent: string[] = [];
    device.fetch = vi.fn((url: string, init?: RequestInit) => {
      sent.push(String(url).replace(/^https:\/\/[^/]+/, ''));
      return push && String(url).endsWith('/v1/me/push') ? Promise.resolve(new Response(JSON.stringify(push), { status: 200, headers: { 'content-type': 'application/json' } })) : was(url, init);
    }) as unknown as typeof fetch;
    render(<App platform={device} />);
    fireEvent.click(await screen.findByTestId('tones-messages'));
    await screen.findByTestId('tones-basic');
    return sent;
  };
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const click = (id: string) => act(async () => void fireEvent.click(screen.getByTestId(id)));

  it('counts down, rings, asks, helps with the sound that carries furthest, and puts it back', async () => {
    await open();
    fireEvent.click(screen.getByTestId('tones-ours-bell'));
    fireEvent.click(await screen.findByTestId('room-open'));
    await screen.findByTestId('room-start');
    heard.length = 0;
    vi.useFakeTimers();
    await click('room-start');
    expect(screen.getByTestId('room-left').textContent).toBe('10');
    await pass(9000);
    expect(heard).toHaveLength(0);
    await pass(1200);
    expect(heard.map((h) => h.source)).toEqual(['bell']);
    await pass(13_000);
    await click('room-no');
    expect(screen.getByTestId('room-help').textContent).toContain('Use Flute');
    await click('room-help');
    expect(screen.getByTestId('room-said').textContent).toContain('Flute rings here now');
    heard.length = 0;
    await click('room-start');
    await pass(10_200);
    expect(heard[0]!.source).toBe('breath');
    await pass(13_000);
    await click('room-no');
    // Nothing is left to change: it says what else helps, and offers no button that does nothing.
    expect(screen.queryByTestId('room-help')).toBeNull();
    expect(screen.getByTestId('room-next').textContent).toContain('already');
    await click('room-back');
    expect(screen.getByTestId('room-step-ready').textContent).toContain('Bell');
  });
  it('Stop stops it, and so does closing', async () => {
    await open();
    fireEvent.click(screen.getByTestId('tones-ours-bell'));
    fireEvent.click(await screen.findByTestId('room-open'));
    await screen.findByTestId('room-start');
    heard.length = 0;
    vi.useFakeTimers();
    await click('room-start');
    await pass(3000);
    await click('room-stop');
    await pass(30_000);
    expect(heard).toHaveLength(0);
    expect(screen.getByTestId('room-step-ready')).toBeTruthy();
  });
  it('is not offered for vibration or silence, and says so where the device’s own sound can’t be tried', async () => {
    const sent = await open();
    fireEvent.click(screen.getByTestId('tones-basic-silent'));
    expect(screen.queryByTestId('room-open')).toBeNull();
    fireEvent.click(screen.getByTestId('tones-basic-device'));
    fireEvent.click(await screen.findByTestId('room-open'));
    await screen.findByTestId('room-off');
    expect(screen.queryByTestId('room-start')).toBeNull();
    expect(sent).not.toContain('/v1/me/push/test');
  });
});
