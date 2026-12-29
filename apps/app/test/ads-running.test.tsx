/** Looking after running ads in the app (registers/ads.v1.json running). */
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

describe('looking after running ads', () => {
  it('keeps the rarely used things in one short list, and shows a role only what it may do', async () => {
    const s = start({ home: { may: 'look' } });
    s.set({ state: 'running', may: 'look', sent: true });
    await home(s);
    for (const id of ['ads-create', 'ads-billing', 'ads-new-campaign']) expect(screen.queryByTestId(id)).toBeNull();
    fireEvent.click(screen.getByTestId('ads-more'));
    expect(await screen.findByTestId('ads-more-calendar')).toBeTruthy();
    for (const id of ['practice', 'out', 'team']) expect(screen.queryByTestId(`ads-more-${id}`)).toBeNull();
    fireEvent.click(screen.getByTestId('ads-more-calendar'));
    fireEvent.click(await screen.findByTestId('ads-calendar-adv_1'));
    // Someone who only looks: results, no steps and nothing to change.
    expect(await screen.findByTestId('ad-state')).toBeTruthy();
    for (const id of ['ad-step-content', 'ad-pause', 'ad-delete', 'ad-send']) expect(screen.queryByTestId(id)).toBeNull();
  });
  it('says which ads would stop before a word is taken out', async () => {
    const s = start({ home: { may: 'owner' }, more: { 'GET /v1/ads/stops': { stops: [] }, 'POST /v1/ads/stops': (b) => (b.sure ? { stopped: 1, stops: [{ id: 'ast_1', word: 'shoes', thing: null, at: '2026-12-29T10:00:00Z' }] } : { count: 1, touches: [{ id: 'adv_1', name: 'Shoes' }] }) } });
    await home(s);
    fireEvent.click(screen.getByTestId('ads-more'));
    fireEvent.click(await screen.findByTestId('ads-more-out'));
    await screen.findByTestId('ads-out-find');
    fireEvent.change(box('ads-out-word'), { target: { value: 'shoes' } });
    fireEvent.click(screen.getByTestId('ads-out-find'));
    expect((await screen.findByTestId('ads-out-touches')).textContent).toMatch(/1 ad stops:.*Shoes/s);
    expect(s.sent.some((x) => x.body.sure)).toBe(false);
    fireEvent.click(screen.getByTestId('ads-out-yes'));
    expect(await screen.findByTestId('ads-out-allow-ast_1')).toBeTruthy();
  });
  it('a refused ad is corrected and sent again in one go', async () => {
    const s = start({ home: { may: 'owner' }, more: { 'POST /v1/ads/adv_1/send': (_b, set) => ({ ad: set({ state: 'running', checks: [] }) }) } });
    s.set({ state: 'fix', may: 'owner', sent: true, checks: [{ id: 'claims', state: 'fix', why: 'claim', said: 'best' }] });
    await home(s);
    fireEvent.click(await screen.findByTestId('ad-row-adv_1'));
    fireEvent.click(await screen.findByTestId('ad-fix-claims'));
    await screen.findByTestId('ad-headline');
    fireEvent.change(box('ad-headline'), { target: { value: 'Shoes by hand' } });
    fireEvent.click(screen.getByTestId('ad-save-send'));
    await waitFor(() => expect(s.sent.map((x) => x.key)).toEqual(['POST /v1/ads/adv_1/send']));
    expect(s.puts.at(-1)).toMatchObject({ headline: 'Shoes by hand' });
    expect(await screen.findByTestId('ad-state')).toBeTruthy();
  });
  it('a sentence fills the choices, only after the person uses it', async () => {
    const s = start({ home: { may: 'owner' } });
    s.set({ may: 'owner' });
    await home(s);
    fireEvent.click(await screen.findByTestId('ad-row-adv_1'));
    fireEvent.click(await screen.findByTestId('ad-step-audience'));
    fireEvent.click(await screen.findByTestId('ad-said'));
    await screen.findByTestId('ad-said-use');
    fireEvent.change(box('ad-said-text'), { target: { value: 'Show my shoes in Cameroon and Gabon, evenings only' } });
    expect(screen.getByTestId('ad-said-got').textContent).toMatch(/Cameroon, Gabon/);
    expect(s.puts).toHaveLength(0);
    fireEvent.click(screen.getByTestId('ad-said-use'));
    await waitFor(() => expect(s.puts.at(-1)).toEqual({ countries: ['CM', 'GA'], hours: [18, 24] }));
  });
  it('practice says so everywhere, and spending stopped after a sign-in asks whether it was you', async () => {
    const s = start({ home: { may: 'owner', hold: { cents: 80_000, at: '2026-12-29T10:00:00Z' } }, more: { 'POST /v1/ads/hold/release': {} } });
    s.set({ may: 'owner', practice: true, state: 'running', results: { ...NOTHING, views: 16_800, clicks: 202 } });
    await home(s);
    expect(screen.getByTestId('ads-held').textContent).toContain('$800.00');
    expect(screen.getByTestId('ad-row-adv_1').textContent).toContain('Practice');
    fireEvent.click(screen.getByTestId('ads-held-yes'));
    await waitFor(() => expect(s.sent.map((x) => x.key)).toContain('POST /v1/ads/hold/release'));
    fireEvent.click(screen.getByTestId('ad-row-adv_1'));
    expect(await screen.findByTestId('ad-practice')).toBeTruthy();
    expect((await screen.findByTestId('ad-results')).textContent).toContain('Practice figures');
    expect(screen.getByTestId('ad-real')).toBeTruthy();
  });
});
