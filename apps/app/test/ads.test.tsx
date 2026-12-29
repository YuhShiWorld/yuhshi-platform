/** YuhAds in the app: the one ad slot (its mark, why, hide, never on YuhShi Lite) and the steps of making an ad. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';
import { resetVisit } from '../src/ads';

afterEach(() => {
  cleanup();
  resetVisit();
});

const AD = { show: 'ash_1', id: 'adv_1', format: 'search', by: 'Okafor Textiles', lang: 'en', headline: 'Weave your own scarf', words: 'A two-hour workshop.', thing: { kind: 'link', id: null }, host: 'okafor.example', why: { country: true, language: false, topic: null, search: false } };
const VIEW = { id: 'adv_1', orgId: 'org_1', name: 'Workshop', format: 'window', thing: null, link: null, headline: '', words: '', lang: 'en', subject: null, searchWords: [], countries: [], languages: [], topics: [], payBy: 'views', bidCents: 600, dailyCents: 1000, startsOn: '2026-12-24', endsOn: null, state: 'draft', paused: false, checks: [], reason: null, note: null, mine: true, picture: null, pictureRefused: false, missing: ['thing', 'headline'], results: { views: 0, clicks: 0, reached: null, spentCents: 0, todayCents: 0 } };

function start(path: string, answers: Record<string, unknown>, prefs: Record<string, unknown> = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const url = new URL(input, 'https://api.test');
    const key = `${init?.method ?? 'GET'} ${url.pathname}`;
    asked.push({ path: url.pathname, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    const hit = answers[key];
    if (hit) return new Response(JSON.stringify({ ok: true, ...(hit as object) }), { status: 200, headers: { 'content-type': 'application/json' } });
    return real(input, init);
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG', yuh_prefs: JSON.stringify(prefs) } })} />);
  return { api, asked };
}
const EVENTS = { 'GET /v1/events': { events: [{ id: 'yev_1', title: 'Drum night', about: null, topic: 'music', place: null, language: 'en', startsAt: '2026-12-27T18:00:00.000Z', minutes: 60, audience: 'public', spaceId: null, host: null, youAreHost: false, youAreGoing: false, full: false, live: false, canOpen: false, cancelled: false, ended: false, removed: false, counts: null }] }, 'POST /v1/ads/one': { ad: AD }, 'POST /v1/ads/adv_1/hide': {} };

describe('an ad in its place', () => {
  it('says "Ad", says why, and goes away when hidden', async () => {
    const { asked } = start('/world/events', EVENTS);
    expect((await screen.findByTestId('ad-events')).textContent).toContain('Ad');
    expect(asked.find((a) => a.path === '/v1/ads/one')?.body).toMatchObject({ place: 'events', lang: 'en' });
    fireEvent.click(screen.getByTestId('ad-mark'));
    expect((await screen.findByTestId('ad-why')).textContent).toContain('never tracks you');
    fireEvent.click(screen.getByTestId('ad-hide'));
    await waitFor(() => expect(screen.queryByTestId('ad-events')).toBeNull());
    expect(asked.some((a) => a.path === '/v1/ads/adv_1/hide')).toBe(true);
  });
  it('stays when the list draws itself again, without asking for another one', async () => {
    const { asked } = start('/world/events', EVENTS);
    await screen.findByTestId('ad-events');
    fireEvent.click(screen.getByTestId('events-view-going'));
    await waitFor(() => expect(screen.queryByTestId('ad-events')).toBeNull());
    fireEvent.click(screen.getByTestId('events-view-upcoming'));
    expect(await screen.findByTestId('ad-events')).toBeTruthy();
    expect(asked.filter((a) => a.path === '/v1/ads/one').length).toBe(1);
  });
  it('is never even asked for on YuhShi Lite', async () => {
    const { asked } = start('/world/events', EVENTS, { lite: 'on' });
    await screen.findByTestId('event-yev_1');
    await new Promise((r) => setTimeout(r, 50));
    expect(asked.some((a) => a.path === '/v1/ads/one')).toBe(false);
  });
});

describe('making an ad', () => {
  it('asks where first, then offers only the formats that fit there, and makes the ad once', async () => {
    const home = { orgId: 'org_1', name: 'Okafor Textiles', totals: { spentCents: 0, reached: null, clicks: 0, costPerResultCents: null }, money: { leftCents: 0, backCents: 0 }, leastDaily: 500, test: true, ads: [] };
    const { asked } = start('/profile/business/ads', { 'GET /v1/orgs': { orgs: [{ id: 'org_1', name: 'Okafor Textiles', role: 'owner', asked: false, owner: { userId: 'usr_1' } }] }, 'GET /v1/ads': home, 'GET /v1/ads/things': { things: [] }, 'POST /v1/ads': { ad: VIEW }, 'PUT /v1/ads/adv_1': { ad: { ...VIEW, places: ['country'] } } });
    fireEvent.click(await screen.findByTestId('ads-create'));
    fireEvent.click(await screen.findByTestId('ad-place-menu'));
    fireEvent.click(screen.getByTestId('ad-place-country'));
    fireEvent.click(screen.getByTestId('ad-next'));
    // Automatic places need no choice; one place offers only what fits it.
    expect((await screen.findByTestId('ad-format-menu')).textContent).toBeTruthy();
    fireEvent.click(screen.getByTestId('ad-format-menu'));
    expect(await screen.findByTestId('ad-format-window')).toBeTruthy();
    expect(screen.queryByTestId('ad-format-listing')).toBeNull();
    expect(asked.filter((a) => a.path === '/v1/ads' && a.method === 'POST')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('ad-next'));
    expect(await screen.findByTestId('ad-headline')).toBeTruthy();
    expect(asked.filter((a) => a.path === '/v1/ads' && a.method === 'POST')).toHaveLength(1);
    // One place chosen: the ad shows only there (automatic places is the first choice).
    expect(asked.find((a) => a.path === '/v1/ads/adv_1' && a.method === 'PUT')?.body).toEqual({ places: ['country'] });
  });
});

describe('more places and ways to earn (owner, 2026-12-24)', () => {
  it('shows one ad in any few minutes across places: the next place asks for none', async () => {
    const { asked } = start('/world/events', EVENTS);
    await screen.findByTestId('ad-events');
    cleanup();
    const again = start('/world/events', EVENTS);
    await screen.findByTestId('event-yev_1');
    await new Promise((r) => setTimeout(r, 50));
    expect(asked.filter((a) => a.path === '/v1/ads/one')).toHaveLength(1);
    expect(again.asked.some((a) => a.path === '/v1/ads/one')).toBe(false);
  });
  it('shows YuhShi’s own card where no business paid, saying "From YuhShi", never "Ad"', async () => {
    start('/world/events', { ...EVENTS, 'POST /v1/ads/one': { ad: null, house: 'pass' } });
    const card = await screen.findByTestId('ad-house-events');
    expect(card.textContent).toContain('From YuhShi');
    expect(card.textContent).toContain('YuhPass Plus');
    expect(screen.queryByTestId('ad-mark')).toBeNull();
  });
  it('asks the business a question without who asked, and says the answer comes as a notice', async () => {
    const { asked } = start('/world/events', { ...EVENTS, 'POST /v1/ads/shows/ash_1/ask': { id: 'aak_1' } });
    await screen.findByTestId('ad-events');
    fireEvent.click(screen.getByTestId('ad-ask'));
    fireEvent.change(await screen.findByTestId('ad-ask-words'), { target: { value: 'Do you teach online?' } });
    fireEvent.click(screen.getByTestId('ad-ask-send'));
    expect((await screen.findByTestId('ad-asked')).textContent).toContain('not who you are');
    expect(asked.find((a) => a.path === '/v1/ads/shows/ash_1/ask')?.body).toMatchObject({ words: 'Do you teach online?' });
  });
});
