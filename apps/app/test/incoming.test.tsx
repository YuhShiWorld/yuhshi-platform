/** A call coming in (owner, 2026-12-25; registers/calls.v1.json incoming; claude/patches/build-brief-2026-12-25-incoming-call.md). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@yuhshi/ui';
import { App } from '../src/App';
import { endHeldGroup } from '../src/calls/held';
import { IncomingFull } from '../src/calls/IncomingFull';
import type { Coming } from '../src/calls/IncomingParts';
import { AppProvider } from '../src/context';
import { freshVisit } from '../src/popups';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { CALL_WAIT, fakeApi, fakeDevice } from './fakes';

beforeEach(freshVisit);
afterEach(() => {
  cleanup();
  // A G-YuhGo is held by the app, not by the screen: none is left for the next test.
  endHeldGroup('left');
  delete (navigator as { connection?: unknown }).connection;
});
const kofi = { userId: 'usr_x1', displayName: 'Kofi Boateng', username: 'kofi.b', country: 'GH', languages: ['ak', 'en'] };
const ana = { userId: 'usr_x2', displayName: 'Ana Souza', username: 'ana.s', country: 'BR', languages: ['pt'] };
const go = (id: string, other: object, more = {}) => ({ id, kind: 'go', ringing: true, youCalled: false, answeredAt: null, startedAt: '2026-12-25T10:00:00.000Z', other, youReady: true, theyReady: true, youBreak: false, theyBreak: false, videoSecondsLeft: 3600, ended: null, makesOffer: false, about: null, line: 0, movedAway: false, ...more });
function open(setup: (a: ReturnType<typeof fakeApi>) => void, prefs = {}) {
  const api = fakeApi();
  api.signedIn = true;
  setup(api);
  render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG', ...prefs } })} />);
  return api;
}
const sent = (api: ReturnType<typeof fakeApi>, end: string) => api.calls.filter((c) => c.path.endsWith(end) && c.method === 'POST');

describe('the banner', () => {
  it('says who and why, never a number, and leaves the page in use', async () => {
    open((a) => (a.callNow = go('nwc_1', kofi, { about: 'question' })));
    const b = await screen.findByTestId('go-incoming');
    expect(within(b).getByTestId('go-about').textContent).toBe('Quick question');
    expect(b.textContent).not.toMatch(/\d{4}/);
    // Not a window over the page: the bar under it still works.
    expect(document.querySelector('[aria-modal="true"]')).toBeNull();
    fireEvent.click(screen.getByTestId('tab-create'));
    expect(await screen.findByTestId('create')).toBeTruthy();
    expect(screen.getByTestId('go-incoming')).toBeTruthy();
  });
  it('Decline says nothing more, and it is gone at once', async () => {
    const api = open((a) => (a.callNow = go('nwc_1', kofi)));
    fireEvent.click(await screen.findByTestId('go-decline'));
    await waitFor(() => expect(screen.queryByTestId('go-incoming')).toBeNull());
    expect(sent(api, '/decline')[0]!.body).toEqual({});
  });
  it('Sound only answers with the camera shut', async () => {
    open((a) => (a.callNow = go('nwc_1', kofi)));
    fireEvent.click(await screen.findByTestId('go-more'));
    fireEvent.click(screen.getByTestId('go-other-way'));
    await screen.findByTestId('now-call', undefined, CALL_WAIT);
    expect(screen.getByTestId('call-camera').getAttribute('aria-label')).toBe('Turn your camera on');
  });
  it('on a weak line offers sound first and video beside it', async () => {
    Object.defineProperty(navigator, 'connection', { value: { effectiveType: '2g' }, configurable: true });
    open((a) => (a.callNow = go('nwc_1', kofi)));
    expect(await screen.findByTestId('go-weak')).toBeTruthy();
    expect(screen.getByTestId('go-answer').textContent).toBe('Answer with sound');
    expect(screen.getByTestId('go-other-way').textContent).toBe('Camera');
  });
  it('Silence stops the ring and nothing else', async () => {
    const api = open((a) => (a.callNow = go('nwc_1', kofi)));
    fireEvent.click(await screen.findByTestId('go-more'));
    fireEvent.click(screen.getByTestId('go-silence'));
    expect(await screen.findByTestId('go-quiet')).toBeTruthy();
    expect(screen.getByTestId('go-answer')).toBeTruthy();
    expect(sent(api, '/decline')).toEqual([]);
  });
});

describe('Reply', () => {
  it('I’ll call you back tells the server when, on this clock', async () => {
    const api = open((a) => (a.callNow = go('nwc_1', kofi)));
    fireEvent.click(await screen.findByTestId('go-more'));
    fireEvent.click(screen.getByTestId('go-reply'));
    fireEvent.click(await screen.findByTestId('go-later-1h'));
    expect((await screen.findByTestId('go-said')).textContent).toBe('We’ll remind you to call Kofi Boateng back.');
    expect(sent(api, '/decline')[0]!.body).toEqual({ later: '1h', zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  });
  it('a ready line goes to YuhChat', async () => {
    const api = open((a) => (a.callNow = go('nwc_1', kofi)));
    fireEvent.click(await screen.findByTestId('go-more'));
    fireEvent.click(screen.getByTestId('go-reply'));
    fireEvent.click(await screen.findByTestId('go-line-cant'));
    expect((await screen.findByTestId('go-said')).textContent).toContain('Sent to Kofi Boateng');
    expect(sent(api, '/decline')[0]!.body).toEqual({ wrote: true });
  });
});

describe('two calls and two devices', () => {
  it('a second call shows over the one that is on; End and answer leaves it first', async () => {
    const api = open((a) => (a.callNow = go('nwc_1', kofi)));
    fireEvent.click(await screen.findByTestId('go-answer'));
    const stage = await screen.findByTestId('now-call', undefined, CALL_WAIT);
    api.ringing = go('nwc_2', ana);
    // Inside the call's own window, where a keyboard and a screen reader reach it.
    const b = await within(stage).findByTestId('go-incoming', undefined, { timeout: 20000 });
    expect(within(b).getByTestId('go-answer').textContent).toBe('End and answer');
    fireEvent.click(within(b).getByTestId('go-answer'));
    await waitFor(() => expect(screen.getByTestId('now-call').getAttribute('aria-label')).toContain('Ana Souza'), CALL_WAIT);
    const order = api.calls.map((c) => c.path).filter((p) => /nwc_1\/end|nwc_2\/answer/.test(p));
    expect(order).toEqual(['/v1/now/calls/nwc_1/end', '/v1/now/calls/nwc_2/answer']);
  }, 15_000);
  it('a call waiting to go on here is taken with one tap, or left alone', async () => {
    const api = open((a) => (a.moving = go('nwc_1', kofi, { ringing: false, answeredAt: '2026-12-25T10:00:05.000Z' })));
    fireEvent.click(await screen.findByTestId('go-not-here'));
    await waitFor(() => expect(screen.queryByTestId('go-moving')).toBeNull());
    api.moving = go('nwc_3', kofi, { ringing: false });
    fireEvent.click(await screen.findByTestId('go-here', undefined, { timeout: 20000 }));
    await waitFor(() => expect(sent(api, '/nwc_3/take')).toHaveLength(1));
  }, 15_000);
});

describe('a G-YuhGo on two devices', () => {
  const seat = (id: string, name: string, more = {}) => ({ userId: id, username: name.toLowerCase(), displayName: name, country: 'GH', state: 'in', onBreak: false, isHost: false, isYou: false, ...more });
  const room = (more = {}) => ({ id: 'rom_1', kind: 'group', startedAt: '2026-12-29T10:00:00.000Z', youAreHost: false, yourState: 'in', movedAway: false, answeredAt: '2026-12-29T10:00:05.000Z', youJoinedAt: '2026-12-29T10:00:05.000Z', youBreak: false, wrapUntil: null, videoSecondsLeft: 3600, people: [seat('usr_me', 'Ama', { isYou: true }), seat('usr_x1', 'Kofi', { isHost: true })], ended: null, gifts: [], ...more });
  it('goes on here as it was: camera off and muted stay so', async () => {
    const api = open((a) => { a.movingRoom = { roomId: 'rom_1' }; a.room = room(); a.takenAs = { camera: false, mic: false }; });
    expect((await screen.findByTestId('go-moving')).textContent).toContain('Your G\u2011YuhGo');
    fireEvent.click(screen.getByTestId('go-here'));
    await screen.findByTestId('group-call', undefined, CALL_WAIT);
    expect(sent(api, '/rom_1/take')).toHaveLength(1);
    expect(screen.getByTestId('call-camera').getAttribute('aria-label')).toBe('Turn your camera on');
    expect(screen.getByTestId('call-mic').getAttribute('aria-label')).toMatch(/on/);
  }, 15_000);
  it('is offered from the call with the camera as it is, and closes here once it went on elsewhere', async () => {
    const api = open((a) => { a.roomInvite = { roomId: 'rom_1', host: kofi, others: 1 }; a.room = room(); });
    fireEvent.click(await screen.findByTestId('go-answer'));
    await screen.findByTestId('group-call', undefined, CALL_WAIT);
    api.roomInvite = null;
    if (!screen.queryByTestId('call-move')) fireEvent.click(screen.getByTestId('group-more'));
    fireEvent.click(await screen.findByTestId('call-move'));
    await screen.findByTestId('call-moving');
    expect(sent(api, '/rom_1/move')[0]!.body).toEqual({ on: true, camera: true, mic: true });
    fireEvent.click(screen.getByTestId('call-mic'));
    await waitFor(() => expect(sent(api, '/rom_1/move').at(-1)!.body).toEqual({ on: true, camera: true, mic: false }));
    api.room = room({ movedAway: true });
    expect((await screen.findByTestId('go-said', undefined, { timeout: 20000 })).textContent).toBe('Your call goes on on your other device.');
    expect(screen.queryByTestId('group-call')).toBeNull();
    expect(sent(api, '/rom_1/leave')).toEqual([]);
  }, 20_000);
});

describe('the full screen', () => {
  const coming: Coming = { id: 'nwc_1', group: false, name: 'Kofi Boateng', userId: 'usr_x1', username: 'kofi.b', country: 'GH', languages: 'Akan, English', line: null, about: 'talk', weak: false, quiet: false, ends: false };
  async function full(props: object) {
    const api = fakeApi();
    api.signedIn = true;
    const device = fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
    const session = new AppSession(device, { lite: () => false, mediaOnWeak: () => false });
    await session.start();
    const d = { onAnswer: vi.fn(), onDecline: vi.fn(), onReply: vi.fn(), onQuiet: vi.fn(), busy: false };
    render(<SafeAreaProvider><AppProvider platform={device} session={session} initial={readSettings(device)}><ThemeProvider preference="dark" direction="ltr"><IncomingFull c={coming} d={d} {...props} /></ThemeProvider></AppProvider></SafeAreaProvider>);
    return d;
  }
  it('opens from the name, and goes back to the banner', async () => {
    open((a) => (a.callNow = go('nwc_1', kofi)));
    fireEvent.click(await screen.findByTestId('go-full'));
    const f = await screen.findByTestId('go-incoming-full', undefined, CALL_WAIT);
    expect(f.textContent!.replace(/[\u200b\u2066-\u2069]/g, '')).toContain('@kofi.b');
    expect(screen.getByTestId('go-languages').textContent).toBe('Speaks Akan, English');
    fireEvent.click(screen.getByTestId('go-small'));
    expect(await screen.findByTestId('go-incoming')).toBeTruthy();
  });
  it('answers with the camera as chosen', async () => {
    const d = await full({});
    fireEvent.click(screen.getByTestId('go-camera'));
    expect(screen.getByTestId('go-full-answer').textContent).toBe('Answer with sound');
    fireEvent.click(screen.getByTestId('go-full-answer'));
    expect(d.onAnswer).toHaveBeenCalledWith(false);
  });
  it('locked: a press by touch does nothing, a key answers, and a hidden name stays hidden', async () => {
    const d = await full({ locked: true, names: false });
    const swipe = screen.getByTestId('go-swipe');
    expect(screen.queryByTestId('go-full-answer')).toBeNull();
    fireEvent.click(swipe, { detail: 1 });
    expect(d.onAnswer).not.toHaveBeenCalled();
    fireEvent.keyDown(swipe, { key: 'Enter' });
    expect(d.onAnswer).toHaveBeenCalledTimes(1);
    const f = screen.getByTestId('go-incoming-full');
    expect(f.outerHTML).not.toMatch(/Kofi|kofi|Akan|Just to talk/);
    expect(f.textContent).toContain('Someone is calling you on YuhShi');
  });
});

describe('before it rings', () => {
  it('shows the time where it is night, takes a reason, and has YuhChat beside Call', async () => {
    const api = open((a) => {
      a.ageChecked = true;
      a.goPeople = [{ ...kofi, country: nightCountry() }];
    });
    await screen.findByTestId('tab-bar');
    fireEvent.click(screen.getByTestId('tab-create'));
    await screen.findByTestId('create');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' }));
    fireEvent.click(await screen.findByTestId('create-live-way-go'));
    fireEvent.click(screen.getByTestId('create-live-people'));
    fireEvent.click(await screen.findByTestId('go-call-usr_x1'));
    expect((await screen.findByTestId('go-ask-night')).textContent).toContain('It’s night there');
    expect(screen.getByTestId('go-write')).toBeTruthy();
    fireEvent.click(screen.getByTestId('go-about-question'));
    fireEvent.click(screen.getByTestId('go-call-now'));
    await waitFor(() => expect(sent(api, '/v1/go/calls')[0]!.body).toEqual({ to: 'usr_x1', about: 'question' }));
  });
});
/** Some country with one time where it is night whenever this test runs. */
function nightCountry(): string {
  const h = new Date().getUTCHours();
  // Fiji +12, Japan +9, India +5.5, Ghana 0, Peru -5.
  return ([['FJ', 12], ['JP', 9], ['IN', 5.5], ['GH', 0], ['PE', -5]] as const).find(([, o]) => { const t = (h + o + 24) % 24; return t >= 22.6 || t < 5.9; })![0];
}
