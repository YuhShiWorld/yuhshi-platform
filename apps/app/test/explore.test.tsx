/** YuhExplore in the app (build session M4; registers/explore.v1.json). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const ama = { userId: 'usr_x1', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH' };
const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const time = (id: string, days: number, extra: Record<string, unknown> = {}) => ({ id, startsAt: at(days), live: false, canOpen: false, cancelled: false, ended: false, booked: false, removed: false, full: false, guests: null, ...extra });
const cook = (extra: Record<string, unknown> = {}) => ({ id: 'exp_1', title: 'Jollof from my kitchen', about: 'Cook along with me.', kind: 'cook-along', place: 'GH', language: 'en', minutes: 60, groupSize: 6, ready: ['Rice'], priceCents: null, audience: 'public', host: ama, youHost: false, closed: false, cover: false, reminds: false, sessions: [time('exs_1', 2), time('exs_2', 3, { full: true }), time('exs_3', 4)], ...extra });

type Call = { method: string; path: string; body: unknown };
async function openAt(path: string, x: () => Record<string, unknown>, answer?: (c: Call) => [number, Record<string, unknown>] | null) {
  const api = fakeApi();
  const calls: Call[] = [];
  api.signedIn = true;
  api.ageChecked = true;
  api.m4 = (method, p, body) => {
    const c = { method, path: p.split('?')[0]!, body };
    if (!p.startsWith('/v1/explore/')) return null;
    if (method !== 'GET') calls.push(c);
    const said = answer?.(c);
    if (said) return said;
    return c.path === '/v1/explore/experiences' && method === 'GET' ? [200, { experiences: [x()] }] : [200, { experience: x() }];
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  return calls;
}

/** Opens the card once the list has settled (it is read again when the person's own details arrive). */
async function openCard() {
  await screen.findByTestId('experience-exp_1');
  await new Promise((r) => setTimeout(r, 400));
  fireEvent.click(await screen.findByTestId('experience-exp_1'));
  await screen.findByTestId('experience-title');
}

/** Tomorrow in the open calendar, on the next page when the month ends today. */
async function tomorrow(id: string) {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const cell = `${id}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  fireEvent.click(screen.getByTestId(`${id}-menu`));
  if (!screen.queryByTestId(cell)) fireEvent.click(screen.getByTestId(`${id}-next`));
  fireEvent.click(await screen.findByTestId(cell));
}

describe('YuhExplore', () => {
  it('lists what is coming up with no numbers, and books one time', async () => {
    let booked = false;
    const calls = await openAt('/world/explore', () => cook(booked ? { sessions: [time('exs_1', 2, { booked: true }), time('exs_3', 4)] } : {}), (c) => {
      if (c.path.endsWith('/book')) booked = true;
      return null;
    });
    const card = await screen.findByTestId('experience-exp_1');
    expect(card.textContent).toContain('Ama Mensah');
    await openCard();
    await screen.findByTestId('experience-title');
    // Full is said in words and offers nothing to press; a guest never sees who or how many booked.
    expect(screen.getByTestId('time-exs_2').textContent).toContain('Full');
    expect(screen.queryByTestId('time-book-exs_2')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\d+ booked/);
    fireEvent.click(screen.getByTestId('time-book-exs_1'));
    expect((await screen.findByTestId('experience-note')).textContent).toContain('The host sees that you booked');
    expect(calls).toEqual([{ method: 'POST', path: '/v1/explore/sessions/exs_1/book', body: expect.anything() }]);
    // No reminder is promised while YuhShi can't send one.
    expect(screen.queryByTestId('experience-reminds')).toBeNull();
  });

  it('a guest moves to another time that has room, or gives the place up', async () => {
    const calls = await openAt('/world/explore', () => cook({ sessions: [time('exs_1', 2, { booked: true }), time('exs_2', 3, { full: true }), time('exs_3', 4)] }));
    await openCard();
    fireEvent.click(await screen.findByTestId('time-exs_1'));
    fireEvent.click(await screen.findByTestId('place-move'));
    expect(await screen.findByTestId('move-exs_3')).toBeTruthy();
    expect(screen.queryByTestId('move-exs_2')).toBeNull();
    fireEvent.click(screen.getByTestId('move-exs_3'));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ path: '/v1/explore/sessions/exs_1/move', body: { to: 'exs_3' } }));
    fireEvent.click(await screen.findByTestId('time-exs_1'));
    fireEvent.click(await screen.findByTestId('place-give-up'));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ path: '/v1/explore/sessions/exs_1/book', body: { on: false } }));
  });

  it('a paid one is bought from its time, never booked, and says when the money comes back', async () => {
    await openAt('/world/explore', () => cook({ priceCents: 1200 }));
    await openCard();
    expect((await screen.findByTestId('experience-paying')).textContent).toContain('at least 24 hours before');
    expect(screen.getByTestId('experience-facts').textContent).toContain('$12');
    expect(screen.queryByTestId('time-book-exs_1')).toBeNull();
    expect(screen.getByTestId('time-buy-exs_1').getAttribute('aria-label')).toContain('Buy a place');
    // Full offers nothing to press; the cart is only for YuhShi Courses.
    expect(screen.queryByTestId('time-buy-exs_2')).toBeNull();
    expect(screen.queryByTestId('cart-add')).toBeNull();
  });

  it('giving up a paid place: the money back in time, a clear question when it is too late', async () => {
    const paid = (backUntil: string) => cook({ priceCents: 1200, sessions: [time('exs_1', 2, { booked: true, orderId: 'ord_1', backUntil, moneyBack: false }), time('exs_3', 4)] });
    let until = '2100-01-01T00:00:00.000Z';
    const calls = await openAt('/world/explore', () => paid(until));
    await openCard();
    fireEvent.click(await screen.findByTestId('time-exs_1'));
    expect(await screen.findByTestId('place-order')).toBeTruthy();
    expect(screen.getByTestId('place-money').textContent).toContain('all your money back');
    fireEvent.click(screen.getByTestId('place-give-up'));
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ on: false }));
    expect((await screen.findByTestId('experience-note')).textContent).toContain('on its way back');
    cleanup();
    window.history.replaceState(null, '', '/');
    until = '2020-01-01T00:00:00.000Z';
    const late = await openAt('/world/explore', () => paid(until));
    await openCard();
    fireEvent.click(await screen.findByTestId('time-exs_1'));
    fireEvent.click(await screen.findByTestId('place-give-up'));
    expect(await screen.findByTestId('late-move')).toBeTruthy();
    expect(late).toHaveLength(0);
    fireEvent.click(screen.getByTestId('late-yes'));
    await waitFor(() => expect(late.at(-1)?.body).toEqual({ on: false, noMoney: true }));
  });

  it('the host sees who booked, opens the room and cancels a time only after a clear question', async () => {
    const calls = await openAt('/world/explore', () => cook({ youHost: true, sessions: [time('exs_1', 2, { guests: [{ userId: 'usr_k', username: 'kofi.boateng', displayName: 'Kofi Boateng', country: 'GH' }] }), time('exs_3', 4, { guests: [], canOpen: true })] }));
    await openCard();
    expect((await screen.findByTestId('time-exs_1')).textContent).toContain('1 booked');
    expect(screen.getByTestId('time-open-exs_3')).toBeTruthy();
    expect(screen.queryByTestId('experience-report')).toBeNull();
    fireEvent.click(screen.getByTestId('time-exs_1'));
    expect((await screen.findByTestId('guest-usr_k')).textContent).toContain('Kofi Boateng');
    fireEvent.click(screen.getByTestId('hosted-cancel'));
    await screen.findByTestId('cancel-yes');
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByTestId('cancel-yes'));
    await waitFor(() => expect(calls.at(-1)?.path).toBe('/v1/explore/sessions/exs_1/cancel'));
  });

  it('offering one: the form sends an exact moment, and a problem shows at its field', async () => {
    let refuse = true;
    const calls = await openAt('/world/explore/details', () => cook({ youHost: true }), (c) => (c.method === 'POST' && refuse ? [422, { code: 'invalid', message: 'You are already hosting at that time.', field: 'startsAt' }] : null));
    fireEvent.change(await screen.findByTestId('offer-title'), { target: { value: 'Jollof from my kitchen' } });
    fireEvent.click(screen.getByTestId('offer-kind-menu'));
    fireEvent.click(await screen.findByTestId('offer-kind-cook-along'));
    await tomorrow('when-day');
    fireEvent.click(screen.getByTestId('when-time-menu'));
    fireEvent.click(screen.getByTestId('when-time-h-19'));
    fireEvent.click(await screen.findByTestId('when-time-19:00'));
    fireEvent.click(screen.getByTestId('offer-save'));
    await waitFor(() => expect(screen.getByTestId('when-note').textContent).toBe('You are already hosting at that time.'));
    const sent = calls[0]!.body as { startsAt: string; groupSize: number; priceCents: null; audience: string };
    expect(new Date(sent.startsAt).getHours()).toBe(19);
    expect(sent).toMatchObject({ groupSize: 6, priceCents: null, audience: 'keep-ups' });
    refuse = false;
    fireEvent.click(screen.getByTestId('offer-save'));
    expect(await screen.findByTestId('experience-title')).toBeTruthy();
    // Many steps in one test: a busy machine needs more than the usual 5 seconds.
  });
});
