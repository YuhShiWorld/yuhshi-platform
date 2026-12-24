/**
 * YuhHop's places across YuhShi (open build list B9): "Meet someone from <country> now" starts YuhHop with that
 * country chosen; the choice can be changed or set back to Anywhere; the queue is sent only that country; never your
 * own country; nothing connects before Meet someone now.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { App } from '../src/App';
import { canMeetFrom, hopCountries, meetFrom } from '../src/calls/meet-now';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  meetFrom(null);
});

async function openHop() {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  api.nowOpen = true;
  const device = fakeDevice(api, { path: '/now', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  render(<App platform={device} />);
  await screen.findByTestId('now-start');
  return { api };
}
const queued = (api: ReturnType<typeof fakeApi>) => api.calls.filter((c) => c.path === '/v1/now/queue' && c.method === 'POST');

describe('Meet someone from a country now', () => {
  it('opens YuhHop with the country chosen and meets only someone from there', async () => {
    meetFrom('BR');
    const { api } = await openHop();
    expect(screen.getByTestId('now-start-title').textContent).toBe('Meet someone from Brazil');
    expect(queued(api)).toHaveLength(0);
    fireEvent.click(screen.getByTestId('now-start'));
    expect((await screen.findByTestId('now-choices-from-menu')).textContent).toContain('Brazil');
    fireEvent.click(screen.getByTestId('now-confirm-start'));
    await waitFor(() => expect(queued(api)[0]?.body).toMatchObject({ countries: ['BR'] }));
  });

  it('starts from Anywhere every other time', async () => {
    const { api } = await openHop();
    expect(screen.getByTestId('now-start-title').textContent).toBe('Meet someone new');
    fireEvent.click(screen.getByTestId('now-start'));
    expect((await screen.findByTestId('now-choices-from-menu')).textContent).toContain('Anywhere');
    fireEvent.click(screen.getByTestId('now-confirm-start'));
    await waitFor(() => expect(queued(api)[0]?.body).toMatchObject({ countries: [] }));
  });

  it('never offers your own country, and refuses anything that is not a country', () => {
    expect(canMeetFrom('GH', 'GH')).toBe(false);
    expect(canMeetFrom('BR', 'GH')).toBe(true);
    expect(canMeetFrom('brazil', 'GH')).toBe(false);
    expect(canMeetFrom(null, 'GH')).toBe(false);
    meetFrom('nowhere');
    expect(hopCountries(null)).toEqual([]);
    expect(hopCountries('BR')).toEqual(['BR']);
  });

  it('has one row for every place, so every place says the same and opens YuhHop the same way', () => {
    const row = readFileSync(join(__dirname, '..', 'src', 'calls', 'MeetNow.tsx'), 'utf8');
    expect(row).toMatch(/export function MeetSomeoneNow/);
    expect(row).toMatch(/meetFrom\(country\)/);
    expect(row).toMatch(/canMeetFrom\(country, own\)/);
  });
});
