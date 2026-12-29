import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetVisit, type AdView } from '../src/ads';
import { saySentence } from '../src/components/AdMore';
import { words } from '@yuhshi/i18n';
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
async function open(s: ReturnType<typeof start>, step = 'content') {
  render(<App platform={fakeDevice(s.api, { path: '/profile/business/ads', prefs: { yuh_lang: 'en', yuh_country: 'CM' } })} />);
  fireEvent.click(await screen.findByTestId('ad-row-adv_1'));
  await screen.findByTestId(s.ad().state === 'draft' ? 'ad-more-options-menu' : 'ad-state');
  fireEvent.click(screen.getByTestId(`ad-step-${step}`));
  if (step === 'budget') fireEvent.click(await screen.findByTestId('ad-how-menu'));
}
const more = async (id: string) => {
  fireEvent.click(await screen.findByTestId('ad-more-options-menu'));
  fireEvent.click(await screen.findByTestId(`ad-more-${id}`));
  await screen.findByTestId('ad-more-sheet');
};
const saved = async (s: ReturnType<typeof start>, body: object) => {
  fireEvent.click(screen.getByTestId('ad-more-save'));
  await waitFor(() => expect(s.puts.at(-1)).toMatchObject(body));
  await waitFor(() => expect(screen.queryByTestId('ad-more-sheet')).toBeNull());
};

describe('making an ad', () => {
  it('shows only what an ad needs; the rest is behind one line', async () => {
    const s = start();
    await open(s);
    expect(screen.queryByTestId('ad-name')).toBeNull();
    expect(screen.queryByTestId('ad-more-langs')).toBeNull();
    await more('name');
    fireEvent.change(screen.getByTestId('ad-name'), { target: { value: 'January shoes' } });
    await saved(s, { name: 'January shoes' });
  });
  it('suggested words only fill the boxes, another each time, and nothing is sent', async () => {
    const s = start();
    await open(s);
    fireEvent.click(screen.getByTestId('ad-draft'));
    const first = (screen.getByTestId('ad-words') as HTMLTextAreaElement).value;
    expect(first).toContain('Shoes and co');
    expect(first).not.toMatch(/[\u2066-\u2069]/);
    fireEvent.click(screen.getByTestId('ad-draft'));
    expect((screen.getByTestId('ad-words') as HTMLTextAreaElement).value).not.toBe(first);
    expect(s.puts).toEqual([]);
  });
  it('more headlines and texts: an empty box always follows, empty ones are left out', async () => {
    const s = start();
    await open(s);
    await more('words');
    fireEvent.change(screen.getByTestId('ad-more-headline-0'), { target: { value: 'Second' } });
    expect(screen.getByTestId('ad-more-headline-1')).toBeTruthy();
    fireEvent.change(screen.getByTestId('ad-more-text-0'), { target: { value: 'Other words' } });
    await saved(s, { headlines: ['Second'], texts: ['Other words'] });
  });
  it('another language: its own headline and text, never the first one twice', async () => {
    const s = start();
    await open(s);
    await more('langs');
    fireEvent.click(screen.getByTestId('ad-lang-add-menu'));
    expect(screen.queryByTestId('ad-lang-add-en')).toBeNull();
    fireEvent.click(await screen.findByTestId('ad-lang-add-fr'));
    fireEvent.change(await screen.findByTestId('ad-version-headline-0'), { target: { value: 'Chaussures' } });
    fireEvent.change(screen.getByTestId('ad-version-words-0'), { target: { value: 'Faites à Douala' } });
    await saved(s, { lang: 'en', versions: [{ lang: 'fr', headline: 'Chaussures', words: 'Faites à Douala' }] });
  });
  it('rights: who made it and a last day from the calendar, and the AI mark', async () => {
    const s = start();
    await open(s);
    await more('rights');
    fireEvent.click(screen.getByTestId('ad-ai'));
    fireEvent.click(screen.getByTestId('ad-right-add'));
    fireEvent.change(await screen.findByTestId('ad-right-who-0'), { target: { value: 'Ama Mensah' } });
    fireEvent.click(screen.getByTestId('ad-right-until-0-menu'));
    fireEvent.click(screen.getByTestId('ad-right-until-0-next'));
    const day = [...document.querySelectorAll('[data-testid^="ad-right-until-0-2"]')].find((x) => x.getAttribute('data-testid')!.endsWith('-15'))!;
    fireEvent.click(day);
    await saved(s, { aiPicture: true, rights: [{ what: 'photo', who: 'Ama Mensah', until: day.getAttribute('data-testid')!.slice('ad-right-until-0-'.length) }] });
  });
  it('a refused sheet stays open and says why', async () => {
    const s = start();
    const real = s.api.handle;
    s.api.handle = async (input, init) => (init?.method === 'PUT' ? new Response(JSON.stringify({ ok: false, error: 'invalid', message: 'Choose each language once.', field: 'versions' }), { status: 422, headers: { 'content-type': 'application/json' } }) : real(input, init));
    await open(s);
    await more('langs');
    fireEvent.click(screen.getByTestId('ad-more-save'));
    await screen.findByText('Choose each language once.');
    expect(screen.getByTestId('ad-more-sheet')).toBeTruthy();
  });
  it('a longer video is cut in place; the full-screen preview shades what is covered', async () => {
    const s = start();
    s.set({ format: 'glint', video: { id: 'vid_1', title: 'Loom', seconds: 30, whole: 95, live: true }, cut: { from: 0, seconds: 30 } });
    await open(s);
    expect(screen.queryByTestId('ad-cut-long-all')).toBeNull();
    fireEvent.click(await screen.findByTestId('ad-cut-long-15'));
    await waitFor(() => expect(s.puts.at(-1)).toMatchObject({ cut: { from: 0, seconds: 15 } }));
    expect(screen.getByTestId('ad-covered')).toBeTruthy();
    expect(screen.getByTestId('ad-cover-says').textContent).toMatch(/Skip/);
  });
  it('one plain sentence before sending', () => {
    const w = words('en');
    const ad = { ...AD, countries: ['CM', 'GA'], hours: [18, 24], startsOn: '2027-01-01', endsOn: '2027-01-07', dailyCents: 1000 } as unknown as AdView;
    const plain = (x: AdView) => saySentence(w, x, 'Room for at least 25 clicks a day').replace(/[\u2066-\u2069\u202f]/g, (c) => (c === '\u202f' ? ' ' : ''));
    // US$10 a day for 7 days is US$70.
    expect(plain(ad)).toBe('This ad shows in Cameroon, Gabon, from 6:00 PM to 12:00 AM, from Jan 1 to Jan 7. It can use at most $70.00 in all, $10.00 a day. Room for at least 25 clicks a day.');
    expect(plain({ ...ad, countries: [], countriesOut: ['FR'], hours: [], endsOn: null, campaign: { id: 'c', name: 'c', goal: 'sales', dailyCents: 600 } })).toBe('This ad shows in every country except France, at any hour, from Jan 1 until you stop it. It can use at most $6.00 a day. Room for at least 25 clicks a day.');
  });
});
