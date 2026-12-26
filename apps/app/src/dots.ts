/**
 * The bottom bar's dots (owner, 2026-12-08): a dot, never a number. World: your turn in a YuhShi, or someone asked you
 * for one. Keep Ups: something new in YuhChat. Light on purpose:
 * one small request a minute while online, so the first screen does not load the exchange screens.
 */
import { useEffect, useState } from 'react';
import { useApp } from './context';
import type { Tab } from './nav';
import { closeAlerts } from './push';

type Waiting = { away?: boolean; status: string; role: string; next: string | null };

/** The World tab's dot: your turn first, then someone who asked you. Null when nothing waits. */
export function worldDot(list: readonly Waiting[] | null): 'turn' | 'match' | null {
  if (!list) return null;
  if (list.some((x) => !x.away && x.next !== null && x.status === 'active')) return 'turn';
  if (list.some((x) => !x.away && x.status === 'asked' && x.role === 'invited')) return 'match';
  return null;
}

/**
 * Unread notifications (owner, 2026-12-09): one number shared by the bell, the Profile dot and the Notifications
 * screen. The bell shows a dot, never a count; the count is only said in words on the Notifications screen.
 */
let unreadNow = 0;
let asked = false;
/** Whether YuhShi has said how many there are: "all caught up" is never said before that. */
export const unreadKnown = () => asked;
const unreadListeners = new Set<(n: number) => void>();
export function setUnread(n: number): void {
  unreadNow = n;
  asked = true;
  unreadListeners.forEach((l) => l(n));
}
/** The list as just read: how many are new, and which alerts were opened on another device and go from this screen. */
export function heardNotices(d: { unread: number; gone?: string[] }): void {
  setUnread(d.unread);
  if (d.gone?.length) void closeAlerts(d.gone).catch(() => undefined);
}
export const onUnread = (l: (n: number) => void) => {
  unreadListeners.add(l);
  return () => void unreadListeners.delete(l);
};
export function useUnread(): number {
  const { session, snap } = useApp();
  const [n, setN] = useState(unreadNow);
  useEffect(() => {
    unreadListeners.add(setN);
    return () => void unreadListeners.delete(setN);
  }, []);
  useEffect(() => {
    if (snap.status !== 'signed-in') return;
    const check = () => void session.api.get<{ unread: number; gone?: string[] }>('/v1/notifications').then((r) => r.ok && heardNotices(r.data));
    check();
    if (snap.connection === 'offline') return;
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [session, snap.status, snap.connection]);
  return n;
}

/** Something new in YuhChat: shared by the Keep Ups tab and the list of chats, never a number. */
let chatNow = false;
const chatListeners = new Set<() => void>();
export const chatUnread = () => chatNow;
export function setChatUnread(on: boolean): void {
  if (chatNow === on) return;
  chatNow = on;
  chatListeners.forEach((l) => l());
}
export const onChatUnread = (l: () => void) => {
  chatListeners.add(l);
  return () => void chatListeners.delete(l);
};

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
  const [chat, setChat] = useState(chatUnread());
  useEffect(() => onChatUnread(() => setChat(chatUnread())), []);
  useEffect(() => {
    if (snap.status !== 'signed-in' || snap.connection === 'offline') return;
    const check = () => void session.api.get<{ unread: boolean }>('/v1/chat/list').then((r) => r.ok && setChatUnread(Boolean(r.data.unread)));
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [session, snap.status, snap.connection]);
  const unread = useUnread();
  return { ...(chat ? { keepups: w.t('chat.new') } : {}), ...(world ? { world: w.t(world === 'turn' ? 'world.dotTurn' : 'world.dotMatch') } : {}), ...(unread ? { profile: w.t('notifications.dot') } : {}) };
}
