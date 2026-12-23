/** Plans and YuhPass Fam in the app (registers/billing.v1.json). */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import type { PlansData } from '../src/screens/Plans';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const plain = (id: string) => screen.getByTestId(id).textContent?.replace(/[\u2068\u2069]/g, '');
const KOFI = { userId: 'usr_k', username: 'kofi.b', displayName: 'Kofi Boateng', country: 'GH' };
const LENA = { userId: 'usr_l', username: 'lena.k', displayName: 'Lena Kowalska', country: 'PL' };
const FREE: PlansData = {
  plan: 'free', endsAt: null, familyOf: null, family: null, invites: [], currency: 'USD', open: true, test: false,
  items: [
    { id: 'plus:monthly', tier: 'plus', period: 'monthly', amountMinor: 199, fullMinor: 199 },
    { id: 'plus:yearly', tier: 'plus', period: 'yearly', amountMinor: 1599, fullMinor: 1599 },
    { id: 'life', tier: 'life', period: 'once', amountMinor: 9979, fullMinor: 9979, founders: true },
  ],
  pubHours: { plus: 1.5, pro: 4.5, max: 6, fam: 6, life: 1.5 },
};
async function open(data: PlansData) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  api.goPeople = [KOFI, LENA];
  const rest = api.handle.bind(api);
  const asked: Array<{ method: string; path: string; body: unknown }> = [];
  api.handle = async (url, init) => {
    const path = new URL(url, 'https://app.yuhshi.com').pathname;
    if (path === '/v1/pay/plans') return json(200, { ok: true, ...data });
    if (path === '/v1/me/orders') return json(200, { ok: true, items: [] });
    if (path.startsWith('/v1/me/family/')) {
      asked.push({ method: init?.method ?? 'GET', path, body: init?.body ? JSON.parse(String(init.body)) : null });
      return json(200, { ok: true });
    }
    return rest(url, init);
  };
  render(<App platform={fakeDevice(api, { path: '/profile/plans', prefs: { yuh_lang: 'en', yuh_country: 'RW' } })} />);
  await screen.findByTestId('plans-now');
  return asked;
}

describe('Plans', () => {
  it('shows the plan now and every price the server gave, never one of its own', async () => {
    await open(FREE);
    expect(plain('plans-now')).toContain('You’re on YuhPass Free');
    expect(plain('plan-price-plus:monthly')).toBe('$1.99 a month');
    expect(plain('plan-plus:monthly')).toContain('1.5 hours of YuhPub a month');
    expect(plain('plan-price-life')).toBe('$99.79, paid once');
    expect(screen.queryByTestId('plan-plus:yearly')).toBeNull();
    fireEvent.click(screen.getByTestId('plans-period-yearly'));
    expect(plain('plan-price-plus:yearly')).toBe('$15.99 a year');
    expect(screen.getByText('Yearly costs 33% less than 12 months.')).toBeTruthy();
  });

  it('a running plan says until when, offers more time, and says why others can’t be bought', async () => {
    await open({ ...FREE, plan: 'plus', endsAt: '2027-01-17T10:00:00.000Z', items: [{ id: 'plus:monthly', tier: 'plus', period: 'monthly', amountMinor: 999, fullMinor: 999, extend: true }, { id: 'pro:monthly', tier: 'pro', period: 'monthly', fullMinor: 2499, note: 'Not now.' }] });
    expect(plain('plans-status')).toContain('Until Jan 17, 2027. It ends by itself');
    expect(plain('plan-get-plus:monthly')).toBe('Add a month');
    expect(plain('plan-note-pro:monthly')).toBe('Not now.');
    expect(screen.queryByTestId('plan-get-pro:monthly')).toBeNull();
  });

  it('someone asked into a family joins with their own yes', async () => {
    const asked = await open({ ...FREE, invites: [KOFI] });
    expect(plain('plans-invite-usr_k')).toContain('Kofi Boateng asked you to join their YuhPass Fam');
    await act(async () => void fireEvent.click(screen.getByTestId('plans-join')));
    expect(asked).toEqual([{ method: 'POST', path: '/v1/me/family/answer', body: { ownerId: 'usr_k', yes: true } }]);
  });

  it('the payer asks people who keep up with them, and takes someone out only after a second tap', async () => {
    const asked = await open({ ...FREE, plan: 'fam', endsAt: '2027-01-17T10:00:00.000Z', items: [], family: { seats: 5, people: [{ ...KOFI, state: 'in' }] } });
    expect(screen.getByText('2 of 5 places taken, you included')).toBeTruthy();
    fireEvent.click(screen.getByTestId('plans-ask'));
    await screen.findByTestId('plans-ask-usr_l');
    expect(screen.queryByTestId('plans-ask-usr_k')).toBeNull();
    await act(async () => void fireEvent.click(screen.getByTestId('plans-ask-usr_l')));
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toMatchObject({ path: '/v1/me/family/invite', body: { userId: 'usr_l' } });
    fireEvent.click(screen.getByTestId('plans-member-usr_k'));
    expect(asked).toHaveLength(1);
    await act(async () => void fireEvent.click(screen.getByTestId('plans-sure')));
    expect(asked[1]).toMatchObject({ method: 'DELETE', path: '/v1/me/family/usr_k' });
  });

  it('someone in a family sees whose it is and can leave, but nothing about the payment', async () => {
    const asked = await open({ ...FREE, plan: 'fam', familyOf: KOFI });
    expect(plain('plans-status')).toBe('You’re in Kofi Boateng’s family.');
    expect(screen.queryByTestId('plans-ask')).toBeNull();
    fireEvent.click(screen.getByTestId('plans-leave'));
    await act(async () => void fireEvent.click(screen.getByTestId('plans-sure')));
    expect(asked).toEqual([{ method: 'DELETE', path: '/v1/me/family/me', body: null }]);
  });
});
