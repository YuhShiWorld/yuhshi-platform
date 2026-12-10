/**
 * Live direct start (owner, 2026-12-10): Meet someone now in the ＋ Create Live sheet starts finding someone straight
 * away, with no second Start on the YuhNow page. The first time, the YuhNow page is the introduction and its Start goes
 * straight in; the sheet shows the honest state when the age check is needed or YuhNow isn't open in the country.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

async function openLive(opts: { ageChecked?: boolean; nowOpen?: boolean; prefs?: Record<string, unknown> } = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = opts.ageChecked ?? true;
  api.nowOpen = opts.nowOpen ?? true;
  const prefs: Record<string, string> = { yuh_lang: 'en', yuh_country: 'NG' };
  if (opts.prefs) prefs.yuh_prefs = JSON.stringify(opts.prefs);
  const device = fakeDevice(api, { path: '/', prefs });
  render(<App platform={device} />);
  await screen.findByTestId('tab-bar');
  fireEvent.click(screen.getByTestId('tab-create'));
  await screen.findByTestId('create');
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })));
  await screen.findByTestId('create-live');
  return { api, device };
}

const queued = (api: ReturnType<typeof fakeApi>) => api.calls.filter((c) => c.path === '/v1/now/queue' && c.method === 'POST');

describe('Live direct start', () => {
  it('starts finding someone in one tap once the introduction was seen, with the kept choices', async () => {
    const { api, device } = await openLive({ prefs: { nowIntroSeen: true, nowLearning: 'pt' } });
    fireEvent.click(await screen.findByTestId('create-live-now'));
    await screen.findByTestId('now-finding');
    expect(device.pathNow).toBe('/now');
    expect(screen.queryByTestId('now-start')).toBeNull();
    await waitFor(() => expect(queued(api)[0]?.body).toMatchObject({ wants: 'anyone', learning: 'pt' }));
  });

  it('the first time, shows the introduction once and its Start goes straight in', async () => {
    const { api, device } = await openLive();
    fireEvent.click(await screen.findByTestId('create-live-now'));
    fireEvent.click(await screen.findByTestId('now-start'));
    await screen.findByTestId('now-finding');
    expect(queued(api).length).toBeGreaterThan(0);
    expect(JSON.parse(device.prefsMap.get('yuh_prefs') ?? '{}')).toMatchObject({ nowIntroSeen: true });
  });

  it('asks for the age check on the sheet itself', async () => {
    const { device } = await openLive({ ageChecked: false, prefs: { nowIntroSeen: true } });
    await screen.findByTestId('create-live-now-age-note');
    expect(screen.queryByTestId('create-live-now')).toBeNull();
    fireEvent.click(screen.getByTestId('create-live-now-age'));
    await waitFor(() => expect(device.pathNow).not.toBe('/'));
    expect(screen.queryByTestId('now-finding')).toBeNull();
  });

  it('says on the sheet when YuhNow is not open in the country, with no way into a page that cannot start', async () => {
    const { api } = await openLive({ nowOpen: false, prefs: { nowIntroSeen: true } });
    await screen.findByTestId('create-live-now-closed-note');
    const button = screen.getByTestId('create-live-now-closed');
    expect(button.textContent).toContain('Not open in your country yet');
    fireEvent.click(button);
    expect(screen.getByTestId('create')).toBeTruthy();
    expect(queued(api)).toHaveLength(0);
  });
});
