/** Mini apps over a call (session M3; registers/store.v1.json inCalls): the list, asking first, and never leaving the call. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@yuhshi/ui';
import { AppProvider } from '../src/context';
import { CallAppsSheet, forCalls } from '../src/components/CallApps';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import type { YourApp } from '../src/store';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const install = { allowed: [], toAsk: [], openedAt: '2026-12-22T10:00:00.000Z', ended: false, endsAt: null, trialUntil: null, mayUse: true, paidUntil: null, orderId: null, fromFamily: false, shared: false, team: null };
const mine = (over: object = {}, i: object = {}) => ({ id: 'app_1', name: 'PhraseQuest', line: 'A phrase game', kind: 'mini-app', category: 'learning', uses: ['languages'], running: true, offReason: null, price: null, stars: null, reviews: null, has: true, icon: null, lite: true, install: { ...install, ...i }, ...over }) as unknown as YourApp;

async function open(answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  const plain = api.handle.bind(api);
  const asked: string[] = [];
  api.handle = async (url, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(url).pathname}`;
    asked.push(key);
    const said = answers[key] as { status?: number } | undefined;
    if (!said) return plain(url, init);
    const { status = 200, ...body } = said;
    return new Response(JSON.stringify({ ok: status < 400, ...body }), { status, headers: { 'content-type': 'application/json' } });
  };
  const platform = fakeDevice(api, { prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const session = new AppSession(platform, { lite: () => false, mediaOnWeak: () => false });
  await session.start();
  const onClose = vi.fn();
  const show = (on: boolean) => (
    <SafeAreaProvider>
      <AppProvider platform={platform} session={session} initial={readSettings(platform)}>
        <ThemeProvider preference="light" direction="ltr"><CallAppsSheet open={on} onClose={onClose} /></ThemeProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
  const view = render(show(true));
  return { asked, onClose, again: (on: boolean) => view.rerender(show(on)) };
}
const slow = { timeout: 5000 };

describe('mini apps over a call', () => {
  it('lists only mini apps that can be opened now', () => {
    const items = [mine(), mine({ id: 'app_2', kind: 'connected-app' }), mine({ id: 'app_3', running: false }), mine({ id: 'app_4' }, { mayUse: false }), mine({ id: 'app_5' }, { ended: true })];
    expect(forCalls(items).map((a) => a.id)).toEqual(['app_1']);
  });

  it('says only you see it, runs the app in the sealed frame, and starts with the list again after closing', async () => {
    const { asked, again } = await open({ 'GET /v1/store/mine': { items: [mine()] }, 'GET /v1/store/apps/app_1': { app: mine() }, 'POST /v1/store/apps/app_1/opened': {} });
    expect((await screen.findByTestId('call-apps-private', {}, slow)).textContent).toContain('can’t see or hear the call');
    fireEvent.click(screen.getByTestId('store-app-app_1'));
    const frame = await screen.findByTestId('store-frame', {}, slow);
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.getAttribute('allow')).toBe('');
    await waitFor(() => expect(asked).toContain('POST /v1/store/apps/app_1/opened'), slow);
    again(false);
    expect(screen.queryByTestId('store-frame')).toBeNull();
    again(true);
    await screen.findByTestId('store-app-app_1', {}, slow);
    expect(screen.queryByTestId('store-frame')).toBeNull();
  }, 15000);

  it('asks first when an app wants something new, everything off, and a closed question opens nothing', async () => {
    const { asked } = await open({ 'GET /v1/store/mine': { items: [mine({}, { toAsk: ['languages'] })] }, 'POST /v1/store/apps/app_1/allow': { install }, 'GET /v1/store/apps/app_1': { app: mine() }, 'POST /v1/store/apps/app_1/opened': {} });
    fireEvent.click(await screen.findByTestId('store-app-app_1', {}, slow));
    await screen.findByTestId('store-uses-never', {}, slow);
    expect(screen.queryByTestId('store-frame')).toBeNull();
    fireEvent.click(screen.getByTestId('store-uses-later'));
    await screen.findByTestId('store-frame', {}, slow);
    expect(asked).toContain('POST /v1/store/apps/app_1/allow');
  }, 15000);

  it('says what to do with no apps, and why when YuhStore can’t be reached', async () => {
    await open({ 'GET /v1/store/mine': { items: [mine({ kind: 'connected-app' })] } });
    expect((await screen.findByTestId('call-apps-none', {}, slow)).textContent).toContain('YuhMarket › Apps');
    cleanup();
    await open({ 'GET /v1/store/mine': { status: 503, code: 'unavailable', message: 'YuhStore can’t be reached right now.' } });
    expect((await screen.findByTestId('call-apps-problem', {}, slow)).textContent).toContain('can’t be reached');
    expect(screen.queryByTestId('call-apps-none')).toBeNull();
  }, 15000);
});
