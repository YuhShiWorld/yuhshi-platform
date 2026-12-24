/** The part of YuhShi that shows alerts while the page is closed (public/alerts.js; build session M1). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const code = readFileSync(join(__dirname, '..', 'public', 'alerts.js'), 'utf8');
type Page = { visibilityState: string; focused: boolean; postMessage: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
const page = (focused: boolean): Page => ({ visibilityState: focused ? 'visible' : 'hidden', focused, postMessage: vi.fn(), focus: vi.fn() });
function worker(pages: Page[], userAgent = 'Mozilla/5.0 Chrome/140 Safari/537.36') {
  const on: Record<string, (e: unknown) => void> = {};
  const self = {
    navigator: { userAgent, language: 'en' },
    location: { origin: 'https://app.yuhshi.com' },
    addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f),
    skipWaiting: vi.fn(),
    clients: { matchAll: async () => pages, claim: async () => undefined, openWindow: vi.fn() },
    registration: { showNotification: vi.fn() },
  };
  new Function('self', 'fetch', code)(self, vi.fn());
  const go = async (k: string, e: object) => {
    let done: Promise<unknown> = Promise.resolve();
    on[k]!({ ...e, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return { self, push: (a: object) => go('push', { data: { json: () => a } }), tap: (data: object) => go('notificationclick', { notification: { close: vi.fn(), data } }) };
}
const alert = { id: 'evt_1', title: 'Kwame wrote to you in YuhChat', tag: 'chat:1', url: '/notifications?open=evt_1', lang: 'en', dir: 'ltr' };

describe('alerts', () => {
  it('shows when nobody is looking, once for each thing, with YuhShi’s own picture', async () => {
    const away = page(false);
    const w = worker([away]);
    await w.push(alert);
    expect(w.self.registration.showNotification).toHaveBeenCalledWith(alert.title, expect.objectContaining({ tag: 'chat:1', icon: '/alerts/icon-192.png', dir: 'ltr' }));
    expect(away.postMessage).toHaveBeenCalledWith({ yuhshi: 'new' });
  });
  it('stays quiet over YuhShi itself, except for a test and in Safari, which must show each one', async () => {
    const w = worker([page(true)]);
    await w.push(alert);
    expect(w.self.registration.showNotification).not.toHaveBeenCalled();
    await w.push({ ...alert, id: 'test' });
    const safari = worker([page(true)], 'Mozilla/5.0 (iPhone) AppleWebKit/605 Version/26 Safari/604');
    await safari.push(alert);
    expect(w.self.registration.showNotification).toHaveBeenCalledTimes(1);
    expect(safari.self.registration.showNotification).toHaveBeenCalledTimes(1);
  });
  it('opens what it was about, in the page already open or a new one, and only ever YuhShi', async () => {
    const open = page(false);
    const w = worker([open]);
    await w.tap(alert);
    expect(open.postMessage).toHaveBeenCalledWith({ yuhshi: 'open', id: 'evt_1', url: '/notifications?open=evt_1' });
    expect(open.focus).toHaveBeenCalled();
    const none = worker([]);
    await none.tap(alert);
    await none.tap({ id: 'x', url: 'https://evil.com/' });
    expect(none.self.clients.openWindow.mock.calls).toEqual([['https://app.yuhshi.com/notifications?open=evt_1']]);
  });
});
