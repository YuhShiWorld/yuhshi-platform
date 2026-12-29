/** NOTICE in the app: one pop-up at a time, what rings where, the alert worker, installing and the Sounds screen. */
import 'fake-indexeddb/auto';
import { act, cleanup, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshVisit, onUseful, useBusy, usePopUp, wasUseful } from '../src/popups';

const heard: { source: unknown; loop: boolean }[] = [];
vi.mock('expo-audio', () => ({ createAudioPlayer: (source: unknown) => {
  const p = { source, loop: false, play: () => heard.push(p), remove: () => undefined, addListener: () => ({ remove: () => undefined }), seekTo: async () => undefined };
  return p;
} }));
vi.mock('../src/alert-sounds', () => ({ SOUND_FILES: Object.fromEntries(['live', 'video', 'event', 'message', 'tine', 'breath', 'bell', 'drum'].map((k) => [k, () => k])), stopSound: () => undefined }));
const { ringFor, stopTone } = await import('../src/tones/play');
const { forgetSounds, keepChoices, keepFavourites, keepSound, readFavourites, listSounds, readChoices, readDiary, removeSound } = await import('../src/tones/store');
const { newTone } = await import('../src/tones/edit');

beforeEach(() => {
  freshVisit();
  heard.length = 0;
  URL.createObjectURL = () => 'blob:own';
  URL.revokeObjectURL = () => undefined;
});
afterEach(() => {
  cleanup();
  stopTone();
});

describe('pop-ups in the app', () => {
  const One = ({ id, wants }: { id: 'invite' | 'install' | 'call'; wants: boolean }) => (usePopUp(id, wants) ? <p>{id}</p> : null);
  const Busy = ({ on }: { on: boolean }) => (useBusy('test', on), null);
  const All = ({ busy = false, call = false, invite = true }) => <><Busy on={busy} /><One id="install" wants /><One id="invite" wants={invite} /><One id="call" wants={call} /></>;
  it('take turns, and a call comes first', () => {
    const r = render(<All busy />);
    expect(r.container.textContent).toBe('');
    r.rerender(<All />);
    expect(r.container.textContent).toBe('invite');
    r.rerender(<All call />);
    expect(r.container.textContent).toBe('call');
    r.rerender(<All />);
    expect(r.container.textContent).toBe('invite');
    r.rerender(<All invite={false} />);
    expect(r.container.textContent).toBe('install');
  });
  it('stay when the person begins to type in them, and offers come once a visit', () => {
    const r = render(<All invite={false} />);
    expect(r.container.textContent).toBe('install');
    r.rerender(<All invite={false} busy />);
    expect(r.container.textContent).toBe('install');
    r.rerender(<><One id="install" wants={false} /></>);
    r.rerender(<><One id="install" wants /></>);
    expect(r.container.textContent).toBe('');
  });
  it('tell a useful moment once, also to who comes later', () => {
    const f = vi.fn();
    const off = onUseful(f);
    act(() => { wasUseful('keep-up'); wasUseful('ordered'); });
    expect(f).toHaveBeenCalledTimes(1);
    off();
    const late = vi.fn();
    onUseful(late);
    expect(late).toHaveBeenCalledTimes(1);
  });
});

const own = (id: string, owner = 'usr_1') => ({ id, owner, name: 'Rain', seconds: 1, at: 1, edit: newTone(1), beats: [100], shape: [1], file: new Blob(['x'.repeat(100)]), made: new Blob(['wav']) });
describe('what rings', () => {
  it('leaves the device’s own sound to the device, and never says it was heard when it was not', async () => {
    expect(await ringFor('usr_1', 'messages', { sounds: true })).toBe(false);
    expect(heard).toEqual([]);
  });
  it('rings a call on the screen with the spare, until it is answered', async () => {
    expect(await ringFor('usr_1', 'calls', { sounds: true, onScreen: true })).toBe(true);
    expect(heard).toMatchObject([{ source: 'live', loop: true }]);
  });
  it('plays what was chosen, and the spare when the sound is gone', async () => {
    await keepSound(own('snd_1'), false);
    await keepChoices('usr_1', { messages: { tone: 'own', own: 'snd_1' }, live: { tone: 'own', own: 'snd_gone' }, events: { tone: 'bell' }, orders: { tone: 'silent' } });
    for (const g of ['messages', 'live', 'events', 'orders'] as const) expect(await ringFor('usr_1', g, { sounds: true })).toBe(true);
    expect(heard.map((h) => h.source)).toEqual(['blob:own', 'live', 'bell']);
    await vi.waitFor(async () => expect((await readDiary('usr_1')).length).toBeGreaterThanOrEqual(3));
  });
  it('keeps each account’s sounds apart, gives the device’s own back when one is removed, and forgets all at sign-out', async () => {
    await keepSound(own('snd_1'), false);
    await keepSound(own('snd_2', 'usr_2'), false);
    await keepChoices('usr_1', { calls: { tone: 'own', own: 'snd_1' }, live: { tone: 'drum' } });
    expect((await listSounds('usr_1')).map((s) => s.id)).toEqual(['snd_1']);
    expect(await removeSound('usr_1', 'snd_1')).toEqual({ live: { tone: 'drum' } });
    await forgetSounds('usr_1');
    expect(await readChoices('usr_1')).toEqual({});
    expect(await listSounds('usr_2')).toHaveLength(1);
  });
});

describe('a sound for one kind', () => {
  it('rings before its group’s, stands in the diary by its own name, and gives way again', async () => {
    await keepChoices('usr_3', { messages: { tone: 'bell' }, 'kind:chat': { tone: 'tine' }, 'kind:mention': { tone: 'device' } });
    expect(await ringFor('usr_3', 'messages', { sounds: true, kind: 'chat' })).toBe(true);
    expect(await ringFor('usr_3', 'messages', { sounds: true, kind: 'reply' })).toBe(true);
    // Its own choice is the device's sound: the device plays it, though the group has a bell.
    expect(await ringFor('usr_3', 'messages', { sounds: true, kind: 'mention' })).toBe(false);
    expect(heard.map((h) => h.source)).toEqual(['tine', 'bell']);
    await vi.waitFor(async () => expect((await readDiary('usr_3')).some((d) => d.kind === 'chat')).toBe(true));
    expect((await readDiary('usr_3')).some((d) => d.kind === 'reply')).toBe(false);
  });
  it('favourites go with the sound, and at sign-out', async () => {
    await keepSound(own('snd_f', 'usr_3'), false);
    await keepFavourites('usr_3', ['bell', 'own:snd_f']);
    await removeSound('usr_3', 'snd_f');
    expect(await readFavourites('usr_3')).toEqual(['bell']);
    await forgetSounds('usr_3');
    expect(await readFavourites('usr_3')).toEqual([]);
  });
});

/** public/alerts.js in a pretend browser. */
function worker(pages: { visibilityState: string; focused: boolean; answers?: boolean }[]) {
  const shown: { title: string; o: Record<string, unknown> & { data: Record<string, unknown> } }[] = [];
  const posted: Record<string, unknown>[] = [];
  const opened: string[] = [];
  const fetched: string[] = [];
  /** Alerts already on this screen. */
  const there: { data: { id: string } | null; close: () => void }[] = [];
  const on: Record<string, (e: unknown) => void> = {};
  const clients = pages.map((p) => ({ ...p, focus: async () => undefined, postMessage: (m: Record<string, unknown>, ports?: MessagePort[]) => {
    posted.push(m);
    if (m.yuhshi === 'ring' && p.answers !== undefined) ports![0]!.postMessage({ heard: p.answers });
  } }));
  const self = { navigator: { userAgent: 'Chrome' }, Notification: { maxActions: 2 }, location: { origin: 'https://app.yuhshi.com' }, addEventListener: (n: string, f: (e: unknown) => void) => (on[n] = f), clients: { matchAll: async () => clients, openWindow: async (u: string) => opened.push(u) }, registration: { showNotification: async (title: string, o: never) => void shown.push({ title, o }), getNotifications: async (o?: { tag?: string }) => (o?.tag ? [] : there) } };
  runInNewContext(readFileSync(join(__dirname, '../public/alerts.js'), 'utf8'), { self, URL, Promise, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms === 4000 ? 0 : ms / 10), MessageChannel, Array, encodeURIComponent, fetch: async (u: string) => (fetched.push(u), { ok: true, json: async () => ({}) }), JSON });
  const fire = async (name: string, e: object) => {
    let done: Promise<unknown> = Promise.resolve();
    on[name]!({ ...e, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return { there, shown, posted, opened, fetched, push: (a: object) => fire('push', { data: { json: () => a } }), tap: (data: object, action = '') => fire('notificationclick', { action, notification: { close: () => undefined, data } }) };
}
const RING = { id: 'ring:cal_1', title: 'Kofi is calling', tag: 'missed-call:cal_1', url: '/', ring: 'on', group: 'calls', actions: [{ id: 'answer', title: 'Answer' }, { id: 'decline', title: 'Decline' }] };

describe('alerts.js', () => {
  it('asks for the sound of the kind', async () => {
    const w = worker([{ visibilityState: 'hidden', focused: false, answers: true }]);
    await w.push({ id: 'n', title: 'x', tag: 't', url: '/', group: 'messages', kind: 'chat' });
    expect(w.posted).toContainEqual({ yuhshi: 'ring', group: 'messages', kind: 'chat' });
  });
  it('is quiet only when YuhShi says it was heard', async () => {
    for (const [answers, silent] of [[true, true], [false, undefined], [undefined, undefined]] as const) {
      const w = worker([{ visibilityState: 'hidden', focused: false, ...(answers === undefined ? {} : { answers }) }]);
      await w.push({ id: 'n', title: 'x', tag: 't', url: '/', group: 'messages' });
      expect(w.shown[0]!.o.silent, String(answers)).toBe(silent);
    }
  });
  it('takes away what was opened on another device, and only that', async () => {
    const w = worker([]);
    const gone: string[] = [];
    for (const id of ['ntf_1', 'ntf_2']) w.there.push({ data: { id }, close: () => void gone.push(id) });
    w.there.push({ data: null, close: () => void gone.push('other') });
    await w.push({ id: 'ntf_3', title: 'x', tag: 't', url: '/', group: 'messages', gone: ['ntf_1'] });
    expect(gone).toEqual(['ntf_1']);
    expect(w.shown).toHaveLength(1);
  });
  it('rings a call that stays, and lets it go when it is over', async () => {
    const w = worker([]);
    await w.push(RING);
    expect(w.shown[0]).toMatchObject({ title: RING.title, o: { requireInteraction: true, tag: RING.tag, actions: [{ action: 'answer' }, { action: 'decline' }] } });
    const open = worker([{ visibilityState: 'visible', focused: true }]);
    await open.push({ ...RING, ring: 'off', title: 'The call has ended', silent: true });
    expect(open.shown).toEqual([]);
    expect(open.posted).toContainEqual({ yuhshi: 'ring-over' });
  });
  it('declines without opening YuhShi, and answers by opening it', async () => {
    const w = worker([]);
    const data = { ring: 'on', id: 'ring:cal_1', url: '/', tag: RING.tag };
    await w.tap(data, 'decline');
    expect([w.fetched, w.opened]).toEqual([['/v1/now/calls/cal_1/decline'], []]);
    await w.tap({ ...data, id: 'ring:rom_1' }, 'decline');
    expect(w.fetched[1]).toBe('/v1/go/rooms/rom_1/decline');
    await w.tap(data, 'answer');
    expect(w.opened).toEqual(['https://app.yuhshi.com/?answer=cal_1']);
  });
});
