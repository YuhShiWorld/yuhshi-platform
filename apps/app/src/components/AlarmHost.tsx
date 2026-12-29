/**
 * Don't let me miss this, ringing (NOTICE 122; registers/notice.v1.json alarm): while YuhShi is open, in any tab, it rings
 * itself, with or without internet, until it is stopped here or on another device. In a call, a payment or while
 * filming it makes no sound and only shows. A closed YuhShi rings through the alerts instead.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';
import { alarmId, alarmRings, notice, type Alarm } from '@yuhshi/registers/notice';
import { iconSize, space } from '@yuhshi/tokens';
import { Banner, Button, Icon, Text, useTheme } from '@yuhshi/ui';
import { allAlarms, comingUrl, hearOtherTab, setAlarms, settleAlarm, stopsToTell, toldStop } from '../coming';
import { useApp } from '../context';
import { buzzPattern } from '../haptics';
import { usePopUp, useInTheMiddle } from '../popups';
import { dropAlarm } from '../push';
import { ringAlarm, stopTone } from '../tones/play';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';
import { openComing } from './ComingHost';

let now: string | null = null;
/** An alarm is on this screen: the alert that comes with it needs no sound of its own. */
export const alarmOn = (): boolean => now !== null;

/** One tab makes the sound; the others only show it. */
function soundHere(run: () => void): () => void {
  const locks = typeof navigator === 'undefined' ? undefined : (navigator as { locks?: LockManager }).locks;
  if (!locks) {
    run();
    return () => undefined;
  }
  let free: () => void = () => undefined;
  void locks.request('yuh-alarm', { ifAvailable: true }, (lock) => (lock ? new Promise<void>((done) => { free = done; run(); }) : undefined)).catch(() => undefined);
  return () => free();
}

export function AlarmHost({ nav }: { nav: Navigate }) {
  const { w, session, platform, snap, lang } = useApp();
  const { colors } = useTheme();
  const me = snap.me?.userId ?? '';
  const [ringing, setRinging] = useState<Alarm | null>(null);
  const [silent, setSilent] = useState(false);
  const middle = useInTheMiddle();
  const online = snap.connection !== 'offline';
  const look = useCallback(() => setRinging((was) => {
    const next = allAlarms().find((a) => alarmRings(Date.parse(a.at), Date.now())) ?? null;
    return was && next && alarmId(was) === alarmId(next) && was.at === next.at ? was : next;
  }), []);
  useEffect(() => {
    look();
    const t = setInterval(look, 1000);
    return () => clearInterval(t);
  }, [look]);
  // Stopped in another tab: that tab wrote it down.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const f = (e: StorageEvent) => e.key === 'yuh_coming' && (hearOtherTab(platform, me), look());
    window.addEventListener('storage', f);
    return () => window.removeEventListener('storage', f);
  }, [platform, me, look]);
  const mine = usePopUp('alarm', ringing !== null);
  const id = ringing ? alarmId(ringing) : null;
  const kind = ringing ? notice.alarm.kinds[ringing.kind] : '';
  useEffect(() => {
    if (!id) return;
    now = id;
    let over = false;
    let touch: (() => void) | null = null;
    const ring = () => void ringAlarm(me, kind).then((heard) => {
      if (over) return stopTone();
      setSilent(!heard);
      if (heard || touch || Platform.OS !== 'web') return;
      // Not touched in this visit yet: the first touch anywhere lets it sound.
      touch = () => { ring(); };
      window.addEventListener('pointerdown', touch, { once: true });
    });
    const free = middle ? (buzzPattern([400, 200, 400]), () => undefined) : soundHere(ring);
    return () => {
      over = true;
      now = null;
      if (touch) window.removeEventListener('pointerdown', touch);
      free();
      if (!middle) stopTone();
      setSilent(false);
    };
  }, [id, ringing?.at, kind, me, middle]);
  // Stopped on another device: known within a few seconds, also where alerts are off.
  useEffect(() => {
    if (!id || !online) return;
    const t = setInterval(() => void session.api.get<{ alarms?: Alarm[]; shared: boolean }>(`/v1/me/coming?lang=${lang}`).then((r) => {
      if (r.ok && r.data.alarms && !stopsToTell().length) setAlarms(platform, me, r.data.alarms, !r.data.shared);
      look();
    }), 5000);
    return () => clearInterval(t);
  }, [id, online, session, lang, platform, me, look]);
  useEffect(() => {
    if (id && ringing) AccessibilityInfo.announceForAccessibility(ringing.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const latest = useRef(ringing);
  latest.current = ringing;
  const settle = (later: boolean) => {
    const a = latest.current;
    if (!a) return;
    const key = alarmId(a);
    settleAlarm(platform, me, a, later);
    void dropAlarm(key).catch(() => undefined);
    look();
    void session.api.post('/v1/me/alarms/stop', { id: key, lang, ...(later ? { later: true } : {}) }).then((r) => r.ok && toldStop(platform, me, key));
  };
  if (!mine || !ringing) return null;
  const time = w.date(ringing.starts, { hour: 'numeric', minute: '2-digit' });
  return (
    <AppSheet open title={w.t('alarm.title')} onClose={() => settle(false)} testID="alarm-ringing">
      <View style={{ gap: space.md, paddingBottom: space.sm }}>
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <Icon name="notifications" size={iconSize.lg} color={colors.brand.text} />
          <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
            <Text variant="heading.card" testID="alarm-what">{ringing.title}</Text>
            <Text variant="body.primary" testID="alarm-when">{w.t(Date.parse(ringing.starts) > Date.now() ? 'alarm.starts' : 'alarm.started', { time })}</Text>
          </View>
        </View>
        {silent && !middle ? <Banner tone="info" icon="sound-off" message={w.t('alarm.touch')} testID="alarm-silent" /> : null}
        <Button fullWidth label={w.t('alarm.stop')} onPress={() => settle(false)} testID="alarm-stop" />
        <Button fullWidth variant="secondary" label={w.t('alarm.later')} onPress={() => settle(true)} testID="alarm-later" />
        <Button fullWidth variant="secondary" label={w.t('alarm.open')} onPress={() => { const a = ringing; settle(false); openComing(nav, comingUrl(a)); }} testID="alarm-open" />
      </View>
    </AppSheet>
  );
}
