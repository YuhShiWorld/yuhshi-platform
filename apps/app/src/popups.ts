/**
 * The one controller of pop-ups in the app (NOTICE; registers/notice.v1.json popUps): a window that comes by itself says
 * it would like to show with `usePopUp` and shows only when it is its turn. One at a time, by the register's order;
 * nothing over a payment, a password, a call, filming, typing or a playing video except safety, security and a call.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { nextPopUp, notice, popUp, type PopUpId } from '@yuhshi/registers/notice';

const waiting = new Set<PopUpId>();
const busy = new Set<string>();
const heard = new Set<() => void>();
let unasked = 0;
let showing: PopUpId | null = null;

function settle(): void {
  const next = nextPopUp([...waiting], { busy: busy.size > 0, unasked, showing });
  if (next === showing) return;
  if (next && !popUp(next).asked && notice.popUps.limited.includes(popUp(next).order)) unasked += 1;
  showing = next;
  heard.forEach((f) => f());
}
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

/** True while it is this one's turn. `wants`: it has something to show. */
export function usePopUp(id: PopUpId, wants: boolean): boolean {
  useEffect(() => {
    if (!wants) return;
    waiting.add(id);
    settle();
    return () => {
      waiting.delete(id);
      settle();
    };
  }, [id, wants]);
  return useSyncExternalStore(listen, () => showing === id, () => false) && wants;
}
/** A call or a payment is under way: even the maintenance page waits for it. */
export const useInTheMiddle = (): boolean => useSyncExternalStore(listen, () => busy.has('call') || busy.has('payment'), () => false);
export const isBusy = (): boolean => busy.size > 0;
/** Something is going on that nothing may cover. */
export function useBusy(what: string, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    busy.add(what);
    settle();
    heard.forEach((f) => f());
    return () => {
      busy.delete(what);
      settle();
      heard.forEach((f) => f());
    };
  }, [what, on]);
}

/** A useful moment (registers/notice.v1.json install.useful): a video finished, someone kept up with, a message sent. */
type Useful = 'video-finished' | 'keep-up' | 'booked' | 'message-sent' | 'ordered';
const useful = new Set<() => void>();
let was = false;
export function wasUseful(_what: Useful): void {
  if (was) return;
  was = true;
  useful.forEach((f) => f());
}
/** Told once in a visit, also when the moment came first. */
export const onUseful = (f: () => void): (() => void) => {
  if (was) f();
  useful.add(f);
  return () => void useful.delete(f);
};
/** For tests: as when YuhShi has just been opened. */
export function freshVisit(): void {
  waiting.clear();
  busy.clear();
  unasked = 0;
  showing = null;
  was = false;
}
