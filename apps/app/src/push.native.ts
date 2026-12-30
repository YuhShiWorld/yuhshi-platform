/**
 * Alerts on this phone (registers/push.v1.json; build session M1): the phone's own address for alerts, and what
 * happens when one is tapped. Same shape as push.ts. It works in the phone builds, once the owner's Google and Apple
 * accounts give their keys.
 */
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { alarmId, notice, type Alarm, type Coming } from '@yuhshi/registers/notice';
import { closeAlerts, GONE_TASK } from './alert-task.native';
import { callAddress, phoneWords } from './calls/phone';
import { comingUrl } from './coming';
import { noAlertService, NoAlertService } from './no-service';
import { ALARM_ACTIONS, ALERT_SOUNDS, isAnswer, readyOf, actionSet, actionSets } from '@yuhshi/registers/push';

export type PushState = 'unsupported' | 'install' | 'blocked' | 'off' | 'on';
export type PushAddress = { kind: 'web' | 'android' | 'ios'; address: string; p256dh?: string; auth?: string; /** An iPhone's own address for calls. */ callAddress?: string };
export type Tapped = { id: string; url: string };

// Someone looking at YuhShi sees it there: nothing rings on top.
// A test is always shown: that is what it is for.
const idOf = (n: Notifications.Notification): string | undefined => ({ ...((n.request.trigger as { payload?: Record<string, unknown> } | null)?.payload ?? {}), ...(n.request.content.data ?? {}) } as { id?: string }).id;
Notifications.setNotificationHandler({ handleNotification: async (n) => {
  const show = idOf(n) === 'test';
  return { shouldPlaySound: show, shouldSetBadge: false, shouldShowBanner: show, shouldShowList: show };
} });
let off = false;

export async function pushState(): Promise<PushState> {
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return off ? 'off' : 'on';
  return p.canAskAgain ? 'off' : 'blocked';
}
async function address(asked = false): Promise<PushAddress | null> {
  try {
    const t = await Notifications.getDevicePushTokenAsync();
    const forCalls = await callAddress();
    return typeof t.data === 'string' && (t.type === 'android' || t.type === 'ios') ? { kind: t.type, address: t.data, ...(forCalls ? { callAddress: forCalls } : {}) } : null;
  } catch (e) {
    // A phone without Google's services says so when the person asked; a build without the keys is only a failure.
    if (asked && noAlertService(e)) throw new NoAlertService();
    return null;
  }
}
/**
 * Android keeps one channel for each of YuhShi's sounds and a quiet one, by name in the phone's own settings; both
 * phones keep each set of buttons ready. A button opens YuhShi, which does it at once: a closed app can't be sure to.
 */
export async function preparePush(say: (key: WordKey, vars?: Record<string, string>) => string): Promise<void> {
  phoneWords(say);
  // A phone whose build can't work in the background still puts alerts away when YuhShi opens.
  await Notifications.registerTaskAsync(GONE_TASK).catch(() => undefined);
  if (Platform.OS === 'android') {
    for (const s of ALERT_SOUNDS) await Notifications.setNotificationChannelAsync(`yuhshi-${s}`, { name: say(`push.sound.${s}` as WordKey), importance: Notifications.AndroidImportance.DEFAULT, sound: `yuhshi_${s}.wav` });
    // The phone's own sound first (NOTICE, decision A), and only vibration.
    await Notifications.setNotificationChannelAsync('yuhshi-device', { name: say('tones.device'), importance: Notifications.AndroidImportance.HIGH, sound: 'default', lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE });
    await Notifications.setNotificationChannelAsync('yuhshi-vibrate', { name: say('tones.vibrate'), importance: Notifications.AndroidImportance.DEFAULT, sound: null, enableVibrate: true, vibrationPattern: [0, 400, 200, 400], lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE });
    // An alarm the person set plays as an alarm, with the phone's alarm volume.
    await Notifications.setNotificationChannelAsync('yuhshi-alarm', { name: say('alarm.title'), importance: Notifications.AndroidImportance.MAX, sound: 'default', enableVibrate: true, vibrationPattern: [0, 400, 200, 400, 1000, 400, 200, 400], audioAttributes: { usage: Notifications.AndroidAudioUsage.ALARM, contentType: Notifications.AndroidAudioContentType.SONIFICATION }, lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE });
    await Notifications.setNotificationChannelAsync('yuhshi-quiet', { name: say('push.sound.none'), importance: Notifications.AndroidImportance.DEFAULT, sound: null });
  }
  for (const set of actionSets()) await Notifications.setNotificationCategoryAsync(actionSet(set), set.map((a) => ({ identifier: a, buttonTitle: say((isAnswer(a) ? `chat.ready.${readyOf(a)}` : (ALARM_ACTIONS as string[]).includes(a) ? `alarm.${a}` : `notice.do.${a}`) as WordKey), options: { opensAppToForeground: true, ...(isAnswer(a) ? { isAuthenticationRequired: true } : {}) } })));
}
export async function pushOn(_key: string): Promise<PushAddress | null> {
  const p = await Notifications.requestPermissionsAsync();
  if (!p.granted) {
    if (!p.canAskAgain) void Linking.openSettings();
    return null;
  }
  off = false;
  return address(true);
}
export async function pushOff(): Promise<void> {
  off = true;
  await Notifications.cancelAllScheduledNotificationsAsync();
  await Notifications.dismissAllNotificationsAsync();
}
export async function pushNow(): Promise<PushAddress | null> {
  return (await Notifications.getPermissionsAsync()).granted ? address() : null;
}
/** On phones the system plays the sound of the channel that was chosen; nothing is asked of the app. */
/** A phone's own alert says so itself. */
export const onCame = (_f: () => void): (() => void) => () => undefined;
export const onRing = (_ring: (group: string, kind?: string) => Promise<boolean>, _over: () => void): (() => void) => () => undefined;
export function onAlerts(tapped: (t: Tapped) => void, acted: (id: string, action: string) => void, arrived: (id?: string) => void): () => void {
  const read = (r: Notifications.NotificationResponse | null) => {
    if (!r) return;
    const q = r.notification.request;
    const d = { ...((q.trigger as { payload?: Record<string, unknown> } | null)?.payload ?? {}), ...(q.content.data ?? {}) } as { id?: string; url?: string };
    if (!d.id || !d.url) return;
    if (r.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER || r.actionIdentifier === 'join') tapped({ id: d.id, url: d.url });
    else if (r.actionIdentifier === 'answer') tapped({ id: d.id, url: `/?answer=${encodeURIComponent(d.id.slice(5))}` });
    else acted(d.id, r.actionIdentifier);
  };
  // The alert that opened YuhShi, and those tapped while it is open.
  void Notifications.getLastNotificationResponseAsync().then(read);
  const a = Notifications.addNotificationResponseReceivedListener(read);
  const b = Notifications.addNotificationReceivedListener((n) => arrived(idOf(n)));
  return () => {
    a.remove();
    b.remove();
  };
}

/**
 * Coming dates, kept by the phone itself: they ring with no internet and with YuhShi closed (NOTICE part 2). All are
 * set again each time, so a moved or cancelled one goes. Says which it really keeps.
 */
export async function keepComing(list: readonly Coming[], sound: 'device' | 'vibrate' | 'quiet', alarms: readonly Alarm[] = []): Promise<{ dates: Coming[]; alarms: Alarm[] }> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  if ((await pushState()) !== 'on') return { dates: [], alarms: [] };
  // Alarms first: a phone holds only so many. Each rings once a minute until it is stopped or its time is over.
  const rings: Alarm[] = [];
  for (const a of alarms) {
    try {
      for (let n = 0; n < notice.alarm.ringMinutes; n++) {
        const date = new Date(Date.parse(a.at) + n * notice.alarm.everySeconds * 1000);
        if (date.getTime() <= Date.now()) continue;
        await Notifications.scheduleNotificationAsync({
          identifier: `${alarmId(a)}:${n}`,
          content: { title: a.title, sound: 'default', categoryIdentifier: actionSet(ALARM_ACTIONS), data: { id: alarmId(a), url: comingUrl(a) } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: 'yuhshi-alarm' },
        });
      }
      rings.push(a);
    } catch {
      // No room for all of its rings: YuhShi's server rings this one, so none of it stays here.
      await closeAlerts([alarmId(a)]);
      break;
    }
  }
  const kept: Coming[] = [];
  for (const c of list) {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: `coming:${c.id}`,
        content: { title: c.title, sound: sound === 'device' ? 'default' : false, data: { id: `coming:${c.id}`, url: comingUrl(c) } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(c.at), channelId: `yuhshi-${sound}` },
      });
      kept.push(c);
    } catch {
      // The phone holds no more (iPhone: 64): YuhShi's server sends that one.
      break;
    }
  }
  return { dates: kept, alarms: rings };
}
/** Stopped here: no more of its rings, and those on the screen go. */
export const dropAlarm = (id: string): Promise<void> => closeAlerts([id]);
/** The phone rings them itself. */
export const showComing = async (_c: Coming, _silent: boolean, _plain?: boolean): Promise<void> => undefined;
export const RINGS_CLOSED = true;
export { closeAlerts };
