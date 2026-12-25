/**
 * HOME (owner, 2026-12-19, LOCKED: "Lock this as HOME"): YuhHome, the first tab. What it decides (who is new, the order of
 * the page, what each chip asks for) and what it shows: only real things, a row that fails says so, an empty row is left
 * out, Meet someone now at the top for someone new and at the end for everyone else, and "…" saying why a video shows.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { App } from '../src/App';
import { CHIPS, blocksFor, clockPlaces, dayPart, finishCandidate, hasNewer, isNewPerson, minutesUntil, phraseOfTheDay, rowQuery, timeIn, topicTarget, yarnPeople, greetingIn } from '../src/home';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

describe('what YuhHome decides', () => {
  it('greets in a language you speak besides the app\'s own, for the part of the day (the agreed design)', () => {
    const g = { parts: ['morning', 'afternoon', 'evening', 'night'], byLanguage: { yo: ['Ẹ káàárọ̀', 'Ẹ káàsán', 'Ẹ kú alẹ́', 'Ó dàárọ̀'], en: ['Good morning', 'Good afternoon', 'Good evening', 'Good night'] } };
    expect(greetingIn(g, ['en', 'yo'], 'en', 'evening')).toEqual({ lang: 'yo', words: 'Ẹ kú alẹ́' });
    expect(greetingIn(g, ['en', 'xx'], 'en', 'evening')).toBeNull();
    expect(greetingIn(g, ['yo-NG'], 'en', 'morning')).toEqual({ lang: 'yo', words: 'Ẹ káàárọ̀' });
  });
  it('shows one YuhYarns card per person with one up now, on their newest, in time order only (owner, 2026-12-23)', () => {
    const y = (id: string, who: string, at: string) => ({ id, creator: { userId: who }, postedAt: at });
    expect(yarnPeople([y('a1', 'ana', '2026-12-19T08:00'), y('k1', 'kofi', '2026-12-19T09:00'), y('a2', 'ana', '2026-12-19T10:00'), { id: 'x', creator: null, postedAt: null }]).map((v) => v.id)).toEqual(['a2', 'k1']);
    // Unwatched first by their oldest unwatched YuhYarn, oldest to newest: never ranked.
    expect(yarnPeople([y('k1', 'kofi', '2026-12-19T09:00'), y('z1', 'zed', '2026-12-19T07:00')]).map((v) => v.id)).toEqual(['z1', 'k1']);
    // Someone whose YuhYarns you have all watched comes after those with a new one, with a grey ring.
    const seen = yarnPeople([{ ...y('a3', 'ana', '2026-12-19T11:00'), seen: true }, y('k2', 'kofi', '2026-12-19T09:00')]);
    expect(seen.map((v) => [v.id, v.seen])).toEqual([['k2', false], ['a3', true]]);
  });
  const now = new Date('2026-12-19T10:00:00.000Z');
  it('counts someone as new for 7 days or while keeping up with fewer than 5, never a teen account', () => {
    expect(isNewPerson({ joinedAt: '2026-12-15T10:00:00.000Z', keepUps: 12, now, teen: false })).toBe(true);
    expect(isNewPerson({ joinedAt: '2026-11-01T10:00:00.000Z', keepUps: 4, now, teen: false })).toBe(true);
    expect(isNewPerson({ joinedAt: '2026-11-01T10:00:00.000Z', keepUps: 5, now, teen: false })).toBe(false);
    expect(isNewPerson({ joinedAt: '2026-12-18T10:00:00.000Z', keepUps: 0, now, teen: true })).toBe(false);
    // Not known yet: not new until the Keep ups say so.
    expect(isNewPerson({ joinedAt: null, keepUps: null, now, teen: false })).toBe(false);
  });

  it('orders the page as locked, with Meet someone now at the top for someone new and at the end otherwise', () => {
    expect(blocksFor({ newPerson: false, offline: false })).toEqual(['yarns', 'turn', 'live', 'finish', 'world', 'drops', 'glints', 'vista', 'save', 'learn', 'market', 'meet-end', 'end']);
    expect(blocksFor({ newPerson: true, offline: false })).toEqual(['yarns', 'meet-top', 'turn', 'live', 'finish', 'world', 'drops', 'glints', 'vista', 'save', 'learn', 'end']);
    // Offline: what is on the phone first, nothing that needs a connection.
    // Simple mode: fewer rows, in the same order.
    expect(blocksFor({ newPerson: false, offline: false, simple: true })).toEqual(['yarns', 'turn', 'live', 'finish', 'glints', 'vista', 'save', 'meet-end', 'end']);
    expect(blocksFor({ newPerson: true, offline: true })).toEqual(['yarns', 'save', 'finish', 'glints', 'vista', 'learn', 'end']);
  });

  it('asks the server for each row by shape or call, and the chips filter every video row', () => {
    expect(rowQuery('drops', 'for-you', 'NG')).toBe('format=glints&source=any&kind=fresh');
    expect(rowQuery('glints', 'for-you', 'NG')).toBe('format=glints&shape=vertical&kind=fresh');
    expect(rowQuery('vista', 'country', 'NG')).toBe('format=glints&shape=wide&kind=country&country=NG');
    expect(rowQuery('glints', 'food', 'NG')).toContain('kind=topic&topics=Food%2CStreet%20food');
    expect(CHIPS[0]).toBe('for-you');
    expect(CHIPS.at(-1)).toBe('country');
  });

  it('works out the part of the day, the clocks, the phrase of the day and the times', () => {
    expect([dayPart(6), dayPart(13), dayPart(19), dayPart(23)]).toEqual(['morning', 'afternoon', 'evening', 'night']);
    expect(timeIn('Africa/Lagos', now, 'en')?.hour).toBe(11);
    expect(timeIn('Not/AZone', now, 'en')).toBeNull();
    expect(clockPlaces('NG', ['GH', 'NG', null, 'BR', 'xx', 'IN', 'MX', 'KE', 'JP'])).toEqual(['NG', 'GH', 'BR', 'IN', 'MX', 'KE']);
    expect(phraseOfTheDay(['a', 'b', 'c'], now)).toBe(phraseOfTheDay(['a', 'b', 'c'], new Date('2026-12-19T23:00:00.000Z')));
    expect(phraseOfTheDay([], now)).toBeNull();
    expect(minutesUntil('2026-12-19T10:20:00.000Z', now)).toBe(20);
    expect(minutesUntil('2026-12-19T09:00:00.000Z', now)).toBeNull();
    expect(finishCandidate({ a: { s: 40, at: now.getTime() - 3_600_000 }, b: { s: 90, at: now.getTime() - 60_000 }, c: { s: 10, at: now.getTime() - 2 * 86_400_000 } }, now.getTime())).toEqual({ id: 'b', s: 90 });
    expect(topicTarget('Street food')).toBe('topic:streetfood');
    expect(hasNewer(['v1', 'v2'], ['v3', 'v1'])).toBe(true);
    expect(hasNewer(['v1', 'v2'], ['v1', 'v2'])).toBe(false);
  });

  it('keeps one card label size and three card sizes in the tokens, and floats the tiles on YuhHome', () => {
    const tokens = readFileSync(join(import.meta.dirname, '..', '..', '..', 'packages', 'tokens', 'src', 'layout.ts'), 'utf8');
    expect(tokens).toMatch(/home: \{ tall: \{ width: 140, height: 236 \}, wide: \{ width: 280, height: 158 \}, yarn: \{ width: 94, height: 164 \}/);
    expect(tokens).toMatch(/tile: 66, tileRadius: 22, tileGap: 6/);
    const shell = readFileSync(join(import.meta.dirname, '..', 'src', 'screens', 'Shell.tsx'), 'utf8');
    expect(shell).toMatch(/<TabBar tabs=\{TABS\} active=\{state\.tab\} onChoose=\{chooseTab\}.* onCreate=\{\(\) => setStarting\(true\)\} dots=\{dots\} floating away=\{barAway\}/);
  });
});

const card = (id: string, extra: Record<string, unknown> = {}) => ({
  id, format: 'glints', seconds: 41, aspect: 0.5625, title: `Video ${id}`, description: null, country: 'GH', language: 'en',
  creator: { userId: `usr_${id}`, username: `who.${id.toLowerCase()}`, displayName: `Maker ${id}`, country: 'GH' },
  copies: { main: { bytes: 1, height: 720 }, small: null }, comments: 'everyone', topic: 'Street food', hashtags: [], ...extra,
});

const MARKET = [1, 2].map((n) => ({ id: `lst_h${n}`, code: `k7m2p9h${n}`, category: 'recipe-books', title: `Jollof, ${n} ways`, from: n === 1 ? null : 299, currency: 'USD', licence: false, monthly: false, preview: 'pages', picture: null, seller: { userId: `usr_s${n}`, username: `seller.${n}`, displayName: null, country: 'NG' } }));

async function home(opts: { keeping?: number; sets?: 'ok' | 'empty' | 'fail'; picture?: boolean; lessons?: boolean; market?: 'some' | 'fail'; prefs?: string } = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.keeping = Array.from({ length: opts.keeping ?? 6 }, (_, i) => ({ userId: `usr_k${i}`, displayName: `Friend ${i}`, username: `friend.${i}`, country: 'NG' }));
  const handle = api.handle.bind(api);
  api.handle = async (url, init) => {
    const u = new URL(url);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (u.pathname === '/v1/videos/sets' && !u.search.includes('format=yarns')) {
      api.calls.push({ path: u.pathname + u.search, method: 'GET', body: null } as never);
      if (opts.sets === 'fail') return json(503, { ok: false, code: 'unavailable', message: 'Try again soon.' });
      const q = u.search;
      const items = q.includes('format=lessons') ? (opts.lessons ? [card('L1', { format: 'lessons', aspect: 1.78, seconds: 500 })] : []) : opts.sets === 'empty' ? [] : q.includes('source=any') ? [card('D1', { source: { kind: 'yuhgo', countries: ['MX', 'KE'], dropCode: null } })] : q.includes('shape=wide') ? [card('W1', { aspect: 1.78, seconds: 754 }), card('W2', { aspect: 1.78 })] : [card('G1'), card('G2')];
      return json(200, { ok: true, set: { format: 'glints', kind: 'fresh', size: 20, countries: 2, complete: false, items } });
    }
    if (u.pathname === '/v1/pub/live') return json(200, { ok: true, live: [{ id: 'pub_1', title: 'Kente weaving', startedAt: '2026-12-19T09:00:00.000Z', keepingUp: true, picture: opts.picture ?? false, host: { userId: 'usr_h', username: 'kofi.b', displayName: 'Kofi Boateng', country: 'GH' } }] });
    if (u.pathname === '/v1/market/home') {
      api.calls.push({ path: u.pathname + u.search, method: 'GET', body: null } as never);
      return opts.market === 'fail' ? json(503, { ok: false, code: 'unavailable', message: 'Try again soon.' }) : json(200, { ok: true, items: opts.market ? MARKET : [] });
    }
    if (u.pathname === '/v1/videos/hide') {
      api.calls.push({ path: u.pathname, method: 'POST', body: JSON.parse(String(init?.body ?? '{}')) } as never);
      return json(200, { ok: true });
    }
    return handle(url, init);
  };
  const device = fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG', ...(opts.prefs ? { yuh_prefs: opts.prefs } : {}) } });
  render(<App platform={device} />);
  await screen.findByTestId('home');
  return { api, device };
}

describe('YuhHome', () => {
  it('shows YuhMarket as one row after YuhLearn, with the price and the seller, and leaves it out when there is nothing (owner, 2026-12-25)', async () => {
    const { api } = await home({ market: 'some' });
    const c = await screen.findByTestId('home-market-lst_h1');
    expect(c.textContent).toContain('Jollof, 1 ways');
    expect(c.textContent).toContain('Free');
    expect(c.textContent).toContain('seller.1');
    const row = screen.getByTestId('home-yuhmarket');
    expect(screen.getByTestId('home-learn').compareDocumentPosition(row) & 4).toBeTruthy();
    expect(row.compareDocumentPosition(screen.getByTestId('home-meet-hop')) & 4).toBeTruthy();
    // The chips filter it like every row.
    fireEvent.click(screen.getByTestId('home-chip-food'));
    await waitFor(() => expect(api.calls.some((x) => x.path === '/v1/market/home?chip=food')).toBe(true));
    cleanup();
    const empty = await home();
    await waitFor(() => expect(empty.api.calls.some((x) => x.path.startsWith('/v1/market/home'))).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('home-yuhmarket')).toBeNull());
  });

  it('never asks for YuhMarket for someone new, and says so in place when it can’t load', async () => {
    const { api } = await home({ keeping: 2, market: 'some' });
    await screen.findByTestId('home-card-G1');
    expect(screen.queryByTestId('home-yuhmarket')).toBeNull();
    expect(api.calls.some((x) => x.path.startsWith('/v1/market/home'))).toBe(false);
    cleanup();
    await home({ market: 'fail' });
    expect(await screen.findByTestId('home-yuhmarket-problem')).toBeTruthy();
  });

  it('says why an item is there, takes one away, and takes the row off until it is wanted again', async () => {
    const { device } = await home({ market: 'some' });
    const hold = async (id: string) => { const e = await screen.findByTestId(id); fireEvent.contextMenu(e); fireEvent.mouseDown(e); await new Promise((r) => setTimeout(r, 700)); fireEvent.mouseUp(e); };
    await hold('home-market-lst_h1');
    expect((await screen.findByTestId('home-market-why')).textContent).toContain('Nobody can pay to be in this row');
    fireEvent.click(screen.getByTestId('home-market-not-interested'));
    await waitFor(() => expect(screen.queryByTestId('home-market-lst_h1')).toBeNull());
    expect(screen.getByTestId('home-market-lst_h2')).toBeTruthy();
    await waitFor(() => expect(JSON.parse(device.prefsMap.get('yuh_prefs')!).homeMarketNo).toEqual(['lst_h1']));
    await hold('home-market-lst_h2');
    fireEvent.click(await screen.findByTestId('home-market-hide'));
    await waitFor(() => expect(screen.queryByTestId('home-yuhmarket')).toBeNull());
    await waitFor(() => expect(JSON.parse(device.prefsMap.get('yuh_prefs')!).homeMarket).toBe(false));
  });

  it('fills the cards like the agreed design: the live picture, a glint\'s title and maker, YuhLessons once there are any (owner, 2026-12-19)', async () => {
    await home({ picture: true, lessons: true });
    expect(await screen.findByTestId('home-live-pub_1-picture')).toBeTruthy();
    const g1 = await screen.findByTestId('home-card-G1');
    expect(g1.textContent).toContain('Video G1');
    expect(g1.textContent).toContain('Maker G1');
    expect(await screen.findByTestId('home-card-L1')).toBeTruthy();
    expect(screen.queryByTestId('home-learn-soon')).toBeNull();
    // YuhLearn is open: no Opening soon beside its name.
    expect(screen.queryByTestId('home-learn-soon-chip')).toBeNull();
  });

  it('keeps the host\'s initials while there is no live picture, and Opening soon while there are no YuhLessons', async () => {
    await home();
    await screen.findByTestId('home-live-pub_1');
    expect(screen.queryByTestId('home-live-pub_1-picture')).toBeNull();
    expect(await screen.findByTestId('home-learn-soon')).toBeTruthy();
  });

  it('opens first with the logo, the chips, YuhYarns and the families in order, each with its words and All …', async () => {
    const { device } = await home();
    expect(device.pathNow).toBe('/home');
    expect(screen.getByTestId('home-top')).toBeTruthy();
    expect(screen.getByTestId('home-chip-for-you').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('home-yarn-add')).toBeTruthy();
    expect(await screen.findByTestId('home-yarn-usr_k0')).toBeTruthy();
    await screen.findByTestId('home-card-G1');
    for (const [id, words] of [
      ['live', 'Live now, from around the world'],
      ['drops', 'Calls everyone chose to share'],
      ['glints', 'Quick moments from everyday life'],
      ['vista', 'Stories, journeys and shows in full'],
      ['learn', 'Lessons and courses from everywhere'],
    ] as const) expect(screen.getByTestId(`home-${id}-all`).getAttribute('aria-label')).toContain(words);
    const order = ['home-yarns', 'home-live', 'home-world', 'home-drops', 'home-glints', 'home-vista', 'home-learn', 'home-meet-end', 'home-end'].map((id) => screen.getByTestId(id));
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A drop says its call and both countries; no public numbers anywhere.
    expect(screen.getByTestId('home-card-D1').getAttribute('aria-label')).toContain('YuhGo');
    expect(screen.getByTestId('home').textContent).not.toMatch(/\b\d+ (views|likes|watching)\b/);
    expect(screen.getByText("You're all caught up")).toBeTruthy();
  });

  it('puts Meet someone now under YuhYarns for someone new, with the age check promised first', async () => {
    await home({ keeping: 1 });
    const top = await screen.findByTestId('home-meet-new');
    expect(top.textContent).toContain('Your first YuhHop starts with the age check');
    expect(screen.queryByTestId('home-meet-end')).toBeNull();
    expect(screen.getByTestId('home-yarns').compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says Couldn\'t load with Try again where a row fails, and leaves an empty row out', async () => {
    await home({ sets: 'fail' });
    expect(await screen.findByTestId('home-glints-problem')).toBeTruthy();
    expect(screen.getByTestId('home-glints-retry')).toBeTruthy();
    cleanup();
    await home({ sets: 'empty' });
    await waitFor(() => expect(screen.queryByTestId('home-glints-loading')).toBeNull());
    expect(screen.queryByTestId('home-glints')).toBeNull();
    expect(screen.queryByTestId('home-vista')).toBeNull();
  });

  it('filters the video rows by a chip, and opens a family or a video in YuhVids', async () => {
    const { api, device } = await home();
    await screen.findByTestId('home-card-G1');
    fireEvent.click(screen.getByTestId('home-chip-food'));
    await waitFor(() => expect(api.calls.some((c) => c.path.includes('kind=topic') && c.path.includes('shape=vertical'))).toBe(true));
    fireEvent.click(await screen.findByTestId('home-glints-all'));
    await waitFor(() => expect(device.pathNow).toBe('/discover'));
    expect(await screen.findByTestId('screen-tab.discover')).toBeTruthy();
  });

  it('says why a video is shown, and Not interested hides it', async () => {
    const { api } = await home();
    fireEvent.click(await screen.findByTestId('home-more-W1'));
    expect(await screen.findByText("It's new, from around the world. New creators get a fair chance too.")).toBeTruthy();
    fireEvent.click(screen.getByTestId('home-not-interested'));
    await waitFor(() => expect(api.calls.some((c) => c.path === '/v1/videos/hide' && (c.body as { target?: string })?.target === 'W1')).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('home-card-W1')).toBeNull());
  });

  it('opens YuhLive, YuhSave and YuhLessons full screen with the family chips', async () => {
    const { device } = await home();
    fireEvent.click(await screen.findByTestId('home-live-all'));
    await screen.findByTestId('screen-home.live');
    expect(device.pathNow).toBe('/home/live');
    expect((await screen.findByTestId('family-live')).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByTestId('family-lessons'));
    expect((await screen.findByTestId('learn-none')).textContent).toContain('No YuhLessons here yet');
    expect(device.pathNow).toBe('/home/lessons');
  });
});
