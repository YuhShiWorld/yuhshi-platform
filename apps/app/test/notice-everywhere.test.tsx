/** NOTICE: what is opened on another device goes from this one: the list follows, and so do the alerts on the screen. */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { heardNotices } from '../src/dots';
import { fakeApi, fakeDevice } from './fakes';

const closed: string[][] = [];
vi.mock('../src/push', async (real) => ({ ...(await real<object>()), closeAlerts: async (ids: string[]) => void closed.push(ids) }));
afterEach(cleanup);

it('follows what was opened elsewhere', async () => {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/notifications', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const was = device.fetch;
  let unread = true;
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    if (!String(url).endsWith('/v1/notifications')) return was(url, init);
    return Promise.resolve(new Response(JSON.stringify({ ok: true, unread: unread ? 1 : 0, gone: unread ? [] : ['ntf_1'], items: [{ id: 'ntf_1', kind: 'stamp', subject: 's', at: '2026-12-24T09:30:00.000Z', unread, others: 0, link: { country: 'GH' }, person: null, actions: [], why: null, remindAt: null }] }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  await screen.findByTestId('unread-spark');
  // Opened on the phone; the next look of this screen, once a minute, says so.
  unread = false;
  heardNotices({ unread: 0, gone: ['ntf_1'] });
  await waitFor(() => expect(screen.queryByTestId('unread-spark')).toBeNull());
  expect(closed).toContainEqual(['ntf_1']);
});
