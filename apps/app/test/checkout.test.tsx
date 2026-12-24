/** The one checkout in the app (registers/billing.v1.json; apps/app/src/pay.ts): honest in every state. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { buy, priceFor, type BuyResult, type PayOrder, type Price } from '../src/pay';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const plain = (id: string) => screen.getByTestId(id).textContent?.replace(/[\u2068\u2069]/g, '');
const PRICE: Price = { owned: false, kind: 'plan', id: 'pro:monthly', title: 'YuhPass Pro', amountMinor: 2016, currency: 'USD', period: 'monthly', fullMinor: 2499, creditMinor: 483, extraDays: 0, open: true, test: false, missing: [] };
const ORDER: PayOrder = { orderId: 'ord_1', kind: 'plan', id: 'pro:monthly', title: 'YuhPass Pro', amountMinor: 2016, currency: 'USD', status: 'waiting', next: 'https://checkout.example/1', test: false };

/** The Wallet with the checkout's own answers in front of the pretend server. */
async function open(answer: (method: string, path: string, body: Record<string, unknown>) => [number, unknown] | null, query: Record<string, string> = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  api.wallet = { ...api.wallet, plan: 'plus' };
  const rest = api.handle.bind(api);
  const asked: Array<{ path: string; body: Record<string, unknown> }> = [];
  api.handle = async (url, init) => {
    const path = new URL(url, 'https://app.yuhshi.com').pathname;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const said = path.startsWith('/v1/pay/') ? answer(init?.method ?? 'GET', path, body) : null;
    if (!said) return rest(url, init);
    asked.push({ path, body });
    return json(said[0], said[1]);
  };
  const device = fakeDevice(api, { path: '/profile/wallet', prefs: { yuh_lang: 'en', yuh_country: 'US' } });
  device.query = query;
  render(<App platform={device} />);
  await screen.findByTestId('wallet-balance');
  return { asked, opened: device.opened };
}
async function ask(): Promise<{ said: () => BuyResult | null }> {
  let result: BuyResult | null = null;
  await act(async () => {
    void buy({ kind: 'plan', id: 'pro:monthly' }).then((r) => (result = r));
  });
  return { said: () => result };
}

describe('the checkout', () => {
  it('shows the price and why, opens the partner’s page, and says so once it is paid', async () => {
    let status: PayOrder['status'] = 'waiting';
    const { asked, opened } = await open((m, p) => (p === '/v1/pay/price' ? [200, { ok: true, ...PRICE }] : m === 'POST' ? [200, { ok: true, ...ORDER }] : [200, { ok: true, ...ORDER, status }]));
    expect(await priceFor('plan', 'pro:monthly')).toMatchObject({ amountMinor: 2016 });
    const { said } = await ask();
    await screen.findByTestId('pay-price');
    expect(plain('pay-price')).toBe('$20.16');
    expect(plain('pay-credit')).toBe('$24.99, less $4.83 for the unused part of your plan now.');
    expect(plain('pay-go')).toBe('Pay $20.16');
    vi.useFakeTimers();
    try {
      await act(async () => void fireEvent.click(screen.getByTestId('pay-go')));
      expect(asked.at(-1)!.body).toMatchObject({ kind: 'plan', id: 'pro:monthly', seenMinor: 2016 });
      expect(String(asked.at(-1)!.body.key)).toMatch(/^op_/);
      expect(opened).toEqual(['https://checkout.example/1']);
      expect(screen.getByTestId('pay-waiting')).toBeTruthy();
      status = 'paid';
      await act(async () => void (await vi.advanceTimersByTimeAsync(3100)));
    } finally {
      vi.useRealTimers();
    }
    expect(plain('pay-paid')).toBe('Paid. YuhPass Pro is yours. You paid $20.16.');
    await act(async () => void fireEvent.click(screen.getByTestId('pay-close')));
    expect(said()).toBe('paid');
    expect(screen.queryByTestId('checkout')).toBeNull();
  });

  it('says for how long a payment is, for a monthly app or pack too, never "Paid once"', async () => {
    const { period: _plan, fullMinor: _full, creditMinor: _credit, ...app } = PRICE;
    await open(() => [200, { ok: true, ...app, kind: 'app', id: 'app_1', title: 'TutorBridge', renews: 'monthly', eachMinor: 499, amountMinor: 499 }]);
    await ask();
    await screen.findByTestId('pay-for');
    expect(plain('pay-for')).toBe('For one month');
  });

  it('when nothing is left to pay it says so in days, and names no payment page', async () => {
    await open(() => [200, { ok: true, ...PRICE, amountMinor: 0, creditMinor: 2499, extraDays: 146, test: true }]);
    await ask();
    await screen.findByTestId('pay-extra');
    expect(plain('pay-extra')).toBe('What is left over adds 146 more days.');
    expect(plain('pay-go')).toBe('Start now');
    expect(screen.queryByText(/payment partner/)).toBeNull();
  });

  it('a second try after a lost answer keeps the same key; a changed price gets a new one', async () => {
    let turn = 0;
    const { asked } = await open((m, p) => {
      if (p === '/v1/pay/price') return [200, { ok: true, ...PRICE, amountMinor: turn >= 2 ? 2499 : 2016 }];
      turn += 1;
      return turn === 1 ? [503, { ok: false, code: 'unavailable', message: 'The payment partner isn’t answering right now.' }] : turn === 2 ? [409, { ok: false, code: 'conflict', field: 'price', message: 'The price has changed.' }] : [200, { ok: true, ...ORDER }];
    });
    await ask();
    await screen.findByTestId('pay-go');
    for (let i = 0; i < 2; i++) await act(async () => void fireEvent.click(screen.getByTestId('pay-go')));
    expect(screen.getByTestId('pay-problem').textContent).toContain('The price has changed.');
    expect(plain('pay-go')).toBe('Pay $24.99');
    await act(async () => void fireEvent.click(screen.getByTestId('pay-go')));
    const keys = asked.filter((a) => a.path === '/v1/pay/orders').map((a) => a.body.key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it('closed in the country: no Pay button, and nothing is charged', async () => {
    await open(() => [200, { ok: true, ...PRICE, open: false }]);
    const { said } = await ask();
    expect((await screen.findByTestId('pay-not-open')).textContent).toContain('aren’t open in United States yet');
    expect(screen.queryByTestId('pay-go')).toBeNull();
    await act(async () => void fireEvent.click(screen.getByTestId('pay-close')));
    expect(said()).toBe('closed');
  });

  it('a missing phone number leads to Security', async () => {
    await open(() => [200, { ok: true, ...PRICE, missing: ['phone'] }]);
    await ask();
    expect((await screen.findByTestId('pay-missing')).textContent).toContain('Confirm your phone number first');
    expect(screen.queryByTestId('pay-go')).toBeNull();
    await act(async () => void fireEvent.click(screen.getByText('Open security')));
    await waitFor(() => expect(screen.queryByTestId('checkout')).toBeNull());
    expect(screen.getByTestId('back')).toBeTruthy();
  });

  it('test mode says so and finishes in the sheet', async () => {
    const test = { ...ORDER, test: true, next: 'https://pay.test/1' };
    const { opened } = await open((m, p) => (p === '/v1/pay/price' ? [200, { ok: true, ...PRICE, test: true }] : p.endsWith('/test-pay') ? [200, { ok: true, ...test, status: 'paid' }] : [200, { ok: true, ...test }]));
    await ask();
    expect((await screen.findByTestId('pay-test')).textContent).toContain('no money moves');
    await act(async () => void fireEvent.click(screen.getByTestId('pay-go')));
    expect(opened).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByTestId('pay-test-finish')));
    expect(screen.getByTestId('pay-paid')).toBeTruthy();
  });

  it('coming back from the partner’s page shows how that payment went', async () => {
    await open((m, p) => (p === '/v1/pay/orders/ord_1' ? [200, { ok: true, ...ORDER, status: 'needs-attention' }] : null), { order: 'ord_1' });
    expect((await screen.findByTestId('pay-needs-attention')).textContent).toContain('you don’t need to pay again');
  });
});
