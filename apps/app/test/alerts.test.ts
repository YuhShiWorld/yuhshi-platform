/** The part of YuhShi that shows alerts while the page is closed (public/alerts.js; build session M1). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const code = readFileSync(join(__dirname, '..', 'public', 'alerts.js'), 'utf8');
type Page = { visibilityState: string; focused: boolean; postMessage: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
const page = (focused: boolean): Page => ({ visibilityState: focused ? 'visible' : 'hidden', focused, postMessage: vi.fn(), focus: vi.fn() });
function worker(pages: Page[], userAgent = 'Mozilla/5.0 Chrome/140 Safari/537.36', answer: (url: string) => Promise<unknown> = async () => ({ ok: false }), maxActions = 2) {
  const fetch = vi.fn(answer);
  const on: Record<string, (e: unknown) => void> = {};
  const self = {
    navigator: { userAgent, language: 'en' },
    location: { origin: 'https://app.yuhshi.com' },
    addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f),
    skipWaiting: vi.fn(),
    clients: { matchAll: async () => pages, claim: async () => undefined, openWindow: vi.fn() },
    Notification: { maxActions },
    registration: { showNotification: vi.fn(), getNotifications: vi.fn(async () => [] as unknown[]) },
  };
  new Function('self', 'fetch', 'setTimeout', code)(self, fetch, (f: () => void) => f());
  const go = async (k: string, e: object) => {
    let done: Promise<unknown> = Promise.resolve();
    on[k]!({ ...e, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return { self, fetch, push: (a: object) => go('push', { data: { json: () => a } }), tap: (data: object, action = '') => go('notificationclick', { action, notification: { close: vi.fn(), data } }) };
}
const alert = { id: 'evt_1', title: 'Kwame wrote to you in YuhChat', tag: 'chat:1', url: '/notifications?open=evt_1', lang: 'en', dir: 'ltr' };

describe('alerts', () => {
  it('shows when nobody is looking, once for each thing, with YuhShi’s own picture', async () => {
    const away = page(false);
    const w = worker([away]);
    await w.push(alert);
    expect(w.self.registration.showNotification).toHaveBeenCalledWith(alert.title, expect.objectContaining({ tag: 'chat:1', icon: '/alerts/icon-192.png', dir: 'ltr' }));
    expect(away.postMessage).toHaveBeenCalledWith({ yuhshi: 'new', id: 'evt_1' });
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
  it('shows as many buttons as the browser can, and none where it shows none', async () => {
    const actions = [{ id: 'join', title: 'Join' }, { id: 'remind-1h', title: 'Remind me in 1 hour' }, { id: 'pause', title: 'Pause Kwame for a day' }];
    const w = worker([]);
    await w.push({ ...alert, actions, silent: true });
    expect(w.self.registration.showNotification).toHaveBeenCalledWith(alert.title, expect.objectContaining({ silent: true, actions: [{ action: 'join', title: 'Join' }, { action: 'remind-1h', title: 'Remind me in 1 hour' }] }));
    const none = worker([], undefined, undefined, 0);
    await none.push({ ...alert, actions });
    expect(none.self.registration.showNotification.mock.calls[0]![1]).not.toHaveProperty('actions');
  });
  it('offers Undo where the browser shows buttons, and Undo goes to the notice it was for', async () => {
    const w = worker([], undefined, async (url: string) => ({ ok: true, json: async () => (url.endsWith('/undo') ? { said: 'Put back as it was' } : { said: 'Saved to Watch later', undo: 10 }) }));
    await w.tap({ ...alert, undo: 'Undo' }, 'watch-later');
    const [title, o] = w.self.registration.showNotification.mock.calls[0] as [string, { actions: unknown; data: object }];
    expect([title, o.actions]).toEqual(['Saved to Watch later', [{ action: 'undo', title: 'Undo' }]]);
    await w.tap(o.data as never, 'undo');
    expect(w.fetch).toHaveBeenLastCalledWith('/v1/notifications/evt_1/undo', expect.objectContaining({ method: 'POST' }));
    expect(w.self.registration.showNotification.mock.calls[1]![0]).toBe('Put back as it was');
    expect(w.self.registration.showNotification.mock.calls[1]![1]).not.toHaveProperty('actions');
  });
  it('does what a button says without opening YuhShi, then says so quietly for a moment', async () => {
    const w = worker([], undefined, async () => ({ ok: true, json: async () => ({ said: 'Saved to Watch later' }) }));
    const done = { close: vi.fn(), data: { id: 'done' } };
    w.self.registration.getNotifications.mockResolvedValue([done]);
    await w.tap({ ...alert }, 'watch-later');
    expect(w.fetch).toHaveBeenCalledWith('/v1/notifications/evt_1/act', expect.objectContaining({ method: 'POST', credentials: 'same-origin', body: '{"action":"watch-later","lang":"en"}' }));
    expect(w.self.registration.showNotification).toHaveBeenCalledWith('Saved to Watch later', expect.objectContaining({ silent: true, tag: 'chat:1' }));
    expect(done.close).toHaveBeenCalled();
    expect(w.self.clients.openWindow).not.toHaveBeenCalled();
  });
  it('opens the notice with its buttons when there is no connection or nobody is signed in; Join always opens', async () => {
    const w = worker([], undefined, async () => { throw new Error('offline'); });
    await w.tap(alert, 'pause');
    await w.tap(alert, 'join');
    expect(w.self.clients.openWindow.mock.calls).toEqual([['https://app.yuhshi.com/notifications?open=evt_1&more=1'], ['https://app.yuhshi.com/notifications?open=evt_1']]);
    expect(w.fetch).toHaveBeenCalledTimes(1);
  });
});
