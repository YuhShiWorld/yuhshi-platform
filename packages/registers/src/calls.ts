// YuhCheck and YuhGo (MVP2 6.6, owner 2026-12-16; registers/calls.v1.json): the check-in pill during live
// conversations and the rules of a private two-person call.
import callsRegister from '../../../registers/calls.v1.json';

export const calls = callsRegister;

export type CheckTable = keyof typeof callsRegister.yuhcheck.tables;
export type CheckStage = (typeof callsRegister.yuhcheck.stages)[number];
/** Every choice a "No" can offer, across the tables, plus Keep going (YuhGo's Next). */
export type CheckChoice =
  | 'next'
  | 'wrap-up'
  | 'keep-going'
  | 'change-topic'
  | 'take-break'
  | 'try-game'
  | 'keep-up-end'
  | 'yuhdrop-end'
  | 'end'
  | 'save-later'
  | 'start-game'
  | 'end-room'
  | 'pass-host-leave'
  | 'leave'
  | 'mute-stay'
  | 'keep-up-host-leave';
/** Where the checkpoints run: each call kind reads one table; YuhGo also replaces some choices. */
export type CallKind = 'hop' | 'go' | 'group-host' | 'group-member';

export type Checkpoint = { minute: number; stage: CheckStage; no: CheckChoice[] };

const tableOf = (kind: CallKind): CheckTable => (kind === 'hop' || kind === 'go' ? 'one-to-one' : kind);

/** The checkpoint at a given minute of a call, or null: the listed ones, then one every N minutes after the last. */
export function checkpointAt(kind: CallKind, minute: number): Checkpoint | null {
  const t = callsRegister.yuhcheck.tables[tableOf(kind)] as { points: Checkpoint[]; after?: { everyMinutes: number; stage: CheckStage; no: CheckChoice[] } };
  const listed = t.points.find((p) => p.minute === minute);
  if (listed) return listed;
  const last = t.points[t.points.length - 1]!.minute;
  if (t.after && minute > last && (minute - last) % t.after.everyMinutes === 0) return { minute, stage: t.after.stage, no: t.after.no };
  return null;
}

/** Every checkpoint minute up to and including `untilMinute`, in order. */
export function checkpointMinutes(kind: CallKind, untilMinute: number): number[] {
  const t = callsRegister.yuhcheck.tables[tableOf(kind)] as { points: Checkpoint[]; after?: { everyMinutes: number } };
  const out = t.points.map((p) => p.minute).filter((m) => m <= untilMinute);
  const last = t.points[t.points.length - 1]!.minute;
  if (t.after) for (let m = last + t.after.everyMinutes; m <= untilMinute; m += t.after.everyMinutes) out.push(m);
  return out;
}

/**
 * Which checkpoint to show now, or null. Never stacks: of the checkpoints due and not yet handled, only the newest
 * shows (the older ones are passed over). A checkpoint is still worth showing for `answerSeconds` after its time, or,
 * when it waited for something important to finish, as soon as that is done and no newer one has come.
 */
export function dueCheckpoint(o: { kind: CallKind; elapsedSeconds: number; handled: ReadonlySet<number>; deferred: boolean }): Checkpoint | null {
  if (o.deferred) return null;
  const minutes = checkpointMinutes(o.kind, Math.floor(o.elapsedSeconds / 60));
  const newest = minutes[minutes.length - 1];
  if (newest === undefined || o.handled.has(newest)) return null;
  return checkpointAt(o.kind, newest);
}

/**
 * The choices a "No" offers in this call: the call's replacements (YuhGo: Next becomes Keep going; G-YuhGo members:
 * Keep Up with Host & Leave is plain Leave), without the ones whose
 * feature isn't built yet (they show the day it is).
 */
export function choicesFor(kind: CallKind, point: Checkpoint, built: ReadonlySet<string> = new Set()): CheckChoice[] {
  const replace = ((callsRegister.yuhcheck.replace as Record<string, unknown>)[kind === 'go' ? 'yuhgo' : kind] ?? {}) as Partial<Record<CheckChoice, CheckChoice>>;
  const needs = callsRegister.yuhcheck.needs as Partial<Record<CheckChoice, string>>;
  const out: CheckChoice[] = [];
  for (const c of point.no) {
    const choice = replace[c] ?? c;
    if (needs[choice] && !built.has(choice)) continue;
    if (!out.includes(choice)) out.push(choice);
  }
  return out;
}

/** The next topic or game card, never the same twice in a row. */
export function nextCard(list: readonly string[], current: string | null, pick: () => number = Math.random): string {
  const others = current ? list.filter((x) => x !== current) : [...list];
  return others[Math.floor(pick() * others.length) % others.length]!;
}

/**
 * How much video a person on Free has left today, in seconds (YuhGo): sound is never limited, so the call goes on
 * without pictures when this reaches 0. Plus and above: unlimited (null).
 */
export function videoSecondsLeft(o: { paid: boolean; usedSecondsToday: number }): number | null {
  if (o.paid) return null;
  return Math.max(0, callsRegister.yuhgo.freeVideoMinutesPerDay * 60 - o.usedSecondsToday);
}
