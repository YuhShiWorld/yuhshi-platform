/** Two quick taps on a button that sends something: it goes once, and the next tap after the answer counts (build session M1). */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

it('Reopen on a YuhSupport request goes once, however fast it is tapped', async () => {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/support', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const json = (status: number, data: object) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  const closed = { ok: true, id: 'sup_2', number: 'YS-4K7QW2', topic: 'videos', service: 'yuhvids', area: 'watch', state: 'closed', stars: null, here: true, writing: false, reopen: true, merged: null, messages: [] };
  const waiting: ((r: Response) => void)[] = [];
  const was = device.fetch;
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    const path = String(url).replace('https://app.yuhshi.com', '');
    if (path.endsWith('/reopen')) return new Promise<Response>((r) => waiting.push(r));
    if (path === '/v1/me/support') return Promise.resolve(json(200, { ok: true, here: true, known: [], cases: [{ id: 'sup_2', number: 'YS-4K7QW2', topic: 'videos', service: 'yuhvids', area: 'watch', state: 'closed', at: '2026-12-23T07:20:00.000Z', unread: false, last: 'Thank you', theirs: false }] }));
    if (path.startsWith('/v1/me/support/sup_2')) return Promise.resolve(json(200, closed));
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  fireEvent.click(await screen.findByTestId('support-case-sup_2'));
  const button = await screen.findByTestId('support-reopen');
  fireEvent.click(button);
  fireEvent.click(button);
  await vi.waitFor(() => expect(waiting.length).toBe(1));
  waiting[0]!(json(409, { ok: false, code: 'conflict', message: 'Please try once more.' }));
  await screen.findByTestId('support-reopen-problem');
  await vi.waitFor(() => {
    fireEvent.click(screen.getByTestId('support-reopen'));
    expect(waiting.length).toBe(2);
  });
});
