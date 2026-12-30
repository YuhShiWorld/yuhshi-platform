// Notifications (owner, 2026-12-09; registers/notifications.v1.json): about people and your own things, never popularity.
import notificationsRegister from '../../../registers/notifications.v1.json';

export const notifications = notificationsRegister;
export type NotificationKind = (typeof notificationsRegister.kinds)[number]['id'];
export const NOTIFICATION_KINDS = notificationsRegister.kinds.map((k) => k.id) as NotificationKind[];

const ALWAYS = new Set(notificationsRegister.kinds.filter((k) => (k as { always?: boolean }).always).map((k) => k.id));
export const alwaysTold = (kind: string): boolean => ALWAYS.has(kind);

/** Whether a person wants this kind (their Settings choice, or the register's default). */
export function wants(settings: Partial<Record<string, boolean>> | null | undefined, kind: NotificationKind): boolean {
  // What a person must know about their account can't be switched off.
  if (ALWAYS.has(kind)) return true;
  const own = settings?.[kind];
  if (typeof own === 'boolean') return own;
  return notificationsRegister.kinds.find((k) => k.id === kind)?.default ?? false;
}

/** Several notifications about one thing become one row: the newest first, with how many others. */
export function grouped<T extends { kind: string; subject: string; actor: string | null; at: string; readAt: string | null }>(items: readonly T[]): Array<T & { others: number; unread: boolean }> {
  const by = new Map<string, T[]>();
  for (const n of [...items].sort((a, b) => b.at.localeCompare(a.at))) {
    const k = `${n.kind}:${n.subject}`;
    by.set(k, [...(by.get(k) ?? []), n]);
  }
  return [...by.values()].map((list) => {
    const actors = new Set(list.map((n) => n.actor).filter(Boolean));
    return { ...list[0]!, others: Math.max(0, actors.size - 1), unread: list.some((n) => !n.readAt) };
  });
}
