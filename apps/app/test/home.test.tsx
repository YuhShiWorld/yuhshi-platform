/**
 * Home in the Hybrid Premium Layout V1 (owner, 2026-12-08): only real things, honest empties, YuhShi's own flags.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { partOfDay, passportCountries, waitingFor } from '../src/screens/Home';
import { statusBarStyle } from '../src/mood';
import type { ExchangeView } from '../src/screens/Yuhshi';
import { fakeApi, fakeDevice } from './fakes';

const person = (name: string, country: string) => ({ userId: `usr_${name}`, displayName: name, username: name.toLowerCase(), country });
const exchange = (id: string, over: Partial<ExchangeView>): ExchangeView => ({
  id, status: 'active', role: 'asker', length: 'mini', matching: 'surprise-me', prompt: null, dueAt: '2026-12-10T10:00:00.000Z',
  partner: null, turns: [], next: null, keepInTouch: { mine: false, mutual: false }, ...over,
});

afterEach(cleanup);

describe('Home helpers', () => {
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
});

async function home(setup: (api: ReturnType<typeof fakeApi>) => void) {
  const api = fakeApi();
  api.signedIn = true;
  setup(api);
  render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('tab-bar');
  // A fresh start opens Watch; Home is the first button of the bar.
  if (!screen.queryByTestId('home')) fireEvent.click(screen.getByRole('tab', { name: /^Home/ }));
  await screen.findByTestId('home');
  return api;
}

describe('Home', () => {
  it('greets by display name, shows what is waiting, the Passport with flags and the people kept up with', async () => {
    await home((api) => {
      api.exchanges = [exchange('x1', { next: 'try', partner: person('Tunde', 'NG') })];
      api.stamps = [
        { country: 'NG', kind: 'exchange', awardedAt: '2026-11-01T10:00:00.000Z' },
        { country: 'PH', kind: 'exchange', awardedAt: '2026-12-02T10:00:00.000Z' },
      ];
      api.keeping = [{ userId: 'usr_m', displayName: 'Maria', username: 'maria.salvador' }];
    });
    expect(screen.getByTestId('home-greeting').textContent).toMatch(/^Good (morning|afternoon|evening), Ama$/);
    expect(await screen.findByText('Tunde · Nigeria')).toBeTruthy();
    expect(screen.getByText('Your turn: try what they shared')).toBeTruthy();
    expect((await screen.findByTestId('home-countries')).textContent).toBe('2 of 195 countries');
    expect(screen.getByTestId('home-flag-PH')).toBeTruthy();
    expect(screen.getByText(/^Latest stamp: (the )?Philippines/)).toBeTruthy();
    expect(await screen.findByText('Maria')).toBeTruthy();
    expect(screen.getByTestId('home-keepups-watch')).toBeTruthy();
  });

  it('says what comes next when nothing is there yet, without inventing anything', async () => {
    await home(() => undefined);
    expect(await screen.findByTestId('home-passport-empty')).toBeTruthy();
    expect(await screen.findByTestId('home-keepups-none')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Waiting for you')).toBeNull());
    expect(screen.getByTestId('home-start-yuhshi')).toBeTruthy();
  });

  it('shows the greeting as the heading and the bar title only once the greeting scrolls away (decision 11)', async () => {
    await home(() => undefined);
    await screen.findByTestId('home-passport-empty');
    const title = () => getComputedStyle(screen.getByTestId('screen-title')).opacity;
    await waitFor(() => expect(title()).toBe('0'));
    const page = screen.getByTestId('home');
    Object.defineProperty(page, 'scrollTop', { value: 600, configurable: true });
    fireEvent.scroll(page);
    await waitFor(() => expect(title()).toBe('1'));
  });
});

describe('status bar mood (decision 15)', () => {
  it('shows light icons over the dark stage on Watch in both themes, and the theme\'s own elsewhere', () => {
    expect(statusBarStyle('light', true)).toBe('light');
    expect(statusBarStyle('dark', true)).toBe('light');
    expect(statusBarStyle('light', false)).toBe('dark');
    expect(statusBarStyle('dark', false)).toBe('light');
  });
});
