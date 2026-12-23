/** YuhCart in the app (owner, 2026-12-23; apps/app/src/cart.ts): the same on every device, honest offline. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { AppSession } from '../src/session';
import { addToCart, cartCount, connectCart, inCart, openCart, type CartItem } from '../src/cart';
import { fakeApi, fakeDevice } from './fakes';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const plain = (id: string) => screen.getByTestId(id).textContent?.replace(/[\u2068\u2069]/g, '');
const PRICES: Record<string, { title: string; unit: number; max?: number; problem?: CartItem['problem'] }> = {
  a: { title: 'Cloth patterns', unit: 1000 },
  b: { title: 'Drum night', unit: 500, max: 4 },
  c: { title: 'Old song', unit: 300, problem: { why: 'blocked', message: 'This can’t be bought from this seller.' } },
};

/** A pretend server that keeps a cart the way YuhShi's does. */
let rows: Map<string, { kind: string; id: string; qty: number; state: string }>;
let sent: Array<Record<string, unknown>[]>;
let lost: boolean;
let posted: Record<string, unknown>[];
const items = () =>
  [...rows.values()].filter((r) => r.state !== 'gone').map((r) => {
    const p = PRICES[r.id]!;
    return { ...r, title: p.title, ...(p.problem ? { problem: p.problem } : { unitMinor: p.unit, amountMinor: p.unit * r.qty, maxQty: p.max ?? 1, seller: { username: 'kofi.b', displayName: 'Kofi Boateng' } }) };
  });
const total = (list: ReturnType<typeof items>) => list.reduce((n, i) => n + (i.state === 'in' && 'amountMinor' in i ? (i.amountMinor as number) : 0), 0);
beforeEach(() => {
  rows = new Map();
  sent = [];
  posted = [];
  lost = false;
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
async function open(path = '/profile/cart') {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const rest = api.handle.bind(api);
  api.handle = async (url, init) => {
    const p = new URL(url, 'https://app.yuhshi.com').pathname;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (!p.startsWith('/v1/me/cart') && !p.startsWith('/v1/pay/')) return rest(url, init);
    if (lost) throw new TypeError('no connection');
    if (p === '/v1/me/cart/changes') {
      sent.push(body.changes as never);
      for (const c of body.changes as Array<{ kind: string; id: string; qty: number; state: string }>) rows.set(`${c.kind}:${c.id}`, c);
    }
    if (p === '/v1/pay/price') {
      const list = (body.items as Array<{ kind: string; id: string; qty: number }>).map((i) => ({ ...i, state: 'in' }));
      const was = rows;
      rows = new Map(list.map((i) => [i.id, i]));
      const priced = items();
      rows = was;
      return json(200, { ok: true, items: priced, totalMinor: total(priced), currency: 'USD', open: true, test: false, missing: [] });
    }
    if (p === '/v1/pay/orders') {
      posted.push(body);
      const each = (body.items as Array<{ kind: string; id: string; qty: number }>).map((i, n) => ({ orderId: `ord_${n}`, ...i, title: PRICES[i.id]!.title, amountMinor: PRICES[i.id]!.unit * i.qty, currency: 'USD', status: n ? 'refunded' : 'paid', ...(n ? { note: 'The last ticket has just been sold.' } : {}), next: null, test: false }));
      rows.clear();
      return json(200, { ok: true, orderId: 'pay_1', title: null, amountMinor: body.seenMinor, currency: 'USD', status: 'paid', next: null, test: false, paidAt: '2026-12-23T10:00:00.000Z', items: each });
    }
    return json(200, { ok: true, items: items(), totalMinor: total(items()), currency: 'USD', open: true, test: false, missing: [], refused: [] });
  };
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'US' } });
  render(<App platform={device} />);
  if (path === '/profile/cart') await screen.findAllByTestId('screen-profile.cart');
  else await screen.findByTestId('wallet-balance');
  return device;
}
const put = (kind: 'listing' | 'ticket', id: string, qty = 1, state = 'in') => rows.set(`${kind}:${id}`, { kind, id, qty, state });

describe('YuhCart', () => {
  it('shows each thing, its seller and price, what can’t be bought and why, and one total', async () => {
    put('listing', 'a');
    put('ticket', 'b', 2);
    put('listing', 'c');
    await open();
    await screen.findByTestId('cart-item-listing-a');
    expect(plain('cart-total')).toBe('$20.00');
    expect(screen.getByTestId('cart-item-listing-a').textContent).toContain('Kofi Boateng');
    expect(plain('cart-item-listing-c-problem')).toBe('This can’t be bought from this seller.');
    expect(plain('cart-left-out')).toBe('1 thing can’t be bought now. It isn’t in the total.');
    expect(cartCount()).toBe(3);
    // Another ticket: the total follows at once, and YuhShi is told.
    await act(async () => void fireEvent.click(screen.getByTestId('cart-item-ticket-b-more')));
    expect(plain('cart-total')).toBe('$25.00');
    await waitFor(() => expect(sent.at(-1)).toMatchObject([{ kind: 'ticket', id: 'b', qty: 3, state: 'in' }]));
  });

  it('takes out with Undo, and saves for later outside the total', async () => {
    put('listing', 'a');
    put('ticket', 'b');
    await open();
    await screen.findByTestId('cart-item-listing-a');
    await act(async () => void fireEvent.click(screen.getByTestId('cart-item-listing-a-remove')));
    expect(screen.queryByTestId('cart-item-listing-a')).toBeNull();
    expect(plain('cart-last')).toContain('Cloth patterns was taken out.');
    await act(async () => void fireEvent.click(screen.getByTestId('cart-undo')));
    expect(inCart('listing', 'a')).toBe(true);
    await act(async () => void fireEvent.click(screen.getByTestId('cart-item-listing-a-later')));
    expect(plain('cart-total')).toBe('$5.00');
    expect(screen.getByTestId('cart-later').textContent).toContain('Cloth patterns');
    await waitFor(() => expect(rows.get('listing:a')!.state).toBe('later'));
  });

  it('keeps changes made offline on the device and sends them later', async () => {
    put('listing', 'a');
    const device = await open();
    await screen.findByTestId('cart-item-listing-a');
    lost = true;
    await act(async () => void addToCart({ kind: 'ticket', id: 'b', title: 'Drum night' }));
    expect(addToCart({ kind: 'ticket', id: 'b' })).toBe('already');
    await screen.findByTestId('cart-offline');
    expect(plain('cart-item-ticket-b')).toContain('Drum night');
    expect(plain('cart-item-ticket-b-kept')).toBe('Saved on this device');
    expect(screen.getByTestId('cart-pay').getAttribute('aria-disabled')).toBe('true');
    // The app closes and opens again, still offline: nothing is lost.
    const store = await device.openStore();
    await waitFor(async () => expect((await store.all('data')).some((x) => x.key.endsWith(':cart') && JSON.stringify(x.value).includes('Drum night'))).toBe(true));
    lost = false;
    await act(async () => void addToCart({ kind: 'listing', id: 'c' }));
    await waitFor(() => expect(sent.at(-1)!.map((c) => c.id)).toEqual(['b', 'c']));
    await waitFor(() => expect(screen.queryByTestId('cart-item-ticket-b-kept')).toBeNull());
    expect(screen.queryByTestId('cart-offline')).toBeNull();
  });

  it('holds no more than the register allows', async () => {
    await open();
    await screen.findByTestId('cart-empty');
    lost = true;
    await act(async () => {
      for (let i = 0; i < 20; i++) expect(addToCart({ kind: 'listing', id: `x${i}` })).toBe('added');
      expect(addToCart({ kind: 'listing', id: 'x20' })).toBe('full');
    });
    expect(cartCount()).toBe(20);
  });

  it('leaves nothing of the cart on the device at sign-out', async () => {
    const api = fakeApi();
    api.signedIn = true;
    const device = fakeDevice(api, { prefs: { yuh_lang: 'en', yuh_country: 'US' } });
    const session = new AppSession(device, { lite: () => false, mediaOnWeak: () => false });
    connectCart(session, device);
    await session.start();
    addToCart({ kind: 'listing', id: 'a' });
    const store = await device.openStore();
    const kept = async () => (await store.all('data')).filter((x) => x.key.endsWith(':cart')).length;
    await waitFor(async () => expect(await kept()).toBe(1));
    await session.ended();
    await waitFor(async () => expect(await kept()).toBe(0));
    expect(cartCount()).toBe(0);
  });

  it('pays for everything that can be bought in the one checkout, and says how each went', async () => {
    put('listing', 'a');
    put('ticket', 'b', 2);
    put('listing', 'c');
    await open();
    await screen.findByTestId('cart-item-listing-a');
    await act(async () => void fireEvent.click(screen.getByTestId('cart-pay')));
    await waitFor(() => expect(plain('pay-price')).toBe('$20.00'));
    expect(plain('pay-go')).toBe('Pay $20.00');
    await act(async () => void fireEvent.click(screen.getByTestId('pay-go')));
    expect(posted).toMatchObject([{ items: [{ kind: 'listing', id: 'a', qty: 1 }, { kind: 'ticket', id: 'b', qty: 2 }], seenMinor: 2000 }]);
    await screen.findByTestId('pay-paid');
    expect(plain('pay-item-listing-a')).toContain('Yours');
    expect(plain('pay-item-ticket-b')).toContain('The last ticket has just been sold. You got $10.00 back.');
    await act(async () => void fireEvent.click(screen.getByTestId('pay-close')));
    await screen.findByTestId('cart-empty');
  });

  it('opens from YuhWallet and from any screen', async () => {
    put('listing', 'a');
    await open('/profile/wallet');
    await waitFor(() => expect(plain('wallet-cart')).toContain('1 thing'));
    await act(async () => openCart());
    await screen.findByTestId('cart-item-listing-a');
  });
});
