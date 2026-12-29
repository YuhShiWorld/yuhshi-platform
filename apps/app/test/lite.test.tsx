/** YuhShi Lite for a day, why, what installing loads, and opening without internet (NOTICE 127 to 129). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { notice } from '@yuhshi/registers/notice';
import { App } from '../src/App';
import { moreFiles, versionOf } from '../src/offline-app';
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
    expect(versionOf(['/start.js', '/_expo/static/js/web/index-43e6dead8f3bce21cd7966a074d6bf5c.js'])).toBe('43e6dead8f3bce21cd7966a074d6bf5c');
  });
});

/** public/alerts.js with a pretend cache and network. */
function worker() {
  const store = new Map<string, Map<string, Response>>();
  const box = (n: string) => store.get(n) ?? store.set(n, new Map()).get(n)!;
  const caches = {
    keys: async () => [...store.keys()],
    delete: async (n: string) => store.delete(n),
    open: async (n: string) => (box(n), { match: async (p: string) => box(n).get(p)?.clone(), put: async (p: string, r: Response) => void box(n).set(p, r) }),
  };
  const net = { up: true, html: '<script src="/_expo/a-0123456789abcdef.js">', status: 200, asked: [] as string[] };
  const fetch = vi.fn(async (x: string | { url: string }) => {
    const path = new URL(typeof x === 'string' ? x : x.url, 'https://app.yuhshi.com').pathname;
    net.asked.push(path);
    if (!net.up) throw new TypeError('offline');
    return path.endsWith('.js') ? new Response('code', { headers: { 'content-type': 'text/javascript' } }) : new Response(net.html, { status: net.status, headers: { 'content-type': 'text/html' } });
  });
  const on: Record<string, (e: unknown) => void> = {};
  const self = { caches, navigator: { userAgent: 'Chrome' }, location: { origin: 'https://app.yuhshi.com' }, addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f) };
  new Function('self', 'fetch', 'setTimeout', readFileSync(join(__dirname, '../public/alerts.js'), 'utf8'))(self, fetch, () => 0);
  return {
    net, store,
    keep: async (start: string[], more: string[] = [], version = 'v1') => {
      let done: Promise<unknown> = Promise.resolve();
      let ok: unknown;
      on.message!({ data: { yuhshi: 'keep-app', version, start, more }, ports: [{ postMessage: (m: { ok: boolean }) => (ok = m.ok) }], waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
      return ok;
    },
    go: async (path: string, mode = 'navigate', method = 'GET') => {
      let r: Promise<Response> | null = null;
      on.fetch!({ request: { url: `https://app.yuhshi.com${path}`, mode, method }, respondWith: (x: Promise<Response>) => (r = x) });
      return r === null ? 'left alone' : (await (r as Promise<Response>)).text();
    },
  };
}

describe('YuhShi opens without internet', () => {
  const A = '/_expo/a-0123456789abcdef.js';
  it('keeps one whole version, and opens any address from it when there is no connection', async () => {
    const w = worker();
    expect(await w.keep([A], ['/_expo/b-0123456789abcdef.js'])).toBe(true);
    w.net.up = false;
    expect(await w.go('/settings/this-device')).toContain(A);
    expect(await w.go('/@ama.owusu')).toContain(A);
    expect(await w.go(A, 'cors')).toBe('code');
    await expect(w.go('/_expo/c-0123456789abcdef.js', 'cors')).rejects.toThrow('offline');
  });
  it('asks the network first for the page, also when it answers that YuhShi is closed', async () => {
    const w = worker();
    await w.keep([A]);
    w.net.html = 'Back at 15:00';
    w.net.status = 503;
    expect(await w.go('/home')).toBe('Back at 15:00');
  });
  it('never touches the server’s answers, the Console, files or anything sent', async () => {
    const w = worker();
    await w.keep([A]);
    for (const [path, mode, method] of [['/v1/me', 'cors'], ['/v1/video', 'navigate'], ['/staff', 'navigate'], ['/staff/reports', 'navigate'], ['/internal/v1/x', 'navigate'], ['/app-files.json', 'cors'], ['/home', 'navigate', 'POST']] as const) expect(await w.go(path, mode, method), path).toBe('left alone');
  });
  it('keeps the old version until the new one is whole, and never mixes two', async () => {
    const w = worker();
    await w.keep([A]);
    const B = '/_expo/b-fedcba9876543210.js';
    // The page still names the old file: nothing changes.
    expect(await w.keep([B], [], 'v2')).toBe(false);
    w.net.up = false;
    expect(await w.go('/home')).toContain(A);
    w.net.up = true;
    w.net.html = `<script src="${B}">`;
    expect(await w.keep([B], [], 'v2')).toBe(true);
    expect([...w.store.keys()]).toEqual(['yuh-app-v2']);
  });
  it('waits as long as the register says', () => {
    expect(readFileSync(join(__dirname, '../public/alerts.js'), 'utf8')).toContain(`const WAIT = ${notice.install.offline.waitSeconds * 1000};`);
  });
});

describe('a part that isn’t on this device', () => {
  it('says so in its place, and the rest of YuhShi goes on', async () => {
    const { Loads, isLoadFault } = await import('../src/components/Loads');
    expect(['Loading module https://x/a.js failed.', 'Failed to fetch dynamically imported module', 'error loading dynamically imported module', 'Importing a module script failed.'].every((m) => isLoadFault(new Error(m)))).toBe(true);
    expect(isLoadFault(new TypeError('x is undefined'))).toBe(false);
    const { lazy } = await import('react');
    const Gone = lazy(() => Promise.reject(new Error('Loading module https://x/a.js failed.')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { container } = render(<><p>Still here</p><Loads as="quiet"><Gone /></Loads></>);
    await waitFor(() => expect(container.textContent).toBe('Still here'));
  });
});
