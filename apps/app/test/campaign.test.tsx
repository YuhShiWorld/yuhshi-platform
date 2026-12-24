/** YuhCampaign in the app: the brief's card says what the creator gets, applying opens the shared page, and choosing a creator goes through the one checkout. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const CARD = { id: 'cmp_1', orgId: 'org_1', brand: 'Adom Foods', logo: null, title: 'Jollof at home', line: 'Cook our mix…', lang: 'en', category: 'food', post: { kind: 'glints', count: 2, days: 14 }, changes: 1, countries: ['GH'], languages: ['en'], payCents: 12000, youGetCents: 10440, applyBy: '2027-01-09', place: null };
const WORDS = 'My grandmother’s pot and your mix, one minute at lunch.';
const place = (role: 'brand' | 'creator', state: string, more: object = {}) => ({
  id: 'cpl_1', campaign: { ...CARD, brief: 'Cook our mix.', open: true, placesLeft: role === 'brand' ? 2 : null }, role, person: { userId: 'usr_2', username: 'ama', displayName: 'Ama', country: 'GH' }, words: WORDS, samples: [], state, dueAt: null, late: false, changesLeft: 1, mayPost: false, answerBy: null, videos: [], step: null, money: null, reviewUntil: null, orderId: null, number: null,
  ...(role === 'brand' ? { costCents: 12960, feeCents: 960 } : { youGetCents: 10440 }), maySelfStop: false, closedToWords: false, notes: [], ...more,
});
function start(path: string, answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ key: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(input, 'https://api.test').pathname}`;
    asked.push({ key, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    const hit = answers[key];
    return hit ? new Response(JSON.stringify({ ok: true, ...(hit as object) }), { status: 200, headers: { 'content-type': 'application/json' } }) : real(input, init);
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'GH' } })} />);
  return { asked };
}

describe('a creator', () => {
  it('sees what they get, applies in their own words and lands on the page they share with the business', async () => {
    const { asked } = start('/profile/campaigns', { 'GET /v1/campaigns': { items: [CARD], more: false, brand: false }, 'GET /v1/campaigns/mine': { items: [] }, 'GET /v1/campaigns/cmp_1': { brief: { ...CARD, brief: 'Cook our mix.', cannot: null, own: false } }, 'GET /v1/campaigns/videos': { videos: [] }, 'POST /v1/campaigns/cmp_1/apply': { placeId: 'cpl_1' }, 'GET /v1/campaigns/places/cpl_1': { place: place('creator', 'applied') } });
    expect((await screen.findByTestId('brief-facts')).textContent).toContain('$104.40');
    fireEvent.click(screen.getByTestId('brief-open-cmp_1'));
    const words = await screen.findByTestId('brief-apply-words');
    fireEvent.change(words.tagName === 'TEXTAREA' ? words : words.querySelector('textarea')!, { target: { value: WORDS } });
    fireEvent.click(screen.getByTestId('brief-apply'));
    expect((await screen.findByTestId('place-next-words')).textContent).toContain('Adom Foods');
    expect(asked.find((a) => a.key === 'POST /v1/campaigns/cmp_1/apply')?.body).toEqual({ words: WORDS, samples: [] });
  });
  it('is asked once more before the videos go public, and hears the label they carry', async () => {
    const video = { id: 'vid_1', title: 'Lunch', format: 'glints', seconds: 40, up: false, status: 'posted', visibility: 'only-me', aspect: 0.56 };
    const { asked } = start('/profile/campaigns', { 'GET /v1/campaigns': { items: [], more: false, brand: false }, 'GET /v1/campaigns/mine': { items: [{ id: 'cpl_1', campaignId: 'cmp_1', title: 'Jollof at home', brand: 'Adom Foods', state: 'ok', step: 'in-progress', post: { kind: 'glints', count: 2 }, dueAt: '2027-01-14T10:00:00.000Z', late: false, youGetCents: 10440, isNew: false, at: '2026-12-23T10:00:00.000Z' }] }, 'GET /v1/campaigns/places/cpl_1': { place: place('creator', 'ok', { mayPost: true, videos: [video, { ...video, id: 'vid_2' }] }) }, 'POST /v1/campaigns/places/cpl_1/post': { place: place('creator', 'posting') } });
    fireEvent.click(await screen.findByTestId('deliver-cpl_1'));
    expect((await screen.findAllByTestId('paid-label'))[0]!.textContent).toMatch(/Paid partnership with .*Adom Foods/);
    fireEvent.click(await screen.findByTestId('place-post'));
    const yes = await screen.findByTestId('place-act-yes');
    expect(asked.some((a) => a.key.endsWith('/post'))).toBe(false);
    fireEvent.click(yes);
    await waitFor(() => expect(asked.some((a) => a.key === 'POST /v1/campaigns/places/cpl_1/post')).toBe(true));
  });
});

describe('a business', () => {
  it('chooses a creator only through the one checkout', async () => {
    const brief = { ...CARD, brief: 'Cook our mix.', places: 2, placesLeft: 2, feeCents: 960, costCents: 12960, state: 'open', over: false, reason: null, note: null, missing: [], isNew: true, canChange: false };
    const { asked } = start('/profile/business/briefs', { 'GET /v1/orgs': { orgs: [{ id: 'org_1', name: 'Adom Foods', role: 'owner', asked: false, owner: { userId: 'usr_1' } }] }, 'GET /v1/campaigns/brand': { orgId: 'org_1', name: 'Adom Foods', daySponsorFrom: 500000, test: true, briefs: [brief] }, 'GET /v1/campaigns/cmp_1/creators': { brief, creators: [{ id: 'cpl_1', state: 'applied', person: { userId: 'usr_2', username: 'ama', displayName: 'Ama', country: 'GH' }, line: WORDS, dueAt: null, late: false, isNew: true }] }, 'GET /v1/campaigns/places/cpl_1': { place: place('brand', 'applied') } });
    fireEvent.click(await screen.findByTestId('brand-brief-cmp_1'));
    fireEvent.click(await screen.findByTestId('creator-cpl_1'));
    fireEvent.click(await screen.findByTestId('place-choose'));
    await waitFor(() => expect(asked.some((a) => a.key === 'GET /v1/pay/price')).toBe(true));
  });
});
