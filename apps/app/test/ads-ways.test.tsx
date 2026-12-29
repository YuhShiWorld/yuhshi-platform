/** YuhAds like Facebook's (owner, 2026-12-25): campaigns, every new kind of ad in its place, the form, and Ads and you. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';
import { resetVisit } from '../src/ads';
import { formatsAt, paysFor } from '@yuhshi/registers/ads';

afterEach(() => {
  cleanup();
  resetVisit();
});

function start(path: string, answers: Record<string, unknown>) {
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
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  return { asked };
}
const EVENTS = { 'GET /v1/events': { events: [{ id: 'yev_1', title: 'Drum night', about: null, topic: 'music', place: null, language: 'en', startsAt: '2026-12-27T18:00:00.000Z', minutes: 60, audience: 'public', spaceId: null, host: null, youAreHost: false, going: false, live: false, ended: false }] } };
const BASE = { show: 'ash_1', id: 'adv_1', by: 'Okafor Textiles', lang: 'en', headline: 'Learn adire with us', words: 'Three online workshops.', thing: { kind: 'link', id: null }, host: 'okafor.example', why: { country: true, language: false, topic: null, search: false } };
const CARDS = [1, 2, 3].map((n) => ({ id: `acd_${n}`, headline: `Workshop ${n}`, thing: { kind: 'link', id: null }, host: 'okafor.example', picture: null }));

describe('the new kinds of ad', () => {
  it('fit the places the register gives them, and pay by results their goal allows', () => {
    expect(formatsAt('events')).toEqual(expect.arrayContaining(['photo', 'carousel', 'lead', 'message']));
    expect(paysFor('lead', 'leads')[0]).toBe('leads');
    expect(paysFor('message', 'engagement')).toContain('messages');
  });
  it('draws a carousel with every card, each opening what it says', async () => {
    start('/world/events', { ...EVENTS, 'POST /v1/ads/one': { ad: { ...BASE, format: 'carousel', cards: CARDS } } });
    expect(await screen.findByTestId('ad-carousel')).toBeTruthy();
    for (const n of [0, 1, 2]) expect(screen.getByTestId(`ad-card-${n}`).getAttribute('aria-label')).toContain(`Card ${n + 1} of 3`);
  });
  it('sends a form only with what the person can see, after Send, and only once', async () => {
    const { asked } = start('/world/events', { ...EVENTS, 'POST /v1/ads/one': { ad: { ...BASE, format: 'lead', button: 'signUp', thing: { kind: 'form', id: null }, form: { fields: ['name', 'email'], questions: [{ id: 'q1', q: 'Which workshop first?' }], privacy: 'https://okafor.example/privacy', sent: false } } }, 'POST /v1/ads/shows/ash_1/lead': {} });
    fireEvent.click(await screen.findByTestId('ad-button'));
    expect(await screen.findByTestId('ad-lead-sheet')).toBeTruthy();
    fireEvent.change(screen.getByTestId('ad-lead-name').querySelector('input') ?? screen.getByTestId('ad-lead-name'), { target: { value: 'Ama Mensah' } });
    fireEvent.change(screen.getByTestId('ad-lead-email').querySelector('input') ?? screen.getByTestId('ad-lead-email'), { target: { value: 'ama@example.com' } });
    fireEvent.change(screen.getByTestId('ad-lead-q1').querySelector('input') ?? screen.getByTestId('ad-lead-q1'), { target: { value: 'Indigo' } });
    expect(asked.some((a) => a.path.endsWith('/lead'))).toBe(false);
    fireEvent.click(screen.getByTestId('ad-lead-send'));
    expect(await screen.findByTestId('ad-lead-sent')).toBeTruthy();
    const sent = asked.filter((a) => a.path === '/v1/ads/shows/ash_1/lead');
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0]!.body)).toContain('Ama Mensah');
  });
  it('lets a conversation ad be written to, with no separate Ask button', async () => {
    start('/world/events', { ...EVENTS, 'POST /v1/ads/one': { ad: { ...BASE, format: 'message', button: 'sendMessage', thing: { kind: 'talk', id: null } } } });
    expect(await screen.findByTestId('ad-events')).toBeTruthy();
    expect(screen.queryByTestId('ad-ask')).toBeNull();
    fireEvent.click(screen.getByTestId('ad-button'));
    expect(await screen.findByTestId('ad-ask-words')).toBeTruthy();
  });
});

describe('campaigns', () => {
  const VIEW = { id: 'adv_1', orgId: 'org_1', name: 'Workshops', format: 'carousel', thing: null, link: null, headline: '', words: '', lang: 'en', subject: null, searchWords: [], countries: [], languages: [], topics: [], payBy: 'clicks', bidCents: 40, dailyCents: 1000, startsOn: '2026-12-26', endsOn: null, state: 'draft', paused: false, checks: [], reason: null, note: null, mine: true, picture: null, pictureRefused: false, missing: [], video: null, tag: null, reward: '', results: { done: 0, views: 0, clicks: 0, reached: null, spentCents: 0, todayCents: 0 }, campaign: { id: 'acm_1', name: 'January', goal: 'leads', dailyCents: 2000 }, setId: 'ads_1', cards: [] };
  const CAMPAIGN = { id: 'acm_1', name: 'January', goal: 'leads', dailyCents: 2000, paused: false, sets: [{ id: 'ads_1', name: 'January' }] };
  const HOME = { orgId: 'org_1', name: 'Okafor Textiles', totals: { spentCents: 0, reached: null, clicks: 0, costPerResultCents: null }, money: { leftCents: 0, backCents: 0 }, leastDaily: 500, test: true, ads: [VIEW], campaigns: [CAMPAIGN] };
  const ORGS = { 'GET /v1/orgs': { orgs: [{ id: 'org_1', name: 'Okafor Textiles', role: 'owner', asked: false, owner: { userId: 'usr_1' } }] } };
  it('groups ads under their campaign with its goal and shared budget', async () => {
    start('/profile/business/ads', { ...ORGS, 'GET /v1/ads': HOME });
    const c = await screen.findByTestId('ads-campaign-acm_1');
    expect(c.textContent).toContain('January');
    expect(c.textContent).toContain('Forms');
    expect(screen.getByTestId('ad-row-adv_1')).toBeTruthy();
  });
  it('makes a campaign with its goal, then a new ad goes into its ad set', async () => {
    const { asked } = start('/profile/business/ads', { ...ORGS, 'GET /v1/ads': HOME, 'POST /v1/ads/campaigns': { id: 'acm_2', set: 'ads_2' }, 'GET /v1/ads/things': { things: [] }, 'POST /v1/ads': { ad: VIEW } });
    fireEvent.click(await screen.findByTestId('ads-new-campaign'));
    fireEvent.click(await screen.findByTestId('ads-campaign-goal-menu'));
    fireEvent.click(await screen.findByTestId('ads-campaign-goal-leads'));
    fireEvent.click(screen.getByTestId('ads-campaign-save'));
    await waitFor(() => expect(asked.find((a) => a.path === '/v1/ads/campaigns')?.body).toMatchObject({ org: 'org_1', goal: 'leads' }));
    expect(await screen.findByTestId('ad-place-menu')).toBeTruthy();
    expect(screen.queryByTestId('ad-goal-menu')).toBeNull();
    fireEvent.click(screen.getByTestId('ad-next'));
    // The menu stays A to Z; the goal's first kind is chosen and its kinds say so.
    fireEvent.click(await screen.findByTestId('ad-format-menu'));
    expect((await screen.findByTestId('ad-format-lead')).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('ad-format-lead').getAttribute('aria-label')).toContain('Made for your goal');
    fireEvent.click(screen.getByTestId('ad-next'));
    await waitFor(() => expect(asked.find((a) => a.path === '/v1/ads' && a.method === 'POST')?.body).toMatchObject({ set: 'ads_2', format: 'lead' }));
  });
});

describe('Ads and you', () => {
  it('shows saved ads, forms sent with Delete, and conversations, and nothing about the person', async () => {
    const { asked } = start('/profile/ads', {
      'GET /v1/me/saved-ads': { ads: [{ ...BASE, format: 'photo', button: 'learnMore' }] },
      'GET /v1/me/ad-forms': { forms: [{ id: 'ald_1', by: 'Okafor Textiles', headline: 'Learn adire with us', at: '2026-12-23T10:00:00.000Z', answers: [{ field: 'name', question: null, answer: 'Ama Mensah' }] }] },
      'GET /v1/me/ad-talks': { talks: [] },
      'DELETE /v1/me/ad-forms/ald_1': {},
    });
    expect(await screen.findByTestId('ads-mine-tabs')).toBeTruthy();
    expect(await screen.findByTestId('ad-saved')).toBeTruthy();
    fireEvent.click(screen.getByTestId('ads-mine-tabs-forms'));
    expect((await screen.findByTestId('ads-form-ald_1')).textContent).toContain('Ama Mensah');
    fireEvent.click(screen.getByTestId('ads-form-delete-ald_1'));
    await waitFor(() => expect(asked.some((a) => a.path === '/v1/me/ad-forms/ald_1' && a.method === 'DELETE')).toBe(true));
  });
});

describe('who sees it', () => {
  it('opens Who sees it for a kind of ad that shows in many places, with each place\'s YuhTopics in words', async () => {
    const api = fakeApi(); api.signedIn = true; api.ageChecked = true;
    const VIEW = { id: 'adv_1', orgId: 'org_1', name: 'W', format: 'carousel', thing: null, link: null, headline: '', words: '', lang: 'en', subject: 'clothes', searchWords: [], countries: ['GH'], languages: ['en'], topics: [], payBy: 'clicks', bidCents: 40, dailyCents: 1000, startsOn: '2026-12-26', endsOn: null, state: 'draft', paused: false, checks: [], reason: null, note: null, mine: true, picture: null, pictureRefused: false, missing: [], video: null, tag: null, reward: '', results: { done: 0, views: 0, clicks: 0, reached: null, spentCents: 0, todayCents: 0 }, campaign: { id: 'acm_1', name: 'J', goal: 'leads', dailyCents: 2000 }, setId: 'ads_1', places: ['home', 'events', 'kin'], days: [1,2,3,4,5], hours: [18, 24], cap: 2, avoid: ['news'], button: 'signUp', fields: [], questions: [], privacyUrl: null, cards: [], shapes: {}, test: null };
    const ans: Record<string, unknown> = { 'GET /v1/orgs': { orgs: [{ id: 'org_1', name: 'O', role: 'owner', asked: false, owner: { userId: 'u' } }] }, 'GET /v1/ads': { orgId: 'org_1', name: 'O', totals: { spentCents: 0, reached: null, clicks: 0, costPerResultCents: null }, money: { leftCents: 0, backCents: 0 }, leastDaily: 500, test: true, ads: [VIEW], campaigns: [] }, 'GET /v1/ads/adv_1': { ad: VIEW }, 'GET /v1/ads/adv_1/estimate': { table: { ready: true, places: { home: { all: 48000 } } }, most: 2500, payBy: 'clicks' }, 'GET /v1/ads/things': { things: [] } };
    const real = api.handle.bind(api);
    api.handle = async (input, init) => { const u = new URL(input, 'https://api.test'); const hit = ans[`${init?.method ?? 'GET'} ${u.pathname}`]; return hit ? new Response(JSON.stringify({ ok: true, ...(hit as object) }), { status: 200, headers: { 'content-type': 'application/json' } }) : real(input, init); };
    render(<App platform={fakeDevice(api, { path: '/profile/business/ads', prefs: { yuh_lang: 'en' } })} />);
    fireEvent.click(await screen.findByTestId('ad-row-adv_1'));
    await screen.findByTestId('ad-more-options-menu');
    fireEvent.click(screen.getByTestId('ad-step-audience'));
    expect(await screen.findByTestId('ad-where-when')).toBeTruthy();
    expect(document.querySelector('[data-testid^="ad-topics"]')).toBeTruthy();
  });
});
