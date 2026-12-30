/** The one door to the camera and microphone (rule "permissions"; Master Blueprint L40; build session M1). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Said } from '@yuhshi/registers/permissions';
import { hush } from '../src/media-door';
import { keepOffline, mayStart, mayUse, onAllowed, onKept, openMedia, setPermissionsHost, tellAllowed, type Answer } from '../src/permissions';

type Says = 'granted' | 'ask' | 'blocked';
const track = (kind: string) => ({ kind, stop: vi.fn() });
const stream = (c: MediaStreamConstraints) => {
  const tracks = [...(c.audio ? [track('audio')] : []), ...(c.video ? [track('video')] : [])];
  return { getTracks: () => tracks, wants: c } as unknown as MediaStream & { wants: MediaStreamConstraints };
};
const no = (name: string) => Promise.reject(Object.assign(new Error('no'), { name }));

let says: { camera: Says; microphone: Says; keep?: Says };
let answers: Answer[];
let asked: string[];
let told: string[];
let said: Partial<Record<string, Said>>;
let gum: ReturnType<typeof vi.fn>;
let sound: () => void;
const real = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
beforeEach(() => {
  says = { camera: 'ask', microphone: 'ask' };
  answers = [];
  asked = [];
  told = [];
  said = {};
  (window as { __yuhPermissions?: unknown }).__yuhPermissions = says;
  gum = vi.fn((c: MediaStreamConstraints) => Promise.resolve(stream(c)));
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: gum } });
  setPermissionsHost({
    explain: async (need, kinds) => (asked.push(`${need}:${kinds.join('+')}`), answers.shift() ?? 'yes'),
    said: (id) => said[id] ?? null,
    remember: (ids, answer) => ids.forEach((id) => (said[id] = { answer, at: Date.now() })),
    blocked: (kind) => void told.push(kind),
    waiting: () => ({ sound: new Promise((r) => (sound = () => r('sound'))), done: () => undefined }),
  });
});
afterEach(() => {
  setPermissionsHost(null);
  delete (window as { __yuhPermissions?: unknown }).__yuhPermissions;
  if (real) Object.defineProperty(navigator, 'mediaDevices', real);
  else delete (navigator as unknown as Record<string, unknown>).mediaDevices;
});
const call = (again = false) => openMedia('call', { video: {}, again });

describe('a call', () => {
  it('says why once, then opens both, and does not ask this person again', async () => {
    expect((await call()).camera).toBe('on');
    expect(asked).toEqual(['call:camera+microphone']);
    await call();
    expect(asked).toHaveLength(1);
  });
  it('goes on with sound only, and offers the camera again only when the person taps for it', async () => {
    answers = ['sound'];
    const r = await call();
    expect(r.camera).toBe('quiet');
    expect(gum.mock.calls.map((c) => c[0])).toEqual([{ audio: true }]);
    await call();
    expect(asked).toHaveLength(1);
    expect((await call(true)).camera).toBe('on');
    expect(asked).toEqual(['call:camera+microphone', 'call:camera']);
  });
  it('opens nothing at all after Text instead', async () => {
    answers = ['no'];
    expect(await call()).toEqual({ stream: null, camera: 'quiet' });
    expect(gum).not.toHaveBeenCalled();
  });
  it('keeps the sound when the camera is blocked, and says how to turn it on', async () => {
    says.camera = 'blocked';
    says.microphone = 'granted';
    const r = await call();
    expect([r.camera, r.stream?.getTracks().map((t) => t.kind)]).toEqual(['off', ['audio']]);
    expect(told).toEqual(['camera']);
  });
  it('says it is blocked once, then only when the person taps for it', async () => {
    says.camera = 'blocked';
    await call();
    await call();
    expect(told).toEqual(['camera']);
    await call(true);
    expect(told).toEqual(['camera', 'camera']);
  });
  it('never asks a second question right after a no to the browser', async () => {
    gum.mockImplementation(() => no('NotAllowedError'));
    expect(await call()).toEqual({ stream: null, camera: 'off' });
    expect(gum).toHaveBeenCalledTimes(1);
    expect(told).toEqual(['camera']);
    expect(said.camera?.answer).toBe('no');
  });
  it('goes on with sound where there is no camera', async () => {
    gum.mockImplementation((c: MediaStreamConstraints) => (c.video ? no('NotFoundError') : Promise.resolve(stream(c))));
    const r = await call();
    expect([r.camera, r.stream?.getTracks().length]).toEqual(['none', 1]);
  });
  it('can go on with sound while the browser is still asking; a late yes never opens the picture', async () => {
    let late: (s: MediaStream) => void = () => undefined;
    gum.mockImplementation((c: MediaStreamConstraints) => (c.video ? new Promise((r) => (late = r)) : Promise.resolve(stream(c))));
    const going = call();
    await vi.waitFor(() => expect(gum).toHaveBeenCalled());
    sound();
    expect((await going).camera).toBe('quiet');
    const s = stream({ video: true, audio: true });
    late(s);
    await vi.waitFor(() => expect(s.getTracks()[0]!.stop).toHaveBeenCalled());
  });
  it('asks the next person on the same device, though the browser already allows it', async () => {
    says.camera = says.microphone = 'granted';
    await call();
    expect(asked).toHaveLength(1);
    said = {};
    await call();
    expect(asked).toHaveLength(2);
  });
});

it('films without sound when there is no microphone, and never with sound only', async () => {
  gum.mockImplementation((c: MediaStreamConstraints) => (c.audio ? no('NotFoundError') : Promise.resolve(stream(c))));
  expect((await openMedia('film', { video: {} })).camera).toBe('on');
  says.camera = 'blocked';
  expect(await openMedia('film', { video: {} })).toEqual({ stream: null, camera: 'off' });
});
it('gives a recorder one yes or no', async () => {
  answers = ['no', 'yes'];
  expect(await mayStart('name')).toBe(false);
  expect(await mayStart('name')).toBe(true);
  says.microphone = 'blocked';
  expect(await mayStart('voice')).toBe(false);
  expect(told).toEqual(['microphone']);
});
it('works before the app has drawn anything to ask with', async () => {
  setPermissionsHost(null);
  expect(await mayUse('call')).toEqual({ camera: true, microphone: true });
});
it('tells waiting screens when it was allowed after all', () => {
  const heard = vi.fn();
  const off = onAllowed(heard);
  tellAllowed();
  off();
  tellAllowed();
  expect(heard).toHaveBeenCalledTimes(1);
});
it('asks the browser to keep what is saved, without a question where the browser has none', async () => {
  says.keep = 'ask';
  const persist = vi.fn(async () => true);
  Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist } });
  expect(await keepOffline()).toBe(true);
  expect(persist).toHaveBeenCalledTimes(1);
  expect(asked).toEqual([]);
  const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0');
  answers = ['no'];
  expect(await keepOffline()).toBe(false);
  expect(asked).toEqual(['keep:']);
  expect(await keepOffline()).toBe(false);
  expect(asked).toHaveLength(1);
  ua.mockRestore();
  delete (navigator as unknown as Record<string, unknown>).storage;
});
it('never asks the person when YuhShi saves or tries again by itself, and tells whoever shows it', async () => {
  says.keep = 'ask';
  const persist = vi.fn(async () => false);
  Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist } });
  const heard = vi.fn();
  const off = onKept(heard);
  expect(await keepOffline({ quiet: true })).toBe(false);
  expect(persist).toHaveBeenCalledTimes(1);
  expect(heard).toHaveBeenCalledTimes(1);
  // Firefox puts a question to the person: not without a video they saved themselves.
  const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0');
  expect(await keepOffline({ quiet: true })).toBe(false);
  expect(persist).toHaveBeenCalledTimes(1);
  expect(asked).toEqual([]);
  off();
  ua.mockRestore();
  delete (navigator as unknown as Record<string, unknown>).storage;
});
it('is silent while Quick hide covers YuhShi, also for a player that starts then, and gives the sound back after', () => {
  const [playing, quiet, later] = ['video', 'video', 'audio'].map((t) => document.body.appendChild(document.createElement(t)) as HTMLMediaElement) as [HTMLMediaElement, HTMLMediaElement, HTMLMediaElement];
  quiet.muted = true;
  later.remove();
  const back = hush();
  expect(playing.muted).toBe(true);
  document.body.appendChild(later);
  later.dispatchEvent(new Event('play'));
  expect(later.muted).toBe(true);
  back();
  expect([playing.muted, quiet.muted, later.muted]).toEqual([false, true, false]);
});
