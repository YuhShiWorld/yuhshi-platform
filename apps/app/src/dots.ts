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
  return world ? { world: w.t(world === 'turn' ? 'world.dotTurn' : 'world.dotMatch') } : {};
}
