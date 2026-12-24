/**
 * Mounted once with the app (build session M1): says when YuhShi was opened and where in the world the clock is, so
 * quiet hours and round-ups follow someone who travels; keeps this device's address for alerts right; and opens what a
 * tapped alert was about.
 */
import { useEffect, useRef } from 'react';
import type { KeepUpPreset } from '@yuhshi/registers/keepup';
import { useApp } from '../context';
import { setUnread } from '../dots';
import { onAlerts, preparePush, pushNow, pushOff } from '../push';
import { useRoundUpOffline } from '../round-up-offline';
import { openNote } from '../push-open';
import { onEveryKeepUp, onSpaceOf } from './KeepUp';
import { onEmailSettings } from './LetterNote';
import { openCourse } from '../learn-bus';
import { openListing } from '../market';
import { onOpenThing } from '../things';
import { requestWatch } from '../viewer-bus';
import { openBlog } from '../blog-link';
import type { Navigate } from '../screens/Shell';

export function PushHost({ nav }: { nav: Navigate }) {
  const { w, session, snap, lang, prefs, setPrefs } = useApp();
  const me = snap.status === 'signed-in' ? (snap.me?.userId ?? null) : null;
  const saver = prefs.videoQuality === 'data-saver';
  const start = useRef(prefs.keepUpStart);
  start.current = prefs.keepUpStart;
  useRoundUpOffline();
  const online = snap.connection !== 'offline';
  useEffect(() => {
    if (!me || !online) return;
    void session.api.post('/v1/me/push/here', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, lang, saver });
    // Your own start for new Keep ups, kept on the device so Keep up begins right without a connection too.
    void session.api.get<{ prefs: { start: KeepUpPreset | null } }>('/v1/me/push').then((r) => r.ok && (r.data.prefs.start ?? undefined) !== start.current && setPrefs({ keepUpStart: r.data.prefs.start ?? undefined }));
    void pushNow().then(async (a) => {
      if (!a) return;
      const r = await session.api.get<{ devices: { here: boolean }[] }>('/v1/me/push');
      // On in the browser and here for this sign-in: told again, in case the address changed. Never switched on by itself.
      if (r.ok && r.data.devices.some((d) => d.here)) void session.api.post('/v1/me/push/devices', { ...a, lang });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, me, online, lang, saver]);
  useEffect(() => onEveryKeepUp(() => nav.open('settings.keep-ups')), [nav]);
  useEffect(() => onSpaceOf((id) => void import('../screens/Spaces').then((m) => m.openSpace(nav, id))), [nav]);
  // More than people, from the round-up, a notice and the list of every Keep up.
  useEffect(() => onOpenThing(({ target, id, item }) => {
    // Whole screens come only when one is opened.
    if (target === 'kin') void import('../screens/Kin').then((m) => m.openKin(nav, id));
    else if (target === 'space') void import('../screens/Spaces').then((m) => m.openSpace(nav, id));
    else if (target === 'course') openCourse(nav, id);
    else if (target === 'place') void import('../screens/WorldSections').then((m) => m.openPlace(nav, id));
    else if (target === 'blog-topic') openBlog(lang, id);
    else if (target === 'shop') (item ? openListing(nav, item) : nav.open('discover.market'));
    else {
      requestWatch({ kind: 'topic', topics: [id] });
      nav.switchTo('discover');
    }
  }), [nav, lang]);
  useEffect(() => onEmailSettings(() => nav.open('settings.emails')), [nav]);
  // The phone's names for each sound, and the words on the buttons, in the app's language.
  useEffect(() => void preparePush((k, v) => w.t(k, v)).catch(() => undefined), [w]);
  // Signed out here: this device forgets its address too, so nothing about anyone can show on it.
  const was = useRef<string | null>(null);
  useEffect(() => {
    if (was.current && snap.status === 'signed-out') void pushOff().catch(() => undefined);
    was.current = me;
  }, [me, snap.status]);
  useEffect(() => {
    if (!me) return;
    return onAlerts(
      (t) => {
        if (!t.url.startsWith('/notifications')) return nav.open('settings.notifications');
        openNote(t.id, t.url.includes('more=1'));
        nav.open('notifications');
      },
      (id, action) => void session.api.post(`/v1/notifications/${encodeURIComponent(id)}/act`, { action, lang }).then((r) => {
        if (r.ok) return;
        // Not done: the notice opens with the same buttons, and says why when tapped there.
        openNote(id, true);
        nav.open('notifications');
      }),
      () => void session.api.get<{ unread: number }>('/v1/notifications').then((r) => r.ok && setUnread(r.data.unread)),
    );
  }, [me, nav, session, lang]);
  return null;
}
