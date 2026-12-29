/**
 * More on a notice (Keep up settings, improvements 5, 21, 27 and 28, LOCKED; build session M1): the alert's buttons,
 * "Why did I get this?", one line for several Lives, and an alert's button that has to be finished in YuhShi.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ar, en } from '@yuhshi/i18n';
import { ALERT_SOUNDS, ANSWERS, actionsOf, push, readyOf } from '@yuhshi/registers/push';
import { notifications } from '@yuhshi/registers/notifications';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const KWAME = { userId: 'usr_k1', displayName: 'Kwame', username: 'kwame' };
const NEW = { id: 'evt_n1', kind: 'keep-up-new', subject: 'usr_k1', at: '2026-12-24T09:30:00.000Z', unread: true, others: 0, link: {}, person: KWAME, actions: ['watch-later', 'pause', 'remind-1h'], why: { because: 'choice', what: 'glints' }, remindAt: null };
const SEVERAL = { id: 'live', kind: 'pub-live', subject: 'live', at: '2026-12-24T09:50:00.000Z', unread: true, others: 0, several: true, link: {}, person: null, actions: [], why: null, remindAt: null };

function open(items: object[], query: Record<string, string> = {}) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/notifications', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  Object.assign(device.query, query);
  const acts: unknown[] = [];
  const json = (status: number, data: object) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  let fails = false;
  const was = device.fetch;
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    const path = String(url).replace('https://app.yuhshi.com', '');
    if (path === '/v1/notifications') return Promise.resolve(json(200, { ok: true, unread: 1, items }));
    if (path.endsWith('/act')) {
      acts.push([path, JSON.parse(String(init?.body))]);
      return Promise.resolve(fails ? json(409, { ok: false, code: 'conflict', message: 'This Live has ended.' }) : json(200, { ok: true, said: 'Saved to Watch later' }));
    }
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  return { acts, fail: () => (fails = true) };
}

describe('More on a notice', () => {
  it('does what the alert’s buttons do, says it in the button’s place, once, and says why the notice came', async () => {
    const t = open([NEW]);
    fireEvent.click(await screen.findByTestId('note-more-evt_n1'));
    expect((await screen.findByTestId('notice-why')).textContent).toBe('You keep up with Kwame, with “New YuhGlints” set to right away.');
    fireEvent.click(screen.getByTestId('notice-do-watch-later'));
    await waitFor(() => expect(screen.getByTestId('notice-do-watch-later').textContent).toContain('Saved to Watch later'));
    fireEvent.click(screen.getByTestId('notice-do-watch-later'));
    expect(t.acts).toEqual([['/v1/notifications/evt_n1/act', { action: 'watch-later', lang: 'en' }]]);
    t.fail();
    fireEvent.click(screen.getByTestId('notice-do-pause'));
    expect((await screen.findByTestId('notice-problem')).textContent).toBe('This Live has ended.');
    expect(screen.getByTestId('notice-do-pause').textContent).toContain('Pause Kwame for a day');
    // Straight to what you hear from that person.
    fireEvent.click(screen.getByTestId('notice-change'));
    expect(await screen.findByTestId('keepup-alerts')).toBeTruthy();
  });
  it('Remind me offers only what this device can keep, sends its own time and zone, and answers go in one tap', async () => {
    const t = open([NEW, { ...NEW, id: 'evt_c1', kind: 'chat', subject: 'cht_1', actions: ['say-on-way', 'say-yes'], why: null }]);
    fireEvent.click(await screen.findByTestId('note-more-evt_n1'));
    await screen.findByTestId('notice-remind');
    // This device doesn't say whether it is on Wi-Fi.
    expect(screen.queryByTestId('notice-remind-wifi')).toBeNull();
    fireEvent.click(screen.getByTestId('notice-remind-morning'));
    await screen.findByTestId('notice-do-remind-1h');
    const sent = (t.acts[0] as [string, { at: string; zone: string }])[1];
    expect(sent).toMatchObject({ action: 'remind', when: 'morning', zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    expect(new Date(sent.at).getHours()).toBe(8);
    cleanup();
    const u = open([{ ...NEW, id: 'evt_c1', kind: 'chat', subject: 'cht_1', actions: ['say-on-way', 'say-yes'], why: null }]);
    fireEvent.click(await screen.findByTestId('note-more-evt_c1'));
    fireEvent.click(await screen.findByTestId('notice-do-say-yes'));
    await screen.findByTestId('notice-answered');
    expect(screen.queryByTestId('notice-answers')).toBeNull();
    expect(u.acts).toEqual([['/v1/notifications/evt_c1/act', { action: 'say-yes', lang: 'en' }]]);
  });
  it('opens there when a button on the alert could not be done', async () => {
    open([NEW], { open: 'evt_n1', more: '1' });
    expect(await screen.findByTestId('notice-more')).toBeTruthy();
  });
  it('several Keep ups Live are one line without a number, and open Keep ups', async () => {
    open([SEVERAL]);
    const row = await screen.findByTestId('note-live');
    expect(row.textContent).toContain('Some of your keep ups are live');
    expect(screen.queryByTestId('note-more-live')).toBeNull();
    fireEvent.click(row);
    expect(await screen.findByTestId('keepups')).toBeTruthy();
  });
});

describe('the register of alerts', () => {
  it('has a sound file for every sound, and names only notices that exist', () => {
    for (const s of ALERT_SOUNDS) {
      const file = join(__dirname, '..', 'src', 'sounds', `yuhshi_${s}.wav`);
      expect(existsSync(file), s).toBe(true);
      // Gentle: never near the top, and never silent.
      const b = readFileSync(file).subarray(44);
      let top = 0;
      for (let i = 0; i + 1 < b.length; i += 2) top = Math.max(top, Math.abs(b.readInt16LE(i)));
      expect(top, s).toBeGreaterThan(3000);
      expect(top, s).toBeLessThan(20000);
    }
    const kinds = notifications.kinds.map((k) => k.id);
    for (const k of [...Object.keys(push.actions.of), ...Object.values(push.sounds.of).flat()]) expect(kinds, k).toContain(k);
    // A message has only its ready answers, and the words of every one of them are there.
    expect(actionsOf('chat')).toEqual([...ANSWERS]);
    for (const a of ANSWERS) for (const pack of [en, ar] as Record<string, string>[]) expect(pack[`chat.ready.${readyOf(a)}`], a).toBeTruthy();
    expect(actionsOf('order-moved')).toEqual([]);
  });
});
