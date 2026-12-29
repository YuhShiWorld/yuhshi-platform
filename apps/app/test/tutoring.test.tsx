/** Tutoring in the app: a free time is chosen and booked, a paid one goes to the checkout, and a tutor says when they are free. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { words, type WordKey } from '@yuhshi/i18n';
import { SHOP_SECTIONS } from '@yuhshi/registers/shops';
import { App } from '../src/App';
import '../src/lanes/m5';
import { byDay, openTutor, openTutorLesson } from '../src/tutoring';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const typeIn = (el: HTMLElement, value: string) => fireEvent.change(el.matches('input, textarea') ? el : el.querySelector('input, textarea')!, { target: { value } });
const ZURI = { userId: 'usr_z', username: 'zuri.k', displayName: 'Zuri Kamau', country: 'KE' };
const T1 = '2027-01-06T11:00:00.000Z';
const OFFER = { id: 'tut_1', title: 'Everyday Swahili', about: '', subject: 'languages', level: 'beginner', teaches: 'sw', speaks: ['en'], minutes: 60, priceCents: 1500, firstFree: true, freeNow: true, audience: 'public', tutor: ZURI, yours: false, closed: false, next: T1 };
const LESSON = { id: 'tls_1', offerId: 'tut_1', title: 'Everyday Swahili', minutes: 60, startsAt: T1, youTeach: false, with: ZURI, wish: '', after: null, live: false, canOpen: false, happened: false, ended: false, cancelled: null, changeable: true, paid: true, orderId: 'ord_1', backUntil: '2020-01-01T00:00:00.000Z' };
function start(path: string, answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ key: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(input, 'https://api.test').pathname}`;
    asked.push({ key, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    if (key in answers) return new Response(JSON.stringify({ ok: true, ...(answers[key] as object) }), { status: 200, headers: { 'content-type': 'application/json' } });
    return real(input, init);
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'GH' } })} />);
  return { asked };
}
const nowhere = { open: () => {} } as never;

describe('tutoring', () => {
  it('takes a free time with what someone wants to learn', async () => {
    openTutor(nowhere, 'tut_1');
    const { asked } = start('/home/lessons/tutoring/tutor', { 'GET /v1/tutoring/offers/tut_1': { offer: OFFER, times: [T1], paused: false, lessons: [] }, 'POST /v1/tutoring/offers/tut_1/lessons': { lesson: { ...LESSON, paid: false } }, 'GET /v1/tutoring/lessons/tls_1': { lesson: { ...LESSON, paid: false } } });
    expect((await screen.findByTestId('tutor-cost')).textContent).toContain('first lesson with this tutor is free');
    fireEvent.click(screen.getByTestId('tutor-take'));
    expect(await screen.findByTestId('tutor-take-needs')).toBeTruthy();
    fireEvent.click(screen.getByTestId('tutor-time-menu'));
    // Its hour has one free time, so the hour is enough.
    fireEvent.click(await screen.findByTestId(`tutor-time-h-${String(new Date(T1).getHours()).padStart(2, '0')}`));
    typeIn(screen.getByTestId('tutor-wish'), 'Greetings');
    fireEvent.click(screen.getByTestId('tutor-take'));
    await waitFor(() => expect(asked.find((a) => a.key === 'POST /v1/tutoring/offers/tut_1/lessons')?.body).toEqual({ startsAt: T1, wish: 'Greetings' }));
    expect(await screen.findByTestId('lesson-opens')).toBeTruthy();
  });
  it('says before cancelling that the money no longer comes back, and offers another time first', async () => {
    openTutorLesson(nowhere, 'tls_1');
    const { asked } = start('/home/lessons/tutoring/lesson', { 'GET /v1/tutoring/lessons/tls_1': { lesson: LESSON }, 'POST /v1/tutoring/lessons/tls_1/cancel': { lesson: { ...LESSON, cancelled: 'learner', changeable: false } } });
    fireEvent.click(await screen.findByTestId('lesson-cancel'));
    const sheet = await screen.findByTestId('lesson-cancel-sheet');
    expect(within(sheet).getByTestId('lesson-cancel-move')).toBeTruthy();
    fireEvent.click(within(sheet).getByTestId('lesson-cancel-yes'));
    await waitFor(() => expect(asked.find((a) => a.key.endsWith('/cancel'))?.body).toEqual({ noMoney: true }));
  });
  it('keeps a tutor’s week in their own time zone, the same hours for every weekday in one tap', async () => {
    const { asked } = start('/home/lessons/tutoring/week', { 'GET /v1/tutoring/week': { week: { zone: 'Africa/Nairobi', week: [], paused: false } }, 'PUT /v1/tutoring/week': { week: null } });
    expect((await screen.findByTestId('week-zone')).textContent).toContain('Africa/Nairobi');
    fireEvent.click(screen.getByTestId('week-day-1'));
    fireEvent.click(await screen.findByTestId('week-add'));
    fireEvent.click(screen.getByTestId('week-weekdays'));
    fireEvent.click(await screen.findByTestId('week-save'));
    await waitFor(() => expect(asked.find((a) => a.key === 'PUT /v1/tutoring/week')?.body).toEqual({ zone: 'Africa/Nairobi', paused: false, week: [1, 2, 3, 4, 5].map((day) => ({ day, from: '09:00', to: '12:00' })) }));
  });
  it('has words for every part of a shop, lessons among them', () => {
    for (const lang of ['en', 'ar']) for (const k of SHOP_SECTIONS) expect(words(lang).t(`shop.in.${k}` as WordKey)).toBeTruthy();
  });
  it('puts times under the day they are on here', () => {
    expect([...byDay([T1, '2027-01-06T12:00:00.000Z', '2027-01-08T12:00:00.000Z']).values()].map((x) => x.length)).toEqual([2, 1]);
  });
});
