/** Receipts (registers/billing.v1.json cart.receipt): one for each payment, with every thing in it. */
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

it('lists each payment, and shows every thing in it with its own order number', async () => {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const rest = api.handle.bind(api);
  const item = { currency: 'USD', next: null, test: false, qty: 1, kind: 'listing', option: 'Personal licence', taxMinor: 0, seller: { username: 'kofi.b', displayName: 'Kofi Boateng' } };
  const receipts = [
    { id: 'pay_1', at: '2026-12-23T10:00:00.000Z', currency: 'USD', test: false, amountMinor: 2999, backMinor: 1000, items: [
      { ...item, orderId: 'ord_01JD3Z8K7Q', id: 'a', title: 'Cloth patterns', amountMinor: 1999, status: 'paid', taxMinor: 150 },
      { ...item, orderId: 'ord_2', id: 'b', title: 'Drum night', qty: 2, option: null, amountMinor: 1000, status: 'refunded', note: 'The last ticket has just been sold.' },
      { ...item, orderId: 'ord_3', id: 'c', title: 'Old song', amountMinor: 300, status: 'released', note: 'Sold out.' },
    ] },
  ];
  api.handle = async (url, init) => (url.includes('/v1/me/receipts') ? new Response(JSON.stringify({ ok: true, receipts }), { status: 200, headers: { 'content-type': 'application/json' } }) : rest(url, init));
  render(<App platform={fakeDevice(api, { path: '/profile/receipts', prefs: { yuh_lang: 'en', yuh_country: 'US' } })} />);
  const row = await screen.findByTestId('receipt-pay_1');
  const plain = (e: Element) => e.textContent!.replace(/[\u2066-\u2069]/g, '');
  expect(plain(row)).toContain('Cloth patterns and 2 more');
  fireEvent.click(row);
  const one = plain(await screen.findByTestId('receipt-item-ord_01JD3Z8K7Q'));
  for (const words of ['By Kofi Boateng', 'Personal licence', 'Tax included: $1.50', 'Order 01JD 3Z8K 7Q', '$19.99']) expect(one).toContain(words);
  expect(plain(screen.getByTestId('receipt-item-ord_2'))).toContain('You got $10.00 back.');
  expect(plain(screen.getByTestId('receipt-item-ord_3'))).toContain('You’re not charged for it.');
  expect(plain(screen.getByTestId('receipt-back'))).toContain('$10.00');
});
