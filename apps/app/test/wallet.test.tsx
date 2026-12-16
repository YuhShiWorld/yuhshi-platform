/** YuhWallet in the app (MVP2 section 9; owner 2026-12-16; registers/points.v1.json). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

async function openWallet(setup: (api: ReturnType<typeof fakeApi>) => void = () => undefined) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  setup(api);
  render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('tab-bar');
  fireEvent.click(screen.getByTestId('tab-profile'));
  fireEvent.click(await screen.findByTestId('open-wallet'));
  await screen.findByTestId('wallet-balance');
  return api;
}

describe('YuhWallet', () => {
  it('shows the points as spending only, the week without streaks, how to earn and what changed', async () => {
    await openWallet();
    expect(screen.getByTestId('wallet-spending').textContent).toBe('360');
    expect(screen.getByTestId('wallet-split').textContent).toContain('All for spending');
    expect(screen.getByTestId('wallet-week').textContent).toBe('This week: 2 of 3 days. Open YuhShi on 3 days to earn 50.');
    expect(screen.getByTestId('wallet-rule-age-check').textContent).toContain('done');
    expect(screen.getByTestId('wallet-rule-yuhgo-10-minutes').textContent).toContain('40 of 200 today');
    expect(screen.getByTestId('wallet-rule-report-confirmed').textContent).toContain('up to 5 a month');
    expect(screen.getByTestId('wallet-rules-note').textContent).toContain('1,000 YuhPoints are worth $1');
    expect(screen.getByTestId('wallet-line-pts_1').textContent).toContain('+200');
    expect(screen.queryByTestId('wallet-age-first')).toBeNull();
  });

  it('asks for the age check before anything is earned, and names cashable points apart', async () => {
    await openWallet((a) => {
      a.wallet = { ...a.wallet, canEarn: false, spending: 0, cashable: 900, history: [] };
    });
    expect(screen.getByTestId('wallet-age-first').textContent).toContain('Finish the age check');
    expect(screen.getByTestId('wallet-split').textContent).toBe('0 for spending · 900 from paid gifts, which can be cashed out on Pro and above');
    expect(screen.getByTestId('wallet-empty')).toBeTruthy();
  });
});
