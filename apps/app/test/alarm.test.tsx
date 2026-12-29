/** Don't let me miss this, and the dot on the icon (NOTICE 122 and 123; registers/notice.v1.json alarm, iconDot). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { alarmChoices, alarmRings, notice, type Alarm } from '@yuhshi/registers/notice';
import { pushPrefs } from '@yuhshi/registers/push';
import { App } from '../src/App';
import { forgetComing } from '../src/coming';
import { freshVisit } from '../src/popups';
import { fakeApi, fakeDevice } from './fakes';

const g = globalThis as Record<string, unknown>;
afterEach(() => {
  cleanup();
  forgetComing();
  delete g.__yuhDot;
});
const from = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const alarm = (at: number, starts: number): Alarm => ({ kind: 'event', subject: 'yev_1', minutes: 10, at: from(at), starts: from(starts), title: "Kofi's event is coming up", open: { event: 'yev_1' } });
const DATE = { id: 'event-reminder|yev_1|1', kind: 'event-reminder', subject: 'yev_1', at: from(50), starts: from(60), title: "Kofi's event is coming up", open: { event: 'yev_1' } };

function open(o: { alarms?: Alarm[]; path?: string; offline?: boolean } = {}) {
  freshVisit();
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: o.path ?? '/notifications', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const sent: [string, unknown][] = [];
  const now = { alarms: o.alarms ?? [], down: false };
  const json = (d: object) => Promise.resolve(new Response(JSON.stringify(d), { status: 200, headers: { 'content-type': 'application/json' } }));
  const was = device.fetch;
  device.fetch = vi.fn((url: string, init?: RequestInit) => {
    const path = String(url).replace('https://app.yuhshi.com', '');
    if (path.startsWith('/v1/me/coming?')) return json({ ok: true, shared: false, coming: [DATE], alarms: now.alarms });
    if (path.startsWith('/v1/me/alarms')) {
      if (now.down) return Promise.reject(new TypeError('offline'));
      const b = JSON.parse(String(init?.body)) as { minutes?: number | null };
      sent.push([path, b]);
      now.alarms = path.endsWith('/stop') || b.minutes === null ? [] : [{ ...alarm(60 - b.minutes!, 60), minutes: b.minutes! }];
      return json({ ok: true, alarms: now.alarms, said: 'Alarm stopped' });
    }
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  return { sent, now, kept: () => JSON.parse(device.prefsMap.get('yuh_coming') ?? '{}') as { alarms?: Alarm[]; stops?: object[] } };
}

describe('Don’t let me miss this', () => {
  it('offers only moments that are still ahead, and rings for as long as the register says', () => {
    const start = 100 * 60_000;
    expect(alarmChoices(start, 0)).toEqual(notice.alarm.minutes);
    expect(alarmChoices(start, start - 20 * 60_000)).toEqual([0, 5, 10]);
    expect([0, notice.alarm.ringMinutes * 60_000 - 1, notice.alarm.ringMinutes * 60_000].map((t) => alarmRings(start, start + t))).toEqual([true, true, false]);
  });

  it('is chosen in Coming up for one thing, and says before that what may keep it quiet', async () => {
    const t = open();
    fireEvent.click(await screen.findByTestId('open-coming'));
    fireEvent.click(await screen.findByTestId('coming-alarm-event-reminder'));
    expect((await screen.findByTestId('dont-miss-know')).textContent).toMatch(/only while YuhShi is open|may stay quiet/);
    fireEvent.click(screen.getByTestId('dont-miss-when-menu'));
    fireEvent.click(await screen.findByText('10 minutes before'));
    await waitFor(() => expect(t.sent).toEqual([['/v1/me/alarms', { kind: 'event', subject: 'yev_1', minutes: 10, lang: 'en' }]]));
    await waitFor(() => expect(t.kept().alarms).toHaveLength(1));
  });

  it('rings over the page, once more later or not at all, and stopping without internet is told afterwards', async () => {
    const t = open({ alarms: [alarm(-1, 9)] });
    expect((await screen.findByTestId('alarm-what')).textContent).toBe("Kofi's event is coming up");
    t.now.down = true;
    t.now.alarms = [];
    fireEvent.click(screen.getByTestId('alarm-stop'));
    await waitFor(() => expect(screen.queryByTestId('alarm-ringing')).toBeNull());
    expect(t.kept().stops).toEqual([{ id: 'alarm:event:yev_1' }]);
  });
  it('again in five minutes puts it off here at once', async () => {
    const t = open({ alarms: [alarm(-1, 9)] });
    fireEvent.click(await screen.findByTestId('alarm-later'));
    await waitFor(() => expect(t.sent).toEqual([['/v1/me/alarms/stop', { id: 'alarm:event:yev_1', lang: 'en', later: true }]]));
    await waitFor(() => expect(screen.queryByTestId('alarm-ringing')).toBeNull());
  });
});

/** public/alerts.js in a pretend browser. */
function worker(o: { pages?: number; ok?: boolean } = {}) {
  const on: Record<string, (e: unknown) => void> = {};
  const badge = vi.fn(async () => undefined);
  const shown: { title: string; o: Record<string, unknown> }[] = [];
  const opened: string[] = [];
  const sent: [string, unknown][] = [];
  const pages = Array.from({ length: o.pages ?? 0 }, () => ({ visibilityState: 'hidden', focused: false, postMessage: vi.fn(), focus: vi.fn() }));
  const self = {
    navigator: { userAgent: 'Chrome', setAppBadge: badge }, Notification: { maxActions: 2 }, location: { origin: 'https://app.yuhshi.com' },
    addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f),
    clients: { matchAll: async () => pages, openWindow: async (u: string) => void opened.push(u) },
    registration: { showNotification: async (title: string, x: never) => void shown.push({ title, o: x }), getNotifications: async () => [] },
  };
  const fetch = async (u: string, i: { body: string }) => {
    sent.push([u, JSON.parse(i.body)]);
    if (o.ok === false) throw new TypeError('offline');
    return { ok: true, json: async () => ({}) };
  };
  new Function('self', 'fetch', 'setTimeout', readFileSync(join(__dirname, '../public/alerts.js'), 'utf8'))(self, fetch, (f: () => void) => f());
  const fire = async (k: string, e: object) => {
    let done: Promise<unknown> = Promise.resolve();
    on[k]!({ ...e, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return { badge, shown, opened, sent, push: (a: object) => fire('push', { data: { json: () => a } }), tap: (action = '') => fire('notificationclick', { action, notification: { close: vi.fn(), data: { id: 'alarm:event:yev_1', ring: 'on', url: '/world/events/event?id=yev_1', lang: 'en' } } }) };
}
const ALERT = { id: 'evt_1', title: 'Kofi wrote to you', tag: 'chat:1', url: '/notifications', lang: 'en', dir: 'ltr' };

describe('the closed browser', () => {
  it('stops or puts off an alarm without opening anything; a tap on it stops it and opens its page', async () => {
    const w = worker();
    await w.tap('stop');
    await w.tap('later');
    expect(w.sent).toEqual([['/v1/me/alarms/stop', { id: 'alarm:event:yev_1', lang: 'en' }], ['/v1/me/alarms/stop', { id: 'alarm:event:yev_1', lang: 'en', later: true }]]);
    expect(w.opened).toEqual([]);
    await w.tap();
    expect(w.opened).toEqual(['https://app.yuhshi.com/world/events/event?id=yev_1']);
    const off = worker({ ok: false });
    await off.tap('stop');
    expect(off.opened).toHaveLength(1);
  });
  it('is heard again each time it comes, also in discreet mode', async () => {
    const w = worker();
    await w.push({ ...ALERT, ring: 'on', again: true, noDot: true });
    await w.push({ ...ALERT, plain: true, again: true, noDot: true });
    expect(w.shown.map((x) => x.o.renotify)).toEqual([true, true]);
    expect(w.badge).not.toHaveBeenCalled();
  });
  it('puts a plain dot on the icon, never a number, only while YuhShi is closed and it is wanted', async () => {
    const w = worker();
    await w.push(ALERT);
    expect(w.badge.mock.calls).toEqual([[]]);
    await w.push({ ...ALERT, noDot: true });
    expect(w.badge).toHaveBeenCalledTimes(1);
    const open_ = worker({ pages: 1 });
    await open_.push(ALERT);
    expect(open_.badge).not.toHaveBeenCalled();
  });
});

describe('the dot’s own switch', () => {
  it('is on at the start and kept', () => {
    expect(pushPrefs({}).dot).toBe(true);
    expect(pushPrefs({ dot: false }, pushPrefs({})).dot).toBe(false);
  });
  it('nothing in the app ever gives the icon a number', () => {
    for (const f of ['../src/icon-dot.ts', '../public/alerts.js']) expect(readFileSync(join(__dirname, f), 'utf8')).not.toMatch(/setAppBadge(\?\.)?\([^)]/);
  });
});
