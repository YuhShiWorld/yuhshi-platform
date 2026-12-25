/**
 * YuhShi 2.0 navigation (owner, 2026-12-08): Discover · World · ＋ · Keep Ups · Profile. World holds the exchanges,
 * YuhPassport, the 248 countries and territories, missions and the Language Bridge; Keep Ups holds calls, messages and the people you
 * keep up with; Discover opens with the Drops · Glints switch, YuhMarket, search and the YuhYarns strip.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App';
import { partOfDay, passportCountries, waitingFor } from '../src/screens/World';
import { findCountries } from '../src/screens/Countries';
import { worldDot } from '../src/dots';
import { statusBarStyle } from '../src/mood';
import type { ExchangeView } from '../src/screens/Yuhshi';
import { fakeApi, fakeDevice } from './fakes';

const person = (name: string, country: string) => ({ userId: `usr_${name}`, displayName: name, username: name.toLowerCase(), country });
const exchange = (id: string, over: Partial<ExchangeView>): ExchangeView => ({
  id, status: 'active', role: 'asker', length: 'mini', matching: 'surprise-me', prompt: null, dueAt: '2026-12-10T10:00:00.000Z',
  partner: null, turns: [], next: null, keepInTouch: { mine: false, mutual: false }, ...over,
});

afterEach(cleanup);

describe('World helpers', () => {
  it('greets by the part of the day', () => {
    expect(partOfDay(6)).toBe('morning');
    expect(partOfDay(13)).toBe('afternoon');
    expect(partOfDay(21)).toBe('evening');
  });
  it('lists only the YuhShis that need you or are on their way, at most three', () => {
    const list = [
      exchange('a', { next: 'try' }),
      exchange('b', { status: 'completed' }),
      exchange('c', { status: 'matching' }),
      exchange('d', { next: 'share' }),
      exchange('e', { status: 'asked' }),
    ];
    expect(waitingFor(list).map((x) => x.id)).toEqual(['a', 'c', 'd']);
  });
  it('counts one stamp per country, the latest first', () => {
    const stamps = [
      { country: 'NG', kind: 'exchange', awardedAt: '2026-11-01T10:00:00.000Z' },
      { country: 'BR', kind: 'exchange', awardedAt: '2026-12-02T10:00:00.000Z' },
      { country: 'NG', kind: 'mission', awardedAt: '2026-12-01T10:00:00.000Z' },
    ];
    expect(passportCountries(stamps).map((s) => s.country)).toEqual(['BR', 'NG']);
  });
  it('puts a dot on World for your turn first, then someone who asked you; never a number', () => {
    expect(worldDot(null)).toBeNull();
    expect(worldDot([exchange('a', { status: 'completed' })])).toBeNull();
    expect(worldDot([exchange('a', { status: 'asked', role: 'invited' })])).toBe('match');
    expect(worldDot([exchange('a', { status: 'asked', role: 'invited' }), exchange('b', { next: 'try' })])).toBe('turn');
  });
  it('finds countries by their name in either language or their code, keeping the list order', () => {
    const list = [
      { code: 'CI', name: 'Côte d’Ivoire', englishName: 'Côte d’Ivoire' },
      { code: 'DE', name: 'Allemagne', englishName: 'Germany' },
      { code: 'NG', name: 'Nigeria', englishName: 'Nigeria' },
    ];
    expect(findCountries(list, 'cote').map((c) => c.code)).toEqual(['CI']);
    expect(findCountries(list, 'germ').map((c) => c.code)).toEqual(['DE']);
    expect(findCountries(list, 'ng').map((c) => c.code)).toEqual(['NG']);
    expect(findCountries(list, '  ')).toHaveLength(3);
  });
});

async function signedIn(setup: (api: ReturnType<typeof fakeApi>) => void, tab?: 'YuhWorld' | 'Keep ups', path = '/') {
  const api = fakeApi();
  api.signedIn = true;
  setup(api);
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  render(<App platform={device} />);
  await screen.findByTestId('tab-bar');
  if (tab) fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${tab}`) }));
  return { api, device };
}

describe('the bottom bar (HOME, owner 2026-12-19)', () => {
  it('reads YuhHome · YuhWorld · ＋ · Keep ups · Profile in that order as floating tiles, opening on YuhHome', async () => {
    const { device } = await signedIn(() => undefined);
    const names = screen.getAllByRole('tab').map((t) => t.getAttribute('aria-label') ?? t.textContent);
    expect(names.filter((n) => ['YuhHome', 'YuhWorld', 'Keep ups', 'Profile'].includes(n ?? ''))).toEqual(['YuhHome', 'YuhWorld', 'Keep ups', 'Profile']);
    expect(screen.getByTestId('tab-bar').getAttribute('data-over')).toBe('tiles');
    const order = screen.getByTestId('tab-bar').querySelectorAll('[data-testid^="tab-"]');
    expect([...order].map((e) => e.getAttribute('data-testid')).filter((id) => id !== 'tab-bar' && !id!.startsWith('tab-dot'))).toEqual(['tab-discover', 'tab-world', 'tab-create', 'tab-keepups', 'tab-profile']);
    expect(device.pathNow).toBe('/home');
    expect(await screen.findByTestId('home')).toBeTruthy();
  });

  it('puts a dot on World when it is your turn, said with the tab name and never as a number', async () => {
    await signedIn((api) => {
      api.exchanges = [exchange('x1', { next: 'try', partner: person('Tunde', 'NG') })];
    });
    expect(await screen.findByRole('tab', { name: 'YuhWorld. Your YuhTurn in a YuhShi' })).toBeTruthy();
    expect(screen.getByTestId('tab-dot-world').textContent).toBe('');
  });

  it('opens /home on YuhHome, and an old YuhVids link on the viewer with Back to YuhHome', async () => {
    const api = fakeApi();
    api.signedIn = true;
    const device = fakeDevice(api, { path: '/discover', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
    render(<App platform={device} />);
    fireEvent.click(await screen.findByTestId('viewer-back'));
    await screen.findByTestId('home');
    await waitFor(() => expect(device.pathNow).toBe('/home'));
  });

  it('opens Notifications over YuhHome from its bell, and Back goes back to YuhHome, not Profile (owner, 2026-12-19)', async () => {
    const api = fakeApi();
    api.signedIn = true;
    const device = fakeDevice(api, { path: '/home', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
    render(<App platform={device} />);
    const top = await screen.findByTestId('home-top');
    fireEvent.click(within(top).getByTestId('open-notifications'));
    await waitFor(() => expect(device.pathNow).toBe('/notifications'));
    fireEvent.click(screen.getByRole('button', { name: 'Back to YuhHome' }));
    await waitFor(() => expect(device.pathNow).toBe('/home'));
  }, 15000);
});

describe('World', () => {
  it('greets by display name, shows what is waiting, YuhPassport with flags, the countries, missions and the Language Bridge', async () => {
    await signedIn((api) => {
      api.exchanges = [exchange('x1', { next: 'try', partner: person('Tunde', 'NG') })];
      api.stamps = [
        { country: 'NG', kind: 'exchange', awardedAt: '2026-11-01T10:00:00.000Z' },
        { country: 'PH', kind: 'exchange', awardedAt: '2026-12-02T10:00:00.000Z' },
      ];
    }, 'YuhWorld');
    await screen.findByTestId('world');
    expect(screen.getByTestId('home-greeting').textContent).toMatch(/^(Good (morning|afternoon|evening)|Hello), Ama$/);
    // Exchanges moved to Discover (MVP2): World keeps a short link, marked when one waits for you.
    expect(screen.getByText('Your exchanges')).toBeTruthy();
    // The link is drawn at once and marked when the YuhShis arrive: wait for the mark, not just the link.
    await waitFor(() => expect(screen.getByTestId('open-exchanges').textContent).toContain('Waiting for you'));
    expect((await screen.findByTestId('home-countries')).textContent).toBe('2 of 248 countries and territories');
    expect(screen.getByTestId('home-flag-PH')).toBeTruthy();
    expect(screen.getByTestId('world-passport-private').textContent).toContain('Only you see your YuhPassport');
    expect(screen.getByTestId('world-missions').textContent).toContain('No streaks, ever.');
    // MVP2 (owner, 2026-12-16): World's sections in order, then YuhPassport and the link to Your Exchanges.
    const ids = ['open-countries', 'open-roots', 'open-lingo', 'open-daily', 'world-missions', 'open-discoveries', 'open-passport', 'world-exchanges'];
    const at = ids.map((id) => screen.getByTestId(id));
    for (let i = 1; i < at.length; i++) expect(at[i - 1]!.compareDocumentPosition(at[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says what comes next when nothing is there yet, without inventing anything', async () => {
    await signedIn(() => undefined, 'YuhWorld');
    expect(await screen.findByTestId('home-passport-empty')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Waiting for you')).toBeNull());
    expect(screen.getByTestId('open-exchanges').textContent).not.toContain('Waiting for you');
  });

  it('lists all 248 countries and territories and finds one, whose YuhAtlas page plays its everyday life in Discover', async () => {
    const { api, device } = await signedIn(() => undefined, 'YuhWorld');
    fireEvent.click(await screen.findByTestId('open-countries'));
    await screen.findByTestId('countries', {}, { timeout: 4000 });
    expect(device.pathNow).toBe('/world/countries');
    expect(screen.getByTestId('countries-count').textContent).toBe('248 countries and territories');
    fireEvent.change(screen.getByTestId('countries-query'), { target: { value: 'ghana' } });
    expect(screen.getByTestId('countries-count').textContent).toBe('1 country or territory');
    // YuhAtlas (MVP2): the place's own page first, then its everyday life plays in Discover.
    fireEvent.click(screen.getByTestId('country-GH'));
    expect((await screen.findByTestId('country-name')).textContent).toBe('Ghana');
    expect(screen.getByTestId('country-overview').textContent).toContain('Languages:');
    expect(screen.getByTestId('country-time').textContent).toMatch(/Local time: /);
    fireEvent.click(screen.getByTestId('country-everyday'));
    await waitFor(() => expect(api.calls.some((c) => c.path.startsWith('/v1/videos/sets') && c.path.includes('kind=country&country=GH'))).toBe(true));
    expect(device.pathNow).toBe('/discover');
  });

  it('shows the greeting as the heading and the bar title only once the greeting scrolls away (decision 11)', async () => {
    await signedIn(() => undefined, 'YuhWorld');
    await screen.findByTestId('home-passport-empty');
    const title = () => getComputedStyle(screen.getByTestId('screen-title')).opacity;
    await waitFor(() => expect(title()).toBe('0'));
    const page = screen.getByTestId('world');
    Object.defineProperty(page, 'scrollTop', { value: 600, configurable: true });
    fireEvent.scroll(page);
    await waitFor(() => expect(title()).toBe('1'));
  });
});

describe('Keep ups', () => {
  it('shows calls, messages, the people you keep up with and how many keep up with you, only from 5', async () => {
    await signedIn((api) => {
      api.keeping = [{ userId: 'usr_m', displayName: 'Maria', username: 'maria.salvador' }];
      api.withYou = 12;
    }, 'Keep ups');
    // The Keep ups tab loads when first opened; on a busy CI machine that takes longer than the default second.
    const keepups = await screen.findByTestId('keepups', {}, { timeout: 5000 });
    expect(screen.getByText('Live calls and invites')).toBeTruthy();
    expect(screen.getByText('Messages')).toBeTruthy();
    // YuhHome stays open under its tab and shows Maria's YuhYarn too: look inside Keep ups only.
    expect(await within(keepups).findByText('Maria')).toBeTruthy();
    expect(screen.getByTestId('yarns-usr_m').textContent).toContain('See Maria’s YuhYarns');
    expect(screen.getByTestId('keepups-with-you').textContent).toContain('12 people keep up with you. Only you see this.');
  });

  it('never shows a count under 5', async () => {
    await signedIn(() => undefined, 'Keep ups');
    expect(await screen.findByTestId('keepups-none')).toBeTruthy();
    expect(screen.getByTestId('keepups-with-you').textContent).toContain('Once 5 or more people keep up with you');
  });
});

describe('Discover top (owner, 2026-12-08)', () => {
  it('opens on Glints while no drops exist in the country, and Drops still says honestly there are none (owner, 2026-12-10)', async () => {
    await signedIn((api) => {
      api.keeping = [{ userId: 'usr_m', displayName: 'Maria', username: 'maria.salvador' }];
    }, undefined, '/discover');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Glints, 2 of 3' }).getAttribute('aria-selected')).toBe('true'));
    expect(screen.queryByTestId('drops-empty')).toBeNull();
    expect(screen.getByRole('button', { name: 'Post your YuhYarn' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Maria’s YuhYarns' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('side-drops'));
    await screen.findByTestId('drops-empty');
    expect(screen.getByText(/YuhHop, YuhPub, YuhGo and G.YuhGo/)).toBeTruthy();
  });

  it('opens on Drops once drops exist, and remembers Glints once chosen', async () => {
    const { device } = await signedIn((api) => {
      api.dropsAvailable = true;
    }, undefined, '/discover');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Drops, 1 of 3' }).getAttribute('aria-selected')).toBe('true'));
    fireEvent.click(screen.getByTestId('side-glints'));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Glints, 2 of 3' }).getAttribute('aria-selected')).toBe('true'));
    await waitFor(() => expect(device.prefsMap.get('yuh_prefs') ?? '').toContain('"discoverSide":"glints"'));
  });

  it('opens YuhMarket by its address, with Back to YuhHome', async () => {
    // The test window has no width, so YuhHome draws its smallest top (the emblem, the bell and search; YuhMarket is in
    // Search and YuhVids there): the address opens it the same way.
    const { device } = await signedIn(() => undefined, undefined, '/market');
    expect(await screen.findByTestId('market-query', {}, { timeout: 5000 })).toBeTruthy();
    expect(device.pathNow).toBe('/market');
    fireEvent.click(screen.getByRole('button', { name: 'Back to YuhHome' }));
    await waitFor(() => expect(device.pathNow).toBe('/home'));
  }, 15000);
});

describe('status bar mood (decision 15)', () => {
  it('shows light icons over the dark stage on Discover in both themes, and the theme\'s own elsewhere', () => {
    expect(statusBarStyle('light', true)).toBe('light');
    expect(statusBarStyle('dark', true)).toBe('light');
    expect(statusBarStyle('light', false)).toBe('dark');
    expect(statusBarStyle('dark', false)).toBe('light');
  });
});
