/** YuhAds, where and when (registers/ads.v1.json where, chances, choices; owner, 2026-12-26). */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { deviceKind, resetVisit } from '../src/ads';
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
async function open(s: ReturnType<typeof start>) {
  render(<App platform={fakeDevice(s.api, { path: '/profile/business/ads', prefs: { yuh_lang: 'en', yuh_country: 'CM' } })} />);
  fireEvent.click(await screen.findByTestId('ad-row-adv_1'));
  await screen.findByTestId('ad-more-options-menu');
  fireEvent.click(screen.getByTestId('ad-step-audience'));
  await screen.findByTestId('ad-where-when');
}
const estimate = async (words: RegExp) => waitFor(() => expect(screen.getByTestId('ad-estimate').textContent).toMatch(words));

describe('chances to be seen', () => {
  it('move at once with every choice, say too narrow with the fix, and never say people', async () => {
    const s = start();
    s.set({ countries: ['GA'], devices: ['phone'], dailyCents: 5000 });
    await open(s);
    // Gabon 4,000 of 40,000, three quarters of them phones; US$50 at US$6 for 1,000 buys 8,334 views.
    await estimate(/About 3,000 chances a day · Too narrow/);
    await estimate(/Without your choice in “Countries” it is about 30,000 a day/);
    fireEvent.click(screen.getByTestId('ad-estimate-fix'));
    await estimate(/About 30,000 chances a day · Good/);
    await waitFor(() => expect(s.ad().countries).toEqual([]));
    expect(screen.getByTestId('ad-estimate').textContent).not.toMatch(/\d people/);
  });
  it('say No estimate yet while too little is counted, and nothing on the choices', async () => {
    await open(start({ table: { ready: false, places: {} } }));
    expect((await screen.findByTestId('ad-estimate-none')).textContent).toBe('No estimate yet');
    fireEvent.click(screen.getByTestId('ad-hours-menu'));
    await waitFor(() => expect(document.body.textContent).toContain('Evening'));
    expect(document.body.textContent).not.toMatch(/chances a day with this/);
  });
  it('200 quick changes on a slow line: the last choice wins and no old estimate stays (YAD-T8)', async () => {
    const s = start({ slow: true });
    s.set({ devices: ['phone'] });
    await open(s);
    for (let i = 0; i < 200; i++) act(() => void fireEvent.click(screen.getByTestId('ad-device-tablet')));
    // An even number of changes: phones alone, as it began; one more: phones and tablets.
    act(() => void fireEvent.click(screen.getByTestId('ad-device-tablet')));
    expect(screen.getByTestId('ad-device-tablet').getAttribute('aria-checked')).toBe('true');
    await waitFor(() => expect(s.ad().devices).toEqual(['phone', 'tablet']));
    await new Promise((r) => setTimeout(r, 200));
    expect(s.ad().devices).toEqual(['phone', 'tablet']);
    expect(screen.getByTestId('ad-device-tablet').getAttribute('aria-checked')).toBe('true');
    await estimate(/About 30,000 chances a day/);
    // One at a time, and far fewer than 201.
    expect(s.most()).toBe(1);
    expect(s.puts.length).toBeLessThan(20);
  });
});

describe('choosing', () => {
  it('a pasted list shows in or leaves out, and says what it doesn’t know', async () => {
    const s = start();
    await open(s);
    fireEvent.click(screen.getByTestId('ad-paste'));
    fireEvent.change(await screen.findByTestId('ad-paste-text'), { target: { value: 'Cameroon, GA\nAtlantis' } });
    expect(screen.getByTestId('ad-paste-found').textContent).toBe('2 countries found');
    expect(screen.getByTestId('ad-paste-not').textContent).toContain('Atlantis');
    fireEvent.click(screen.getByTestId('ad-paste-out'));
    await waitFor(() => expect(s.ad().countriesOut).toEqual(['CM', 'GA']));
    await estimate(/About 26,000 chances a day/);
    expect(screen.getByTestId('ad-countries-out-CM')).toBeTruthy();
  });
  it('a town is only a subject, and the estimate says it isn’t counted', async () => {
    const s = start();
    await open(s);
    fireEvent.click(screen.getByTestId('ad-more-choices'));
    fireEvent.change(screen.getByTestId('ad-town'), { target: { value: 'Douala' } });
    fireEvent.click(screen.getByTestId('ad-town-add'));
    await waitFor(() => expect(s.ad().towns).toEqual(['Douala']));
    expect((await screen.findByTestId('ad-estimate-towns')).textContent).toBe('Towns aren’t counted, so it will be less.');
  });
  it('saved choices name the running ads a change touches before anything changes', async () => {
    const s = start({ choices: [{ id: 'awc_1', name: 'Evenings', ads: 3 }] });
    s.set({ choice: { id: 'awc_1', name: 'Evenings', changed: true } });
    await open(s);
    fireEvent.click(await screen.findByTestId('ad-choice-update'));
    expect((await screen.findByTestId('ad-choice-touches')).textContent).toContain('This changes 2 running ads');
    expect(document.body.textContent).toContain('Sandals');
    expect((s.ad().choice as { changed: boolean }).changed).toBe(true);
    fireEvent.click(screen.getByTestId('ad-choice-update-yes'));
    await waitFor(() => expect((s.ad().choice as { changed: boolean }).changed).toBe(false));
  });
  it('knows a computer from a phone and nothing more', () => {
    expect(deviceKind()).toBe('computer');
  });
});
