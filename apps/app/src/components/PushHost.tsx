/**
 * Mounted once with the app (build session M1): says when YuhShi was opened and where in the world the clock is, so
 * quiet hours and round-ups follow someone who travels; keeps this device's address for alerts right; and opens what a
 * tapped alert was about.
 */
import { useEffect, useRef, useState } from 'react';
import type { KeepUpPreset } from '@yuhshi/registers/keepup';
import { useApp } from '../context';
import { heardNotices } from '../dots';
import type { NoticeGroup } from '@yuhshi/registers/notice';
import { UndoLine, type Undoing } from './UndoLine';
import { testCame } from '../alert-health';
import { alarmOn } from './AlarmHost';
import { allAlarms, comingUrl, settleAlarm, toldStop } from '../coming';
import { alarmId } from '@yuhshi/registers/notice';
import { ComingHost, openComing } from './ComingHost';
import { dropAlarm, onAlerts, onRing, preparePush, pushNow, pushOff } from '../push';
import { KeepAgain } from './KeptSafely';
import { IconMenuHost } from './QuietHour';
import { answerCall, declinePath } from '../calls/answer';
import { ringFor, stopTone } from '../tones/play';
import { setRingPrefs, soundsOn } from '../tones/ring-prefs';
import { forgetSounds } from '../tones/store';
import type { PushPrefs } from '@yuhshi/registers/push';
import { useRoundUpOffline } from '../round-up-offline';
import { openNote } from '../push-open';
import { onEveryKeepUp, onSpaceOf } from './KeepUp';
import { onEmailSettings } from './LetterNote';
import { openCourse } from '../learn-bus';
import { openShop } from '../shop';
import { onPortfolio, openPortfolio } from '../portfolio';
import { onPerson } from '../person';
import { onOpenThing } from '../things';
import { requestWatch } from '../viewer-bus';
import { openBlog } from '../blog-link';
import type { Navigate } from '../screens/Shell';

export function PushHost({ nav }: { nav: Navigate }) {
  const { w, session, snap, lang, prefs, setPrefs, platform } = useApp();
  const me = snap.status === 'signed-in' ? (snap.me?.userId ?? null) : null;
  const [undoing, setUndoing] = useState<Undoing | null>(null);
  const undo = async (id: string) => {
    const r = await session.api.post<{ said: string }>(`/v1/notifications/${encodeURIComponent(id)}/undo`, { lang });
    setUndoing({ id, said: r.ok ? r.data.said : r.kind === 'offline' ? w.t('notifications.needsConnection') : (r.message ?? w.t('common.somethingWrong')), seconds: 0 });
  };
  const saver = prefs.videoQuality === 'data-saver';
  const start = useRef(prefs.keepUpStart);
  start.current = prefs.keepUpStart;
  useRoundUpOffline();
  const online = snap.connection !== 'offline';
  // Discreet mode: YuhShi's server writes the alerts, so it is told, also when it was chosen without internet.
  useEffect(() => {
    if (me && online && prefs.discreet !== undefined) void session.api.post('/v1/me/push/discreet', { on: prefs.discreet });
  }, [me, online, prefs.discreet, session]);
  useEffect(() => {
    if (!me || !online) return;
    void session.api.post('/v1/me/push/here', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, lang, saver });
    // Your own start for new Keep ups, kept on the device so Keep up begins right without a connection too.
    void session.api.get<{ prefs: PushPrefs & { start: KeepUpPreset | null } }>('/v1/me/push').then((r) => r.ok && (setRingPrefs(r.data.prefs), true) && (r.data.prefs.start ?? undefined) !== start.current && setPrefs({ keepUpStart: r.data.prefs.start ?? undefined }));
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
  useEffect(() => onOpenThing(({ target, id }) => {
    // Whole screens come only when one is opened.
    if (target === 'kin') void import('../screens/Kin').then((m) => m.openKin(nav, id));
    else if (target === 'space') void import('../screens/Spaces').then((m) => m.openSpace(nav, id));
    else if (target === 'course') openCourse(nav, id);
    else if (target === 'place') void import('../screens/WorldSections').then((m) => m.openPlace(nav, id));
    else if (target === 'blog-topic') openBlog(lang, id);
    else if (target === 'shop') openShop(nav, id);
    else {
      requestWatch({ kind: 'topic', topics: [id] });
      nav.switchTo('discover');
    }
  }), [nav, lang]);
  useEffect(() => onPerson(() => nav.open('discover.person')), [nav]);
  useEffect(() => onPortfolio((id) => openPortfolio(nav, id)), [nav]);
  useEffect(() => onEmailSettings(() => nav.open('settings.emails')), [nav]);
  // The phone's names for each sound, and the words on the buttons, in the app's language.
  useEffect(() => void preparePush((k, v) => w.t(k, v)).catch(() => undefined), [w]);
  // Signed out here: this device forgets its address too, so nothing about anyone can show on it.
  const was = useRef<string | null>(null);
  useEffect(() => {
    if (was.current && snap.status === 'signed-out') {
      void pushOff().catch(() => undefined);
      stopTone();
      (navigator as { clearAppBadge?: () => Promise<void> } | undefined)?.clearAppBadge?.().catch(() => undefined);
      void forgetSounds(was.current).catch(() => undefined);
    }
    was.current = me;
  }, [me, snap.status]);
  // Remind me on Wi-Fi, chosen on this device: told once, the next time it is.
  useEffect(() => {
    if (!me || !prefs.remindWifi) return;
    const look = () => {
      if (platform.onWifi() === true) void session.api.post('/v1/notifications/wifi').then((r) => r.ok && setPrefs({ remindWifi: false }));
    };
    look();
    return platform.onConnectionChange(look);
  }, [me, prefs.remindWifi, platform, session, setPrefs]);
  // What was chosen rings here while YuhShi is open in any tab; otherwise the device does it.
  useEffect(() => (me ? onRing((group, kind) => alarmOn() ? Promise.resolve(true) : ringFor(me, group as NoticeGroup, { sounds: soundsOn(), kind }), stopTone) : undefined), [me]);
  useEffect(() => {
    if (!me) return;
    const stopAlarm = (id: string, later: boolean) => {
      const a = allAlarms().find((x) => alarmId(x) === id);
      if (a) settleAlarm(platform, me, a, later);
      void dropAlarm(id).catch(() => undefined);
      void session.api.post('/v1/me/alarms/stop', { id, lang, ...(later ? { later: true } : {}) }).then((r) => r.ok && toldStop(platform, me, id));
    };
    return onAlerts(
      (t) => {
        // A ringing call: Answer answers it, a tap on it opens YuhShi, where it is asked.
        if (t.id.startsWith('ring:')) return void (t.url.includes('answer=') && answerCall(t.id.slice(5)));
        // An alarm: a tap stops it and opens what it was for.
        if (t.id.startsWith('alarm:')) {
          const a = allAlarms().find((x) => alarmId(x) === t.id);
          stopAlarm(t.id, false);
          if (t.url.startsWith('/coming/')) return openComing(nav, t.url);
          return a ? openComing(nav, comingUrl(a)) : undefined;
        }
        // A coming date this phone rang by itself.
        if (t.id.startsWith('coming:')) return openComing(nav, t.url);
        if (!t.url.startsWith('/notifications')) return nav.open('settings.notifications');
        openNote(t.id, t.url.includes('more=1'));
        nav.open('notifications');
      },
      (id, action) => id.startsWith('alarm:') ? stopAlarm(id, action === 'later') : id.startsWith('ring:') ? void session.api.post(declinePath(id.slice(5))) : void session.api.post<{ said: string; undo?: number }>(`/v1/notifications/${encodeURIComponent(id)}/act`, { action, lang }).then((r) => {
        if (r.ok) return setUndoing({ id, said: r.data.said, seconds: r.data.undo ?? 0 });
        // Not done: the notice opens with the same buttons, and says why when tapped there.
        openNote(id, true);
        nav.open('notifications');
      }),
      (arrived) => {
        if (arrived === 'test') testCame();
        void session.api.get<{ unread: number; gone?: string[] }>('/v1/notifications').then((r) => r.ok && heardNotices(r.data));
      },
    );
  }, [me, nav, session, lang, platform]);
  return me ? <><ComingHost me={me} /><IconMenuHost /><KeepAgain me={me} />{undoing ? <UndoLine now={undoing} onUndo={() => void undo(undoing.id)} onOver={() => setUndoing(null)} /> : null}</> : null;
}
