/**
 * Save to a list (owner, 2026-12-17) and YouTube-size buttons: Watch later, Favourites and your own lists in Profile,
 * New list with Public or Private, list settings; YuhSave opens Save to; small buttons are 36 high and Keep up changes
 * once tapped.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { control, lightTheme } from '@yuhshi/tokens';
import { buttonHeight, buttonReach, selectedColors } from '@yuhshi/ui';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const src = (p: string) => readFileSync(resolve(__dirname, '../src', p), 'utf8');

async function openProfile() {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('tab-bar');
  fireEvent.click(screen.getByTestId('tab-profile'));
  await screen.findByTestId('profile-lists');
  return api;
}

describe('lists in Profile', () => {
  it('shows Watch later and Favourites, and makes a public list through the outbox', async () => {
    const api = await openProfile();
    await waitFor(() => expect(screen.getByTestId('profile-lists-row-1').textContent).toContain('2 videos'));
    expect(screen.getByTestId('profile-lists-row-0').textContent).toContain('Watch later');
    expect(screen.getByTestId('profile-lists-row-1').textContent).toContain('Favourites');
    fireEvent.click(screen.getByTestId('profile-lists-new-open'));
    fireEvent.change(screen.getByTestId('profile-lists-new-name'), { target: { value: 'Road trips' } });
    fireEvent.click(screen.getByTestId('profile-lists-new-who-public'));
    fireEvent.click(screen.getByTestId('profile-lists-new-make'));
    await waitFor(() => expect(api.ops.some((o) => o.type === 'list.created')).toBe(true));
    const made = api.ops.find((o) => o.type === 'list.created') as unknown as { payload: { name: string; visibility: string; list: string } };
    expect(made.payload).toMatchObject({ name: 'Road trips', visibility: 'public' });
    expect(made.payload.list).toMatch(/^svl_/);
    expect(screen.getByTestId('profile-lists-row-2').textContent).toContain('Road trips');
  });

  it('keeps Watch later private: its settings offer no Public', async () => {
    await openProfile();
    fireEvent.click(await screen.findByTestId('profile-lists-settings-0'));
    await screen.findByTestId('list-settings');
    expect(screen.queryByTestId('list-settings-who')).toBeNull();
    expect(screen.getByTestId('list-settings').textContent).toContain('only ever for you');
  });
});

describe('YuhSave and buttons', () => {
  it('opens Save to from the rail: Save to phone, then the lists, with New list', () => {
    const d = src('screens/Discover.tsx');
    expect(d).toMatch(/setSheet\('save'\)/);
    expect(d).toMatch(/<SaveToSheet videoId=\{item\.id\}/);
    const l = src('components/Lists.tsx');
    expect(l.indexOf('lists.toPhone')).toBeLessThan(l.indexOf('mine.lists.map'));
    expect(l).toMatch(/list\.saved/);
  });

  it('makes small buttons YouTube size, 36 high with a 44 touch area, and Keep up quiet once on', () => {
    expect(control.heightSmall).toBe(36);
    expect(buttonHeight.sm + 2 * buttonReach.sm).toBeGreaterThanOrEqual(44);
    expect(selectedColors(lightTheme).background).toBe(lightTheme.background.secondary);
    for (const f of ['components/VideoDetails.tsx', 'components/Mentions.tsx']) {
      const s = src(f);
      // Keep up is the main button and is marked on once tapped, so it turns quiet like YouTube's Subscribed.
      expect(s).toMatch(/variant="primary"[\s\S]{0,400}selected=\{(p\.keeping|keeping)\}/);
    }
  });
});
