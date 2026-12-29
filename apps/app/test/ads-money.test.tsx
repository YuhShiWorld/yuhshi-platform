/** YuhAds, goals and money (registers/ads.v1.json ways, learning, gather, left; owner, 2026-12-26). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetVisit } from '../src/ads';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  resetVisit();
});

const NOTHING = { done: 0, views: 0, clicks: 0, reached: null, spentCents: 0, todayCents: 0 };
const AD = { id: 'adv_1', orgId: 'org_1', name: 'Shoes', format: 'photo', thing: null, link: null, headline: 'Shoes', words: 'Made in Douala', lang: 'en', subject: 'clothes', searchWords: [], countries: [], languages: [], topics: [], payBy: 'views', bidCents: 600, dailyCents: 1000, startsOn: '2026-12-26', endsOn: null, state: 'draft', paused: false, checks: [], reason: null, note: null, mine: true, picture: null, pictureRefused: false, missing: [], video: null, tag: null, reward: '', results: NOTHING, campaign: { id: 'acm_1', name: 'Shoes', goal: 'traffic', dailyCents: null }, setId: 'ads_1', places: [], days: [], hours: [], cap: 3, avoid: [], countriesOut: [], towns: [], devices: [], choice: null };
const TABLE = { ready: true, places: { home: { all: 40_000, country: { CM: 10_000, GA: 4_000 }, device: { phone: 30_000 }, hour: { 18: 20_000 } } } };

function start(o: { table?: object; choices?: object[]; slow?: boolean } = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  let ad: Record<string, unknown> = { ...AD };
  const puts: Array<Record<string, unknown>> = [];
  let flying = 0;
  let most = 0;
  const real = api.handle.bind(api);
  const say = (b: object) => new Response(JSON.stringify({ ok: true, ...b }), { status: 200, headers: { 'content-type': 'application/json' } });
  api.handle = async (input, init) => {
    const { pathname: p } = new URL(input, 'https://api.test');
    const m = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    if (p === '/v1/ads/adv_1/estimate') return say({ table: o.table ?? TABLE, most: 1666, payBy: 'views' });
    if (p === '/v1/ads/choices') return say({ choices: o.choices ?? [] });
    if (p === '/v1/ads/choices/awc_1' && !body.sure) return say({ touches: [{ id: 'adv_2', name: 'Sandals' }, { id: 'adv_3', name: 'Boots' }] });
    if (p === '/v1/ads/choices/awc_1') return say({ ad: (ad = { ...ad, choice: { id: 'awc_1', name: 'Evenings', changed: false } }) });
    if (p === '/v1/ads/adv_1' && m === 'PUT') {
      puts.push(body);
      most = Math.max(most, ++flying);
      // A slow line: the first answers take the longest, so an old one would land last.
      if (o.slow) await new Promise((r) => setTimeout(r, Math.max(5, 60 - puts.length * 10)));
      flying -= 1;
      ad = { ...ad, ...body };
      return say({ ad });
    }
    if (p === '/v1/ads/adv_1') return say({ ad });
    if (p === '/v1/ads') return say({ orgId: 'org_1', name: 'Shoes and co', totals: { spentCents: 0, reached: 0, clicks: 0, costPerResultCents: null }, money: { leftCents: 0, backCents: 0 }, leastDaily: 500, test: true, ads: [ad], campaigns: [] });
    if (p === '/v1/orgs') return say({ orgs: [{ id: 'org_1', name: 'Shoes and co', role: 'owner', asked: false, owner: { userId: 'u' } }] });
    if (p === '/v1/ads/things') return say({ things: [] });
    return real(input, init);
  };
  return { api, puts, set: (x: object) => (ad = { ...ad, ...x }), most: () => most, ad: () => ad };
}
async function open(s: ReturnType<typeof start>, step = 'budget') {
  render(<App platform={fakeDevice(s.api, { path: '/profile/business/ads', prefs: { yuh_lang: 'en', yuh_country: 'CM' } })} />);
  fireEvent.click(await screen.findByTestId('ad-row-adv_1'));
  await screen.findByTestId(s.ad().state === 'draft' ? 'ad-more-options-menu' : 'ad-state');
  fireEvent.click(screen.getByTestId(`ad-step-${step}`));
  if (step === 'budget') fireEvent.click(await screen.findByTestId('ad-how-menu'));
}
const RUN = { state: 'running', payBy: 'clicks', bidCents: 40, bidWay: 'cap', targetCents: null, later: null, learning: null };

describe('three ways to pay', () => {
  it('each asks only for its own amount, in plain words, and sends only that', async () => {
    const s = start();
    s.set({ payBy: 'clicks', bidCents: 40, bidWay: 'cap', campaign: { id: 'c', name: 'c', goal: 'sales', dailyCents: null } });
    await open(s);
    expect(await screen.findByTestId('ad-bid')).toBeTruthy();
    fireEvent.click(screen.getByTestId('ad-way-most'));
    expect((await screen.findByTestId('ad-way-most-says')).textContent).toMatch(/Never more than .*1\.00.*for: a click/);
    expect(screen.queryByTestId('ad-bid')).toBeNull();
    fireEvent.click(screen.getByTestId('ad-way-target'));
    fireEvent.change(await screen.findByTestId('ad-target'), { target: { value: '20' } });
    // A sale isn't what is paid for here, so it is aimed at, and said so.
    expect(document.body.textContent).toMatch(/it isn’t a promise/);
    fireEvent.click(screen.getByTestId('ad-next'));
    await waitFor(() => expect(s.puts.at(-1)).toEqual({ targetCents: 2000, dailyCents: 1000 }));
  });
  it('an amount nobody can read is said at its own box', async () => {
    const s = start();
    s.set({ bidWay: 'target', targetCents: 700 });
    await open(s);
    fireEvent.change(await screen.findByTestId('ad-target'), { target: { value: 'ten' } });
    fireEvent.click(screen.getByTestId('ad-next'));
    await screen.findByText(/Write a price like/);
    expect(s.puts).toEqual([]);
  });
});

describe('a running ad', () => {
  it('warns before a big amount starts the learning again, and not for a small one', async () => {
    const s = start();
    s.set(RUN);
    await open(s);
    fireEvent.change(await screen.findByTestId('ad-daily'), { target: { value: '12' } });
    expect(screen.queryByTestId('ad-learn-again')).toBeNull();
    fireEvent.change(screen.getByTestId('ad-daily'), { target: { value: '12.01' } });
    expect(screen.getByTestId('ad-learn-again').textContent).toMatch(/big change/);
    fireEvent.click(screen.getByTestId('ad-step-content'));
    expect((await screen.findByTestId('ad-learn-again')).textContent).toMatch(/through the checks again/);
  });
  it('shows what waits until tomorrow, applies it now or takes it back', async () => {
    const s = start();
    s.set({ ...RUN, later: { dailyCents: 2500 } });
    await open(s, 'checks');
    expect((await screen.findByTestId('ad-later')).textContent).toMatch(/25\.00/);
    fireEvent.click(screen.getByTestId('ad-later-now'));
    await waitFor(() => expect(s.puts.at(-1)).toEqual({ now: true }));
    fireEvent.click(await screen.findByTestId('ad-later-back'));
    await waitFor(() => expect(s.puts.at(-1)).toEqual({ later: null }));
  });
  it('says still learning, here and in the list, and what is left only when the server gives it', async () => {
    const s = start();
    s.set({ ...RUN, learning: { views: 340, of: 1000 }, left: { costCents: 650, worthCents: null, results: 8, cents: 6680 } });
    await open(s, 'checks');
    expect((await screen.findByTestId('ad-learning')).textContent).toMatch(/340 of 1,000/);
    expect(screen.getByTestId('ad-left-cents').textContent).toMatch(/66\.80/);
    fireEvent.click(screen.getByTestId('ad-left-eye'));
    expect(screen.getByTestId('ad-left-cents').textContent).not.toMatch(/66/);
    fireEvent.click(screen.getByTestId('ad-left-open'));
    fireEvent.change(await screen.findByTestId('ad-left-cost'), { target: { value: '' } });
    fireEvent.change(screen.getByTestId('ad-left-worth'), { target: { value: '9.50' } });
    fireEvent.click(screen.getByTestId('ad-left-save'));
    await waitFor(() => expect(s.puts.at(-1)).toEqual({ costCents: null, worthCents: 950 }));
  });
  it('without it, nothing about what is left', async () => {
    const s = start();
    s.set(RUN);
    await open(s, 'checks');
    expect(screen.queryByTestId('ad-left')).toBeNull();
    expect(screen.queryByTestId('ad-learning')).toBeNull();
  });
});
