// YuhCheck and YuhGo (MVP2 6.6, owner 2026-12-16; registers/calls.v1.json): the check-in pill during live
// conversations and the rules of a private two-person call.
import callsRegister from '../../../registers/calls.v1.json';
import { places } from './index';
import { momentIn } from './yuhshi-day';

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
  | 'keep-up-host-leave'
  | 'end-live'
  | 'end-everyone'
  | 'block'
  | 'report';
/**
 * Where the checkpoints run: each call kind reads one table; YuhGo also replaces some choices. The host-only kinds
 * (owner, 2026-12-23: YuhCheck improvements) are YuhPub, YuhEvents rooms and YuhSpace rooms; nobody else there sees one.
 */
export type CallKind = 'hop' | 'go' | 'group-host' | 'group-member' | 'pub-host' | 'event-host' | 'space-host';
/** Where the table's minutes count from: the call's start, or (event rooms) the event's planned end. */
export type CheckFrom = { offsetMinutes?: number };

export type Checkpoint = { minute: number; stage: CheckStage; no: CheckChoice[] };

export const tableOf = (kind: CallKind): CheckTable => (kind === 'hop' || kind === 'go' ? 'one-to-one' : kind);
type Table = { points: Checkpoint[]; hostOnly?: boolean; from?: string; after?: { everyMinutes: number; stage: CheckStage; no: CheckChoice[] } };
const table = (kind: CallKind) => callsRegister.yuhcheck.tables[tableOf(kind)] as Table;

/** Whether only the host of this kind of room is ever asked (YuhPub, YuhEvents rooms, YuhSpace rooms). */
export const hostOnly = (kind: CallKind): boolean => table(kind).hostOnly === true;

/**
 * Minutes from joining to an event's planned end (startsAt + minutes), for `offsetMinutes` in event rooms. Negative
 * when the host joined after it; then only the later every-30 check-ins still come.
 */
export function plannedEndOffset(o: { joinedAt: number; startsAt: string; minutes: number }): number {
  return Math.round((Date.parse(o.startsAt) + o.minutes * 60_000 - o.joinedAt) / 60_000);
}

/** The checkpoint at a given minute of a call, or null: the listed ones, then one every N minutes after the last. */
export function checkpointAt(kind: CallKind, minute: number, from: CheckFrom = {}): Checkpoint | null {
  const t = table(kind);
  const shift = from.offsetMinutes ?? 0;
  if (minute < 1) return null;
  const listed = t.points.find((p) => p.minute + shift === minute);
  if (listed) return { ...listed, minute };
  const last = t.points[t.points.length - 1]!.minute + shift;
  if (t.after && minute > last && (minute - last) % t.after.everyMinutes === 0) return { minute, stage: t.after.stage, no: t.after.no };
  return null;
}

/** Every checkpoint minute up to and including `untilMinute`, in order (never before the first minute of the call). */
export function checkpointMinutes(kind: CallKind, untilMinute: number, from: CheckFrom = {}): number[] {
  const t = table(kind);
  const shift = from.offsetMinutes ?? 0;
  const out = t.points.map((p) => p.minute + shift).filter((m) => m <= untilMinute);
  const last = t.points[t.points.length - 1]!.minute + shift;
  if (t.after) for (let m = last + t.after.everyMinutes; m <= untilMinute; m += t.after.everyMinutes) out.push(m);
  return out.filter((m) => m >= 1);
}

/**
 * Which checkpoint to show now, or null. Never stacks: of the checkpoints due and not yet handled, only the newest
 * shows (the older ones are passed over). A checkpoint is still worth showing for `answerSeconds` after its time, or,
 * when it waited for something important to finish, as soon as that is done and no newer one has come.
 */
export function dueCheckpoint(o: { kind: CallKind; elapsedSeconds: number; handled: ReadonlySet<number>; deferred: boolean; reported?: boolean } & CheckFrom): Checkpoint | null {
  // After Report, no more check-ins in that call (owner, 2026-12-23).
  if (o.deferred || o.reported) return null;
  const minutes = checkpointMinutes(o.kind, Math.floor(o.elapsedSeconds / 60), o);
  const newest = minutes[minutes.length - 1];
  if (newest === undefined || o.handled.has(newest)) return null;
  return checkpointAt(o.kind, newest, o);
}

/** What a due check-in waits for (registers/calls.v1.json deferWhile): never two notices at once, never while small. */
export type CheckWaits = Partial<Record<'sheet' | 'softStart' | 'ringing' | 'onBreak' | 'cameraAsking' | 'reporting' | 'otherNotice' | 'small' | 'background', boolean>>;
export const checkWaits = (o: CheckWaits): boolean => Object.values(o).some(Boolean);

/** Seconds to answer: longer while a screen reader is on (registers/calls.v1.json answerSecondsScreenReader). */
export const answerSeconds = (screenReader: boolean): number => (screenReader ? callsRegister.yuhcheck.answerSecondsScreenReader : callsRegister.yuhcheck.answerSeconds);

/** Whether the Wrap up countdown is read out at this many minutes left: at 1 minute and at the end only. */
export const readWrapAt = (minutesLeft: number): boolean => (callsRegister.yuhcheck.readOut.wrapUpAtMinutes as readonly number[]).includes(minutesLeft);

/**
 * The choices a "No" offers in this call: the call's replacements (YuhGo: Next becomes Keep going; G-YuhGo members:
 * Keep Up with Host & Leave is plain Leave), without the ones whose
 * feature isn't built yet (they show the day it is).
 */
export function choicesFor(kind: CallKind, point: Checkpoint, built: ReadonlySet<string> = new Set()): CheckChoice[] {
  const replace = ((callsRegister.yuhcheck.replace as Record<string, unknown>)[kind === 'go' ? 'yuhgo' : kind] ?? {}) as Partial<Record<CheckChoice, CheckChoice>>;
  const needs = callsRegister.yuhcheck.needs as Partial<Record<CheckChoice, string>>;
  const out: CheckChoice[] = [];
  const add = (c: CheckChoice) => {
    const choice = replace[c] ?? c;
    if (needs[choice] && !built.has(choice)) return;
    if (!out.includes(choice)) out.push(choice);
  };
  for (const c of point.no) add(c);
  // No always offers Report and Leave where the person is looking (owner, 2026-12-23): last, Report at the very end.
  const safety = callsRegister.yuhcheck.safety;
  const t = tableOf(kind);
  if ((safety.tables as readonly string[]).includes(t)) {
    const leave = (safety.leaveAs as Record<string, CheckChoice>)[t];
    if (leave) {
      const i = out.indexOf(replace[leave] ?? leave);
      if (i >= 0) out.splice(i, 1);
      add(leave);
    }
    if (t === 'one-to-one') for (const c of safety.oneToOneAlso as CheckChoice[]) add(c);
    for (const c of safety.always as CheckChoice[]) add(c);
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

// How a call comes in (owner, 2026-12-25; registers/calls.v1.json incoming).
const IN = callsRegister.incoming;
export type CallAbout = 'talk' | 'question' | 'important';
export const CALL_ABOUT = IN.about.choices as CallAbout[];
/** Why someone calls: one of the register's words, or nothing. */
export const aboutOf = (x: unknown): CallAbout | null => ((CALL_ABOUT as unknown[]).includes(x) ? (x as CallAbout) : null);
export type Later = '10m' | '1h' | 'tonight' | 'tomorrow';
export const isLater = (x: unknown): x is Later => (IN.later.choices as unknown[]).includes(x);
const dayAndHour = (zone: string, now: Date): { date: string; hour: number; minute: number } => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
};
const zoneOr = (zone: string | null): string => {
  try {
    if (zone) return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    // A zone nobody knows: the time everywhere.
  }
  return 'UTC';
};
/** When to call back, on the person's own clock: tonight until 18:00, after that tomorrow. */
export function laterNow(zone: string | null, now: Date): Later[] {
  return (IN.later.choices as Later[]).filter((l) => (l === 'tonight' ? dayAndHour(zoneOr(zone), now).hour < IN.later.tonightUntilHour : l !== 'tomorrow' || dayAndHour(zoneOr(zone), now).hour >= IN.later.tonightUntilHour));
}
export function callBackAt(later: Later, now: Date, zone: string | null): Date {
  if (later === '10m') return new Date(now.getTime() + 10 * 60_000);
  if (later === '1h') return new Date(now.getTime() + 60 * 60_000);
  const z = zoneOr(zone);
  const { date } = dayAndHour(z, now);
  const at = momentIn(date, later === 'tonight' ? IN.later.tonightHour : IN.later.tomorrowHour, z);
  // Tomorrow's hour, or tonight asked for once it has gone by.
  return later === 'tomorrow' || at <= now ? momentIn(new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10), later === 'tonight' ? IN.later.tonightHour : IN.later.tomorrowHour, z) : at;
}
/** The zone of a country where it is night now; null by day, and wherever a country has more than one time. */
export function nightIn(country: string | null | undefined, now: Date): string | null {
  const zones = places.find((p) => p.code === country)?.timeZones ?? [];
  if (!zones.length) return null;
  const times = zones.map((z) => dayAndHour(z, now));
  if (new Set(times.map((t) => `${t.date} ${t.hour}:${t.minute}`)).size !== 1) return null;
  const { hour } = times[0]!;
  return hour >= IN.night.from || hour < IN.night.to ? zones[0]! : null;
}
/** A weak line while it rings: what the browser says of it, or two slow answers in a row. */
export const weakToAnswer = (d: { type?: string | undefined; saver?: boolean | undefined; trips: readonly number[] }): boolean => (d.type !== undefined && IN.weak.types.includes(d.type)) || (d.trips.length >= IN.weak.looks && d.trips.slice(-IN.weak.looks).every((t) => t > IN.weak.roundTripOverMs));
