/** All of a business's ads at once, in the app (registers/ads.v1.json needs, rules, always, together, file, copy, readyAnswers, busy, worth, photos). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetVisit, type AdView } from '../src/ads';
import { fileText } from '../src/components/AdAll';
import { words } from '@yuhshi/i18n';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  resetVisit();
});

const NOTHING = { done: 0, views: 0, clicks: 0, reached: null, spentCents: 0, todayCents: 0 };
const AD = { id: 'adv_1', orgId: 'org_1', name: 'Shoes', format: 'photo', thing: null, link: null, headline: 'Shoes', words: 'Made in Douala', lang: 'en', subject: 'clothes', searchWords: [], countries: [], languages: [], topics: [], payBy: 'views', bidCents: 600, dailyCents: 1000, startsOn: '2026-12-26', endsOn: null, state: 'draft', paused: false, checks: [], reason: null, note: null, mine: true, picture: null, pictureRefused: false, missing: [], video: null, tag: null, reward: '', results: NOTHING, campaign: { id: 'acm_1', name: 'Shoes', goal: 'traffic', dailyCents: null }, setId: 'ads_1', places: [], days: [], hours: [], cap: 3, avoid: [], countriesOut: [], towns: [], devices: [], choice: null };
const TABLE = { ready: true, places: { home: { all: 40_000, country: { CM: 10_000, GA: 4_000 }, device: { phone: 30_000 }, hour: { 18: 20_000 } } } };

function start(o: { table?: object; choices?: object[]; slow?: boolean; home?: object; more?: Record<string, object | ((b: Record<string, unknown>, set: (x: object) => object) => object)> } = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  let ad: Record<string, unknown> = { ...AD };
  const puts: Array<Record<string, unknown>> = [];
  const sent: Array<{ key: string; body: Record<string, unknown> }> = [];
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
    const hit = o.more?.[`${m} ${p}`];
    if (hit) return (sent.push({ key: `${m} ${p}`, body }), typeof hit === 'function' ? say(hit(body, (x) => (ad = { ...ad, ...x }))) : say(hit));
    if (p === '/v1/ads') return say({ ...(o.home ?? {}), orgId: 'org_1', name: 'Shoes and co', totals: { spentCents: 0, reached: 0, clicks: 0, costPerResultCents: null }, money: { leftCents: 0, backCents: 0 }, leastDaily: 500, test: true, ads: [ad, ...((o.home as { others?: object[] })?.others ?? [])], campaigns: (o.home as { campaigns?: object[] })?.campaigns ?? [] });
    if (p === '/v1/orgs') return say({ orgs: [{ id: 'org_1', name: 'Shoes and co', role: 'owner', asked: false, owner: { userId: 'u' } }] });
    if (p === '/v1/ads/things') return say({ things: [] });
    return real(input, init);
  };
  return { api, puts, sent, set: (x: object) => (ad = { ...ad, ...x }), most: () => most, ad: () => ad };
}
const home = async (s: ReturnType<typeof start>) => {
  render(<App platform={fakeDevice(s.api, { path: '/profile/business/ads', prefs: { yuh_lang: 'en', yuh_country: 'CM' } })} />);
  await screen.findByTestId('ads-more');
};
const box = (id: string) => { const el = screen.getByTestId(id); return ['INPUT', 'TEXTAREA'].includes(el.tagName) ? el : el.querySelector('input, textarea')!; };

const plain = (t: string | null) => (t ?? '').replace(/[\u2066-\u2069]/g, '');
const more = async (s: ReturnType<typeof start>, id: string) => {
  await home(s);
  fireEvent.click(screen.getByTestId('ads-more'));
  fireEvent.click(await screen.findByTestId(`ads-more-${id}`));
};
const pick = async (id: string, value: string) => {
  const menu = screen.queryByTestId(`${id}-menu`);
  if (menu) fireEvent.click(menu);
  fireEvent.click(await screen.findByTestId(`${id}-${value}`));
};
const RUNS = { state: 'running', sent: true, may: 'owner', results: { ...NOTHING, views: 900, clicks: 9, spentCents: 500 } };
const OWNER = { may: 'owner' };

describe('what needs you', () => {
  it('says the most important first and opens the place to do it', async () => {
    const s = start({ home: OWNER });
    s.set({ ...RUNS });
    await home(s);
    expect(screen.getByTestId('ads-needs').textContent).toContain('Add money');
    fireEvent.click(screen.getByTestId('ads-need-money'));
    expect(await screen.findByTestId('ads-add')).toBeTruthy();
  });
  it('is not there when nothing needs you', async () => {
    const s = start({ home: { may: 'look' } });
    s.set({ ...RUNS, may: 'look' });
    await home(s);
    expect(screen.queryByTestId('ads-needs')).toBeNull();
  });
});

describe('rules', () => {
  const RULE = { id: 'aru_1', campaign: null, when: 'costOver', cents: 200, days: 3, does: 'pause', mostCents: null, on: true };
  it('are said in one sentence, made with only the boxes they need, and say what they did', async () => {
    const s = start({ home: OWNER, more: { 'GET /v1/ads/rules': { rules: [RULE], done: [{ adId: 'adv_1', name: 'Shoes', day: '2026-12-29', did: 'less', wasCents: 1000, nowCents: 800 }] }, 'POST /v1/ads/rules': (b) => ({ rules: [RULE, { ...RULE, ...b, id: 'aru_2' }], done: [] }) } });
    await more(s, 'rules');
    expect(plain((await screen.findByTestId('ads-rule-aru_1')).textContent)).toMatch(/One result costs more than .*2.00, over 3 days: pause the ad/);
    expect(plain(screen.getByTestId('ads-rules-did').textContent)).toMatch(/From .*10.00 to .*8.00 a day/);
    fireEvent.click(screen.getByTestId('ads-rule-add'));
    expect(screen.queryByTestId('ads-rule-most')).toBeNull();
    // Too early: it says what is missing and sends nothing.
    fireEvent.click(await screen.findByTestId('ads-rule-save'));
    expect(s.sent.some((x) => x.key === 'POST /v1/ads/rules')).toBe(false);
    await pick('ads-rule-when', 'costUnder');
    fireEvent.change(box('ads-rule-cents'), { target: { value: '1.50' } });
    await pick('ads-rule-does', 'more');
    fireEvent.change(box('ads-rule-most'), { target: { value: '40' } });
    fireEvent.click(screen.getByTestId('ads-rule-save'));
    expect(plain((await screen.findByTestId('ads-rule-aru_2')).textContent)).toMatch(/up to .*40.00/);
    expect(s.sent.find((x) => x.key === 'POST /v1/ads/rules')!.body).toEqual({ org: 'org_1', when: 'costUnder', days: 3, does: 'more', cents: 150, mostCents: 4000 });
  });
});

describe('for every ad, several at once, answers and the file', () => {
  it('sends only what was changed for every ad', async () => {
    const s = start({ home: OWNER, more: { 'GET /v1/ads/always': { always: { countriesOut: [], avoid: ['home', 'clothes'], privacyUrl: null } }, 'PUT /v1/ads/always': {} } });
    await more(s, 'always');
    fireEvent.click(await screen.findByTestId('ads-always-places-home'));
    fireEvent.click(screen.getByTestId('ads-always-save'));
    await waitFor(() => expect(s.sent.at(-1)).toEqual({ key: 'PUT /v1/ads/always', body: { org: 'org_1', avoid: ['clothes'] } }));
  });
  it('changes several ads and names the ones that could not be; deleting asks first', async () => {
    const other = { ...AD, id: 'adv_2', name: 'Sandals' };
    const s = start({ home: { ...OWNER, others: [other] }, more: { 'POST /v1/ads/together': { done: 1, not: [{ id: 'adv_2', name: 'Sandals', message: 'Only a running ad can be paused or go on.' }] } } });
    await more(s, 'many');
    fireEvent.click(await screen.findByTestId('ads-many-all'));
    await pick('ads-many-what', 'pause');
    fireEvent.click(screen.getByTestId('ads-many-do'));
    expect((await screen.findByTestId('ads-many-done')).textContent).toContain('Sandals');
    expect(s.sent.at(-1)!.body).toEqual({ org: 'org_1', ids: ['adv_1', 'adv_2'], do: 'pause' });
    fireEvent.click(screen.getByTestId('ads-many-adv_2'));
    await pick('ads-many-what', 'delete');
    const n = s.sent.length;
    fireEvent.click(screen.getByTestId('ads-many-do'));
    expect(await screen.findByTestId('ads-many-sure')).toBeTruthy();
    expect(s.sent).toHaveLength(n);
  });
  it('shows everyone who waits first with the whole conversation, and answers in place', async () => {
    const t = { adId: 'adv_1', ad: 'Shoes', lang: 'en', country: 'GH', askedAt: '2026-12-29T10:00:00.000Z' };
    const s = start({ home: OWNER, more: {
      'GET /v1/ads/inbox': { talks: [{ ...t, id: 'aak_1', words: 'Do you have size 38?', answer: 'Yes.', waits: true, lines: [{ id: 'aln_1', business: false, words: 'And in red?', at: '2026-12-29T11:00:00.000Z' }] }, { ...t, id: 'aak_2', words: 'Open on Sunday?', answer: 'Yes.', waits: false, lines: [] }], forms: [{ adId: 'adv_1', ad: 'Shoes', count: 2 }] },
      'POST /v1/ads/adv_1/asks/aak_1/lines': {},
    } });
    await more(s, 'answers');
    expect((await screen.findByTestId('ads-inbox-waits')).textContent).toMatch(/Someone in Ghana.*And in red\?/);
    expect(screen.getByTestId('ads-inbox-forms').textContent).toContain('2 forms');
    expect(screen.queryByTestId('ad-answer-aak_2')).toBeNull();
    fireEvent.change(box('ad-answer-aak_1'), { target: { value: 'Red comes on Friday.' } });
    fireEvent.click(screen.getByTestId('ad-answer-send-aak_1'));
    await waitFor(() => expect(s.sent.some((x) => x.key === 'POST /v1/ads/adv_1/asks/aak_1/lines' && x.body.words === 'Red comes on Friday.')).toBe(true));
  });
  it('writes a table no spreadsheet can be tricked by, and says when there are too few to tell', () => {
    const w = words('en');
    const [head, a, b] = fileText(w, [
      { name: '=HYPERLINK("x")', campaign: null, format: 'photo', goal: 'traffic', views: 1000, clicks: 20, spentCents: 500, results: 20 },
      { name: 'Scarves', campaign: 'December', format: 'photo', goal: 'sales', views: 900, clicks: 30, spentCents: 300, results: null },
    ]).slice(1).split('\r\n');
    expect(head!.split(',')).toHaveLength(9);
    expect(a).toContain(`"'=HYPERLINK(""x"")"`);
    expect(a!.endsWith('"5.00","0.25"')).toBe(true);
    expect(b).toContain('"Fewer than 5","3.00",""');
  });
});

describe('one ad', () => {
  const open = async (s: ReturnType<typeof start>, step: string) => {
    await home(s);
    fireEvent.click(await screen.findByTestId('ad-row-adv_1'));
    fireEvent.click(await screen.findByTestId(`ad-step-${step}`));
  };
  it('a copy opens as a new draft', async () => {
    const s = start({ home: OWNER, more: { 'POST /v1/ads/adv_1/copy': (_b, set) => ({ ad: set({ id: 'adv_1', name: 'Shoes 2', state: 'draft' }) }) } });
    s.set({ ...RUNS });
    await open(s, 'checks');
    fireEvent.click(await screen.findByTestId('ad-copy'));
    fireEvent.click(await screen.findByTestId('ad-copy-go'));
    expect(await screen.findByTestId('ad-more-options-menu')).toBeTruthy();
  });
  it('more on some days and less in some places are one line each until they are used', async () => {
    const s = start({ home: OWNER });
    await open(s, 'budget');
    expect((await screen.findByTestId('ad-busy-menu')).textContent).toContain('The same every day');
    fireEvent.click(screen.getByTestId('ad-busy-menu'));
    fireEvent.click(await screen.findByTestId('ad-busy-save'));
    expect(s.puts).toHaveLength(0);
    fireEvent.change(box('ad-busy-daily'), { target: { value: '25' } });
    fireEvent.click(screen.getByTestId('ad-busy-save'));
    await waitFor(() => expect(s.puts.at(-1)!.busy).toMatchObject({ cents: 2500 }));
    fireEvent.click(screen.getByTestId('ad-how-menu'));
    fireEvent.click(await screen.findByTestId('ad-worth-menu'));
    await pick('ad-worth-add', 'home');
    await waitFor(() => expect(s.puts.at(-1)).toEqual({ worth: { home: 50 } }));
  });
  it('ready answers: the next empty pair comes only when the last one is full', async () => {
    const s = start({ home: OWNER });
    await open(s, 'content');
    fireEvent.click(await screen.findByTestId('ad-more-options-menu'));
    fireEvent.click(await screen.findByTestId('ad-more-ready'));
    fireEvent.change(box('ad-ready-q-0'), { target: { value: 'Do you send to Gabon?' } });
    expect(screen.queryByTestId('ad-ready-q-1')).toBeNull();
    fireEvent.change(box('ad-ready-a-0'), { target: { value: 'Yes, in a week.' } });
    expect(await screen.findByTestId('ad-ready-q-1')).toBeTruthy();
    fireEvent.click(screen.getByTestId('ad-more-save'));
    await waitFor(() => expect(s.puts.at(-1)).toMatchObject({ ready: [{ q: 'Do you send to Gabon?', a: 'Yes, in a week.' }] }));
  });
});
