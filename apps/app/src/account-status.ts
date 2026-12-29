/**
 * How this account stands (registers/violations.v1.json), read once for every screen that asks: Account status, the
 * window about a new decision, and the places where something is off for now. Only the person sees it.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { AccountStatus } from '@yuhshi/contracts';
import { isFeature, type Feature } from '@yuhshi/registers/violations';
import { useApp } from './context';

/** An older server that says less is read as nothing being off. */
const EMPTY: AccountStatus = { standing: 'good', decisions: [], off: [], counts: {}, limit: null };
type Kept = { who: string | null; status: AccountStatus | null; error: 'offline' | 'other' | null };
let kept: Kept = { who: null, status: null, error: null };
const heard = new Set<() => void>();
const put = (next: Kept) => {
  kept = next;
  heard.forEach((f) => f());
};
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

/** Something refused because it is off for this person: said by the server with every answer, shown by one window. */
let refused: Feature | null = null;
const refusals = new Set<() => void>();
export function saidLimited(field: string | undefined): void {
  const f = field?.startsWith('limited:') ? field.slice(8) : null;
  if (!isFeature(f)) return;
  refused = f;
  refusals.forEach((x) => x());
}
export const closeLimited = (): void => {
  refused = null;
  refusals.forEach((x) => x());
};
export const useLimited = (): Feature | null => useSyncExternalStore((f) => (refusals.add(f), () => void refusals.delete(f)), () => refused, () => null);

/** `load`: this screen asks for the newest; the others follow. */
export function useAccountStatus(load = false): Kept & { reload: () => Promise<void> } {
  const { session, snap } = useApp();
  const me = snap.status === 'signed-in' ? (snap.me?.userId ?? null) : null;
  const offline = snap.connection === 'offline';
  const now = useSyncExternalStore(listen, () => kept, () => kept);
  const reload = useCallback(async () => {
    if (!me) return;
    const r = await session.api.get<AccountStatus>('/v1/me/decisions');
    if (r.ok) put({ who: me, status: { ...EMPTY, ...r.data }, error: null });
    else put({ who: me, status: kept.who === me ? kept.status : null, error: r.kind === 'offline' ? 'offline' : 'other' });
  }, [session, me]);
  useEffect(() => {
    if (load && me && !offline) void reload();
  }, [load, me, offline, reload, snap.outbox.waiting]);
  return { ...(now.who === me ? now : { who: me, status: null, error: null }), ...(offline && now.who !== me ? { error: 'offline' as const } : {}), reload };
}

/** Whether a part of YuhShi is off for this person now, and until when. A business's ads are not theirs alone. */
export function useOff(feature: Feature): { until: string | null; decisionId: string } | null {
  const { status } = useAccountStatus();
  const off = status?.off.find((x) => x.feature === feature && !x.org);
  if (off) return off.until && off.until <= new Date().toISOString() ? null : { until: off.until, decisionId: off.decisionId };
  return null;
}
/** For tests: as when YuhShi has just been opened. */
export function forgetStatus(): void {
  refused = null;
  put({ who: null, status: null, error: null });
}
