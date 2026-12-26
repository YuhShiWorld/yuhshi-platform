/** NOTICE 41: try alerts on your own last week; nothing is kept or asked until the tap at the foot. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  delete (window as { __yuhPush?: string }).__yuhPush;
});
const PREFS = { quiet: null, names: true, sounds: true, start: null, saverRoundUps: false, week: 'off', roundUpHour: 18, holidayUntil: null, mode: 'everything', callsQuiet: 'chosen', calm: [], quietDays: {}, busy: null };
const WEEK = [
  { id: 'n1', kind: 'chat', at: '2026-12-22T12:00:00.000Z', chosen: false, title: 'Kofi wrote to you in YuhChat' },
  { id: 'n2', kind: 'chat', at: '2026-12-22T23:30:00.000Z', chosen: false, title: 'Efe wrote to you in YuhChat' },
  { id: 'n3', kind: 'stamp', at: '2026-12-21T12:00:00.000Z', chosen: false, title: 'A new stamp in your YuhPassport' },
];
function open(path: string, o: { on: boolean; items?: object[]; down?: boolean }) {
  (window as { __yuhPush?: string }).__yuhPush = o.on ? 'on' : 'off';
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const was = device.fetch;
  const sent: { at: string; body: unknown }[] = [];
  const json = (x: object, status = 200) => Promise.resolve(new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } }));
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    const at = String(url).replace(/^https:\/\/[^/]+/, '');
    if (at.startsWith('/v1/me/push/last-week')) return o.down ? json({ ok: false }, 503) : json({ ok: true, zone: 'UTC', items: o.items ?? WEEK });
    if (at.startsWith('/v1/me/push')) {
      if (init?.method === 'POST') sent.push({ at, body: JSON.parse(String(init.body)) });
      return json({ ok: true, key: 'BA', shared: false, letter: 'on', prefs: PREFS, devices: o.on ? [{ id: 'd', kind: 'web', name: 'Chrome', here: true }] : [] });
    }
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  return sent;
}
const has = (list: string, id: string) => screen.queryByTestId(`try-${list}-${id}`) !== null;
const changes = (sent: { at: string }[]) => sent.filter((s) => /prefs|devices/.test(s.at));

it('shows at once what each choice would have done, and keeps it only on Use these choices', async () => {
  const sent = open('/settings/notifications', { on: true });
  fireEvent.click(await screen.findByTestId('push-try'));
  await screen.findByTestId('try-comes-n1');
  expect(['n1', 'n2', 'n3'].every((id) => has('comes', id))).toBe(true);
  expect(screen.queryByTestId('try-go')).toBeNull();
  fireEvent.click(screen.getByTestId('try-quiet'));
  await waitFor(() => expect(has('waits', 'n2')).toBe(true));
  expect(screen.getByTestId('try-waits-n2').textContent).toContain('Quiet hours');
  fireEvent.click(screen.getByTestId('try-mode-menu'));
  fireEvent.click(await screen.findByTestId('try-mode-calls'));
  await waitFor(() => expect(has('waits', 'n1')).toBe(true));
  fireEvent.click(screen.getByTestId('try-mode-menu'));
  fireEvent.click(await screen.findByTestId('try-mode-important'));
  await waitFor(() => expect(has('comes', 'n1')).toBe(true));
  expect(has('waits', 'n3')).toBe(true);
  fireEvent.click(screen.getByTestId('try-names'));
  await waitFor(() => expect(screen.getByTestId('try-alert').textContent).toContain('Something new in YuhShi'));
  expect(screen.getByTestId('try-comes').textContent).not.toContain('Kofi');
  expect(changes(sent)).toEqual([]);
  fireEvent.click(screen.getByTestId('try-go'));
  await waitFor(() => expect(changes(sent)).toEqual([{ at: '/v1/me/push/prefs', body: { mode: 'important', names: false, quiet: { from: expect.any(Number), to: expect.any(Number) } } }]));
  await waitFor(() => expect(screen.queryByTestId('try-go')).toBeNull());
});
it('is offered before alerts are on, and never asks the device by itself', async () => {
  const sent = open('/notifications', { on: false });
  fireEvent.click(await screen.findByTestId('push-card-try'));
  await screen.findByTestId('try-comes-n1');
  fireEvent.click(screen.getByTestId('try-quiet'));
  expect(screen.getByTestId('try-go').textContent).toContain('Turn on alerts');
  // This browser gives no address, as after a no: it says so, and no choice is kept.
  fireEvent.click(screen.getByTestId('try-go'));
  await screen.findByTestId('try-problem');
  expect(changes(sent)).toEqual([]);
});
it('without a last week there is the example, and a week that can’t be loaded says so', async () => {
  open('/settings/notifications', { on: true, items: [] });
  fireEvent.click(await screen.findByTestId('push-try'));
  await screen.findByTestId('try-none');
  expect(screen.getByTestId('try-alert').textContent).toContain('Example');
  cleanup();
  open('/settings/notifications', { on: true, down: true });
  fireEvent.click(await screen.findByTestId('push-try'));
  await screen.findByTestId('try-missing');
  expect(screen.queryByTestId('try-none')).toBeNull();
  expect(screen.getByTestId('try-again')).toBeTruthy();
});
