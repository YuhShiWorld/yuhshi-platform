/** YuhMarket in the app (session M3; Master Blueprint 24, approved preview 2026-12-09). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { marketCategories, market } from '@yuhshi/registers/market';
import { parts } from '@yuhshi/tokens';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const seller = { userId: 'usr_seller', username: 'kofi.sounds', displayName: 'Kofi', country: 'GH' };
const card = (over: object = {}) => ({ id: 'lst_1', code: 'k7m2p9q1', category: 'ebooks', title: 'Lagos nights', from: null, currency: 'USD', licence: false, monthly: false, preview: 'pages', picture: null, seller, ...over });
const item = (over: object = {}) => ({ ...card(), about: 'A novella about one night market.', languages: ['en'], offline: true, sample: null, free: true, onSale: true, ways: [], pictures: [{ id: 'pho_1', width: 900, height: 700 }], clip: null, files: { count: 1, bytes: 8400000, types: ['pdf'] }, updates: [], mine: false, has: false, clean: true, saved: [], ...over });

/** The app on one address, with YuhMarket's answers by path; what was sent is in `api.calls`. */
async function open(path: string, answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const plain = api.handle.bind(api);
  api.handle = async (url, init) => {
    const at = new URL(url).pathname;
    const said = answers[`${init?.method ?? 'GET'} ${at}`];
    if (said === undefined) return plain(url, init);
    api.calls.push({ method: init?.method ?? 'GET', path: at + new URL(url).search, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const { status = 200, ...body } = said as { status?: number };
    return new Response(JSON.stringify({ ok: status < 400, ...body }), { status, headers: { 'content-type': 'application/json' } });
  };
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  render(<App platform={device} />);
  return { api, device };
}
const slow = { timeout: 5000 };

describe('YuhMarket', () => {
  it('shows items with Free or a price, who made them and where from, and never a count or a rating', async () => {
    await open('/market', { 'GET /v1/market': { items: [card(), card({ id: 'lst_2', category: 'beats', title: 'Amapiano beat pack', from: 299, licence: true, preview: 'audio' })], more: false, elsewhere: null } });
    const free = await screen.findByTestId('market-item-lst_1', {}, slow);
    expect(free.textContent).toContain('Free');
    expect(free.textContent).toContain('Ghana');
    expect(screen.getByTestId('market-item-lst_2').textContent).toContain('From \u2068$2.99\u2069');
    expect(screen.getByTestId('market-items').textContent).not.toMatch(/sold|rating|stars|views|bestsell/i);
  }, 15000);

  it('sends tickets to YuhEvents instead of selling them', async () => {
    await open('/market', { 'GET /v1/market': { items: [], more: false, elsewhere: 'YuhEvents' } });
    fireEvent.change(await screen.findByTestId('market-query', {}, slow), { target: { value: 'tickets' } });
    expect((await screen.findByTestId('market-elsewhere', {}, slow)).textContent).toContain('YuhEvents');
  }, 15000);

  it('a free item goes to the library in one tap', async () => {
    const answers: Record<string, unknown> = { 'GET /v1/market': { items: [card()], more: false, elsewhere: null }, 'GET /v1/market/items/lst_1': { item: item() }, 'POST /v1/market/items/lst_1/get': {} };
    const { api } = await open('/market', answers);
    fireEvent.click(await screen.findByTestId('market-item-lst_1', {}, slow));
    const get = await screen.findByTestId('market-get', {}, slow);
    answers['GET /v1/market/items/lst_1'] = { item: item({ has: true }) };
    fireEvent.click(get);
    expect(await screen.findByTestId('market-open-yours', {}, slow)).toBeTruthy();
    expect(api.calls.some((c) => c.method === 'POST' && c.path === '/v1/market/items/lst_1/get')).toBe(true);
  }, 15000);

  it('a priced item is bought in the one checkout with the licence chosen, or waits in YuhCart', async () => {
    const { api } = await open('/market', {
      'GET /v1/market': { items: [card({ from: 299, licence: true })], more: false, elsewhere: null },
      'GET /v1/market/items/lst_1': { item: item({ free: false, clean: false, from: 299, licence: true, ways: [{ way: 'personal', amount: 299, saleId: 'lst_1:personal' }, { way: 'commercial', amount: 1199, saleId: 'lst_1:commercial' }] }) },
    });
    fireEvent.click(await screen.findByTestId('market-item-lst_1', {}, slow));
    expect((await screen.findByTestId('market-way', {}, slow)).textContent).toContain('$11.99');
    expect(screen.getByTestId('market-buy').textContent).toContain('$2.99');
    fireEvent.click(screen.getByRole('radio', { name: /11\.99/ }));
    expect(screen.getByTestId('market-buy').textContent).toContain('$11.99');
    fireEvent.click(screen.getByTestId('market-cart'));
    await waitFor(() => expect(screen.getByTestId('market-cart').textContent).toContain('In YuhCart'));
    fireEvent.click(screen.getByTestId('market-buy'));
    await waitFor(() => expect(api.calls.some((c) => c.path.startsWith('/v1/pay/price?kind=listing&id=lst_1%3Acommercial'))).toBe(true), slow);
    expect(screen.getByTestId('market-status-line').textContent).toContain('kofi.');
  }, 15000);

  it('a monthly pack is bought on its own, and a seller at their limit can’t be bought from', async () => {
    const monthly = item({ free: false, clean: false, from: 300, monthly: true, ways: [{ way: 'monthly', amount: 300, saleId: 'lst_1:monthly' }] });
    const answers: Record<string, unknown> = { 'GET /v1/market': { items: [card({ from: 300, monthly: true })], more: false, elsewhere: null }, 'GET /v1/market/items/lst_1': { item: monthly } };
    await open('/market', answers);
    fireEvent.click(await screen.findByTestId('market-item-lst_1', {}, slow));
    expect((await screen.findByTestId('market-buy', {}, slow)).textContent).toContain('a month');
    expect(screen.queryByTestId('market-cart')).toBeNull();
    answers['GET /v1/market/items/lst_1'] = { item: { ...monthly, sellerFull: true } };
    cleanup();
    await open('/market', answers);
    fireEvent.click(await screen.findByTestId('market-item-lst_1', {}, slow));
    expect(await screen.findByTestId('market-cant-buy', {}, slow)).toBeTruthy();
    expect(screen.queryByTestId('market-buy')).toBeNull();
  }, 15000);

  it('a problem is told with a kind and words, and the seller’s own order never speaks to the buyer', async () => {
    const order = { id: 'ord_1', number: 'YS-7K2M9QXA', kind: 'file', listingId: 'lst_1', title: 'Lagos nights', way: 'once', terms: null, amount: 499, currency: 'USD', role: 'buyer', step: 'delivered', money: 'held', steps: [{ step: 'placed', at: '2026-12-20T10:00:00.000Z' }], at: '2026-12-20T10:00:00.000Z', reviewUntil: '2026-12-28T10:00:00.000Z', problem: null };
    const { api } = await open('/market/library', { 'GET /v1/market/library': { items: [] }, 'GET /v1/market/orders': { orders: [order, { ...order, id: 'ord_2', role: 'seller', sellerGets: 449 }] }, 'GET /v1/market/orders/ord_1': { order }, 'POST /v1/market/orders/ord_1/problem': {} });
    fireEvent.click(await screen.findByTestId('market-library-tab-orders', {}, slow));
    expect((await screen.findByTestId('market-order-ord_2', {}, slow)).textContent).toContain('The buyer can report');
    fireEvent.click(screen.getByTestId('market-order-ord_1'));
    fireEvent.click(await screen.findByTestId('market-report-problem', {}, slow));
    expect(await screen.findByTestId('market-problem-kind', {}, slow)).toBeTruthy();
    expect(api.calls.some((c) => c.path.endsWith('/problem'))).toBe(false);
  }, 15000);

  it('nobody sells before reading the rules', async () => {
    const { api } = await open('/market/selling', { 'GET /v1/market/selling': { seller: { ageChecked: true, rulesRead: false, asked: false, identity: false, payout: false, approved: false, paused: null }, listings: [] }, 'GET /v1/market/orders': { orders: [] }, 'POST /v1/market/selling/rules': {} });
    const go = await screen.findByTestId('market-rules-go', {}, slow);
    fireEvent.click(go);
    expect(api.calls.some((c) => c.path === '/v1/market/selling/rules')).toBe(false);
    fireEvent.click(screen.getByTestId('market-rules-read'));
    fireEvent.click(screen.getByTestId('market-rules-go'));
    await waitFor(() => expect(api.calls.some((c) => c.path === '/v1/market/selling/rules')).toBe(true));
  }, 15000);

  it('white words read on every group’s colour (4.5:1)', () => {
    const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i]!, 0);
    for (const g of market.groups) expect(1.05 / (light(parts.market.colors[g.id as keyof typeof parts.market.colors]) + 0.05), g.id).toBeGreaterThanOrEqual(4.5);
    expect(marketCategories()).toHaveLength(43);
  });
});
