/** What an ad brought, in the app (registers/ads.v1.json results). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetVisit, type AdView } from '../src/ads';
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
    if (p === '/v1/ads') return say({ ...(o.home ?? {}), orgId: 'org_1', name: 'Shoes and co', totals: { spentCents: 0, reached: 0, clicks: 0, costPerResultCents: null }, money: { leftCents: 0, backCents: 0 }, leastDaily: 500, test: true, ads: [ad], campaigns: [] });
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

const FACTS = { views: 7340, clicks: 412, spentCents: 4120, watched: 300, video: [1000, 700, 500, 400, 250], leads: null, messages: null, installs: null, done: null, has: ['sales'], places: 0, sales: 12, returned: null, offer: null };
const BY = { country: { rows: [{ key: 'GH', views: 5000, clicks: 300 }, { key: 'CM', views: 2000, clicks: 100 }], others: { views: 340, clicks: 12 } }, hour: { rows: [{ key: '18', views: 7340, clicks: 412 }], others: null }, topic: { rows: [{ key: 'Kente', views: 50, clicks: 4 }], others: null } };
const RESULTS = { range: { from: '2026-12-01', to: '2026-12-29' }, facts: FACTS, by: BY, best: { country: 'GH' }, quality: { word: 'better', fix: ['leave', 'taps'] }, changed: null, help: { can: true, now: null }, offer: { code: 'AMA-10', count: null, on: null }, notes: [], reports: [] };
const REPORT = { id: 'arp_1', report: { name: 'Shoes', business: 'Shoes and co', format: 'photo', from: '2026-12-01', to: '2026-12-28', madeAt: '2026-12-29T10:00:00.000Z', salesDays: 7, returnDays: 60, facts: FACTS, by: BY }, link: null as object | null };
type More = NonNullable<Parameters<typeof start>[0]>['more'];
const running = async (more: More = {}, ad: object = {}) => {
  const s = start({ home: { may: 'owner' }, more: { 'GET /v1/ads/adv_1/results': RESULTS, ...more } });
  s.set({ state: 'running', may: 'owner', sent: true, thing: { kind: 'listing', id: 'lst_1', title: 'Shoes', live: true }, results: { ...NOTHING, views: 7340, clicks: 412, sales: 12 }, ...ad });
  await home(s);
  fireEvent.click(await screen.findByTestId('ad-row-adv_1'));
  return s;
};
const open = async (id: string) => {
  fireEvent.click(await screen.findByTestId('ad-see-more-menu'));
  fireEvent.click(await screen.findByTestId(`ad-see-${id}`));
};

describe('results of an ad', () => {
  it('says how good it is in a line, and keeps the rest behind one', async () => {
    await running();
    const q = (await screen.findByTestId('ad-quality')).textContent;
    expect(q).toContain('It could do better.');
    expect(q).toContain('leave the video in its first quarter');
    expect(screen.queryByTestId('ad-see-best')).toBeNull();
    // How many days an order counts, and returns are taken off, stand beside the figures.
    expect(screen.getByText(/within 7 days of a tap.*for 60 days/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('ad-see-more-menu'));
    expect(['best', 'video', 'changed', 'help', 'offer', 'notes', 'reports'].filter((x) => !screen.queryByTestId(`ad-see-${x}`))).toEqual([]);
  });
  it('shows where it did best, small groups without a name, and other topics as people wrote them', async () => {
    await running();
    await open('best');
    expect((await screen.findByTestId('ad-by-GH')).textContent).toMatch(/Ghana.*Most clicks.*5,000 views · 300 clicks/);
    expect(screen.getByTestId('ad-by-others').textContent).toContain('Others');
    fireEvent.click(screen.getByTestId('ad-see-by-menu'));
    fireEvent.click(screen.getByRole('radio', { name: 'Topic' }));
    expect((await screen.findByTestId('ad-by-Kente')).textContent).toContain('#Kente');
  });
  it('says what changed, and what the business changed itself', async () => {
    await running({ 'GET /v1/ads/adv_1/results': { ...RESULTS, changed: { early: false, views: 0.5, clicks: 0, spent: -0.12, from: { kind: 'country', key: 'GH' }, whats: [{ day: '2026-12-24', what: 'amount' }] } } });
    await open('changed');
    const t = (await screen.findByTestId('ad-changed')).textContent;
    for (const x of ['Views: 50% more', 'Clicks: about the same', 'Spent: 12% less', 'Most of it came from: \u2068Ghana']) expect(t).toContain(x);
    expect(screen.getByTestId('ad-changed-you').textContent).toContain('Amount or price');
  });
  it('starts the check whether it really helped, and says when it is not sure', async () => {
    const s = await running({ 'POST /v1/ads/adv_1/help': { help: { can: true, now: { out: ['GH'], until: '2027-01-26T10:00:00.000Z', word: null, by: null } } } });
    await open('help');
    fireEvent.click(await screen.findByTestId('ad-help-go'));
    expect((await screen.findByTestId('ad-help-says')).textContent).toMatch(/Checking until .*Ghana/);
    expect(s.sent.at(-1)!.body).toEqual({ on: true });
    cleanup();
    await running({ 'GET /v1/ads/adv_1/results': { ...RESULTS, help: { can: true, now: { out: ['GH'], until: '2027-01-26T10:00:00.000Z', word: 'unsure', by: null } } } });
    await open('help');
    expect((await screen.findByTestId('ad-help-says')).textContent).toContain('Not sure');
  });
  it('keeps the business’s own count of its code, and asks for a number first', async () => {
    const s = await running({ 'PUT /v1/ads/adv_1/offer': (b) => ({ offer: { code: 'AMA-10', count: b.count, on: '2026-12-29' } }) });
    await open('offer');
    fireEvent.click(await screen.findByTestId('ad-offer-save'));
    expect(s.sent.filter((x) => x.key.startsWith('PUT'))).toEqual([]);
    fireEvent.change(box('ad-offer-count'), { target: { value: '14' } });
    fireEvent.click(screen.getByTestId('ad-offer-save'));
    expect((await screen.findByTestId('ad-offer-says')).textContent).toMatch(/14 orders/);
  });
  it('keeps a report and shares it by a link that ends', async () => {
    const link = { url: 'https://yuhshi.com/ad-report/k7fq2m9xabcdefgh', until: '2027-01-05T10:00:00.000Z' };
    const s = await running({ 'POST /v1/ads/adv_1/reports': { reports: [REPORT] }, 'PUT /v1/ads/adv_1/reports/arp_1/link': (b) => ({ reports: [{ ...REPORT, link: b.days ? link : null }] }) });
    await open('reports');
    fireEvent.click(await screen.findByTestId('ad-report-make'));
    fireEvent.click(await screen.findByTestId('ad-report-arp_1'));
    expect((await screen.findByTestId('ad-report-facts-returned')).textContent).toContain('Fewer than 5');
    fireEvent.click(screen.getByTestId('ad-report-share'));
    expect((await screen.findByTestId('ad-report-url')).textContent).toContain('ad-report/k7fq2m9xabcdefgh');
    expect(s.sent.at(-1)!.body).toEqual({ days: 7 });
    fireEvent.click(screen.getByTestId('ad-report-stop'));
    await screen.findByTestId('ad-report-share');
    // Closing a report goes back to the list, open and ready.
    fireEvent.click(screen.getByTestId('ad-report-close'));
    fireEvent.click(await screen.findByTestId('ad-report-arp_1'));
    expect(await screen.findByTestId('ad-report-facts')).toBeTruthy();
  });
  it('offers what worked before in the next ad, and shows a looker nothing to change', async () => {
    const note = { id: 'ano_1', format: 'photo', about: 'Shoes', words: 'Evenings in Ghana', at: '2026-12-20T10:00:00.000Z' };
    const s = start({ home: { may: 'owner' }, more: { 'GET /v1/ads/notes': { notes: [note] } } });
    s.set({ may: 'owner' });
    await home(s);
    fireEvent.click(await screen.findByTestId('ad-row-adv_1'));
    fireEvent.click(await screen.findByTestId('ad-worked-open-menu'));
    expect(screen.getByTestId('ad-worked').textContent).toContain('Evenings in Ghana');
    cleanup();
    await running({}, { may: 'look' });
    await open('help');
    expect(screen.queryByTestId('ad-help-go')).toBeNull();
    for (const id of ['notes', 'reports']) expect(screen.queryByTestId(`ad-see-${id}`)).toBeNull();
  });
});
