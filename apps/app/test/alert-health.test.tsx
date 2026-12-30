/** NOTICE 55 to 57: do alerts reach this device, a real test, and alerts that stopped, said once. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@yuhshi/i18n';
import { notice as N } from '@yuhshi/registers/notice';
import { pushPrefs } from '@yuhshi/registers/push';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

let state = 'on';
let arrived: ((id?: string) => void) | null = null;
vi.mock('../src/push', async (real) => ({ ...(await real<object>()), pushState: async () => state, pushOff: async () => undefined, onAlerts: (_t: unknown, _a: unknown, came: typeof arrived) => ((arrived = came), () => undefined) }));
beforeEach(() => void (state = 'on'));
afterEach(cleanup);

function open(path: string, own: object = {}, health: object = {}) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG', yuh_prefs: JSON.stringify(own) } });
  const was = device.fetch;
  const sent: string[] = [];
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    const at = String(url).replace(/^https:\/\/[^/]+/, '');
    const json = (d: object) => Promise.resolve(new Response(JSON.stringify({ ok: true, ...d }), { status: 200, headers: { 'content-type': 'application/json' } }));
    if (init?.method === 'POST') sent.push(at);
    if (at === '/v1/notifications') return json({ unread: 0, items: [] });
    if (at === '/v1/me/push/health') return json({ here: true, reachedAt: '2026-12-25T09:00:00.000Z', quiet: false, quietUntil: null, mode: 'important', full: false, ...health });
    if (at === '/v1/me/push/test') return json({});
    if (at === '/v1/me/notification-settings') return json({ settings: {} });
    if (at.startsWith('/v1/me/push')) return json({ key: 'BA', shared: false, letter: 'on', prefs: pushPrefs({}), devices: state === 'on' ? [{ id: 'd', kind: 'web', name: 'Chrome', here: true }] : [] });
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  return { sent, kept: () => JSON.parse(device.prefs.get('yuh_prefs') ?? '{}') as { alerts?: { on?: boolean; told?: boolean; seen?: number } } };
}

describe('this device’s own sound, heard from the next room', () => {
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const begin = async () => {
    const t = open('/settings/notifications/sounds');
    fireEvent.click(await screen.findByTestId('tones-calls'));
    fireEvent.click(await screen.findByTestId('room-open'));
    const start = await screen.findByTestId('room-start');
    vi.useFakeTimers();
    await act(async () => void fireEvent.click(start));
    expect(t.sent).not.toContain('/v1/me/push/test');
    await pass(10_100);
    expect(t.sent.filter((x) => x === '/v1/me/push/test')).toHaveLength(1);
    return t;
  };
  afterEach(() => void vi.useRealTimers());
  it('is tried with a real alert, and asked about only once it came', async () => {
    await begin();
    act(() => arrived!('ntf_1'));
    await pass(4000);
    expect(screen.queryByTestId('room-yes')).toBeNull();
    act(() => arrived!('test'));
    await pass(4000);
    await act(async () => void fireEvent.click(screen.getByTestId('room-yes')));
    expect(screen.getByTestId('room-good').textContent).toContain('This device’s own sound');
  });
  it('says so when the alert never came, instead of asking what nobody could hear', async () => {
    await begin();
    await pass(N.health.testWaitSeconds * 1000 + 100);
    expect(screen.getByTestId('room-problem').textContent).toContain('didn’t arrive');
    expect(screen.queryByTestId('room-yes')).toBeNull();
  });
});

describe('Do alerts reach this device?', () => {
  it('says arrived only when it came, and works only when the person saw it', async () => {
    const t = open('/settings/notifications');
    fireEvent.click(await screen.findByTestId('push-test'));
    await screen.findByTestId('health-test-waiting');
    expect(t.sent.filter((s) => s === '/v1/me/push/test')).toHaveLength(1);
    // Another alert is not the test.
    act(() => arrived!('ntf_1'));
    expect(screen.getByTestId('health-test-waiting')).toBeTruthy();
    act(() => arrived!('test'));
    fireEvent.click(await screen.findByTestId('health-yes'));
    await screen.findByTestId('health-test-seen');
    expect(t.kept().alerts?.seen).toBeGreaterThan(0);
    expect(screen.queryByTestId(/^fix-/)).toBeNull();
  });
  it('shows where to look when it came but was not seen', async () => {
    open('/settings/notifications');
    fireEvent.click(await screen.findByTestId('push-test'));
    await screen.findByTestId('health-test-waiting');
    act(() => arrived!('test'));
    fireEvent.click(await screen.findByTestId('health-no'));
    expect((await screen.findByTestId(/^fix-notSeen-/)).textContent).toContain('1.');
  });
  it('says what holds alerts back now', async () => {
    open('/settings/notifications', {}, { quiet: true, quietUntil: '2026-12-26T06:00:00.000Z', mode: 'calls', full: true });
    fireEvent.click(await screen.findByTestId('push-health'));
    const said = (await screen.findByTestId('health-held')).textContent!;
    expect(said).toContain('Quiet hours until');
    expect(said).toContain('Only calls and safety');
    expect(said).toContain('The most alerts for one day');
  });
  it('shows the steps for this browser when alerts are blocked', async () => {
    state = 'blocked';
    open('/settings/notifications');
    fireEvent.click(await screen.findByTestId('push-health'));
    await screen.findByTestId(/^fix-blocked-/);
    expect(screen.queryByTestId('health-send')).toBeNull();
  });
  it('notices that alerts were blocked or allowed beside the address, without a reload', async () => {
    open('/settings/notifications');
    fireEvent.click(await screen.findByTestId('push-health'));
    await screen.findByTestId('health-reach');
    state = 'blocked';
    act(() => void window.dispatchEvent(new Event('focus')));
    await screen.findByTestId(/^fix-blocked-/);
    state = 'on';
    act(() => void window.dispatchEvent(new Event('focus')));
    await screen.findByTestId('health-send');
  });
  it('has words for every step', () => {
    const words = en as Record<string, string>;
    for (const kind of ['blocked', 'notSeen'] as const) for (const [way, p] of Object.entries(N.health[kind])) p.forEach((_, i) => expect(words[`health.${kind}.${way}.${i + 1}`], `${way} ${i + 1}`).toBeTruthy());
  });
});

describe('alerts that stopped', () => {
  it('are said once, at the top of Notifications', async () => {
    state = 'off';
    const t = open('/notifications', { alerts: { on: true }, pushAsked: true });
    fireEvent.click(await screen.findByTestId('alerts-stopped-leave'));
    await waitFor(() => expect(screen.queryByTestId('alerts-stopped')).toBeNull());
    expect(t.kept().alerts?.told).toBe(true);
  });
  it('are not said when the person switched them off, nor when they still work', async () => {
    state = 'off';
    open('/notifications', { alerts: { on: false }, pushAsked: true });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByTestId('alerts-stopped')).toBeNull();
    cleanup();
    state = 'on';
    open('/notifications', { alerts: { on: true }, pushAsked: true });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByTestId('alerts-stopped')).toBeNull();
  });
  it('switching them off here is remembered', async () => {
    const t = open('/settings/notifications');
    await screen.findByTestId('push-health');
    await waitFor(() => expect(t.kept().alerts?.on).toBe(true));
    fireEvent.click(screen.getByText('Turn off alerts'));
    await waitFor(() => expect(t.kept().alerts?.on).toBe(false));
  });
});
