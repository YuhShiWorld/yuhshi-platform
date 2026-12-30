/** Calls and the phone itself (registers/calls.v1.json incoming.locked, phoneApps): what YuhShi does with what a phone says. The phone's own part is tried in the phone builds (.github/workflows/phones.yml). */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhoneNow, PhoneSays } from '../src/calls/phone';
import { CALL_WAIT, fakeApi, fakeDevice } from './fakes';

const bus = vi.hoisted(() => ({ now: { ringing: null, named: true, locked: false } as { ringing: string | null; named: boolean; locked: boolean }, says: null as unknown, heard: new Set<() => void>(), did: [] as string[] }));
vi.mock('../src/calls/phone', async (own) => {
  const { useSyncExternalStore } = await import('react');
  const did = (what: string) => (x?: unknown) => void bus.did.push(x === undefined ? what : `${what} ${String(x)}`);
  return {
    ...(await own<object>()),
    usePhoneNow: () => useSyncExternalStore((f) => (bus.heard.add(f), () => void bus.heard.delete(f)), () => bus.now),
    onPhone: (s: unknown) => ((bus.says = s), () => undefined),
    phoneStop: did('stop'), phoneQuiet: did('quiet'), phoneCall: did('call'), leaveLock: did('leave'), unlockPhone: did('unlock'),
  };
});
vi.mock('../src/tones/play', async (own) => ({ ...(await own<object>()), ringFor: async () => (bus.did.push('own ring'), true) }));
const { App } = await import('../src/App');
const { freshVisit } = await import('../src/popups');

const says = () => bus.says as PhoneSays;
const phone = (n: Partial<PhoneNow>) => act(() => { bus.now = { ...bus.now, ...n }; bus.heard.forEach((f) => f()); });
const kofi = { userId: 'usr_x1', displayName: 'Kofi Boateng', username: 'kofi.b', country: 'GH', languages: ['ak', 'en'] };
const rings = { id: 'nwc_1', kind: 'go', ringing: true, youCalled: false, answeredAt: null, startedAt: '2026-12-30T10:00:00.000Z', other: kofi, youReady: true, theyReady: true, youBreak: false, theyBreak: false, videoSecondsLeft: 3600, ended: null, makesOffer: false, about: null, line: 0, movedAway: false };
function open() {
  const api = fakeApi();
  api.signedIn = true;
  api.callNow = rings as never;
  render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  return api;
}
beforeEach(() => {
  freshVisit();
  bus.now = { ringing: null, named: true, locked: false };
  bus.says = null;
  bus.did.length = 0;
});
afterEach(cleanup);

describe('a phone that rings by itself', () => {
  it('isn’t joined by a second ring, and stops the moment it is answered here', async () => {
    bus.now = { ringing: 'nwc_1', named: true, locked: false };
    open();
    fireEvent.click(await screen.findByTestId('go-answer'));
    await screen.findByTestId('now-call', undefined, CALL_WAIT);
    expect(bus.did).not.toContain('own ring');
    expect(bus.did).toContain('stop nwc_1');
    await waitFor(() => expect(bus.did).toContain('call true'));
  });
  it('turned face down goes quiet, and nobody is told', async () => {
    bus.now = { ringing: 'nwc_1', named: true, locked: false };
    const api = open();
    await screen.findByTestId('go-incoming');
    act(() => says().quiet('nwc_1'));
    expect(screen.getByTestId('go-incoming')).toBeTruthy();
    expect(api.calls.filter((c) => c.path.endsWith('/decline'))).toEqual([]);
  });
  it('declined there is gone here', async () => {
    bus.now = { ringing: 'nwc_1', named: true, locked: false };
    open();
    await screen.findByTestId('go-incoming');
    act(() => says().declined('nwc_1'));
    await waitFor(() => expect(screen.queryByTestId('go-incoming')).toBeNull());
  });
});

describe('over a locked phone', () => {
  it('nothing of YuhShi shows but the call, without a name where names are hidden', async () => {
    bus.now = { ringing: 'nwc_1', named: false, locked: true };
    open();
    const full = await screen.findByTestId('go-incoming-full', undefined, CALL_WAIT);
    expect(screen.getByTestId('lock-cover')).toBeTruthy();
    expect(screen.queryByTestId('go-incoming')).toBeNull();
    expect(full.textContent).toContain('Someone is calling you on YuhShi');
    expect(full.textContent).not.toContain('Kofi');
    // A swipe, never a press; and no way back to a banner.
    expect(screen.getByTestId('go-swipe')).toBeTruthy();
    expect(screen.queryByTestId('go-small')).toBeNull();
  });
  it('an answered call has its own tools and Unlock only, and is whole once unlocked', async () => {
    bus.now = { ringing: 'nwc_1', named: false, locked: true };
    open();
    await screen.findByTestId('go-incoming-full', undefined, CALL_WAIT);
    act(() => says().answer('nwc_1'));
    phone({ ringing: null });
    const call = await screen.findByTestId('locked-call', undefined, CALL_WAIT);
    expect(bus.did).not.toContain('own ring');
    expect(call.textContent).not.toContain('Kofi');
    for (const id of ['locked-mic', 'locked-camera', 'locked-sound', 'locked-leave', 'locked-unlock']) expect(screen.getByTestId(id)).toBeTruthy();
    for (const id of ['now-phrases', 'now-more', 'now-report', 'now-small']) expect(screen.queryByTestId(id)).toBeNull();
    fireEvent.click(screen.getByTestId('locked-unlock'));
    expect(bus.did).toContain('unlock');
    phone({ locked: false });
    expect(await screen.findByTestId('now-call')).toBeTruthy();
    expect(screen.queryByTestId('lock-cover')).toBeNull();
  });
  it('gives the lock screen back when the call is over', async () => {
    bus.now = { ringing: 'nwc_1', named: true, locked: true };
    const api = open();
    await screen.findByTestId('go-incoming-full', undefined, CALL_WAIT);
    api.callNow = null as never;
    act(() => says().answer('nwc_1'));
    phone({ ringing: null });
    await waitFor(() => expect(bus.did).toContain('leave'), CALL_WAIT);
  });
});
