/**
 * YuhShi closed for maintenance, as the app knows it (registers/maintenance.v1.json): asked when the app opens, every few
 * minutes after that and every half minute while it is closed, and told at once by any answer that says so.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { maintenance as R, noticeOf, type Maintenance } from '@yuhshi/registers/maintenance';
import type { Api } from './api';

export interface Closed { m: Maintenance | null; staff: boolean; /** One more each time YuhShi opens again, so every list is asked for afresh. */ opened: number; /** The planned one someone has read and put away; it comes back for the last minutes. */ away: string | null }
let now: Closed = { m: null, staff: false, opened: 0, away: null };
const heard = new Set<() => void>();
const set = (next: Closed) => {
  if (JSON.stringify(next) === JSON.stringify(now)) return;
  now = next;
  heard.forEach((f) => f());
};
export const closedNow = () => now;
/** An answer from YuhShi said it is closed. */
export const saidClosed = (m: unknown): void => {
  if (m && typeof m === 'object' && 'reason' in m) set({ ...now, m: m as Maintenance, staff: false });
};
/** The app itself is closed (yuhshi.com alone never closes it), by this device's clock too, so a planned one starts on the minute. */
export const isClosed = (m: Maintenance | null, at = Date.now()): boolean => !!m && R.scopes[m.scope].app && (m.on || Date.parse(m.startsAt) <= at);

export async function askClosed(api: Pick<Api, 'get'>): Promise<void> {
  const r = await api.get<{ maintenance: Maintenance | null; staff?: boolean }>('/v1/public/maintenance');
  // No answer: what was known stays; the connection's own words say the rest.
  if (!r.ok || !('maintenance' in (r.data ?? {}))) return;
  const m = r.data.maintenance;
  const was = isClosed(now.m) && !now.staff;
  const shut = isClosed(m) && !r.data.staff;
  // Everyone comes back over a few seconds, not in the same one.
  if (was && !shut) await new Promise((f) => setTimeout(f, Math.random() * R.asked.spreadSeconds * 1000));
  set({ ...now, m, staff: r.data.staff === true, opened: now.opened + (was && !shut ? 1 : 0) });
}
export const putAway = () => set({ ...now, away: now.m?.startsAt ?? null });
export const useClosed = (): Closed => useSyncExternalStore((f) => (heard.add(f), () => void heard.delete(f)), closedNow, closedNow);

/** Asks as often as it matters. Mounted once, at the root. */
export function useAskClosed(api: Pick<Api, 'get'>): void {
  const { m } = useClosed();
  const often = m !== null;
  useEffect(() => {
    void askClosed(api);
    const t = setInterval(() => void askClosed(api), often ? R.asked.clientSeconds * 1000 : 5 * 60_000);
    return () => clearInterval(t);
  }, [api, often]);
}
/** The clock, for the line that shows how far along it is and the last minutes before. */
export function useMinute(on: boolean, every = 5000): number {
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setAt(Date.now());
    const t = setInterval(() => setAt(Date.now()), every);
    return () => clearInterval(t);
  }, [on, every]);
  return at;
}
export { noticeOf };
/** For tests. */
export const forgetClosed = () => set({ m: null, staff: false, opened: 0, away: null });
