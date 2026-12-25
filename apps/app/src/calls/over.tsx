/**
 * A call coming in while another call or room is on (owner, 2026-12-25; registers/calls.v1.json incoming). A stage is
 * its own window over the app, so the banner is drawn inside it (`OverCall`), where touch, keyboard and screen reader
 * reach it on every device. The stage also says how it is left, for End and answer.
 */
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';

type On = { end: () => Promise<unknown>; slot: boolean };
let on: On | null = null;
let banner: ReactNode = null;
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

/** The call that is on now, wherever it was started. `slot`: its window covers the app, so what comes in shows there. */
export function useOnCall(end: () => Promise<unknown>, slot: boolean): void {
  const last = useRef(end);
  last.current = end;
  useEffect(() => {
    const mine: On = { end: () => last.current(), slot };
    on = mine;
    tell();
    return () => {
      if (on === mine) on = null;
      tell();
    };
  }, [slot]);
}
export const useCallOn = (): On | null => useSyncExternalStore(listen, () => on, () => null);
/** What is drawn over the call that is on. */
export function showOver(next: ReactNode): void {
  if (banner === next) return;
  banner = next;
  tell();
}
export function OverCall(): ReactNode {
  return useSyncExternalStore(listen, () => banner, () => null);
}
