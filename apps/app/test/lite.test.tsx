/** YuhShi Lite for a day, why, what installing loads, and opening without internet (NOTICE 127 to 129). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { notice } from '@yuhshi/registers/notice';
import { App } from '../src/App';
import { moreFiles } from '../src/offline-app';
import { freshVisit } from '../src/popups';
import { fakeApi, fakeDevice } from './fakes';

const g = globalThis as Record<string, unknown>;
afterEach(() => {
  cleanup();
  for (const k of ['__yuhDevice', '__yuhFiles', '__yuhInstall', '__yuhKept']) delete g[k];
});

function open(prefs: object = {}, path = '/settings/this-device', wifi: { on: boolean | null } = { on: null }) {
  freshVisit();
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG', yuh_prefs: JSON.stringify({ gestureGuideSeen: true, ...prefs }) } });
  device.onWifi = () => wifi.on;
  render(<App platform={device} />);
  return { device, kept: () => JSON.parse(device.prefsMap.get('yuh_prefs') ?? '{}') as { lite?: string; liteTry?: { was: string; until: number }; install?: { wifi?: boolean } } };
}

describe('YuhShi Lite for a day', () => {
  it('says why it fits, starts with one tap and goes back with one', async () => {
    g.__yuhDevice = { freeMb: 200 };
    const t = open();
    await waitFor(() => expect(screen.getByTestId('here-lite').textContent).toContain('This device has little free space for YuhShi.'));
    fireEvent.click(screen.getByTestId('here-do-lite'));
    expect((await screen.findByTestId('lite-why')).textContent).toBe('This device has little free space for YuhShi.');
    fireEvent.click(screen.getByTestId('lite-day'));
    await waitFor(() => expect(t.kept().lite).toBe('on'));
    expect(t.kept().liteTry!.until - Date.now()).toBeGreaterThan((notice.install.tryLite.hours - 1) * 3_600_000);
    expect(screen.getByTestId('here-lite').textContent).toContain('You are trying YuhShi Lite');
    fireEvent.click(screen.getByTestId('here-do-lite'));
    fireEvent.click(await screen.findByTestId('lite-back'));
    await waitFor(() => expect(t.kept()).toMatchObject({ lite: 'off' }));
    expect(t.kept().liteTry).toBeUndefined();
  });

  it('asks once when the day is over; closing goes back, keeping keeps', async () => {
    const t = open({ lite: 'on', liteTry: { was: 'auto', until: Date.now() - 1000 } });
    fireEvent.click(await screen.findByTestId('lite-over-keep'));
    await waitFor(() => expect(t.kept().liteTry).toBeUndefined());
    expect(t.kept().lite).toBe('on');
    expect(screen.queryByTestId('lite-over')).toBeNull();
    cleanup();
    const back = open({ lite: 'on', liteTry: { was: 'auto', until: Date.now() - 1000 } });
    fireEvent.click(await screen.findByTestId('lite-over-back'));
    await waitFor(() => expect(back.kept().lite).toBe('off'));
  });

  it('doesn’t ask before the day is over, and says nothing about a device that doesn’t tell', async () => {
    open({ lite: 'on', liteTry: { was: 'auto', until: Date.now() + 3_600_000 } });
    await screen.findByTestId('here-lite');
    expect(screen.queryByTestId('lite-over')).toBeNull();
    cleanup();
    open();
    fireEvent.click(await screen.findByTestId('here-do-lite'));
    await screen.findByTestId('lite-day');
    expect(screen.queryByTestId('lite-why')).toBeNull();
  });
});

describe('later, by itself (point 66)', () => {
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const wait = { timeout: 9000 };
  type Kept = { lite?: string; liteFor?: string; liteTry?: unknown; liteNo?: Record<string, { times: number }>; tight?: string[] };
  it('offers Lite after days short of space, with a way to what is kept; Not now is kept and removes nothing', async () => {
    g.__yuhDevice = { memoryGb: 8, freeMb: 200 };
    const t = open({ tight: [day(1)] }, '/settings');
    expect((await screen.findByTestId('lite-later-why', undefined, wait)).textContent).toContain('short of space');
    expect(screen.getByTestId('lite-later-kept')).toBeTruthy();
    fireEvent.click(screen.getByTestId('lite-later-no'));
    await waitFor(() => expect((t.kept() as Kept).liteNo?.lite?.times).toBe(1));
    expect((t.kept() as Kept).tight).toEqual([day(1), day(0)]);
    expect(t.kept().lite).not.toBe('on');
    expect(screen.queryByTestId('lite-later')).toBeNull();
  }, 15_000);
  it('says nothing on the first such day', async () => {
    g.__yuhDevice = { memoryGb: 8, freeMb: 200 };
    const t = open({}, '/settings');
    await waitFor(() => expect((t.kept() as Kept).tight).toEqual([day(0)]), wait);
    expect(screen.queryByTestId('lite-later')).toBeNull();
  }, 15_000);
  it('starts a day with Lite for a slow line and remembers why', async () => {
    g.__yuhDevice = { memoryGb: 8, slowLine: true };
    const t = open({}, '/settings');
    fireEvent.click(await screen.findByTestId('lite-later-day', undefined, wait));
    await waitFor(() => expect(t.kept()).toMatchObject({ lite: 'on', liteFor: 'line' }));
    expect(t.kept().liteTry).toBeTruthy();
  }, 15_000);
  it('offers YuhShi again once there is space, and not to someone who chose Lite by themselves', async () => {
    g.__yuhDevice = { memoryGb: 8, freeMb: 9000 };
    const t = open({ lite: 'on', liteFor: 'space' }, '/settings');
    fireEvent.click(await screen.findByTestId('lite-later-move', undefined, wait));
    await waitFor(() => expect(t.kept().lite).toBe('off'));
    expect((t.kept() as Kept).liteFor).toBeUndefined();
    cleanup();
    open({ lite: 'on' }, '/settings');
    await new Promise((r) => setTimeout(r, 6500));
    expect(screen.queryByTestId('lite-later')).toBeNull();
  }, 25_000);
});

describe('what installing loads', () => {
  const FILES = { '/_expo/static/js/web/a.js': 900 * 1024, '/_expo/static/js/web/b.js': 600 * 1024 };
  it('shows real sizes before the tap, or none, and waits for Wi-Fi when asked', async () => {
    Object.assign(g, { __yuhInstall: 'button', __yuhFiles: FILES, __yuhDevice: { memoryGb: 8 } });
    const wifi = { on: false as boolean | null };
    const t = open({}, '/settings', wifi);
    fireEvent.click(await screen.findByTestId('open-install'));
    expect((await screen.findByTestId('install-size')).textContent).toMatch(/YuhShi about 1\.5 MB, YuhShi Lite almost nothing/);
    fireEvent.click(screen.getByTestId('install-wifi'));
    await waitFor(() => expect(t.kept().install?.wifi).toBe(true));
    expect(screen.queryByTestId('install-sheet')).toBeNull();
    cleanup();
    // Later, on Wi-Fi: it comes back by itself.
    wifi.on = true;
    open({ install: { visits: 1, day: '', wifi: true } }, '/settings', wifi);
    expect(await screen.findByTestId('install-go')).toBeTruthy();
    expect(screen.queryByTestId('install-wifi')).toBeNull();
    cleanup();
    delete g.__yuhFiles;
    open({}, '/settings', wifi);
    fireEvent.click(await screen.findByTestId('open-install'));
    await screen.findByTestId('install-go');
    expect(screen.queryByTestId('install-size')).toBeNull();
  });
  it('takes only what isn’t here, within the space for it, and nothing more for Lite', () => {
    expect(moreFiles(FILES, new Set(['/_expo/static/js/web/a.js']), false)).toEqual(['/_expo/static/js/web/b.js']);
    expect(moreFiles(FILES, new Set(), true)).toEqual([]);
    expect(moreFiles({ x: 9_000_000, y: 9_000_000 }, new Set(), false)).toEqual(['x']);
  });
});

/** public/alerts.js with a pretend cache and network. */
function worker() {
  const store = new Map<string, Response>();
  const caches = { open: async () => ({ match: async (p: string) => store.get(p)?.clone(), put: async (p: string, r: Response) => void store.set(p, r) }) };
  const net = { up: true, html: '<script src="/_expo/static/a-0123456789abcdef.js">', status: 200 };
  const fetch = vi.fn(async (x: string | { url: string }) => {
    const path = new URL(typeof x === 'string' ? x : x.url, 'https://app.yuhshi.com').pathname;
    if (!net.up) throw new TypeError('offline');
    return path.endsWith('.js') ? new Response('code', { headers: { 'content-type': 'text/javascript' } }) : new Response(net.html, { status: net.status, headers: { 'content-type': 'text/html' } });
  });
  const on: Record<string, (e: unknown) => void> = {};
  const self = { caches, navigator: { userAgent: 'Chrome' }, location: { origin: 'https://app.yuhshi.com' }, addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f) };
  new Function('self', 'caches', 'fetch', 'setTimeout', readFileSync(join(__dirname, '../public/alerts.js'), 'utf8'))(self, caches, fetch, () => 0);
  return {
    net, store,
    keep: async (files: string[]) => {
      let done: Promise<unknown> = Promise.resolve();
      let ok: unknown;
      on.message!({ data: { yuhshi: 'keep-app', files }, ports: [{ postMessage: (m: { ok: boolean }) => (ok = m.ok) }], waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
      return ok;
    },
    go: async (path: string, mode = 'navigate', method = 'GET') => {
      let r: Promise<Response> | null = null;
      const later: Promise<unknown>[] = [];
      on.fetch!({ request: { url: `https://app.yuhshi.com${path}`, mode, method, headers: new Headers() }, respondWith: (x: Promise<Response>) => (r = x), waitUntil: (p: Promise<unknown>) => later.push(p) });
      if (r === null) return 'left alone';
      const words = await (await (r as Promise<Response>)).text();
      await Promise.all(later);
      return words;
    },
  };
}

describe('YuhShi opens without internet', () => {
  const A = '/_expo/static/a-0123456789abcdef.js';
  const B = '/_expo/static/b-0123456789abcdef.js';
  it('keeps what was opened, and every screen where it is installed', async () => {
    const w = worker();
    await w.go('/home');
    await w.go(A, 'cors');
    expect(await w.keep([B])).toBe(true);
    w.net.up = false;
    expect(await w.go('/settings/this-device')).toContain(A);
    expect(await w.go('/@ama.owusu')).toContain(A);
    expect(await w.go(A, 'cors')).toBe('code');
    expect(await w.go(B, 'cors')).toBe('code');
    await expect(w.go('/_expo/static/c-0123456789abcdef.js', 'cors')).rejects.toThrow('offline');
    expect(await w.keep(['/_expo/static/d-0123456789abcdef.js'])).toBe(false);
  });
  it('asks the network first for the page, also when it answers that YuhShi is closed, which is never kept', async () => {
    const w = worker();
    await w.go('/home');
    w.net.html = 'Back at 15:00';
    w.net.status = 503;
    expect(await w.go('/home')).toBe('Back at 15:00');
    w.net.up = false;
    expect(await w.go('/home')).toContain(A);
  });
  it('never touches the server’s answers, the Console, files or anything sent', async () => {
    const w = worker();
    for (const [path, mode, method] of [['/v1/me', 'cors'], ['/v1/video', 'navigate'], ['/staff', 'navigate'], ['/staff/reports', 'navigate'], ['/internal/v1/x', 'navigate'], ['/app-files.json', 'cors'], ['/home', 'navigate', 'POST']] as const) expect(await w.go(path, mode, method), path).toBe('left alone');
    expect(await w.keep(['/v1/me'])).toBe(true);
    expect([...w.store.keys()]).toEqual([]);
  });
  it('waits as long as the register says', () => {
    expect(readFileSync(join(__dirname, '../public/alerts.js'), 'utf8')).toContain(`const WAIT = ${notice.install.offline.waitSeconds * 1000};`);
  });
});
