/** NOTICE part 2: dates kept on the device, what a phone schedules, and the address each one opens. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { holdKey, notice, type Alarm, type Coming } from '@yuhshi/registers/notice';
import type { Platform } from '../src/platform';

const tasks = new Map<string, (x: { data: unknown; error: null }) => Promise<void>>();
vi.mock('expo-task-manager', () => ({ defineTask: (n: string, f: (x: { data: unknown; error: null }) => Promise<void>) => void tasks.set(n, f) }));
const screen: { request: { identifier: string; content: { data: object }; trigger: object } }[] = [];
const phone = { granted: true, scheduled: [] as { identifier: string; content: { title: string; sound: unknown; data: { id: string; url: string } }; trigger: { channelId: string; date: Date } }[], cleared: 0, most: 64 };
vi.mock('expo-notifications', () => ({
  setNotificationHandler: () => undefined,
  getPermissionsAsync: async () => ({ granted: phone.granted, canAskAgain: true }),
  cancelAllScheduledNotificationsAsync: async () => { phone.cleared++; phone.scheduled = []; },
  getPresentedNotificationsAsync: async () => [...screen],
  dismissNotificationAsync: async (id: string) => void screen.splice(screen.findIndex((n) => n.request.identifier === id), 1),
  dismissAllNotificationsAsync: async () => undefined,
  scheduleNotificationAsync: async (n: (typeof phone.scheduled)[number]) => { if (phone.scheduled.length >= phone.most) throw new Error('full'); phone.scheduled.push(n); },
  getAllScheduledNotificationsAsync: async () => [...phone.scheduled],
  cancelScheduledNotificationAsync: async (id: string) => { phone.scheduled = phone.scheduled.filter((n) => n.identifier !== id); },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));
const native = await import('../src/push.native');
const { allComing, awaySince, CHANGES, closeAway, comingNow, comingUrl, forgetComing, here, setComing } = await import('../src/coming');
const { openComing } = await import('../src/components/ComingHost');

const H = 3_600_000;
const date = (h: number, open: Coming['open'] = { event: 'evt_1' }): Coming => {
  const c = { kind: 'event-reminder', subject: `evt_${h}`, at: new Date(Date.now() + h * H).toISOString() };
  return { ...c, id: holdKey(c), title: "Kofi's event is coming up", open };
};
const kept = new Map<string, string>();
const platform = { prefs: { get: (k: string) => kept.get(k) ?? null, set: (k: string, v: string) => void kept.set(k, v), remove: (k: string) => void kept.delete(k) } } as unknown as Platform;
beforeEach(() => {
  kept.clear();
  forgetComing();
  Object.assign(phone, { granted: true, scheduled: [], most: 64 });
});

describe('dates kept on the device', () => {
  it('come back without internet, for their own account only, and only those still ahead', () => {
    setComing(platform, 'usr_1', [date(1), date(-1)], true);
    forgetComing();
    here(platform, 'usr_1', true);
    expect(allComing()).toHaveLength(2);
    expect(comingNow()).toHaveLength(1);
    forgetComing();
    here(platform, 'usr_2', true);
    expect(allComing()).toEqual([]);
  });
  it('keep nothing on a shared device', () => {
    setComing(platform, 'usr_1', [date(1)], false);
    here(platform, 'usr_1', false);
    expect(kept.size).toBe(0);
  });
  it('know a long absence, once', () => {
    kept.set('yuh_coming', JSON.stringify({ me: 'usr_1', seen: Date.now() - 20 * H, dates: [] }));
    here(platform, 'usr_1', true);
    expect(awaySince()).toBeLessThan(Date.now() - 19 * H);
    closeAway();
    here(platform, 'usr_1', true);
    expect(awaySince()).toBeUndefined();
    kept.set('yuh_coming', 'not a list');
    expect(() => here(platform, 'usr_1', true)).not.toThrow();
  });
  it('look again after anything that can change them', () => {
    for (const p of ['/v1/events/evt_1/going', '/v1/explore/sessions/ses_1/book', '/v1/learn/courses/crs_1/join', '/v1/day/remind', '/v1/notifications/ntf_1/act', '/v1/me/push/prefs', '/v1/me/push/devices', '/v1/me/notification-settings']) expect(CHANGES.test(p), p).toBe(true);
    expect(CHANGES.test('/v1/me/coming/kept')).toBe(false);
  });
});

describe('an alarm on a phone', () => {
  const alarm: Alarm = { kind: 'event', subject: 'yev_1', minutes: 10, at: new Date(Date.now() + H).toISOString(), starts: new Date(Date.now() + 1.2 * H).toISOString(), title: "Kofi's event is coming up", open: { event: 'yev_1' } };
  it('rings once a minute as an alarm, before any date takes the room, until it is stopped here or elsewhere', async () => {
    expect(await native.keepComing([date(1)], 'quiet', [alarm])).toMatchObject({ alarms: [alarm] });
    const mine = phone.scheduled.filter((n) => n.identifier.startsWith('alarm:event:yev_1:'));
    expect(mine).toHaveLength(notice.alarm.ringMinutes);
    expect(mine[0]).toMatchObject({ content: { sound: 'default', categoryIdentifier: 'yuhshi_stop_later' }, trigger: { channelId: 'yuhshi-alarm' } });
    await native.dropAlarm('alarm:event:yev_1');
    expect(phone.scheduled.map((n) => n.identifier.slice(0, 6))).toEqual(['coming']);
  });
  it('is left to YuhShi when the phone has no room for all of it', async () => {
    phone.most = 3;
    expect(await native.keepComing([], 'device', [alarm])).toEqual({ dates: [], alarms: [] });
    expect(phone.scheduled).toEqual([]);
  });
});

describe('a phone', () => {
  it('rings them itself, on the chosen sound’s channel, and says which it keeps', async () => {
    const list = [date(1), date(2, { course: 'crs/1' })];
    expect(await native.keepComing(list, 'vibrate')).toEqual({ dates: list, alarms: [] });
    expect(phone.scheduled[0]).toMatchObject({ identifier: `coming:${list[0]!.id}`, content: { title: list[0]!.title, sound: false }, trigger: { type: 'date', channelId: 'yuhshi-vibrate' } });
    expect(phone.scheduled[1]!.content.data.url).toBe('/coming/course/crs%2F1');
    // Set again each time, so one that was cancelled is gone.
    await native.keepComing([list[0]!], 'device');
    expect(phone.scheduled).toHaveLength(1);
  });
  it('keeps none with alerts off, and only as many as the phone holds', async () => {
    phone.granted = false;
    expect(await native.keepComing([date(1)], 'device')).toEqual({ dates: [], alarms: [] });
    phone.granted = true;
    phone.most = 1;
    expect((await native.keepComing([date(1), date(2)], 'device')).dates).toHaveLength(1);
    await native.pushOff();
    expect(phone.scheduled).toEqual([]);
  });
});

describe('what a date opens', () => {
  it('is the thing itself', () => {
    const open = vi.fn();
    const nav = { open, switchTo: open } as never;
    for (const [o, screen] of [[{ event: 'a' }, 'world.event'], [{ day: true }, 'day.home'], [{ note: 'ntf_1' }, 'notifications']] as const) {
      open.mockClear();
      openComing(nav, comingUrl({ open: o }));
      expect(open.mock.calls[0]?.[0]).toBe(screen);
    }
  });
});

describe('opened on another device', () => {
  it('goes from this phone, however its system hands the list over, and nothing else does', async () => {
    const { goneIn, GONE_TASK } = await import('../src/alert-task.native');
    const run = (data: unknown) => tasks.get(GONE_TASK)!({ data, error: null });
    const show = (id: string, where: 'data' | 'payload') => screen.push({ request: { identifier: `x-${id}`, content: { data: where === 'data' ? { id } : {} }, trigger: where === 'payload' ? { payload: { id } } : {} } });
    show('ntf_1', 'data');
    show('ntf_2', 'payload');
    show('ntf_3', 'data');
    // Google's words inside body, then Apple's list beside aps.
    await run({ data: { body: JSON.stringify({ gone: ['ntf_1'] }) } });
    await run({ aps: { 'content-available': 1 }, gone: ['ntf_2'] });
    expect(screen.map((n) => n.request.identifier)).toEqual(['x-ntf_3']);
    await run({ data: { title: 'Kofi wrote to you', body: '{"id":"ntf_9"}' } });
    expect(screen).toHaveLength(1);
    expect(goneIn('{not json')).toEqual([]);
    expect(goneIn(null)).toEqual([]);
  });
});
