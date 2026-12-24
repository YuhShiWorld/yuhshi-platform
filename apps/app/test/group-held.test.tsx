/**
 * A G-YuhGo started in ＋ is held by the app (rule 63): a mini app opens over it without leaving the call, and Find mini
 * apps puts the call in the small player, steps ＋ aside and opens YuhStore while the call goes on.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App';
import type { YourApp } from '../src/store';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const slow = { timeout: 6000 };

const dev = { id: 'usr_d', name: 'Ada Labs', verified: true };
const install = (over: object = {}) => ({ allowed: [], toAsk: [], openedAt: '2026-12-22T10:00:00.000Z', ended: false, endsAt: null, trialUntil: null, mayUse: true, paidUntil: null, orderId: null, fromFamily: false, shared: false, team: null, ...over });
const app = (over: object = {}, inst: object = {}): YourApp =>
  ({ id: 'app_1', code: 'a1', name: 'Word Duel', line: 'A word game for the whole call', kind: 'mini-app', category: 'calls', lite: true, icon: null, stars: null, reviews: null, price: null, currency: 'USD', monthly: false, trialDays: 0, dev, has: true, mine: false, pick: false, uses: [], keeps: 'Nothing', running: true, offReason: null, install: install(inst), ...over }) as unknown as YourApp;

const kofi = { userId: 'usr_x1', displayName: 'Kofi Boateng', username: 'kofi.b', country: 'GH' };
const ana = { userId: 'usr_x2', displayName: 'Ana Souza', username: 'ana.s', country: 'BR' };

async function inGroup(mine: YourApp[]) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  api.goPeople = [kofi, ana];
  api.roomInvite = null;
  const plain = api.handle.bind(api);
  api.handle = async (url, init) => {
    const at = new URL(url).pathname;
    if ((init?.method ?? 'GET') === 'GET' && at === '/v1/store/mine') {
      api.calls.push({ method: 'GET', path: at, body: undefined });
      return new Response(JSON.stringify({ ok: true, items: mine, family: [], teams: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return plain(url, init);
  };
  render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('tab-bar');
  fireEvent.click(screen.getByTestId('tab-create'));
  await screen.findByTestId('create');
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })));
  fireEvent.click(await screen.findByTestId('create-live-way-group'));
  fireEvent.click(screen.getByTestId('create-live-people'));
  fireEvent.click(await screen.findByTestId('group-choose-usr_x1'));
  fireEvent.click(screen.getByTestId('group-call-start'));
  await screen.findByTestId('group-call', undefined, slow);
  (api.room!.people as { userId: string; state: string }[])[1]!.state = 'in';
  await waitFor(() => expect(screen.queryByTestId('group-ringing')).toBeNull(), slow);
  // A tile where the row has room; in More on small screens and large text.
  if (!screen.queryByTestId('group-apps')) fireEvent.click(screen.getByTestId('group-more'));
  fireEvent.click(await screen.findByTestId('group-apps'));
  return api;
}

describe('A G-YuhGo started in ＋', () => {
  it('opens a mini app over the call, never leaving it', async () => {
    await inGroup([app()]);
    const sheet = await screen.findByTestId('call-apps', undefined, slow);
    fireEvent.click(await within(sheet).findByTestId('store-app-app_1', undefined, slow));
    expect(await screen.findByTestId('call-app', undefined, slow)).toBeTruthy();
    expect(screen.getByTestId('group-call')).toBeTruthy();
    expect(screen.queryByTestId('group-window')).toBeNull();
  }, 30000);

  it('Find mini apps opens YuhStore at its Calls kind; ＋ steps aside and the call goes on in the small player', async () => {
    const api = await inGroup([]);
    const sheet = await screen.findByTestId('call-apps', undefined, slow);
    await within(sheet).findByTestId('call-apps-none', undefined, slow);
    fireEvent.click(within(sheet).getByText('Find mini apps'));
    expect(await screen.findByTestId('group-window', undefined, slow)).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('create')).toBeNull(), slow);
    expect(screen.queryByTestId('group-call')).toBeNull();
    await waitFor(() => expect(api.calls.some((c) => c.path.startsWith('/v1/store?') && c.path.includes('category=calls'))).toBe(true), slow);
  }, 30000);
});
