/** Will saved videos stay? (NOTICE, point 126.) What the browser answered is said as it is. */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { addDownload, clearDownloads, type Download } from '../src/downloads';
import { fakeApi, fakeDevice } from './fakes';

let safe = false;
let agrees = false;
const persist = vi.fn(async () => (safe ||= agrees));
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
beforeEach(async () => {
  [safe, agrees] = [false, false];
  await clearDownloads();
  Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist, persisted: async () => safe } });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  persist.mockClear();
  delete (navigator as unknown as Record<string, unknown>).storage;
  delete (window as { __yuhInstall?: string }).__yuhInstall;
});
const open = async (o: Partial<Download> | null = {}) => {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/settings/video', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const me = ((await (await device.fetch('https://x/v1/me')).json()) as { userId: string }).userId;
  const at = new Date().toISOString();
  if (o) await addDownload({ id: 'vid_1', ownerId: me, format: 'glints', title: 'Weaving kente', creator: 'Kwame Mensah', seconds: 24, aspect: 0.56, bytes: 3, savedAt: at, openedAt: at, ...o }, new Uint8Array([1, 2, 3]));
  const was = device.fetch;
  device.fetch = vi.fn((url: string, init?: RequestInit) => (String(url).endsWith('/v1/videos/available') ? Promise.resolve(new Response(JSON.stringify({ ok: true, available: ['vid_1'] }), { status: 200, headers: { 'content-type': 'application/json' } })) : was(url, init))) as unknown as typeof fetch;
  render(<App platform={device} />);
};

describe('saved videos', () => {
  it('say that the browser may delete them, ask it on a tap, and say no as no', async () => {
    (window as { __yuhInstall?: string }).__yuhInstall = 'other';
    await open();
    expect((await screen.findByTestId('kept-no')).textContent).toContain('may delete');
    expect(screen.queryByTestId('kept-install')).toBeNull();
    fireEvent.click(screen.getByTestId('kept-ask'));
    expect((await screen.findByTestId('kept-refused')).textContent).toContain('said no for now');
    // Asking again at once would give the same answer; what helps is offered instead.
    expect(screen.queryByTestId('kept-ask')).toBeNull();
    expect(screen.getByTestId('kept-install')).toBeTruthy();
  });
  it('are quiet once the browser agreed', async () => {
    await open();
    await screen.findByTestId('kept-no');
    agrees = true;
    fireEvent.click(screen.getByTestId('kept-ask'));
    await waitFor(() => expect(screen.queryByTestId('kept-safely')).toBeNull());
    expect(screen.getByTestId('downloads')).toBeTruthy();
  });
  it('say what Safari does after a week, also when it agreed, and not once YuhShi is on the Home Screen', async () => {
    safe = true;
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(SAFARI);
    (window as { __yuhInstall?: string }).__yuhInstall = 'ios';
    await open();
    expect((await screen.findByTestId('kept-week')).textContent).toContain('for a week');
    expect(screen.queryByTestId('kept-ask')).toBeNull();
    cleanup();
    (window as { __yuhInstall?: string }).__yuhInstall = 'here';
    await open();
    await screen.findByTestId('downloads');
    expect(screen.queryByTestId('kept-week')).toBeNull();
  });
});

describe('in Firefox, which asks the person', () => {
  it('a no is said without promising to ask again by itself', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0');
    (window as { __yuhInstall?: string }).__yuhInstall = 'firefox';
    await open({ from: 'later' });
    // Kept ready by YuhShi: no question came for it.
    expect(persist).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('kept-ask'));
    fireEvent.click(await screen.findByTestId('permission-continue'));
    expect((await screen.findByTestId('kept-refused')).textContent).toContain('ask it again here another day');
    expect(persist).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('kept-install')).toBeNull();
  });
});

describe('asking again by itself', () => {
  const settled = () => new Promise((r) => setTimeout(r, 5600));
  it('happens once YuhShi has settled, also for videos kept ready by YuhShi', async () => {
    await open({ from: 'later' });
    await screen.findByTestId('kept-no');
    persist.mockClear();
    agrees = true;
    await settled();
    expect(persist).toHaveBeenCalledTimes(1);
    // The line that said they may be deleted goes by itself.
    await waitFor(() => expect(screen.queryByTestId('kept-safely')).toBeNull());
  });
  it('never happens while nothing is saved', async () => {
    await open(null);
    await settled();
    expect(persist).not.toHaveBeenCalled();
  });
});
