/** NOTICE 96: one cause is one line in Notifications; what waits because of it opens from its sheet. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const note = (id: string, kind: string, more: object = {}) => ({ id, kind, subject: id, at: '2026-12-24T09:30:00.000Z', unread: true, others: 0, link: {}, person: null, actions: [], why: null, remindAt: null, ...more });
function open(items: object[]) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/notifications', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const was = device.fetch;
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    const at = String(url).replace(/^https:\/\/[^/]+/, '');
    if (at === '/v1/notifications') return Promise.resolve(new Response(JSON.stringify({ ok: true, unread: 1, items }), { status: 200, headers: { 'content-type': 'application/json' } }));
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  return device;
}

it('says once what isn’t working, what it means and what waits, and each opens its own place', async () => {
  const d = open([note('t', 'service-trouble', { link: { part: 'paying' }, held: [note('r', 'renew-failed'), note('p', 'payout-stopped')] })]);
  const line = await screen.findByTestId('note-t');
  expect(line.textContent).toContain('Paying isn’t working right now');
  expect(screen.queryByTestId('note-r')).toBeNull();
  fireEvent.click(line);
  const sheet = await screen.findByTestId('trouble');
  expect(sheet.textContent).toContain('never charges twice');
  expect(sheet.textContent).toContain('You don’t need to do anything now');
  expect(screen.getByTestId('trouble-status')).toBeTruthy();
  fireEvent.click(screen.getByTestId('trouble-p'));
  await waitFor(() => expect(d.location.path()).toContain('getting-paid'));
});
it('says that it works again, with nothing held back any more', async () => {
  open([note('t', 'service-trouble', { link: { part: 'paying', back: '2026-12-24T10:00:00.000Z', needs: true }, held: [] }), note('r', 'renew-failed')]);
  expect((await screen.findByTestId('note-t')).textContent).toContain('Something still needs you');
  expect(screen.getByTestId('note-r')).toBeTruthy();
  fireEvent.click(screen.getByTestId('note-t'));
  await screen.findByTestId('trouble-over');
  expect(screen.queryByTestId('trouble-held')).toBeNull();
  expect(screen.queryByTestId('trouble-status')).toBeNull();
});
