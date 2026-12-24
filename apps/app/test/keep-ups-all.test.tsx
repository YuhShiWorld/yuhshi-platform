/** Settings › Notifications › Keep ups and what YuhAssist can fill in (Keep up settings, improvements 7, 9 and 12). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { newKeepUp } from '@yuhshi/registers/keepup';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const NAMES = ['Zuri', 'Ama', 'Kwame', 'Lucía'];
function open(path: string) {
  const api = fakeApi();
  api.signedIn = true;
  api.keeping = NAMES.map((n) => ({ userId: `usr_${n}`, displayName: n, username: n.toLowerCase() }));
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const json = (d: object) => new Response(JSON.stringify({ ok: true, ...d }), { status: 200, headers: { 'content-type': 'application/json' } });
  let prefs: Record<string, unknown> = { quiet: null, names: true, sounds: true, roundUpHour: 18, start: null, saverRoundUps: false, holidayUntil: null };
  const was = device.fetch;
  device.fetch = ((url: string, init?: RequestInit) => {
    const p = String(url).replace('https://app.yuhshi.com', '');
    if (p === '/v1/me/keep-up-settings') return Promise.resolve(json({ settings: [{ target: 'person', targetId: 'usr_Kwame', setting: { ...newKeepUp('person'), level: 'nothing' } }] }));
    if (p === '/v1/me/push' || p === '/v1/me/push/prefs') {
      if (init?.body) prefs = { ...prefs, ...JSON.parse(String(init.body)) };
      return Promise.resolve(json({ key: 'BA', shared: false, prefs, devices: [] }));
    }
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  return { api, prefs: () => prefs, device };
}
const rows = () => [...document.querySelectorAll('[data-testid^="keep-all-usr_"]')].map((e) => e.textContent);

describe('every Keep up in one place', () => {
  it('lists everyone A to Z with what is heard, and keeps your own start', async () => {
    const t = open('/settings/notifications/keep-ups');
    await screen.findByTestId('keep-all-usr_Ama');
    expect(rows().map((r) => r!.replace(/^[A-Z]{1,2}(?=[A-Z])/, ''))).toEqual(['AmaThe essentials', 'KwameNothing', 'LucíaThe essentials', 'ZuriThe essentials']);
    fireEvent.click(screen.getByTestId('keep-all-start-menu'));
    fireEvent.click(await screen.findByTestId('keep-all-start-weekly'));
    await waitFor(() => expect(t.prefs().start).toBe('weekly'));
    expect(JSON.parse(t.device.prefsMap.get('yuh_prefs') ?? '{}').keepUpStart ?? 'weekly').toBe('weekly');
    fireEvent.click(screen.getByTestId('keep-all-saver'));
    await waitFor(() => expect(t.prefs().saverRoundUps).toBe(true));
  });
  it('changes several at once, and Undo puts each one back as it was', async () => {
    open('/settings/notifications/keep-ups');
    fireEvent.click(await screen.findByTestId('keep-all-many'));
    fireEvent.click(screen.getByTestId('keep-all-usr_Ama'));
    fireEvent.click(screen.getByTestId('keep-all-usr_Kwame'));
    fireEvent.click(screen.getByTestId('keep-all-change'));
    fireEvent.click(await screen.findByTestId('keep-all-to-live-only'));
    await waitFor(() => expect(screen.getByTestId('keep-all-usr_Kwame').textContent).toContain('Live and calls only'));
    expect(screen.getByTestId('keep-all-usr_Zuri').textContent).toContain('The essentials');
    fireEvent.click(screen.getByTestId('keep-all-undo-undo'));
    expect(screen.getByTestId('keep-all-usr_Kwame').textContent).toContain('Nothing');
    expect(screen.getByTestId('keep-all-usr_Ama').textContent).toContain('The essentials');
  });
  it('YuhAssist fills in the choice; nothing is kept until the person keeps it', async () => {
    const t = open('/assist');
    await screen.findByTestId('assist');
    await waitFor(() => expect(t.api.calls.some((c) => c.path === '/v1/me/keep-up')).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    fireEvent.change(screen.getByTestId('assist-words'), { target: { value: 'Notify me only when Ama goes live' } });
    fireEvent.click(screen.getByTestId('assist-send'));
    fireEvent.click(await screen.findByTestId('assist-keep-open'));
    expect(await screen.findByTestId('keepup-proposed')).toBeTruthy();
    expect(t.api.ops.some((o) => o.type === 'keep_up.settings_set')).toBe(false);
    fireEvent.click(screen.getByTestId('keepup-keep'));
    await waitFor(() => expect(t.api.ops.some((o) => o.type === 'keep_up.settings_set')).toBe(true));
  });
});
