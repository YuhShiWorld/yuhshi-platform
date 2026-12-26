/** NOTICE 92 and 93: people someone doesn't want to be reminded of, and discreet mode on this device. */
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notice } from '@yuhshi/registers/notice';
import { App } from '../src/App';
import { worldDot } from '../src/dots';
import { platform } from '../src/platform';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  platform.setDiscreet?.(false);
});
const KOFI = { userId: 'usr_k', displayName: 'Kofi Boateng', username: 'kofi.b', country: 'GH' };

function open(path: string, own: object = {}) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG', yuh_prefs: JSON.stringify(own) } });
  const was = device.fetch;
  const sent: [string, Record<string, unknown>][] = [];
  let people: object[] = [];
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    const at = String(url).replace(/^https:\/\/[^/]+/, '');
    const json = (d: object, status = 200) => Promise.resolve(new Response(JSON.stringify({ ok: status === 200, ...d }), { status, headers: { 'content-type': 'application/json' } }));
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (at === '/v1/me/kindly') {
      if (init?.method !== 'POST') return json({ people });
      sent.push(['kindly', body]);
      if (body.username === 'nobody') return json({ code: 'notFound', message: 'x' }, 404);
      people = body.on ? [KOFI] : [];
      return json({ people });
    }
    if (at === '/v1/me/push/discreet') {
      sent.push(['discreet', body]);
      return json({ on: body.on });
    }
    return was(url, init);
  }) as unknown as typeof fetch;
  const pushed: string[] = [];
  const push = device.location.push;
  device.location.push = (p: string) => { pushed.push(p); push(p); };
  render(<App platform={device} />);
  return { sent, device, pushed, kept: () => JSON.parse(device.prefs.get('yuh_prefs') ?? '{}') as { discreet?: boolean } };
}

describe('people you’re not reminded of', () => {
  it('are added by username and brought back, in one place', async () => {
    const t = open('/settings/safety');
    fireEvent.click(await screen.findByTestId('open-kindly'));
    const box = await screen.findByTestId('kindly-name');
    fireEvent.change(box, { target: { value: 'nobody' } });
    fireEvent.click(screen.getByTestId('kindly-add'));
    await screen.findByText('Nobody has that username. Check it and try again.');
    fireEvent.change(box, { target: { value: 'kofi.b' } });
    fireEvent.click(screen.getByTestId('kindly-add'));
    fireEvent.click(await screen.findByTestId('kindly-back-usr_k'));
    await waitFor(() => expect(screen.queryByTestId('kindly-usr_k')).toBeNull());
    expect(t.sent.map((s) => s[1])).toEqual([{ username: 'nobody', on: true }, { username: 'kofi.b', on: true }, { person: 'usr_k', on: false }]);
  });
  it('leave no mark on YuhWorld', () => {
    expect(worldDot([{ status: 'active', role: 'asker', next: 'reveal', away: true }])).toBeNull();
    expect(worldDot([{ status: 'active', role: 'asker', next: 'reveal' }])).toBe('turn');
  });
});

describe('discreet mode', () => {
  it('is kept on this device and told to YuhShi’s server for its alerts', async () => {
    const t = open('/settings/safety');
    fireEvent.click(await screen.findByTestId('discreet-on'));
    expect((await screen.findByTestId('discreet-alert')).textContent).toContain('Something new');
    await waitFor(() => expect(t.sent).toEqual([['discreet', { on: true }]]));
    expect(t.kept().discreet).toBe(true);
  });
  it('leaves no address of Safety and help behind', async () => {
    const t = open('/settings', { discreet: true });
    fireEvent.click(await screen.findByTestId('open-safety'));
    fireEvent.click(await screen.findByTestId('open-help'));
    await waitFor(() => expect(screen.queryAllByTestId(/^screen-settings.safety.help/).length).toBeGreaterThan(0));
    expect(t.pushed.filter((p) => p.includes('safety'))).toEqual([]);
    expect(t.device.location.path()).toBe('/settings');
  });
  it('without it the address is as always', async () => {
    const t = open('/settings');
    fireEvent.click(await screen.findByTestId('open-safety'));
    await waitFor(() => expect(t.device.location.path()).toBe('/settings/safety'));
  });
  it('makes the tab, its picture and what a Home Screen would show neutral, and puts them back', () => {
    document.head.innerHTML = '<link rel="manifest" href="/app.webmanifest"><link rel="apple-touch-icon" href="/alerts/icon-192.png">';
    platform.setTitle('YuhChat · YuhShi');
    platform.setDiscreet!(true);
    platform.setTitle('Get help now · YuhShi');
    expect(document.title).toBe(notice.discreet.tab);
    expect(document.head.innerHTML).not.toMatch(/app\.webmanifest|icon-192.*YuhShi/);
    expect(document.querySelector('link[rel=icon]')?.getAttribute('href')).toContain('plain-192');
    platform.setDiscreet!(false);
    expect(document.title).toBe('Get help now · YuhShi');
    expect(document.querySelector('link[rel=manifest]')?.getAttribute('href')).toBe('/app.webmanifest');
    expect(document.querySelector('link[rel=icon]')).toBeNull();
  });
  it('has a plain manifest and pictures that never name YuhShi', () => {
    const m = readFileSync('public/plain.webmanifest', 'utf8');
    expect(m).not.toMatch(/yuhshi/i);
    expect(JSON.parse(m).name).toBe(notice.discreet.name);
    for (const i of [...(JSON.parse(m).icons as { src: string }[]).map((x) => x.src), '/alerts/plain-badge.png']) expect(readFileSync(`public${i}`).length).toBeGreaterThan(100);
    expect(readFileSync('public/alerts.js', 'utf8')).toContain("a.plain ? '/alerts/plain-192.png'");
  });
  it('covers YuhShi after a minute away, not after a moment, and never without discreet mode', async () => {
    const shown = vi.spyOn(document, 'visibilityState', 'get');
    const away = (seconds: number) => {
      const at = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
      shown.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      clock.mockReturnValue(at + seconds * 1000);
      shown.mockReturnValue('visible');
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      clock.mockRestore();
    };
    open('/settings/safety', { discreet: true });
    await screen.findByTestId('discreet');
    away(notice.discreet.coverAfterSeconds - 5);
    expect(screen.queryByTestId('neutral-screen')).toBeNull();
    away(notice.discreet.coverAfterSeconds + 1);
    fireEvent.click(await screen.findByTestId('quick-hide-continue'));
    expect(screen.queryByTestId('neutral-screen')).toBeNull();
    cleanup();
    open('/settings/safety');
    await screen.findByTestId('discreet');
    away(600);
    expect(screen.queryByTestId('neutral-screen')).toBeNull();
    shown.mockRestore();
  });
});
