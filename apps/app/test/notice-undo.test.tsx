/** NOTICE: Fewer like this with Undo under More, an alert's button on a phone, and quiet hours by day. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pushPrefs } from '@yuhshi/registers/push';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

let press: ((id: string, action: string) => void) | null = null;
vi.mock('../src/push', async (real) => ({ ...(await real<object>()), pushState: async () => 'on', onAlerts: (_t: unknown, acted: typeof press) => ((press = acted), () => undefined) }));
afterEach(cleanup);
const NOTE = { id: 'ntf_1', kind: 'keep-up-new', subject: 'usr_k', at: '2026-12-24T09:30:00.000Z', unread: true, others: 0, link: {}, person: { userId: 'usr_k', displayName: 'Kofi', username: 'kofi' }, actions: ['watch-later'], why: { because: 'choice', what: 'glints' }, fewer: true, remindAt: null };

function open(path: string) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const was = device.fetch;
  const sent: [string, Record<string, unknown>][] = [];
  let prefs = pushPrefs({ quiet: { from: 22, to: 7 }, calm: ['stamp'] });
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    const at = String(url).replace(/^https:\/\/[^/]+/, '');
    const json = (d: object) => Promise.resolve(new Response(JSON.stringify({ ok: true, ...d }), { status: 200, headers: { 'content-type': 'application/json' } }));
    if (at === '/v1/notifications') return json({ unread: 1, items: [NOTE] });
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (at.startsWith('/v1/notifications/ntf_1/')) {
      sent.push([at.split('/').at(-1)!, body]);
      return json(at.endsWith('undo') ? { said: 'Put back as it was' } : { said: 'New YuhGlints: once a day from now on', undo: 10 });
    }
    if (at === '/v1/me/push/prefs') {
      sent.push(['prefs', body]);
      prefs = pushPrefs(body, prefs);
    }
    if (at === '/v1/me/notification-settings') return json({ settings: {} });
    if (at.startsWith('/v1/me/push')) return json({ key: 'BA', shared: false, letter: 'on', prefs, devices: [{ id: 'd', kind: 'web', name: 'Chrome', here: true }] });
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  return { sent, prefs: () => prefs };
}

describe('Undo', () => {
  it('stands beside Fewer like this and puts it back', async () => {
    const t = open('/notifications');
    fireEvent.click(await screen.findByTestId('note-more-ntf_1'));
    fireEvent.click(await screen.findByTestId('notice-fewer'));
    fireEvent.click(await screen.findByTestId('notice-undo'));
    await waitFor(() => expect(screen.getByTestId('notice-fewer').textContent).toContain('Fewer like this'));
    expect(screen.queryByTestId('notice-undo')).toBeNull();
    expect(t.sent).toEqual([['act', { action: 'fewer', lang: 'en' }], ['undo', { lang: 'en' }]]);
  });
  it('shows on a phone wherever the person is, after a button on an alert', async () => {
    const t = open('/profile');
    await waitFor(() => expect(press).toBeTruthy());
    press!('ntf_1', 'watch-later');
    fireEvent.click(await screen.findByTestId('undo-line-undo'));
    await waitFor(() => expect(screen.getByTestId('undo-line').textContent).toBe('Put back as it was'));
    expect(t.sent.map((s) => s[0])).toEqual(['act', 'undo']);
  });
});

describe('quiet hours by day', () => {
  it('one day has none, its own, or the same as the others again; class or work keeps its last day', async () => {
    const t = open('/settings/notifications');
    fireEvent.click(await screen.findByTestId('push-quiet-days'));
    fireEvent.click(await screen.findByTestId('quiet-day-saturday'));
    fireEvent.click(await screen.findByRole('radio', { name: 'No quiet hours' }));
    await waitFor(() => expect(t.prefs().quietDays).toEqual({ saturday: null }));
    fireEvent.click(screen.getByRole('radio', { name: 'Its own hours' }));
    await waitFor(() => expect(t.prefs().quietDays).toEqual({ saturday: { from: 22, to: 7 } }));
    fireEvent.click(screen.getByRole('radio', { name: 'As on other days' }));
    await waitFor(() => expect(t.prefs().quietDays).toEqual({}));
    fireEvent.click(screen.getByTestId('push-busy'));
    await waitFor(() => expect(t.prefs().busy).toMatchObject({ from: 8, to: 16 }));
  });
  it('says which kinds stay without an alert, and takes one back', async () => {
    const t = open('/settings/notifications');
    fireEvent.click(await screen.findByTestId('calm-off-stamp'));
    await waitFor(() => expect(screen.queryByTestId('calm-stamp')).toBeNull());
    expect(t.prefs().calm).toEqual([]);
  });
});
