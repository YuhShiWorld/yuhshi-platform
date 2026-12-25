/** NOTICE part 2: dates kept on the device, what a phone schedules, and the address each one opens. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { holdKey, type Coming } from '@yuhshi/registers/notice';
import type { Platform } from '../src/platform';

const phone = { granted: true, scheduled: [] as { identifier: string; content: { title: string; sound: unknown; data: { id: string; url: string } }; trigger: { channelId: string; date: Date } }[], cleared: 0, most: 64 };
vi.mock('expo-notifications', () => ({
  setNotificationHandler: () => undefined,
  getPermissionsAsync: async () => ({ granted: phone.granted, canAskAgain: true }),
  cancelAllScheduledNotificationsAsync: async () => { phone.cleared++; phone.scheduled = []; },
  dismissAllNotificationsAsync: async () => undefined,
  scheduleNotificationAsync: async (n: (typeof phone.scheduled)[number]) => { if (phone.scheduled.length >= phone.most) throw new Error('full'); phone.scheduled.push(n); },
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

describe('a phone', () => {
  it('rings them itself, on the chosen sound’s channel, and says which it keeps', async () => {
    const list = [date(1), date(2, { course: 'crs/1' })];
    expect(await native.keepComing(list, 'vibrate')).toEqual(list);
    expect(phone.scheduled[0]).toMatchObject({ identifier: `coming:${list[0]!.id}`, content: { title: list[0]!.title, sound: false }, trigger: { type: 'date', channelId: 'yuhshi-vibrate' } });
    expect(phone.scheduled[1]!.content.data.url).toBe('/coming/course/crs%2F1');
    // Set again each time, so one that was cancelled is gone.
    await native.keepComing([list[0]!], 'device');
    expect(phone.scheduled).toHaveLength(1);
  });
  it('keeps none with alerts off, and only as many as the phone holds', async () => {
    phone.granted = false;
    expect(await native.keepComing([date(1)], 'device')).toEqual([]);
    phone.granted = true;
    phone.most = 1;
    expect(await native.keepComing([date(1), date(2)], 'device')).toHaveLength(1);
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
