/** Licensing in YuhMarket, in the app (registers/market.v1.json licensing; owner, 2026-12-29). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { words } from '@yuhshi/i18n';
import type { WordKey } from '@yuhshi/i18n';
import { licenceFor, licenceNumber, licensing as R, market as M } from '@yuhshi/registers/market';
import { App } from '../src/App';
import { chooseFromAddress } from '../src/thing-address';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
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
const slow = { timeout: 20000 };

const seller = { userId: 'usr_seller', username: 'kofi.sounds', displayName: 'Kofi Boateng', country: 'GH' };
const song = { id: 'lst_1', category: 'beats', title: 'Lights on the lagoon', picture: null, preview: 'audio', seller };
const ask = (over: object = {}) => ({ id: 'lca_1', role: 'asker', item: song, other: seller, what: 'The song under a short film about fishermen.', place: 'several', length: '3y', only: false, videos: false, state: 'asked', why: null, price: null, currency: 'USD', gets: null, goodUntil: null, answerBy: '2027-01-04T10:00:00.000Z', licenceId: null, at: '2026-12-28T10:00:00.000Z', ...over });
const licence = (over: object = {}) => ({ id: 'lic_1', number: 'YL-7KQ4-M2XD', kind: 'commercial', item: song, what: null, place: null, length: null, only: false, videos: false, at: '2026-12-20T10:00:00.000Z', until: null, runs: true, shown: false, named: false, orderId: 'ord_1', ...over });

describe('the three licences', () => {
  it('say the same in the app as in the register, and each use has its licence', () => {
    const w = words('en');
    for (const kind of ['personal', 'commercial', 'extended'] as const)
      for (const side of ['yes', 'no'] as const) R.says[kind][side].forEach((line, i) => expect(w.t(`market.lic.${side}.${kind}.${i + 1}` as WordKey)).toBe(line));
    for (const u of R.uses) expect(w.t(`market.lic.use.${u.id}` as WordKey)).not.toBe('');
    expect([licenceFor('channel'), licenceFor('many'), licenceFor('only'), licenceFor('moon')]).toEqual(['commercial', 'extended', 'own', null]);
    // The number of copies is one number, wherever it is said.
    const copies = R.copies.toLocaleString('en-US');
    for (const t of [M.licenceTypes[1]!.allows, M.licenceTypes[2]!.allows, w.t('market.wayHint.commercial'), w.t('market.wayHint.extended'), w.t('market.lic.yes.commercial.4')]) expect(t).toContain(copies);
  });
  it('have a number that can be typed any way', () => {
    for (const t of ['YL-7KQ4-M2XD', 'yl 7kq4 m2xd', '7kq4m2xd', ' YL7KQ4M2XD ']) expect(licenceNumber(t)).toBe('YL-7KQ4-M2XD');
    for (const t of ['', 'YL-7KQ4', 'YL-7KQ4-M2XD-9', '../../etc']) expect(licenceNumber(t)).toBeNull();
  });
});

describe('Licensing', () => {
  it('says which licence a use needs, what it allows, and shows what is sold with it', async () => {
    const { api } = await open('/market/licensing', { 'GET /v1/market/licensing': { items: [{ ...song, price: 2500, currency: 'USD' }], groups: ['music-audio'], more: false } });
    expect((await screen.findByTestId('licence-needed', {}, slow)).textContent).toBe('Commercial licence');
    expect((await screen.findByTestId('market-item-lst_1', {}, slow)).textContent).toContain('25');
    fireEvent.click(screen.getByTestId('licence-use-myself'));
    await waitFor(() => expect(screen.getByTestId('licence-needed').textContent).toBe('Personal licence'));
    await waitFor(() => expect(api.calls.some((c) => c.path.includes('kind=personal'))).toBe(true));
    fireEvent.click(screen.getByTestId('licence-use-film'));
    await waitFor(() => expect(screen.getByTestId('licence-needed').textContent).toBe('Licence of its own'));
  });
  it('asks a maker only once everything needed is there, and says what is missing', async () => {
    chooseFromAddress('discover.market-licence-ask', '?id=lst_1');
    const { api } = await open('/market/licensing/ask?id=lst_1', { 'GET /v1/market/items/lst_1/licence-asks': { item: song, takes: true, sound: true, open: null }, 'POST /v1/market/items/lst_1/licence-asks': { id: 'lca_1' }, 'GET /v1/market/licence-asks/lca_1': { ask: ask() } });
    fireEvent.click(await screen.findByTestId('licence-send', {}, slow));
    expect(await screen.findByTestId('licence-what-error')).toBeTruthy();
    expect(api.calls.some((c) => c.method === 'POST' && c.path.includes('licence-asks'))).toBe(false);
    fireEvent.change(screen.getByTestId('licence-what'), { target: { value: 'The song under a short film about fishermen.' } });
    fireEvent.click(screen.getByTestId('licence-place-several'));
    fireEvent.click(screen.getByTestId('licence-time-3y'));
    fireEvent.click(screen.getByTestId('licence-send'));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.path.includes('licence-asks'))?.body).toEqual({ what: 'The song under a short film about fishermen.', place: 'several', length: '3y', only: false, videos: false }));
    expect(await screen.findByTestId('licence-waiting', {}, slow)).toBeTruthy();
  });
  it('lets the maker name a price within the limits, and says what they receive', async () => {
    chooseFromAddress('discover.market-licence-request', '?id=lca_1');
    const { api } = await open('/market/library/request?id=lca_1', { 'GET /v1/market/licence-asks/lca_1': { ask: ask({ role: 'maker', only: true }) }, 'POST /v1/market/licence-asks/lca_1/price': { ask: ask({ role: 'maker', state: 'priced', price: 45000, gets: 40500, goodUntil: '2027-01-05T10:00:00.000Z' }) } });
    const price = await screen.findByTestId('licence-price', {}, slow);
    expect(screen.getByTestId('licence-wants-only').textContent).toContain('leaves YuhMarket');
    fireEvent.change(price, { target: { value: '3000' } });
    fireEvent.click(screen.getByTestId('licence-price-send'));
    expect(api.calls.some((c) => c.method === 'POST' && c.path.endsWith('/price'))).toBe(false);
    fireEvent.change(price, { target: { value: '450' } });
    fireEvent.click(screen.getByTestId('licence-price-send'));
    await waitFor(() => expect(api.calls.find((c) => c.path.endsWith('/price'))?.body).toEqual({ price: 45000 }));
    expect((await screen.findByTestId('licence-priced')).textContent).toContain('405');
  });
  it('says a named price in the money of the person who pays, like the checkout', async () => {
    chooseFromAddress('discover.market-licence-request', '?id=lca_1');
    await open('/market/library/request?id=lca_1', { 'GET /v1/market/licence-asks/lca_1': { ask: ask({ state: 'priced', price: 12000, goodUntil: '2027-01-05T10:00:00.000Z' }) }, 'GET /v1/pay/rate': { currency: 'NGN', rate: 1500 } });
    await screen.findByTestId('licence-pay', {}, slow);
    await waitFor(() => expect(screen.getByTestId('licence-pay').textContent).toMatch(/180,000/));
    expect(screen.getByTestId('licence-priced').textContent).toMatch(/180,000/);
  });
  it('keeps a licence’s proof off until its holder turns it on, and the name apart', async () => {
    chooseFromAddress('discover.market-licence', '?id=lic_1');
    const { api } = await open('/market/library/licence?id=lic_1', { 'GET /v1/market/licences': { licences: [licence()] }, 'POST /v1/market/licences/lic_1': {} });
    expect((await screen.findByTestId('licence-number', {}, slow)).textContent).toContain('YL\u20117KQ4\u2011M2XD');
    expect(screen.getByTestId('licence-sound')).toBeTruthy();
    expect(screen.queryByTestId('licence-see')).toBeNull();
    fireEvent.click(screen.getByTestId('licence-shown'));
    expect(await screen.findByTestId('licence-see')).toBeTruthy();
    fireEvent.click(screen.getByTestId('licence-named'));
    await waitFor(() => expect(api.calls.filter((c) => c.path === '/v1/market/licences/lic_1').map((c) => c.body)).toEqual([{ shown: true }, { named: true }]));
  });
});
