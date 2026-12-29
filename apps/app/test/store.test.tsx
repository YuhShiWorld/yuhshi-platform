/** YuhStore in the app (session M3; approved preview 2026-12-08; registers/store.v1.json). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { words } from '@yuhshi/i18n';
import { store as S } from '@yuhshi/registers/store';
import { parts } from '@yuhshi/tokens';
import { App } from '../src/App';
import { ALLOW_PATH, appPriceWords, readAllowAsk, starWords, usedWords } from '../src/store';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
const dev = { id: 'usr_dev', name: 'LinguaWorks', verified: true };
const card = (over: object = {}) => ({ id: 'app_1', code: 'a7m2p9q1', name: 'PhraseQuest', line: 'A phrase game', kind: 'mini-app', category: 'learning', lite: true, icon: null, stars: null, reviews: null, price: null, currency: 'USD', monthly: false, trialDays: 0, dev, has: false, mine: false, pick: false, ...over });
const install = (over: object = {}) => ({ allowed: [], toAsk: ['languages', 'save'], openedAt: '2026-12-22T10:00:00.000Z', ended: false, endsAt: null, trialUntil: null, mayUse: true, paidUntil: null, orderId: null, fromFamily: false, shared: false, team: null, ...over });
const full = (over: object = {}) => ({ ...card(), about: 'Match phrases with their meaning.', uses: ['languages', 'save'], keeps: 'Your game progress', languages: ['en'], offline: 'yes', bytes: 9000, family: false, age: 18, version: 1, whatsNew: null, site: null, priceCountry: null, running: true, offReason: null, pictures: [], install: null, familyHas: false, canShare: false, teamHas: null, notForWork: [], teams: [], refundUntil: null, reviewList: [], canReview: false, ...over });

async function open(path: string, answers: Record<string, unknown>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const plain = api.handle.bind(api);
  api.handle = async (url, init) => {
    const at = new URL(url).pathname;
    const said = answers[`${init?.method ?? 'GET'} ${at}`];
    if (said === undefined) return plain(url, init);
    api.calls.push({ method: init?.method ?? 'GET', path: at + new URL(url).search, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const { status = 200, ...body } = said as { status?: number };
    return new Response(JSON.stringify({ ok: status < 400, ...body }), { status, headers: { 'content-type': 'application/json' } });
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  return { api };
}
const box = (u: string) => { const e = screen.getByTestId(`store-use-${u}`); return (e.matches('input') ? e : e.querySelector('input')) as HTMLInputElement; };
const slow = { timeout: 5000 };
const market = { 'GET /v1/market': { items: [], more: false, elsewhere: null } };
const list = (over: object = {}) => ({ ...market, 'GET /v1/store': { picks: [], items: [card(over)], more: false } });
async function openApp(answers: Record<string, unknown>) {
  const r = await open('/market', Object.assign(answers, { ...list(), ...answers }));
  fireEvent.click(await screen.findByTestId('market-tab-apps', {}, slow));
  fireEvent.click(await screen.findByTestId('store-app-app_1', {}, slow));
  await screen.findByTestId('store-facts', {}, slow);
  return r;
}

describe('YuhStore', () => {
  it('sits under Apps: New until there are enough reviews, its price, and picks labelled as never paid', async () => {
    await open('/market', { ...market, 'GET /v1/store': { picks: [card({ pick: true })], items: [card(), card({ id: 'app_2', name: 'TutorBridge', kind: 'connected-app', price: 499, monthly: true, stars: 4.4, reviews: 41 })], more: false } });
    fireEvent.click(await screen.findByTestId('market-tab-apps', {}, slow));
    expect((await screen.findByTestId('store-app-app_1', {}, slow)).textContent).toMatch(/New · Mini app · Works on YuhShi Lite.*Free/);
    expect(screen.getByTestId('store-app-app_2').textContent).toContain('★ 4.4 (41)');
    expect(screen.getByTestId('store-app-app_2').textContent).toContain('\u2068$4.99\u2069 a month');
    expect(screen.getByTestId('store-picks').textContent).toContain('never paid');
  });

  it('asks for each thing on its own after getting an app, everything off at the start', async () => {
    const answers: Record<string, unknown> = { 'GET /v1/store/apps/app_1': { app: full() }, 'POST /v1/store/apps/app_1/add': {}, 'POST /v1/store/apps/app_1/allow': { install: install({ allowed: ['save'], toAsk: [] }) } };
    const { api } = await openApp(answers);
    answers['GET /v1/store/apps/app_1'] = { app: full({ has: true, install: install() }) };
    fireEvent.click(screen.getByTestId('store-get'));
    const sheet = await screen.findByTestId('store-uses-never', {}, slow);
    expect(sheet.textContent).toContain('never');
    for (const u of ['languages', 'save']) expect(box(u).checked).toBe(false);
    // Too early, a tap says what is missing (rule "ready-to-send").
    fireEvent.click(screen.getByTestId('store-uses-allow'));
    expect(await screen.findByTestId('store-uses-allow-needs')).toBeTruthy();
    fireEvent.click(box('save'));
    fireEvent.click(screen.getByTestId('store-uses-allow'));
    await waitFor(() => expect(api.calls.find((c) => c.path.endsWith('/allow'))?.body).toEqual({ allow: ['save'] }), slow);
    expect((await screen.findByTestId('store-app-note', {}, slow)).textContent).toContain('Settings › Connected apps');
  });

  it('a priced app offers its trial and Buy; one bought by the month never goes into YuhCart', async () => {
    await openApp({ 'GET /v1/store/apps/app_1': { app: full({ price: 499, monthly: true, trialDays: 7, priceCountry: 'NG' }) } });
    expect(screen.getByTestId('store-trial').textContent).toContain('Try free for 7 days');
    expect(screen.getByTestId('store-buy').textContent).toContain('a month');
    expect(screen.queryByTestId('store-cart')).toBeNull();
    expect(screen.queryByTestId('store-get')).toBeNull();
    expect(screen.queryByTestId('store-open')).toBeNull();
  });

  it('an app the family shares is added without paying, and its buyer chooses to share it', async () => {
    const { api } = await openApp({ 'GET /v1/store/apps/app_1': { app: full({ price: 499, family: true, familyHas: true, uses: [] }) }, 'POST /v1/store/apps/app_1/add': {} });
    expect(screen.queryByTestId('store-buy')).toBeNull();
    expect(screen.getByTestId('store-facts').textContent).toContain('Can be shared in a YuhPass Fam');
    fireEvent.click(screen.getByTestId('store-family-get'));
    await waitFor(() => expect(api.calls.some((c) => c.path.endsWith('/add'))).toBe(true), slow);
    cleanup();
    const bought = install({ orderId: 'ord_1', toAsk: [] });
    const { api: his } = await openApp({ 'GET /v1/store/apps/app_1': { app: full({ price: 499, family: true, has: true, canShare: true, install: bought }) }, 'POST /v1/store/apps/app_1/family': { install: { ...bought, shared: true } } });
    const tick = screen.getByRole('checkbox', { name: /Share with your family/ });
    fireEvent.click(tick);
    await waitFor(() => expect(his.calls.find((c) => c.path.endsWith('/family'))?.body).toEqual({ on: true }), slow);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /Share with your family/ }).getAttribute('aria-checked')).toBe('true'), slow);
  });

  it('says so when it is no longer shared, and offers what it shares in Connected apps', async () => {
    const lapsed = { ...card({ has: true, price: 499 }), uses: [], keeps: 'Nothing', running: true, offReason: null, install: install({ mayUse: false, toAsk: [] }) };
    await open('/settings/apps', { 'GET /v1/store/mine': { items: [lapsed], family: [card({ id: 'app_2', name: 'TutorBridge', price: 499 })] } });
    expect((await screen.findByTestId('store-state-app_1', {}, slow)).textContent).toContain('This app is no longer shared with you');
    expect(screen.getByTestId('store-family-app_2').textContent).toContain('TutorBridge');
  });

  it('is taken from the business that has a place, and says when a business marks it as not for work', async () => {
    const { api } = await openApp({ 'GET /v1/store/apps/app_1': { app: full({ price: 499, uses: [], teamHas: { id: 'org_1', name: 'Okafor Foods' }, notForWork: ['Night School'] }) }, 'POST /v1/store/teams/org_1/apps/app_1/take': {} });
    expect(screen.getByTestId('store-not-for-work').textContent).toMatch(/Night School.*asks its team not to use this app for work/);
    expect(screen.queryByTestId('store-buy')).toBeNull();
    fireEvent.click(screen.getByTestId('store-team-get'));
    await waitFor(() => expect(api.calls.some((c) => c.path === '/v1/store/teams/org_1/apps/app_1/take')).toBe(true), slow);
  });

  it('its owner chooses it for the team and pays for places in the one checkout; an admin sees no prices', async () => {
    const item = { id: 'app_1', name: 'PhraseQuest', line: 'x', category: 'learning', icon: null, free: false, state: 'allowed', places: 5, used: 3, running: true };
    const org = { id: 'org_1', name: 'Okafor Foods', role: 'owner', asked: false, owner: null };
    const mine = { ...item, next: 2, price: { amount: 499, currency: 'USD', monthly: true }, lines: [{ id: 'app_1|org_1|5|1', places: 5, until: '2027-01-24T10:00:00.000Z', ended: false, orderId: 'ord_1', refundUntil: '2027-01-07T10:00:00.000Z' }] };
    const { api } = await open('/profile/business/apps', { 'GET /v1/orgs': { orgs: [org] }, 'GET /v1/store/teams/org_1': { items: [mine], plan: true }, 'GET /v1/store/teams/org_1/apps/app_1': { item: mine, role: 'owner', plan: true }, 'PUT /v1/store/teams/org_1/apps/app_1': { item: { ...mine, state: 'not-for-work' }, role: 'owner', plan: true }, 'POST /v1/store/teams/org_1/refund': {} });
    const row = await screen.findByTestId('team-app-app_1', {}, slow);
    expect(row.textContent).toContain('Allowed · 3 of 5 places taken');
    fireEvent.click(row);
    fireEvent.change(await screen.findByLabelText(/Places to add/, {}, slow), { target: { value: '٣' } });
    fireEvent.click(screen.getByTestId('team-app-pay'));
    await waitFor(() => expect(api.calls.some((c) => decodeURIComponent(c.path).includes('id=app_1|org_1|3|2')) || screen.queryByTestId('checkout')).toBeTruthy(), slow);
    cleanup();
    await open('/profile/business/apps', { 'GET /v1/orgs': { orgs: [{ ...org, role: 'admin' }] }, 'GET /v1/store/teams/org_1': { items: [item], plan: true }, 'GET /v1/store/teams/org_1/apps/app_1': { item, role: 'admin', plan: true } });
    fireEvent.click(await screen.findByTestId('team-app-app_1', {}, slow));
    expect((await screen.findByTestId('team-app-sheet', {}, slow)).textContent).toContain('Only the owner can pay');
    expect(screen.queryByTestId('team-app-pay')).toBeNull();
  });

  it('shows what its developer wrote in the reader’s language, with the one line that says so and gives the original back', async () => {
    await openApp({ 'GET /v1/store/apps/app_1': { app: full({ about: 'Un jeu de phrases.' }) }, 'POST /v1/store/apps/app_1/translate': { said: [{ id: 'app_1', kind: 'market-listings', from: 'fr', texts: { about: 'A game of phrases.' }, improved: false }] } });
    await waitFor(() => expect(screen.getByTestId('store-about').textContent).toContain('A game of phrases.'), slow);
    const line = screen.getByTestId('shop-translated-app_1');
    expect(line.textContent).toContain('Translated from French');
    fireEvent.click(screen.getByTestId('shop-translated-app_1-toggle'));
    await waitFor(() => expect(screen.getByTestId('store-about').textContent).toContain('Un jeu de phrases.'), slow);
  });

  it('runs a mini app in a sealed frame and hears only that frame', async () => {
    const { api } = await openApp({ 'GET /v1/store/apps/app_1': { app: full({ has: true, install: install({ allowed: ['languages'], toAsk: [] }) }) }, 'POST /v1/store/apps/app_1/opened': {}, 'POST /v1/store/apps/app_1/use': { answer: { ok: true, value: ['en'] } } });
    fireEvent.click(screen.getByTestId('store-open'));
    const frame = (await screen.findByTestId('store-frame', {}, slow)) as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.getAttribute('allow')).toBe('');
    expect(frame.src).toContain('/v1/store/apps/app_1/run');
    const asked = () => api.calls.filter((c) => c.path.endsWith('/use')).length;
    window.dispatchEvent(new MessageEvent('message', { data: { yuhshi: 1, id: 1, use: 'languages' }, source: window }));
    await new Promise((r) => setTimeout(r, 50));
    expect(asked()).toBe(0);
    window.dispatchEvent(new MessageEvent('message', { data: { yuhshi: 1, id: 1, use: 'languages' }, source: frame.contentWindow }));
    await waitFor(() => expect(asked()).toBe(1), slow);
  });

  it('Connected apps shows what each app can use, warns before access ends, and asks before removing', async () => {
    const mine = { ...card({ has: true }), uses: ['languages'], keeps: 'Nothing', running: true, offReason: null, install: install({ allowed: ['languages'], toAsk: [], openedAt: new Date(Date.now() - 83 * 86_400_000).toISOString(), endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }) };
    const { api } = await open('/settings/apps', { 'GET /v1/store/mine': { items: [mine] }, 'POST /v1/store/apps/app_1/remove': {} });
    const row = await screen.findByTestId('store-connected-app_1', {}, slow);
    expect(row.textContent).toContain('The languages you speak');
    expect(within(row).getByTestId('store-state-app_1').textContent).toContain('Not opened for 83 days. Its access ends in 7 days unless you open it.');
    fireEvent.click(within(row).getByTestId('store-remove-app_1'));
    expect(api.calls.some((c) => c.path.endsWith('/remove'))).toBe(false);
    fireEvent.click(await screen.findByTestId('store-remove-yes-app_1', {}, slow));
    await waitFor(() => expect(api.calls.some((c) => c.path.endsWith('/remove'))).toBe(true), slow);
  });

  it('reads a sign-in request only from its own address, and shows nothing without one', async () => {
    expect(readAllowAsk({ pathname: '/market', search: '?app=app_1&back=https%3A%2F%2Fa.com' })).toBeNull();
    expect(readAllowAsk({ pathname: ALLOW_PATH, search: '?app=app_1' })).toBeNull();
    expect(readAllowAsk({ pathname: `${ALLOW_PATH}/`, search: '?app=app_1&back=https%3A%2F%2Fa.com%2Fb&want=name&state=s&challenge=c' })).toEqual({ app: 'app_1', back: 'https://a.com/b', want: 'name', state: 's', challenge: 'c' });
    await open(ALLOW_PATH, {});
    expect((await screen.findByTestId('store-allow-problem', {}, slow)).textContent).toContain('try again');
    expect(screen.queryByTestId('store-allow-go')).toBeNull();
  });

  it('Back from trying an app returns to its form, with what was typed', async () => {
    const mine = { id: 'app_9', code: 'a9', kind: 'mini-app', category: 'tools', name: 'Dice', line: 'Two dice for any table', about: '', uses: [], keeps: 'Nothing', languages: ['en'], lite: true, offline: 'yes', price: { free: true }, family: false, address: null, returns: [], codeBytes: 137, icon: null, pictures: [], whatsNew: null, state: 'draft', reason: null, off: false, paused: false, hasLive: false, version: 0, running: false, hasSecret: false, missing: [], keepsOfPrice: null, people: null };
    const { api } = await open('/market/apps/making', { 'GET /v1/store/making': { developer: { ageChecked: true, rulesRead: true, name: 'Ama Makes', paused: null, verified: false, maySell: false }, apps: [mine] }, 'PUT /v1/store/making/apps/app_9': { app: mine } });
    fireEvent.click(await screen.findByTestId('store-made-app_9', {}, slow));
    fireEvent.click(await screen.findByTestId('store-edit-try', {}, slow));
    // What was typed is kept first, so nothing is lost by trying it.
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT')).toBe(true), slow);
    expect(((await screen.findByTestId('store-frame', {}, slow)) as HTMLIFrameElement).src).toContain('/v1/store/making/apps/app_9/try');
    fireEvent.click(screen.getAllByRole('button', { name: /^Back/ })[0]!);
    expect(((await screen.findByTestId('store-edit-name', {}, slow)) as HTMLInputElement).value).toBe('Dice');
  });

  it('a secret and an app’s ID are copied exactly as they are, by the button or by hand', async () => {
    const SECRET = 'yss_7Hq2mXv9KpT4bRw8Zc3NfLd6Js1Gy5Ea0UoViQtBxMk';
    const mine = { id: 'app_9', code: 'a9', kind: 'connected-app', category: 'tools', name: 'TutorBridge', line: 'Lessons with people nearby', about: '', uses: [], keeps: 'Nothing', languages: ['en'], lite: true, offline: 'yes', price: { free: true }, family: false, address: 'https://tutorbridge.com/', returns: ['https://tutorbridge.com/back'], codeBytes: null, icon: null, pictures: [], whatsNew: null, state: 'draft', reason: null, off: false, paused: false, hasLive: false, version: 0, running: false, hasSecret: false, missing: [], keepsOfPrice: null, people: null };
    await open('/market/apps/making', { 'GET /v1/store/making': { developer: { ageChecked: true, rulesRead: true, name: 'Ama Makes', paused: null, verified: false, maySell: false }, apps: [mine] }, 'PUT /v1/store/making/apps/app_9': { app: mine }, 'POST /v1/store/making/apps/app_9/secret': { app: { ...mine, hasSecret: true }, secret: SECRET } });
    const kept: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => void kept.push(s) } });
    fireEvent.click(await screen.findByTestId('store-made-app_9', {}, slow));
    expect((await screen.findByTestId('store-edit-app-id', {}, slow)).textContent).toBe('app_9');
    fireEvent.click(screen.getByTestId('store-edit-secret-make'));
    // Hidden until its eye is tapped (rule "show-hide"); the button copies it either way.
    expect(((await screen.findByTestId('store-edit-secret-shown', {}, slow)) as HTMLInputElement).value).toBe('••••••');
    fireEvent.click(screen.getByTestId('store-edit-secret-copy'));
    await waitFor(() => expect(screen.getByTestId('store-edit-secret-copied').textContent).toBe('Copied'), slow);
    expect(kept).toEqual([SECRET]);
    fireEvent.click(screen.getByTestId('store-edit-secret-shown-eye'));
    expect((screen.getByTestId('store-edit-secret-shown') as HTMLTextAreaElement).value).toBe(SECRET);
    // Where nothing can be copied by a button, it says what to do instead.
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    fireEvent.click(screen.getByTestId('store-edit-secret-copy'));
    await waitFor(() => expect(screen.getByTestId('store-edit-secret-copied').textContent).toContain('copy it from there'), slow);
  });

  it('developers read the rules and choose a name before anything else', async () => {
    const { api } = await open('/market/apps/making', { 'GET /v1/store/making': { developer: { ageChecked: true, rulesRead: false, name: null, paused: null, verified: false, maySell: false }, apps: [] }, 'POST /v1/store/making/rules': {} });
    const go = await screen.findByTestId('store-rules-go', {}, slow);
    // Too early, a tap says what is missing (rule "ready-to-send").
    fireEvent.click(go);
    expect(await screen.findByTestId('store-rules-go-needs')).toBeTruthy();
    expect(screen.queryByTestId('store-new')).toBeNull();
    fireEvent.change(screen.getByTestId('store-dev-name'), { target: { value: 'LinguaWorks' } });
    fireEvent.click(screen.getByTestId('store-rules-read'));
    fireEvent.click(screen.getByTestId('store-rules-go'));
    await waitFor(() => expect(api.calls.find((c) => c.path.endsWith('/rules'))?.body).toEqual({ name: 'LinguaWorks' }), slow);
  });

  it('has words for every use, category, kind and missing part, and says prices, stars and time in the reader’s way', () => {
    for (const lang of ['en', 'ar']) {
      const w = words(lang);
      const has = (k: string) => expect(w.t(k as never), `${lang} ${k}`).toBeTruthy();
      S.uses.forEach((u) => (has(`store.use.${u.id}`), has(`store.useHint.${u.id}`)));
      S.categories.forEach((c) => has(`store.cat.${c}`));
      S.kinds.filter((k) => !('opens' in k)).forEach((k) => has(`store.kind.${k.id}`));
      ['name', 'line', 'about', 'icon', 'keeps', 'languages', 'price', 'code', 'address', 'returns'].forEach((m) => has(`store.missing.${m}`));
    }
    const w = words('en');
    const naira = (cents: number) => `₦${cents * 15}`;
    expect(appPriceWords(w, naira, { price: null, currency: 'USD', monthly: false })).toBe('Free');
    expect(appPriceWords(w, naira, { price: 199, currency: 'USD', monthly: true })).toContain('₦2985');
    expect(starWords(w, { stars: 4, reviews: 10 })).toBe('★ 4.0 (10)');
    expect([1, 21, 90].map((d) => usedWords(w, d))).toEqual(['Used for 1 day', 'Used for 3 weeks', 'Used for 3 months']);
    expect(Object.keys(parts.store.colors).sort()).toEqual([...S.categories].sort());
  });
});
