// YuhShi's alerts while the page is closed (registers/push.v1.json; build session M1). It only shows alerts and opens
// what they are about: it keeps nothing, and never stands between the app and the network.
const shown = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
// Safari takes alerts away from a site that receives one without showing it.
const mustShow = /^((?!chrome|chromium|android|firefox).)*safari/i.test(self.navigator.userAgent);

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let a = null;
    try { a = e.data.json(); } catch { return; }
    const pages = await shown();
    pages.forEach((p) => p.postMessage({ yuhshi: 'new' }));
    // Someone looking at YuhShi sees it there: nothing rings on top. A test is always shown.
    if (a.id !== 'test' && !mustShow && pages.some((p) => p.visibilityState === 'visible' && p.focused)) return;
    await self.registration.showNotification(a.title, { tag: a.tag, lang: a.lang, dir: a.dir, icon: '/alerts/icon-192.png', badge: '/alerts/badge.png', data: { id: a.id, url: a.url } });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { id, url } = e.notification.data || {};
  e.waitUntil((async () => {
    // Only YuhShi's own pages are ever opened.
    const to = new URL(url || '/', self.location.origin);
    if (to.origin !== self.location.origin) return;
    const page = (await shown())[0];
    if (!page) return self.clients.openWindow(to.href);
    page.postMessage({ yuhshi: 'open', id, url: to.pathname + to.search });
    return page.focus();
  })());
});

// The browser changed this device's address: YuhShi is told, with the sign-in this device already has.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    const options = e.oldSubscription && e.oldSubscription.options;
    const next = e.newSubscription || (options && (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: options.applicationServerKey })));
    if (!next) return;
    const { endpoint, keys } = next.toJSON();
    await fetch('/v1/me/push/devices', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'yuhshi-request': '1' }, body: JSON.stringify({ kind: 'web', address: endpoint, p256dh: keys.p256dh, auth: keys.auth, lang: self.navigator.language.slice(0, 2) }) });
  })());
});
