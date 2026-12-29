/** A poll, question or countdown in an ad, and a creator's video as an ad (registers/ads.v1.json extra, creators). */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetVisit, type AdView } from '../src/ads';
import { countdownWords } from '../src/components/AdExtra';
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

function begin(path: string, answers: Record<string, unknown>) {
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
const CARD = { id: 'cmp_1', orgId: 'org_1', brand: 'Adom Foods', logo: null, title: 'Jollof at home', line: 'Cook our mix…', lang: 'en', category: 'food', post: { kind: 'glints', count: 2, days: 14 }, changes: 1, countries: ['GH'], languages: ['en'], payCents: 12000, youGetCents: 10440, applyBy: '2027-01-09', place: null };
const WORDS = 'My grandmother’s pot and your mix, one minute at lunch.';
const place = (role: 'brand' | 'creator', state: string, more: object = {}) => ({
  id: 'cpl_1', campaign: { ...CARD, brief: 'Cook our mix.', open: true, placesLeft: role === 'brand' ? 2 : null }, role, person: { userId: 'usr_2', username: 'ama', displayName: 'Ama', country: 'GH' }, words: WORDS, samples: [], state, dueAt: null, late: false, changesLeft: 1, mayPost: false, answerBy: null, videos: [], step: null, money: null, reviewUntil: null, orderId: null, number: null,
  ...(role === 'brand' ? { costCents: 12960, feeCents: 960 } : { youGetCents: 10440 }), maySelfStop: false, closedToWords: false, notes: [], ...more,
});

const type = (id: string, value: string) => {
  const el = screen.getByTestId(id);
  fireEvent.change(['INPUT', 'TEXTAREA'].includes(el.tagName) ? el : el.querySelector('input, textarea')!, { target: { value } });
};
const pick = (id: string, name: RegExp) => {
  if (screen.queryByTestId(`${id}-menu`)) fireEvent.click(screen.getByTestId(`${id}-menu`));
  fireEvent.click([...screen.getByTestId(id).querySelectorAll('[role="radio"]')].find((e) => name.test(e.getAttribute('aria-label') ?? e.textContent ?? ''))!);
};
const POLL = { kind: 'poll', question: 'Which first?', options: ['Dye', 'Weave'] };

describe('making a poll, a question or a countdown', () => {
  it('shows only the boxes of what is chosen, and always one empty answer until there are four', async () => {
    const s = start();
    await open(s);
    await more('extra');
    expect(screen.queryByTestId('ad-extra-question')).toBeNull();
    pick('ad-extra-kind', /^Poll/);
    type('ad-extra-question', 'Which first?');
    expect(screen.queryByTestId('ad-extra-answer-2')).toBeNull();
    type('ad-extra-answer-1', 'Weave');
    type('ad-extra-answer-0', 'Dye');
    expect(screen.getByTestId('ad-extra-answer-2')).toBeTruthy();
    await saved(s, { extra: POLL });
  });
  it('a countdown to an event follows the event; an end needs a day', async () => {
    const s = start();
    s.set({ thing: { kind: 'event', id: 'yev_1', title: 'Drum night', live: true } });
    await open(s);
    await more('extra');
    pick('ad-extra-kind', /^Countdown/);
    expect(screen.getByTestId('ad-extra-follows')).toBeTruthy();
    pick('ad-extra-label', /^Ends/);
    expect(screen.queryByTestId('ad-extra-follows')).toBeNull();
    expect(screen.getByTestId('ad-extra-day-menu')).toBeTruthy();
    pick('ad-extra-label', /^Starts/);
    await saved(s, { extra: { kind: 'countdown', label: 'starts', day: null } });
  });
  it('says whole days, today, and nothing once it is over', () => {
    const w = words('en');
    const x = (day: string) => countdownWords(w, { label: 'ends', day }, '2026-12-29');
    expect([x('2027-01-01'), x('2026-12-30'), x('2026-12-29'), x('2026-12-28')]).toEqual(['Ends in 3 days', 'Ends in 1 day', 'Ends today', null]);
  });
});

describe('answering in an ad', () => {
  it('one tap, once, with thanks and never a number', async () => {
    const { asked } = begin('/world/events', { ...EVENTS, 'POST /v1/ads/one': { ad: { ...BASE, format: 'photo', button: 'learnMore', extra: { ...POLL, done: false } } }, 'POST /v1/ads/shows/ash_1/answer': {} });
    fireEvent.click(await screen.findByTestId('ad-answer-1'));
    expect(await screen.findByTestId('ad-answered')).toBeTruthy();
    expect(screen.queryByTestId('ad-answer-0')).toBeNull();
    expect(screen.getByTestId('ad-extra').textContent).not.toMatch(/\d|%/);
    await waitFor(() => expect(asked.filter((a) => a.path.endsWith('/answer')).map((a) => a.body)).toEqual([{ answer: 1 }]));
    // An answer isn't a tap on the ad.
    expect(asked.some((a) => a.body.did === 'tap')).toBe(false);
  });
  it('an answer that didn’t arrive can be given again', async () => {
    begin('/world/events', { ...EVENTS, 'POST /v1/ads/one': { ad: { ...BASE, format: 'photo', extra: { kind: 'question', question: 'Tried adire?', done: false } } } });
    expect((await screen.findByTestId('ad-answer-2')).textContent).toContain('Not sure');
    fireEvent.click(screen.getByTestId('ad-answer-0'));
    expect(await screen.findByTestId('ad-answer-problem')).toBeTruthy();
    expect(screen.getByTestId('ad-answer-0')).toBeTruthy();
  });
  it('a creator’s video says who paid and whose it is, and is asked for again each time', async () => {
    const v = { id: 'vid_1', seconds: 18, aspect: 1.778, copies: { main: { bytes: 1, height: 720 }, small: null } };
    begin('/world/events', { ...EVENTS, 'POST /v1/ads/one': { ad: { ...BASE, format: 'video', button: 'shopNow', video: v, creator: 'ama', paidLabel: 'Okafor Textiles' } } });
    const said = (await screen.findByTestId('ad-creator')).textContent!;
    expect(said).toMatch(/Paid partnership with .*Okafor Textiles/);
    expect(said).toMatch(/Video by .*@ama/);
  });
});

it('every full-screen ad with a video says whose it is and who paid', () => {
  const glint = readFileSync('src/components/AdGlint.tsx', 'utf8');
  const kinds = readFileSync('src/components/AdKinds.tsx', 'utf8');
  for (const [src, from] of [[glint, 'function Words('], [kinds, 'function YarnAdStage('], [kinds, 'function InstreamAdStage(']] as const) expect(src.slice(src.indexOf(from)).split('\n}\n')[0]).toContain('<AdCreator');
});

describe('a creator’s yes', () => {
  const v = { id: 'vid_1', title: 'Lunch', format: 'glints', seconds: 40, up: true, status: 'posted', visibility: 'everyone', aspect: 0.56, mayAd: true };
  const MINE = { id: 'cpl_1', campaignId: 'cmp_1', title: 'Jollof', brand: 'Adom Foods', state: 'posted', step: 'delivered', post: { kind: 'glints', count: 1 }, dueAt: null, late: false, youGetCents: 10440, isNew: false, at: '2026-12-23T10:00:00.000Z' };
  const page = (ad: object | null, after: object) => begin('/profile/campaigns', { 'GET /v1/campaigns': { items: [], more: false, brand: false }, 'GET /v1/campaigns/mine': { items: [MINE] }, 'GET /v1/campaigns/places/cpl_1': { place: place('creator', 'posted', { videos: [{ ...v, ...(ad ? { ad } : {}) }] }) },
    'POST /v1/campaigns/places/cpl_1/videos/vid_1/ad-answer': { place: place('creator', 'posted', { videos: [{ ...v, ad: after }] }) }, 'POST /v1/campaigns/places/cpl_1/videos/vid_1/ad-stop': { place: place('creator', 'posted', { videos: [{ ...v, ad: after }] }) } });
  const openPlace = async () => {
    fireEvent.click(await screen.findByTestId('campaign-tab-making'));
    fireEvent.click(await screen.findByTestId('deliver-cpl_1'));
    await screen.findByTestId('place-videos');
  };
  it('is given in the sheet, with the day asked for', async () => {
    const { asked } = page({ state: 'asked', until: '2027-03-31' }, { state: 'yes', until: '2027-03-31' });
    await openPlace();
    fireEvent.click(await screen.findByTestId('lend-answer-vid_1'));
    fireEvent.click(await screen.findByTestId('lend-yes'));
    expect(await screen.findByTestId('lend-stop-vid_1')).toBeTruthy();
    expect(asked.find((a) => a.path.endsWith('/ad-answer'))!.body).toEqual({ yes: true, until: '2027-03-31' });
  });
  it('is taken back with one tap; a creator isn’t offered to ask', async () => {
    const { asked } = page({ state: 'yes', until: '2027-03-31' }, { state: 'ended', until: '2027-03-31' });
    await openPlace();
    fireEvent.click(await screen.findByTestId('lend-stop-vid_1'));
    await waitFor(() => expect(asked.some((a) => a.path.endsWith('/ad-stop'))).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('lend-vid_1')).toBeNull());
  });
});
