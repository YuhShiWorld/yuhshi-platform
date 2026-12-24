/**
 * Alerts on this phone (registers/push.v1.json; build session M1): the phone's own address for alerts, and what
 * happens when one is tapped. Same shape as push.ts. It works in the phone builds, once the owner's Google and Apple
 * accounts give their keys.
 */
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';

export type PushState = 'unsupported' | 'install' | 'blocked' | 'off' | 'on';
export type PushAddress = { kind: 'web' | 'android' | 'ios'; address: string; p256dh?: string; auth?: string };
export type Tapped = { id: string; url: string };

// Someone looking at YuhShi sees it there: nothing rings on top.
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: false }) });
let off = false;

export async function pushState(): Promise<PushState> {
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return off ? 'off' : 'on';
  return p.canAskAgain ? 'off' : 'blocked';
}
async function address(): Promise<PushAddress | null> {
  try {
    const t = await Notifications.getDevicePushTokenAsync();
    return typeof t.data === 'string' && (t.type === 'android' || t.type === 'ios') ? { kind: t.type, address: t.data } : null;
  } catch {
    // A phone without Google's services, or a build without the keys: YuhShi's own list still has everything.
    return null;
  }
}
export async function pushOn(_key: string): Promise<PushAddress | null> {
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('yuhshi', { name: 'YuhShi', importance: Notifications.AndroidImportance.DEFAULT });
  const p = await Notifications.requestPermissionsAsync();
  if (!p.granted) {
    if (!p.canAskAgain) void Linking.openSettings();
    return null;
  }
  off = false;
  return address();
}
export async function pushOff(): Promise<void> {
  off = true;
  await Notifications.dismissAllNotificationsAsync();
}
export async function pushNow(): Promise<PushAddress | null> {
  return (await Notifications.getPermissionsAsync()).granted ? address() : null;
}
export function onAlerts(tapped: (t: Tapped) => void, arrived: () => void): () => void {
  const read = (r: Notifications.NotificationResponse | null) => {
    if (!r) return;
    const q = r.notification.request;
    const d = { ...((q.trigger as { payload?: Record<string, unknown> } | null)?.payload ?? {}), ...(q.content.data ?? {}) } as { id?: string; url?: string };
    if (d.id && d.url) tapped({ id: d.id, url: d.url });
  };
  // The alert that opened YuhShi, and those tapped while it is open.
  void Notifications.getLastNotificationResponseAsync().then(read);
  const a = Notifications.addNotificationResponseReceivedListener(read);
  const b = Notifications.addNotificationReceivedListener(arrived);
  return () => {
    a.remove();
    b.remove();
  };
}
