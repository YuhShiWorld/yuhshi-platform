/**
 * The bottom bar's dots (owner, 2026-12-08): a dot, never a number. World: your turn in a YuhShi, or someone asked you
 * for one. Keep Ups: a message, a YuhGo invite or a new keep-up, once messages and calls are built. Light on purpose:
 * one small request a minute while online, so the first screen does not load the exchange screens.
 */
import { useEffect, useState } from 'react';
import { useApp } from './context';
import type { Tab } from './nav';

type Waiting = { status: string; role: string; next: string | null };

/** The World tab's dot: your turn first, then someone who asked you. Null when nothing waits. */
export function worldDot(list: readonly Waiting[] | null): 'turn' | 'match' | null {
  if (!list) return null;
  if (list.some((x) => x.next !== null && x.status === 'active')) return 'turn';
  if (list.some((x) => x.status === 'asked' && x.role === 'invited')) return 'match';
  return null;
}

/**
 * Unread notifications (owner, 2026-12-09): one number shared by the bell, the Profile dot and the Notifications
 * screen. The bell shows a dot, never a count; the count is only said in words on the Notifications screen.
 */
let unreadNow = 0;
const unreadListeners = new Set<(n: number) => void>();
export function setUnread(n: number): void {
  unreadNow = n;
  unreadListeners.forEach((l) => l(n));
}
export function useUnread(): number {
  const { session, snap } = useApp();
  const [n, setN] = useState(unreadNow);
  useEffect(() => {
    unreadListeners.add(setN);
    return () => void unreadListeners.delete(setN);
  }, []);
  useEffect(() => {
    if (snap.status !== 'signed-in') return;
    const check = () => void session.api.get<{ unread: number }>('/v1/notifications').then((r) => r.ok && setUnread(r.data.unread));
    check();
    if (snap.connection === 'offline') return;
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [session, snap.status, snap.connection]);
  return n;
}

/** The reason for each tab's dot, read aloud with the tab's name. */
export function useTabDots(): Partial<Record<Tab, string>> {
  const { session, snap, w } = useApp();
  const [world, setWorld] = useState<'turn' | 'match' | null>(null);
  useEffect(() => {
    if (snap.status !== 'signed-in') return;
    const check = () => void session.api.get<{ exchanges: Waiting[] }>('/v1/exchanges').then((r) => r.ok && setWorld(worldDot(r.data.exchanges)));
    check();
    if (snap.connection === 'offline') return;
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [session, snap.status, snap.connection, snap.outbox.waiting]);
  const unread = useUnread();
  return { ...(world ? { world: w.t(world === 'turn' ? 'world.dotTurn' : 'world.dotMatch') } : {}), ...(unread ? { profile: w.t('notifications.dot') } : {}) };
}
