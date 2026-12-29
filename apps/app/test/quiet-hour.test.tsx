/** Unavailable for 1 hour (NOTICE, point 119): the row, the question an address opens, and the menu of the icon. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { words } from '@yuhshi/i18n';
import { App } from '../src/App';
import { forgetQuiet, setQuiet } from '../src/quiet-hour';
import { fakeApi, fakeDevice } from './fakes';

const menu = { items: [] as { id: string; title: string; icon: string }[], heard: null as null | ((a: { id: string }) => void) };
vi.mock('expo-quick-actions', () => ({ initial: { id: 'quiet', title: 'x' }, setItems: async (i: typeof menu.items) => void (menu.items = i), addListener: (f: typeof menu.heard) => ((menu.heard = f), { remove: () => (menu.heard = null) }) }));
afterEach(cleanup);
beforeEach(() => forgetQuiet());

const until = () => new Date(Date.now() + 3_600_000).toISOString();
function open(path: string, start: object = { state: 'here', chosen: false, until: null }, fails = false) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: path.split('?')[0]!, prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const taken = new URLSearchParams(path.split('?')[1] ?? '');
  const query = device.location.takeQuery;
  device.location.takeQuery = (n: string) => taken.get(n) ?? query(n);
  const was = device.fetch;
  const asked: boolean[] = [];
  let now = start;
  const json = (body: object, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    const at = String(url).replace(/^https:\/\/[^/]+/, '');
    if (at !== '/v1/me/quiet-hour') return was(url, init);
    if (init?.method !== 'POST') return json({ ok: true, ...now });
    if (fails) return json({ ok: false, code: 'unavailable', message: 'Try again soon.' }, 503);
    const on = JSON.parse(String(init.body)).on as boolean;
    asked.push(on);
    now = on ? { state: 'away', chosen: true, until: until() } : { state: 'here', chosen: false, until: null };
    return json({ ok: true, ...now, began: on });
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  return { device, asked };
}

describe('in Notifications', () => {
  it('goes quiet in one tap, says until when and what still happens, and comes back in one', async () => {
    const { asked } = open('/notifications');
    fireEvent.click(await screen.findByTestId('quiet-hour'));
    const on = await screen.findByTestId('quiet-now');
    expect(on.textContent).toContain('You are unavailable until');
    expect(on.textContent).toContain('Your profile says so');
    fireEvent.click(screen.getByTestId('quiet-back'));
    await screen.findByTestId('quiet-hour');
    expect(asked).toEqual([true, false]);
  });
  it('is never switched on by an address: the menu of an installed browser app asks first', async () => {
    const { asked } = open('/notifications?quiet=1');
    expect((await screen.findByTestId('quiet-says')).textContent).toContain('Calls don’t ring');
    expect(asked).toEqual([]);
    fireEvent.click(screen.getByTestId('quiet-yes'));
    await screen.findByTestId('quiet-now');
    expect(asked).toEqual([true]);
  });
  it('offers nothing to someone hidden, and no way back from the weekly hours', async () => {
    open('/notifications', { state: 'hidden', chosen: true, until: null });
    expect((await screen.findByTestId('quiet-now')).textContent).toContain('You are hidden');
    expect(screen.queryByTestId('quiet-back')).toBeNull();
    expect(screen.queryByTestId('quiet-hour')).toBeNull();
    cleanup();
    forgetQuiet();
    open('/notifications', { state: 'away', chosen: false, until: null });
    expect((await screen.findByTestId('quiet-now')).textContent).toContain('You are unavailable now');
    expect(screen.queryByTestId('quiet-back')).toBeNull();
  });
  it('says so when it couldn’t be done, and stays as it was', async () => {
    open('/notifications', undefined, true);
    fireEvent.click(await screen.findByTestId('quiet-hour'));
    expect((await screen.findByTestId('quiet-problem')).textContent).toBeTruthy();
    expect(screen.getByTestId('quiet-hour')).toBeTruthy();
  });
});

describe('the menu of the icon', () => {
  it('on a phone does what opened YuhShi once, then what is tapped, and nothing it doesn’t know', async () => {
    const native = await import('../src/icon-menu.native');
    const done: string[] = [];
    const stop = native.onIconMenu((id) => done.push(id));
    menu.heard!({ id: 'back' });
    menu.heard!({ id: 'something-else' });
    stop();
    native.onIconMenu((id) => done.push(id))();
    expect(done).toEqual(['quiet', 'back']);
    native.setIconMenu([{ id: 'quiet', title: 'Unavailable for 1 hour' }]);
    expect(menu.items).toMatchObject([{ id: 'quiet', title: 'Unavailable for 1 hour' }]);
    native.setIconMenu([]);
    expect(menu.items).toEqual([]);
  });
  it('in browsers has the same words as YuhShi, in every language it can be used in', () => {
    for (const f of ['app', 'plain']) {
      const s = JSON.parse(readFileSync(`public/${f}.webmanifest`, 'utf8')).shortcuts[0];
      expect(s.url).toBe('/notifications?quiet=1');
      expect(s.name).toBe(words('en').t('hour.title'));
      expect(s.name_localized.ar.value).toBe(words('ar').t('hour.title'));
      expect(readFileSync(`public${s.icons[0].src}`).length).toBeGreaterThan(100);
    }
  });
  it('says why when there is no connection', async () => {
    const r = await setQuiet({ api: { post: async () => ({ ok: false, kind: 'offline' }) } } as never, true);
    expect(r).toEqual({ ok: false, offline: true });
  });
});
