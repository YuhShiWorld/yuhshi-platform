/**
 * The YuhHop that is on now, held by the app and not by the YuhHop screen (owner, 2026-12-23; rule
 * "floating-player"): a call in the floating player keeps going while the person uses the rest of YuhShi, so it
 * can't end because its screen was left. The YuhHop screen hands its call here; `HeldHop` (with the other calls,
 * in the shell) draws the stage.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { CallView, HopEnd } from '../screens/Now';
import type { RoomEnd as GroupEnd, RoomView as GroupView } from './GroupStage';

export interface Held { call: CallView; plus: boolean; onDone: (how: HopEnd) => void }
let held: Held | null = null;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());

/** Hand a call over. The same call handed again (the screen was opened again) only takes the new ending. */
export function holdHop(next: Held): void {
  if (held && held.call.id === next.call.id) { held.onDone = next.onDone; return; }
  held = next;
  tell();
}
/** The call ended. */
export function endHeldHop(how: HopEnd): void {
  const was = held;
  held = null;
  tell();
  was?.onDone(how);
}
export const heldHop = (): Held | null => held;
export function useHeldHop(): Held | null {
  return useSyncExternalStore((f) => { subs.add(f); return () => void subs.delete(f); }, heldHop, heldHop);
}

/** A YuhEvent or YuhSpace room that is on now, held by the app in the same way, so its window outlives its screen. */
export type RoomEnd = 'left' | 'ended' | 'report' | 'block' | 'removed';
export interface HeldRoomView { eventId: string; title: string; onDone: (how: RoomEnd) => void; base?: string; kind?: 'event' | 'room' }
let room: HeldRoomView | null = null;
const roomSubs = new Set<() => void>();
export function holdRoom(next: HeldRoomView): void {
  if (room && room.eventId === next.eventId && room.base === next.base) { room.onDone = next.onDone; return; }
  room = next;
  roomSubs.forEach((f) => f());
}
export function endHeldRoom(how: RoomEnd): void {
  const was = room;
  room = null;
  roomSubs.forEach((f) => f());
  was?.onDone(how);
}
const roomNow = (): HeldRoomView | null => room;
export function useHeldRoom(): HeldRoomView | null {
  return useSyncExternalStore((f) => { roomSubs.add(f); return () => void roomSubs.delete(f); }, roomNow, roomNow);
}
/** Where a screen used to draw the room itself: it hands the room to the app and hears how it ended while it is still open. */
export function HeldRoom(props: HeldRoomView): null {
  const here = useRef(true);
  const done = useRef(props.onDone);
  done.current = props.onDone;
  useEffect(() => {
    here.current = true;
    holdRoom({ ...props, onDone: (how) => { if (here.current) done.current(how); } });
    return () => { here.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.eventId, props.base]);
  return null;
}

/**
 * A G-YuhGo that is on now, held by the app in the same way (rule 63): one started in ＋ goes on over every screen
 * once it floats, also while the person opens a mini app from it. `onFloat` lets the screen it was started from step
 * aside while the call is in the small player.
 */
export interface HeldGroup { room: GroupView; /** Answered with sound only: false. */ camera?: boolean; /** Moved here with the microphone off: false. */ mic?: boolean; onDone: (how: GroupEnd) => void; onFloat?: () => void }
/** Who a new G-YuhGo could not ring, because they are unavailable (rule "profile-modes"): said once, in the call. */
let left: { room: string; names: string[] } | null = null;
export const sayLeftOut = (room: string, names: string[]): void => void (left = { room, names });
export const leftOut = (room: string): string[] => (left?.room === room ? left.names : []);
let group: HeldGroup | null = null;
const groupSubs = new Set<() => void>();
export function holdGroup(next: HeldGroup): void {
  if (group && group.room.id === next.room.id) { group.onDone = next.onDone; group.onFloat = next.onFloat; return; }
  group = next;
  groupSubs.forEach((f) => f());
}
export function endHeldGroup(how: GroupEnd): void {
  const was = group;
  group = null;
  groupSubs.forEach((f) => f());
  was?.onDone(how);
}
/** The call went into the small player: the screen it came from may step aside. */
export function heldGroupFloats(): void {
  const f = group?.onFloat;
  if (group) group.onFloat = undefined;
  f?.();
}
const groupNow = (): HeldGroup | null => group;
export function useHeldGroup(): HeldGroup | null {
  return useSyncExternalStore((f) => { groupSubs.add(f); return () => void groupSubs.delete(f); }, groupNow, groupNow);
}
