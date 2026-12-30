/**
 * Opened on another device, gone from this phone (NOTICE; registers/notice.v1.json everywhere). The server sends an
 * alert nobody sees or hears; the phone wakes this for a moment, also with YuhShi closed. It has to be known before the
 * app draws anything, so index.ts loads it first. The phone decides when it runs; opening YuhShi does the same.
 */
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

export const GONE_TASK = 'yuhshi-alerts-gone';

/** Finds the list wherever this phone's system puts it: Apple beside `aps`, Google as words inside `body`. */
export function goneIn(x: unknown, deep = 0): string[] {
  if (typeof x === 'string' && x.startsWith('{')) {
    try {
      return goneIn(JSON.parse(x), deep + 1);
    } catch {
      return [];
    }
  }
  if (!x || typeof x !== 'object' || deep > 5) return [];
  const g = (x as { gone?: unknown }).gone;
  if (Array.isArray(g)) return g.filter((i): i is string => typeof i === 'string');
  for (const v of Object.values(x)) {
    const found = goneIn(v, deep + 1);
    if (found.length) return found;
  }
  return [];
}
export async function closeAlerts(ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  // An alarm stopped elsewhere has rings still to come on this phone.
  const alarms = ids.filter((id) => id.startsWith('alarm:'));
  if (alarms.length) for (const q of await Notifications.getAllScheduledNotificationsAsync()) if (alarms.some((id) => q.identifier.startsWith(`${id}:`))) await Notifications.cancelScheduledNotificationAsync(q.identifier);
  for (const n of await Notifications.getPresentedNotificationsAsync()) {
    const q = n.request;
    const d = { ...((q.trigger as { payload?: Record<string, unknown> } | null)?.payload ?? {}), ...(q.content.data ?? {}) } as { id?: string };
    if (d.id && ids.includes(d.id)) await Notifications.dismissNotificationAsync(q.identifier);
  }
}
TaskManager.defineTask(GONE_TASK, async ({ data, error }) => {
  if (!error) await closeAlerts(goneIn(data));
});
