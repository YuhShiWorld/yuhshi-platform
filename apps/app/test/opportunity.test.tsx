/** YuhOpportunity: every kind on one page with its label, what fits first with the reason, and a no that can be taken back; the choices stay on the device. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { keepMine, readMine } from '../src/opportunities';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const P = { id: 'tpr_1', business: 'Adom Foods', title: 'Labels for six pepper sauces', brief: 'Six labels.', lang: 'en', category: 'design', languages: ['pl'], people: 2, budget: 12000, wantedDays: 14, closesAt: '2027-01-04T10:00:00.000Z' };
const COURSE = { id: 'crs_1', title: 'Bread from six kitchens', about: null, subject: 'cooking', level: 'any', language: 'pl', outcomes: [], audience: 'everyone', priceCents: null, link: '', teacher: { userId: 'usr_9', username: 'lena', displayName: 'Lena', country: 'PL' }, youTeach: false, status: 'open', reason: null, previewId: null, lessonCount: 6, seconds: 3600, still: null, joined: false, finished: false, share: 0, rating: null, learners: null };
function start(answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: string[] = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(input, 'https://api.test').pathname}`;
    asked.push(key + (typeof init?.body === 'string' ? init.body : ''));
    if (key in answers) return new Response(JSON.stringify(answers[key] ? { ok: true, ...(answers[key] as object) } : { ok: false }), { status: answers[key] ? 200 : 503, headers: { 'content-type': 'application/json' } });
    return real(input, init);
  };
  const device = fakeDevice(api, { path: '/profile/opportunities', prefs: { yuh_lang: 'en', yuh_country: 'GH' } });
  render(<App platform={device} />);
  return { asked, device };
}
const LISTS = { 'GET /v1/talent/projects': { items: [P] }, 'GET /v1/campaigns': { items: [] }, 'GET /v1/surveys': { items: [] }, 'GET /v1/learn/courses': { courses: [COURSE, { ...COURSE, id: 'crs_2', title: 'Already mine', joined: true }] }, 'GET /v1/events': { events: [] }, 'GET /v1/work/offers': { services: [{ category: 'design', hasLive: true, paused: false, takenDown: false }, { category: 'voice', hasLive: false, paused: false, takenDown: false }] } };
const cards = () => [...document.querySelectorAll('[data-testid^="opp-see-"]')].map((e) => e.getAttribute('data-testid')!.slice(8));

describe('YuhOpportunity', () => {
  it('says what each one is, why it is there, and leaves out what someone already does', async () => {
    start(LISTS);
    const card = await screen.findByTestId('opp-tpr_1');
    expect(card.textContent).toContain('Paid work');
    expect(card.textContent).toContain('Because you offer Design on YuhWork');
    expect(screen.getByTestId('opp-crs_1').textContent).toContain('Free');
    expect(screen.queryByTestId('opp-crs_2')).toBeNull();
    expect(screen.getByTestId('opp-mission:what-we-eat').textContent).toContain('not paid');
    expect(cards()[0]).toBe('tpr_1');
  });
  it('leaves one out and puts it back, on this device only', async () => {
    const { asked, device } = start(LISTS);
    fireEvent.click(await screen.findByTestId('opp-no-tpr_1'));
    expect(cards()).not.toContain('tpr_1');
    expect(device.prefs.get('yuh_opportunity' as never)).toContain('tpr_1');
    fireEvent.click(screen.getByTestId('opp-undo-tpr_1'));
    await waitFor(() => expect(cards()).toContain('tpr_1'));
    fireEvent.click(screen.getByTestId('opp-kinds-learning'));
    await waitFor(() => expect(cards()).toEqual(['crs_1']));
    expect(asked.some((a) => a.includes('tpr_1'))).toBe(false);
  });
  it('shows the rest when one service can’t be reached, and says so', async () => {
    start({ ...LISTS, 'GET /v1/talent/projects': null });
    expect(await screen.findByTestId('opp-partly')).toBeTruthy();
    expect(screen.getByTestId('opp-crs_1')).toBeTruthy();
  });
  it('keeps the choices for the person they belong to', () => {
    const kept = new Map<string, string>();
    const prefs = { get: (n: string) => kept.get(n) ?? null, set: (n: string, v: string) => void kept.set(n, v), remove: (n: string) => void kept.delete(n) };
    keepMine(prefs as never, 'usr_1', { work: ['voice'] });
    expect(readMine(prefs as never, 'usr_1').work).toEqual(['voice']);
    expect(readMine(prefs as never, 'usr_2')).toEqual({});
  });
});
