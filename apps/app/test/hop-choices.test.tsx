/**
 * YuhHop choices (owner, 2026-12-10): from ＋ the choices, finding someone, the call and Next all stay inside ＋
 * ("YuhHop in World works in World, YuhHop in + works in +"); only when the call is over does the person go to
 * YuhHop in World. In both places the choices are asked before every YuhHop, filled in from
 * last time, and nothing connects before Meet someone now. Gender choices show only where the switch is on.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice, CALL_WAIT } from './fakes';

afterEach(cleanup);

type Opts = { ageChecked?: boolean; nowOpen?: boolean; gender?: boolean; match?: boolean; prefs?: Record<string, unknown>; path?: string };

async function start(opts: Opts = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = opts.ageChecked ?? true;
  api.nowOpen = opts.nowOpen ?? true;
  api.nowGenderOpen = opts.gender ?? false;
  api.nowMatch = opts.match ?? false;
  const prefs: Record<string, string> = { yuh_lang: 'en', yuh_country: 'NG' };
  if (opts.prefs) prefs.yuh_prefs = JSON.stringify(opts.prefs);
  const device = fakeDevice(api, { path: opts.path ?? '/', prefs });
  render(<App platform={device} />);
  await screen.findByTestId('tab-bar');
  return { api, device };
}

async function openLive(opts: Opts = {}) {
  const r = await start(opts);
  fireEvent.click(screen.getByTestId('tab-create'));
  await screen.findByTestId('create');
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })));
  await screen.findByTestId('create-live');
  return r;
}

const queued = (api: ReturnType<typeof fakeApi>) => api.calls.filter((c) => c.path === '/v1/now/queue' && c.method === 'POST');

describe('YuhHop from ＋', () => {
  it('shows the choices inside the box, filled in from last time, and connects nothing before Meet someone now', async () => {
    const { api, device } = await openLive({ prefs: { nowLearning: 'pt' } });
    await screen.findByTestId('create-live-now-choices');
    expect(queued(api)).toHaveLength(0);
    fireEvent.click(screen.getByTestId('create-live-now'));
    await screen.findByTestId('create-live-now-finding');
    await waitFor(() => expect(queued(api)[0]?.body).toMatchObject({ wants: 'anyone', learning: 'pt' }));
    // Still finding: the box stays, nothing jumps to World.
    expect(screen.getByTestId('create-live')).toBeTruthy();
    expect(device.pathNow).not.toBe('/now');
  });

  it('runs the whole call inside ＋, never jumping to YuhHop in World while it lasts (owner, 2026-12-10)', async () => {
    const { device } = await openLive({ match: true });
    await screen.findByTestId('create-live-now-choices');
    const before = device.pathNow;
    fireEvent.click(screen.getByTestId('create-live-now'));
    expect(await screen.findByTestId('now-call', undefined, CALL_WAIT)).toBeTruthy();
    expect(device.pathNow).toBe(before);
    expect(device.pathNow).not.toBe('/now');
    expect(screen.getByTestId('create')).toBeTruthy();
  });

  it('Next asks the choices again inside ＋, then goes round the same cycle', async () => {
    const { api, device } = await openLive({ match: true });
    await screen.findByTestId('create-live-now-choices');
    fireEvent.click(screen.getByTestId('create-live-now'));
    await screen.findByTestId('now-call', undefined, CALL_WAIT);
    fireEvent.click(screen.getByTestId('now-next'));
    await waitFor(() => expect(screen.queryByTestId('now-call')).toBeNull());
    // Back in the ＋ box with the choices asked again; nothing connects until Meet someone now.
    expect(await screen.findByTestId('create-live-now-choices')).toBeTruthy();
    expect(device.pathNow).not.toBe('/now');
    const n = queued(api).length;
    await new Promise((r) => setTimeout(r, 50));
    expect(queued(api)).toHaveLength(n);
    // Free: one short ad between matches when there is one; with none, finding goes on at once, still inside ＋.
    fireEvent.click(screen.getByTestId('create-live-now'));
    await waitFor(() => expect(api.calls.some((c) => c.path === '/v1/ads/one' && (c.body as { place?: string }).place === 'hop')).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('now-ad')).toBeNull());
    expect(screen.getByTestId('create-live')).toBeTruthy();
  });

  it('lets you Keep up with the other person once both pictures are clear, privately (owner, 2026-12-10)', async () => {
    const { api } = await openLive({ match: true });
    await screen.findByTestId('create-live-now-choices');
    fireEvent.click(screen.getByTestId('create-live-now'));
    await screen.findByTestId('now-call', undefined, CALL_WAIT);
    expect(screen.queryByTestId('now-keep-up')).toBeNull();
    fireEvent.click(screen.getByTestId('now-ready'));
    fireEvent.click(await screen.findByTestId('now-keep-up', {}, { timeout: 3000 }));
    expect(screen.getByTestId('now-keep-up').textContent).toContain('Keeping up');
    await waitFor(() => expect(api.ops.some((o) => o.type === 'keep_up.started' && (o as { payload?: { creator?: string } }).payload?.creator === 'usr_x1')).toBe(true));
  });

  it('goes to YuhHop in World only once the call is over', async () => {
    const { device } = await openLive({ match: true });
    await screen.findByTestId('create-live-now-choices');
    fireEvent.click(screen.getByTestId('create-live-now'));
    await screen.findByTestId('now-call', undefined, CALL_WAIT);
    fireEvent.click(screen.getByTestId('now-end'));
    await waitFor(() => expect(device.pathNow).toBe('/now'));
    expect(screen.queryByTestId('now-call')).toBeNull();
  });

  it('shows no gender choices where the switch is off, and shows them where it is on', async () => {
    await openLive();
    await screen.findByTestId('create-live-now-choices');
    expect(screen.queryByTestId('create-live-now-choices-wants-menu')).toBeNull();
    expect(screen.queryByTestId('create-live-now-choices-gender-menu')).toBeNull();
    expect(screen.getByTestId('create-live-now-choices-learning-menu')).toBeTruthy();
    cleanup();
    await openLive({ gender: true });
    expect(await screen.findByTestId('create-live-now-choices-wants-menu')).toBeTruthy();
    expect(screen.getByTestId('create-live-now-choices-gender-menu')).toBeTruthy();
  });

  it('asks for the age check in the box itself', async () => {
    const { device } = await openLive({ ageChecked: false });
    await screen.findByTestId('create-live-now-age-note');
    expect(screen.queryByTestId('create-live-now-choices')).toBeNull();
    fireEvent.click(screen.getByTestId('create-live-now-age'));
    await waitFor(() => expect(device.pathNow).toContain('age'));
  });

  it('says in the box when YuhHop is not open in the country', async () => {
    const { api } = await openLive({ nowOpen: false });
    await screen.findByTestId('create-live-now-closed-note');
    expect(screen.getByTestId('create-live-now-closed').textContent).toContain('Not open in your country yet');
    expect(queued(api)).toHaveLength(0);
  });
});

describe('YuhHop in World', () => {
  it('asks the choices every time before connecting', async () => {
    const { api } = await start({ path: '/now', prefs: { nowLearning: 'pt' } });
    fireEvent.click(await screen.findByTestId('now-start'));
    await screen.findByTestId('now-choices');
    expect(queued(api)).toHaveLength(0);
    fireEvent.click(screen.getByTestId('now-confirm-start'));
    await screen.findByTestId('now-finding');
    await waitFor(() => expect(queued(api)[0]?.body).toMatchObject({ learning: 'pt' }));
    fireEvent.click(screen.getByTestId('now-cancel'));
    fireEvent.click(await screen.findByTestId('now-start'));
    expect(await screen.findByTestId('now-choices')).toBeTruthy();
  });
});
