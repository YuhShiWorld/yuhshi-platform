/** Keep up with more than people: the one list, the choices for each, starting and stopping (Keep up settings, section 1). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { isStopped, push, THINGS } from '@yuhshi/registers/push';
import { words } from '@yuhshi/i18n';
import { App } from '../src/App';
import { settingOf } from '../src/components/KeepUp';
import { THING_ICONS } from '../src/things';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const LIST = [{ target: 'kin', id: 'kin_music', name: null, interest: 'music' }, { target: 'space', id: 'spc_9', name: 'Weavers' }, { target: 'place', id: 'CM', name: null }];
function open() {
  const api = fakeApi();
  api.signedIn = true;
  api.keeping = [{ userId: 'usr_Ama', displayName: 'Ama', username: 'ama' }];
  const device = fakeDevice(api, { path: '/settings/notifications/keep-ups', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const json = (d: object) => new Response(JSON.stringify({ ok: true, ...d }), { status: 200, headers: { 'content-type': 'application/json' } });
  const was = device.fetch;
  device.fetch = ((url: string, init?: RequestInit) => {
    const p = String(url).replace('https://app.yuhshi.com', '');
    if (p === '/v1/me/keep-up-settings') return Promise.resolve(json({ settings: [] }));
    if (p === '/v1/me/keep-up-things') return Promise.resolve(json({ things: LIST }));
    if (p === '/v1/me/push') return Promise.resolve(json({ key: 'BA', shared: false, letter: 'on', prefs: { quiet: null, names: true, sounds: true, roundUpHour: 18, start: null, saverRoundUps: false, week: 'off', holidayUntil: null }, devices: [] }));
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
}

describe('keep up with more than people', () => {
  it('one list, A to Z, with what is heard from each, and only one kind when asked', async () => {
    open();
    await screen.findByTestId('keep-all-kin:kin_music');
    const rows = () => [...document.querySelectorAll('[data-testid^="keep-all-"][data-testid*=":"], [data-testid="keep-all-usr_Ama"]')].map((e) => e.getAttribute('data-testid'));
    expect(rows()).toEqual(['keep-all-usr_Ama', 'keep-all-place:CM', 'keep-all-kin:kin_music', 'keep-all-space:spc_9']);
    expect(screen.getByTestId('keep-all-place:CM').textContent).toContain('Cameroon');
    expect(screen.getByTestId('keep-all-space:spc_9').textContent).toContain('YuhSpace · The essentials');
    fireEvent.click(screen.getByTestId('keep-all-kind-menu'));
    fireEvent.click(await screen.findByTestId('keep-all-kind-place'));
    await waitFor(() => expect(rows()).toEqual(['keep-all-place:CM']));
  });
  it('a place can be stopped here; a YuhSpace is left on its own page', async () => {
    open();
    fireEvent.click(await screen.findByTestId('keep-all-space:spc_9'));
    await screen.findByTestId('thing-live-only');
    expect(screen.queryByTestId('thing-stop')).toBeNull();
    fireEvent.click(screen.getByTestId('thing-weekly'));
    await waitFor(() => expect(settingOf('space', 'spc_9')).toMatchObject({ level: 'choice', kinds: { posts: 'weekly' }, roundUp: 'weekly' }));
    fireEvent.click(await screen.findByTestId('keep-all-place:CM'));
    fireEvent.click(await screen.findByTestId('thing-stop'));
    await waitFor(() => expect(screen.queryByTestId('keep-all-place:CM')).toBeNull());
    expect(isStopped(settingOf('place', 'CM')!)).toBe(true);
  });
  it('a new YuhTopic is kept at once, daily, and opens what you hear', async () => {
    open();
    fireEvent.click(await screen.findByTestId('keep-all-add-topic'));
    fireEvent.click((await screen.findByTestId('keep-all-topic')).querySelector('[role="radio"]')!);
    await screen.findByTestId('thing-daily');
    expect(document.querySelectorAll('[data-testid^="keep-all-topic:"]')).toHaveLength(1);
    // Never right away for a YuhTopic: that choice isn't there.
    expect(screen.queryByTestId('thing-everything')).toBeNull();
  });
  it('every kind has its words and picture, and what waits is on record', () => {
    for (const l of ['en', 'ar']) for (const t of THINGS) for (const k of [`things.kind.${t}`, `things.one.${t}`, ...push.things.of[t].kinds.map((x) => `keepUpSettings.kind.${x}`)]) expect(words(l).t(k as never), `${l} ${k}`).not.toBe(k);
    for (const t of THINGS) expect(THING_ICONS[t]).toBeTruthy();
  });
});
