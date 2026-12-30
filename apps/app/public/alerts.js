// YuhShi's worker in a browser. Two things:
// 1. Alerts while the page is closed (registers/push.v1.json; build session M1).
// 2. YuhShi's own files, kept as they are fetched so it opens without internet (storage register `yuh_app_cache`;
//    src/kept-parts.ts shows them in Storage, removes them and clears the old ones). Only the app's own code, fonts and
//    pictures: whatever is a person's, and everything from the server, never passes through here.
const FILES = 'yuh_app_cache';
const PAGE = '/index.html';
// After this long without an answer the YuhShi kept here opens (registers/notice.v1.json install.offline.waitSeconds).
const WAIT = 8000;
// A file whose name holds the print of its content never changes under that name.
const settled = (path) => /^\/(_expo\/static|assets)\/.*[.-][0-9a-f]{16,}\.\w+$/.test(path);
const keep = async (key, answer) => { try { await (await caches.open(FILES)).put(key, answer); } catch { /* No room: it works as before, with internet. */ } };
const kept = async (key) => { try { return await (await caches.open(FILES)).match(key); } catch { return undefined; } };

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (settled(url.pathname)) {
    e.respondWith((async () => {
      const here = await kept(url.pathname);
      if (here) return here;
      const answer = await fetch(request);
      if (answer.ok) e.waitUntil(keep(url.pathname, answer.clone()));
      return answer;
    })());
    return;
  }
  // The page itself is always asked for first, so an update is never missed; without an answer in time the kept one opens.
  // An address of the server, the Console or a file is none of these; a username may hold a full stop.
  if (request.mode === 'navigate' && !/^\/(v1|api|webhooks|internal|staff|\.well-known)(\/|$)/.test(url.pathname) && (!/\.\w+$/.test(url.pathname) || url.pathname.includes('@')) || url.pathname === '/start.js') {
    const key = url.pathname === '/start.js' ? '/start.js' : PAGE;
    e.respondWith((async () => {
      const asked = fetch(request).then((answer) => {
        if (answer.ok && !answer.redirected) e.waitUntil(keep(key, answer.clone()));
        return answer;
      });
      const here = await kept(key);
      if (!here) return asked;
      return Promise.race([asked.catch(() => here), new Promise((go) => setTimeout(() => go(here), WAIT))]);
    })());
  }
});

const shown = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
// Safari takes alerts away from a site that receives one without showing it.
const mustShow = /^((?!chrome|chromium|android|firefox).)*safari/i.test(self.navigator.userAgent);

/** The buttons this browser can show; one that shows none simply shows the alert. */
const buttons = (list) => {
  const most = (self.Notification && self.Notification.maxActions) || 0;
  return Array.isArray(list) && most ? { actions: list.slice(0, most).map((x) => ({ action: x.id, title: x.title })) } : {};
};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Where YuhShi is installed, every screen is kept, also those nobody opened yet (src/offline-app.ts asks for them).
self.addEventListener('message', (e) => {
  if (!e.data || e.data.yuhshi !== 'keep-app') return;
  e.waitUntil((async () => {
    let ok = true;
    for (const path of e.data.files) {
      if (!settled(path) || (await kept(path))) continue;
      const answer = await fetch(path, { credentials: 'same-origin' }).catch(() => null);
      if (answer && answer.ok && (!path.endsWith('.js') || /javascript/.test(answer.headers.get('content-type') || ''))) await keep(path, answer);
      else ok = false;
    }
    if (e.ports[0]) e.ports[0].postMessage({ ok });
  })());
});

const close = async (ids) => {
  for (const n of await self.registration.getNotifications()) if (n.data && ids.includes(n.data.id)) n.close();
};

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let a = null;
    try { a = e.data.json(); } catch { return; }
    const pages = await shown();
    pages.forEach((p) => p.postMessage({ yuhshi: 'new', id: a.id }));
    // Opened on another device since: their alerts go from this screen too.
    if (a.gone) await close(a.gone);
    if (a.ring === 'off') pages.forEach((p) => p.postMessage({ yuhshi: 'ring-over' }));
    // Someone looking at YuhShi sees it there: nothing rings on top. A test is always shown.
    if (a.id !== 'test' && !mustShow && pages.some((p) => p.visibilityState === 'visible' && p.focused)) return;
    const heard = a.silent ? false : await rung(pages, a.group, a.kind);
    await self.registration.showNotification(a.title, { tag: a.tag, lang: a.lang, dir: a.dir, icon: a.plain ? '/alerts/plain-192.png' : '/alerts/icon-192.png', badge: a.plain ? '/alerts/plain-badge.png' : '/alerts/badge.png', ...(a.silent || heard ? { silent: true } : a.ring === 'on' ? { vibrate: [400, 200, 400, 1000, 400, 200, 400] } : {}), ...(a.ring === 'on' ? { requireInteraction: true, renotify: true } : a.again ? { renotify: true } : {}), ...buttons(a.actions), data: { undo: a.undo, ring: a.ring, id: a.id, url: a.url, lang: a.lang, tag: a.tag, dir: a.dir } });
    // A plain dot on the icon, never a number, while nobody has YuhShi open. Opening YuhShi takes it away or keeps it.
    if (!a.noDot && !pages.length && self.navigator.setAppBadge) await self.navigator.setAppBadge().catch(() => undefined);
    // It stopped ringing: said for a moment, then gone. A missed call takes this place and stays.
    if (a.ring === 'off') {
      await new Promise((go) => setTimeout(go, 4000));
      for (const n of await self.registration.getNotifications({ tag: a.tag })) if (n.data && n.data.ring === 'off') n.close();
    }
  })());
});

/** Asks YuhShi, open in some tab, to ring with the person's own choice. No answer in time: the browser rings. */
const rung = (pages, group, kind) => group && pages.length ? Promise.race([
  Promise.all(pages.slice(0, 1).map((p) => new Promise((done) => {
    const c = new MessageChannel();
    c.port1.onmessage = (e) => done(e.data && e.data.heard === true);
    p.postMessage({ yuhshi: 'ring', group, kind }, [c.port2]);
  }))).then((x) => x.some(Boolean)),
  new Promise((done) => setTimeout(() => done(false), 700)),
]) : Promise.resolve(false);

/** A button, or Undo for the last one. What was said, and for how long it can be undone. */
const act = async (id, action, lang) => {
  try {
    const r = await fetch(`/v1/notifications/${encodeURIComponent(id)}/${action === 'undo' ? 'undo' : 'act'}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'yuhshi-request': '1' }, body: JSON.stringify({ action, lang }) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
};

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { lang, tag, dir, ring, of } = e.notification.data || {};
  // Undo belongs to the notice whose button was tapped.
  const id = e.action === 'undo' && of ? of : (e.notification.data || {}).id;
  let { url } = e.notification.data || {};
  e.waitUntil((async () => {
    let more = '';
    // An alarm the person set: whatever is tapped stops it here and on every device; Again in 5 minutes puts it off.
    if (ring === 'on' && id.startsWith('alarm:')) {
      (await shown()).forEach((p) => p.postMessage({ yuhshi: 'ring-over' }));
      const r = await fetch('/v1/me/alarms/stop', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'yuhshi-request': '1' }, body: JSON.stringify({ id, lang, ...(e.action === 'later' ? { later: true } : {}) }) }).catch(() => null);
      // Without internet YuhShi opens, where it can be stopped too.
      if (e.action && r && r.ok) return;
    } else
    // A ringing call. Decline needs no screen; Answer opens YuhShi, which answers at once.
    if (ring === 'on') {
      const call = id.slice(5);
      (await shown()).forEach((p) => p.postMessage({ yuhshi: 'ring-over' }));
      if (e.action === 'decline') {
        await fetch(call.startsWith('rom_') ? `/v1/go/rooms/${encodeURIComponent(call)}/decline` : `/v1/now/calls/${encodeURIComponent(call)}/decline`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'yuhshi-request': '1' }, body: '{}' }).catch(() => null);
        return;
      }
      if (e.action === 'answer') url = `/?answer=${encodeURIComponent(call)}`;
    }
    // A button that needs no screen: done here with this device's own sign-in, and a quiet line says what was done.
    if (e.action && e.action !== 'join' && e.action !== 'answer' && !id.startsWith('alarm:')) {
      const did = await act(id, e.action, lang);
      if (did) {
        const undo = did.undo && e.notification.data.undo && ((self.Notification && self.Notification.maxActions) || 0) > 0;
        (await shown()).forEach((p) => p.postMessage({ yuhshi: 'new' }));
        await self.registration.showNotification(did.said, { tag, lang, dir, silent: true, icon: '/alerts/icon-192.png', badge: '/alerts/badge.png', ...(undo ? { actions: [{ action: 'undo', title: e.notification.data.undo }] } : {}), data: { url: '/notifications', id: 'done', of: id, lang, tag, dir } });
        await new Promise((go) => setTimeout(go, undo ? did.undo * 1000 : 4000));
        for (const n of await self.registration.getNotifications({ tag })) if (n.data && n.data.id === 'done') n.close();
        return;
      }
      // No connection, or signed out: YuhShi opens at the notice, where the same button says why.
      more = '&more=1';
    }
    // Only YuhShi's own pages are ever opened.
    const to = new URL((url || '/') + more, self.location.origin);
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
