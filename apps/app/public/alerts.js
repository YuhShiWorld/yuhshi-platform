// YuhShi's alerts while the page is closed (registers/push.v1.json; build session M1). It only shows alerts and opens
// what they are about: it keeps nothing, and never stands between the app and the network.
const shown = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
// Safari takes alerts away from a site that receives one without showing it.
const mustShow = /^((?!chrome|chromium|android|firefox).)*safari/i.test(self.navigator.userAgent);

/** On a discreet device nothing in the picture says YuhShi. */
const look = (plain) => plain ? { icon: '/alerts/plain-192.png', badge: '/alerts/plain-badge.png' } : { icon: '/alerts/icon-192.png', badge: '/alerts/badge.png' };

/** The buttons this browser can show; one that shows none simply shows the alert. */
const buttons = (list) => {
  const most = (self.Notification && self.Notification.maxActions) || 0;
  return Array.isArray(list) && most ? { actions: list.slice(0, most).map((x) => ({ action: x.id, title: x.title })) } : {};
};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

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
    const heard = a.silent ? false : await rung(pages, a.group);
    await self.registration.showNotification(a.title, { tag: a.tag, lang: a.lang, dir: a.dir, ...look(a.plain), ...(a.silent || heard ? { silent: true } : a.ring === 'on' ? { vibrate: [400, 200, 400, 1000, 400, 200, 400] } : {}), ...(a.ring === 'on' ? { requireInteraction: true, renotify: true } : {}), ...buttons(a.actions), data: { undo: a.undo, ring: a.ring, id: a.id, url: a.url, lang: a.lang, tag: a.tag, dir: a.dir } });
    // It stopped ringing: said for a moment, then gone. A missed call takes this place and stays.
    if (a.ring === 'off') {
      await new Promise((go) => setTimeout(go, 4000));
      for (const n of await self.registration.getNotifications({ tag: a.tag })) if (n.data && n.data.ring === 'off') n.close();
    }
  })());
});

/** Asks YuhShi, open in some tab, to ring with the person's own choice. No answer in time: the browser rings. */
const rung = (pages, group) => group && pages.length ? Promise.race([
  Promise.all(pages.slice(0, 1).map((p) => new Promise((done) => {
    const c = new MessageChannel();
    c.port1.onmessage = (e) => done(e.data && e.data.heard === true);
    p.postMessage({ yuhshi: 'ring', group }, [c.port2]);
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
    if (e.action && e.action !== 'join' && e.action !== 'answer') {
      const did = await act(id, e.action, lang);
      if (did) {
        const undo = did.undo && e.notification.data.undo && ((self.Notification && self.Notification.maxActions) || 0) > 0;
        (await shown()).forEach((p) => p.postMessage({ yuhshi: 'new' }));
        await self.registration.showNotification(did.said, { tag, lang, dir, silent: true, ...look(false), ...(undo ? { actions: [{ action: 'undo', title: e.notification.data.undo }] } : {}), data: { url: '/notifications', id: 'done', of: id, lang, tag, dir } });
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
