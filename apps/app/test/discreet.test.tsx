/** Discreet mode and Pause kindly in the app (registers/notice.v1.json discreet, pauseKindly). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { notice, remindsOf, stormNow } from '@yuhshi/registers/notice';
import { notifications } from '@yuhshi/registers/notifications';
import { isDiscreet, PLAIN_TITLE, setDiscreet, tabTitle } from '../src/discreet';

const pub = (f: string) => readFileSync(join(__dirname, '..', 'public', f), 'utf8');
const href = (rel: string) => document.head.querySelector(`link[rel="${rel}"]`)?.getAttribute('href');

describe('discreet mode', () => {
  beforeEach(() => { document.title = 'YuhShi'; });
  afterEach(() => setDiscreet(false));
  it('leaves a browser alone until it is switched on', () => {
    setDiscreet(false);
    expect(href('icon')).toBeUndefined();
    expect(tabTitle('Notifications · YuhShi')).toBe('Notifications · YuhShi');
  });
  it('takes the name and the icon away on every screen, and gives them back', () => {
    tabTitle('Notifications · YuhShi');
    setDiscreet(true);
    expect(isDiscreet()).toBe(true);
    expect(document.title).toBe(PLAIN_TITLE);
    expect(tabTitle('Safety · YuhShi')).toBe(PLAIN_TITLE);
    expect([href('icon'), href('apple-touch-icon'), href('manifest')]).toEqual(['/alerts/plain-192.png', '/alerts/plain-192.png', '/plain.webmanifest']);
    setDiscreet(false);
    expect(document.title).toBe('Safety · YuhShi');
    expect(href('manifest')).toBe('/app.webmanifest');
  });
  it('installs under a plain name with pictures that exist', () => {
    const m = pub('plain.webmanifest');
    expect(m).not.toMatch(/yuh/i);
    for (const i of (JSON.parse(m) as { icons: { src: string }[] }).icons) expect(readFileSync(join(__dirname, '..', 'public', i.src)).length).toBeGreaterThan(500);
  });
  it('gives a neutral alert its neutral picture, also when it is buttonless', async () => {
    const shown: { icon: string; badge: string }[] = [];
    const on: Record<string, (e: unknown) => void> = {};
    const self = { navigator: { userAgent: 'Chrome' }, location: { origin: 'https://app.yuhshi.com' }, addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f), clients: { matchAll: async () => [] }, Notification: { maxActions: 2 }, registration: { showNotification: async (_t: string, o: never) => void shown.push(o), getNotifications: async () => [] } };
    new Function('self', 'fetch', 'setTimeout', pub('alerts.js'))(self, async () => ({ ok: false }), setTimeout);
    for (const plain of [true, undefined]) {
      let done: Promise<unknown> = Promise.resolve();
      on.push!({ data: { json: () => ({ id: 'n', title: 'Something new', tag: 'n', url: '/', plain }) }, waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
    }
    expect(shown.map((o) => o.icon)).toEqual(['/alerts/plain-192.png', '/alerts/icon-192.png']);
    expect(shown.map((o) => o.badge)).toEqual(['/alerts/plain-badge.png', '/alerts/badge.png']);
  });
});

describe('what the register says', () => {
  it('Pause kindly names real kinds, and never what someone writes, money or safety', () => {
    const ids = notifications.kinds.map((k) => k.id);
    for (const k of notice.pauseKindly.kinds) expect(ids).toContain(k);
    for (const k of ['chat', 'reply', 'mention', 'missed-call', 'order-moved', 'new-sign-in', 'market-harmful', 'event-changed']) expect(remindsOf(k)).toBe(false);
  });
  it('very much at once is said once, then quiet, then as before', () => {
    const { from, calmMinutes } = notice.storm;
    expect(stormNow(from - 1, null, 0)).toBe('no');
    expect(stormNow(from, null, 0)).toBe('say');
    expect(stormNow(from + 50, 0, calmMinutes * 60_000 - 1)).toBe('quiet');
    expect(stormNow(1, 0, calmMinutes * 60_000)).toBe('no');
  });
});
