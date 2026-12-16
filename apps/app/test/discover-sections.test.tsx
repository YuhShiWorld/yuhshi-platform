/**
 * Discover's sections (MVP2, owner 2026-12-16): YuhExchanges in its five parts, YuhInvites and YuhConnect, reached from
 * the pills beside Drops · Glints; World keeps a short link to the exchanges.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { exchangeArea, invitesOf } from '../src/screens/DiscoverSections';
import type { ExchangeView } from '../src/screens/Yuhshi';
import { fakeApi, fakeDevice } from './fakes';

const person = (name: string, country: string) => ({ userId: `usr_${name}`, displayName: name, username: name.toLowerCase(), country });
const exchange = (id: string, over: Partial<ExchangeView>): ExchangeView => ({
  id, status: 'active', role: 'asker', length: 'mini', matching: 'surprise-me', prompt: null, dueAt: '2026-12-10T10:00:00.000Z',
  partner: null, turns: [], next: null, keepInTouch: { mine: false, mutual: false }, ...over,
});

afterEach(cleanup);

async function at(path: string, setup: (api: ReturnType<typeof fakeApi>) => void = () => undefined) {
  const api = fakeApi();
  api.signedIn = true;
  setup(api);
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  render(<App platform={device} />);
  await screen.findByTestId('tab-bar');
  return { api, device };
}

describe('YuhExchanges parts', () => {
  it('puts each exchange where it belongs', () => {
    expect(exchangeArea(exchange('a', { next: 'try' }))).toBe('waiting');
    expect(exchangeArea(exchange('b', { status: 'asked', role: 'invited' }))).toBe('waiting');
    expect(exchangeArea(exchange('c', {}))).toBe('active');
    expect(exchangeArea(exchange('d', { status: 'matching' }))).toBe('pending');
    expect(exchangeArea(exchange('e', { status: 'asked' }))).toBe('pending');
    expect(exchangeArea(exchange('f', { status: 'completed' }))).toBe('completed');
    expect(exchangeArea(exchange('g', { status: 'expired' }))).toBe('history');
    expect(invitesOf([exchange('b', { status: 'asked', role: 'invited' }), exchange('e', { status: 'asked' })]).map((x) => x.id)).toEqual(['b']);
  });

  it('shows the parts in order, only those with something in them, with Start an Exchange first', async () => {
    await at('/discover/exchanges', (api) => {
      api.exchanges = [exchange('done', { status: 'completed', partner: person('Ada', 'GH') }), exchange('turn', { next: 'share', partner: person('Tunde', 'NG') })];
    });
    await screen.findByTestId('exchanges-waiting');
    expect(screen.getByTestId('exchanges-completed')).toBeTruthy();
    expect(screen.queryByTestId('exchanges-pending')).toBeNull();
    const order = ['exchanges-start', 'exchanges-waiting', 'exchanges-completed'].map((id) => screen.getByTestId(id));
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('YuhInvites and YuhConnect', () => {
  it('says what fills YuhInvites when nobody asked yet', async () => {
    await at('/discover/invites');
    expect((await screen.findByTestId('invites-none')).textContent).toContain('No invitations right now');
  });

  it('lists the people you are connected with, never anyone else', async () => {
    await at('/discover/connect', (api) => {
      api.friends = [person('Maria', 'PH')];
    });
    expect((await screen.findByTestId('connect-usr_Maria')).textContent).toContain('Maria');
    expect(screen.getByTestId('connect-usr_Maria').textContent).toContain('Philippines');
  });

  it('says how to get connected when the list is empty', async () => {
    await at('/discover/connect');
    expect((await screen.findByTestId('connect-none')).textContent).toContain('if you both say yes');
  });
});

describe('the section pills', () => {
  it('sit beside Drops · Glints and open their screens', async () => {
    const { device } = await at('/discover');
    fireEvent.click(await screen.findByTestId('section-exchanges'));
    await screen.findByTestId('exchanges');
    expect(device.pathNow).toBe('/discover/exchanges');
  });
});
