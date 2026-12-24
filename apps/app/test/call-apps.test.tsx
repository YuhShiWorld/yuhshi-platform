/**
 * Mini apps in a G-YuhGo (M's list, 2026-12-23): the person's own ready mini apps, A to Z; opening one puts the call in
 * the small player, steps ＋ aside and runs the app, while the call goes on (held by the app, rule 63).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App';
import { readyInCall } from '../src/calls/CallApps';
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

describe('Mini apps in a G-YuhGo', () => {
  it('lists only mini apps that are on, yours to use and ask for nothing first', () => {
    expect(readyInCall(app())).toBe(true);
    expect(readyInCall(app({ kind: 'connected' }))).toBe(false);
    expect(readyInCall(app({ running: false }))).toBe(false);
    expect(readyInCall(app({ offReason: 'Paused by YuhShi' }))).toBe(false);
    expect(readyInCall(app({}, { mayUse: false }))).toBe(false);
    expect(readyInCall(app({}, { ended: true }))).toBe(false);
    expect(readyInCall(app({}, { toAsk: ['languages'] }))).toBe(false);
  });

  it('opens one A to Z: the call goes on in the small player, ＋ steps aside and the app runs', async () => {
    await inGroup([app({ id: 'app_2', name: 'Story Dice', line: 'Roll a story together' }), app(), app({ id: 'app_3', name: 'Asked first' }, { toAsk: ['languages'] })]);
    const sheet = await screen.findByTestId('group-apps-sheet');
    const list = await within(sheet).findByTestId('group-apps-list', undefined, slow);
    // A to Z (rule 42), and the one that still asks for something is left out.
    const rows = [...list.querySelectorAll('[data-testid^="group-app-app_"]')];
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(['group-app-app_2', 'group-app-app_1']);
    expect(rows[1]!.getAttribute('aria-label')).toBe('Open Word Duel. The call goes on in the small player');
    expect(within(sheet).getByTestId('group-apps-note').textContent).toContain('never who is in the call');
    fireEvent.click(within(list).getByTestId('group-app-app_1'));
    expect(await screen.findByTestId('group-window', undefined, slow)).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('create')).toBeNull(), slow);
    expect(await screen.findByTestId('screen-discover.store-run', undefined, slow)).toBeTruthy();
    // Still in the call: Back to YuhShi brings the stage back.
    expect(screen.queryByTestId('group-call')).toBeNull();
  }, 30000);

  it('with none yet, Find mini apps opens YuhStore at its Calls kind, the call in the small player', async () => {
    const api = await inGroup([]);
    const sheet = await screen.findByTestId('group-apps-sheet');
    expect((await within(sheet).findByTestId('group-apps-none', undefined, slow)).textContent).toBe('Mini apps you add in YuhStore show here.');
    fireEvent.click(within(sheet).getByTestId('group-apps-find'));
    expect(await screen.findByTestId('group-window', undefined, slow)).toBeTruthy();
    await waitFor(() => expect(api.calls.some((c) => c.path.startsWith('/v1/store?') && c.path.includes('category=calls'))).toBe(true), slow);
  }, 30000);
});
