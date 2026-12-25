// Alerts while YuhShi is closed (registers/push.v1.json; build session M1): where they may go, quiet hours and round-up times.
import register from '../../../registers/push.v1.json';
import { isCallsQuiet, isMode, notice, type CallsQuiet, type NoticeMode } from './notice';
import { applyPreset, keepUp, newKeepUp, presetOf, presetsFor, type KeepUpPreset, type KeepUpSetting, type KeepUpTarget } from './keepup';

export const push = register;
export type PushDeviceKind = 'web' | 'android' | 'ios';
export interface PushPrefs {
  /** Hours of the day on the person's own clock; null when quiet hours are off. */
  quiet: { from: number; to: number } | null;
  /** Names in alerts; off: only "Something new in YuhShi". */
  names: boolean;
  /** YuhShi's sounds with alerts; off: alerts come without any sound. */
  sounds: boolean;
  /** The hour Keep up round-ups come. */
  roundUpHour: number;
  /** Your own start for new Keep ups; null: YuhShi's (The essentials). */
  start: KeepUpPreset | null;
  /** While this person's Data Saver is on, what would come right away waits for the round-up; Live still comes. */
  saverRoundUps: boolean;
  /** The calm week: off, in YuhShi, or by email. */
  week: 'off' | 'app' | 'letter';
  /** Holiday: no news from Keep ups until then. */
  holidayUntil: string | null;
  /** Everything, Important only, or Only calls and safety (registers/notice.v1.json modes). */
  mode: NoticeMode;
  /** Who may ring in quiet hours. */
  callsQuiet: CallsQuiet;
}
const hour = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 23;

/** What is kept, whatever was sent: anything not valid falls back to how it was, or to the start. */
export function pushPrefs(given: unknown, was?: PushPrefs): PushPrefs {
  const g = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
  const base: PushPrefs = was ?? { quiet: null, names: push.names.default, sounds: push.sounds.default, roundUpHour: push.roundUp.hour, start: null, saverRoundUps: false, week: 'off', holidayUntil: null, mode: notice.modes.start as NoticeMode, callsQuiet: notice.quietThrough.calls.start as CallsQuiet };
  const q = g.quiet as { from?: unknown; to?: unknown } | null | undefined;
  return {
    quiet: q === null ? null : q && hour(q.from) && hour(q.to) && q.from !== q.to ? { from: q.from, to: q.to } : base.quiet,
    names: typeof g.names === 'boolean' ? g.names : base.names,
    sounds: typeof g.sounds === 'boolean' ? g.sounds : base.sounds,
    roundUpHour: hour(g.roundUpHour) ? g.roundUpHour : base.roundUpHour,
    start: g.start === null ? null : isStart(g.start) ? g.start : base.start,
    saverRoundUps: typeof g.saverRoundUps === 'boolean' ? g.saverRoundUps : base.saverRoundUps,
    week: (push.week.places as unknown[]).includes(g.week) ? (g.week as PushPrefs['week']) : base.week,
    holidayUntil: g.holidayUntil === null ? null : typeof g.holidayUntil === 'string' && !Number.isNaN(Date.parse(g.holidayUntil)) ? new Date(g.holidayUntil).toISOString() : base.holidayUntil,
    mode: isMode(g.mode) ? g.mode : base.mode,
    callsQuiet: isCallsQuiet(g.callsQuiet) ? g.callsQuiet : base.callsQuiet,
  };
}

/** The starts to choose from: every ready choice except My choice, which is made for one person at a time. */
export const STARTS = presetsFor('person').filter((p) => p !== 'choice');
export const isStart = (x: unknown): x is KeepUpPreset => (STARTS as unknown[]).includes(x);
/** The setting a new Keep up begins with: the person's own start, or The essentials. */
export const startSetting = (start: KeepUpPreset | null | undefined): KeepUpSetting => (start ? applyPreset('person', start, newKeepUp('person')) : newKeepUp('person'));
/** With Data Saver on, if the person chose it: right away becomes the round-up. Live is only a line of words, and over later, so it still comes. */
export const saves = (p: Pick<PushPrefs, 'saverRoundUps'>, saverOn: boolean, kind: string): boolean => p.saverRoundUps && saverOn && !(keepUp.liveKinds as readonly string[]).includes(kind);

/** The date, weekday and hour on a person's own clock; UTC when their zone isn't known. */
export function clockIn(zone: string | null | undefined, now: Date): { date: string; weekday: string; hour: number } {
  const at = (timeZone: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'long', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, weekday: p.weekday!.toLowerCase(), hour: Number(p.hour) };
  };
  try {
    return at(zone || 'UTC');
  } catch {
    return at('UTC');
  }
}
/** Quiet now? From 22 to 7 runs over midnight; the last hour is not quiet any more. */
export function isQuiet(p: Pick<PushPrefs, 'quiet'>, atHour: number): boolean {
  if (!p.quiet) return false;
  const { from, to } = p.quiet;
  return from < to ? atHour >= from && atHour < to : atHour >= from || atHour < to;
}
/** The hour a round-up really comes: the chosen one, or the end of quiet hours when it falls inside them. */
export const roundUpAt = (p: Pick<PushPrefs, 'quiet' | 'roundUpHour'>): number => (isQuiet(p, p.roundUpHour) ? p.quiet!.to : p.roundUpHour);

/** Only the browsers' own push services: an address is never taken on trust, so YuhShi can't be made to call another site. */
export function isPushAddress(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 1000) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.port && !u.username && push.devices.web.hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/** `answer` and `decline` are only on a ringing call (apps/api/src/modules/ring.ts), never on a notice. */
export type AlertAction = 'join' | 'remind-1h' | 'watch-later' | 'pause' | 'answer' | 'decline';
export const RING_ACTIONS: AlertAction[] = ['answer', 'decline'];
const ACTIONS = push.actions.of as Partial<Record<string, AlertAction[]>>;
/** The buttons an alert or a notice of this kind can have, in order; the server leaves out those that don't fit it. */
export const actionsOf = (kind: string): AlertAction[] => ACTIONS[kind] ?? [];
/** The same buttons as one name for the phones, which keep each set ready (no dashes: iPhones refuse them). */
export const actionSet = (actions: readonly AlertAction[]): string => `yuhshi_${actions.join('_').replaceAll('-', '_')}`;
/** Every set an alert can come with, so a phone app can prepare them all. */
export function actionSets(): AlertAction[][] {
  const sets = new Map<string, AlertAction[]>();
  for (const all of Object.values(ACTIONS) as AlertAction[][])
    for (let n = 1; n < 1 << all.length; n++) {
      const some = all.filter((_, i) => n & (1 << i));
      sets.set(actionSet(some), some);
    }
  sets.set(actionSet(RING_ACTIONS), RING_ACTIONS);
  return [...sets.values()];
}

export type AlertSound = 'live' | 'video' | 'event' | 'message' | 'tine' | 'breath' | 'bell' | 'drum';
export const ALERT_SOUNDS = [...push.sounds.kinds, ...push.sounds.people] as AlertSound[];
export const isPersonSound = (x: unknown): x is AlertSound => (push.sounds.people as unknown[]).includes(x);
/** The sound of a notice: its kind's own; a new YuhEvent from a Keep up sounds like an event. */
export function soundOf(kind: string, event = false): AlertSound {
  if (event) return 'event';
  for (const [sound, kinds] of Object.entries(push.sounds.of)) if ((kinds as string[]).includes(kind)) return sound as AlertSound;
  return push.sounds.rest as AlertSound;
}

/** What someone going to a YuhEvent hears at the start: the day before, starting, changes and the recording. */
export function eventStart(): KeepUpSetting {
  return { ...newKeepUp('event'), level: 'choice', kinds: Object.fromEntries(keepUp.targets.event.map((k) => [k, push.eventAlerts.start.includes(k) ? 'now' : 'off'])) as KeepUpSetting['kinds'] };
}

// Keep up with more than people (registers/push.v1.json `things`).
export type ThingTarget = keyof typeof push.things.of;
export const THINGS = Object.keys(push.things.of) as ThingTarget[];
export const isThing = (t: string): t is ThingTarget => (THINGS as string[]).includes(t);
/** Kept up with by being in it (a YuhKin, a YuhSpace, a YuhCourse), so it is left there, never here. */
export const byBeingIn = (t: ThingTarget): boolean => push.things.of[t].by === 'member';
/** The kinds that can really tell something today; the rest of the locked list waits for what it needs. */
export const thingKinds = (t: ThingTarget): readonly string[] => push.things.of[t].kinds;
export const thingPresets = (t: ThingTarget): readonly KeepUpPreset[] => push.things.of[t].presets as KeepUpPreset[];
const calm = (t: ThingTarget, s: KeepUpSetting): KeepUpSetting => (push.things.neverRightAway.includes(t) && s.level !== 'nothing' ? { ...s, level: 'choice', kinds: Object.fromEntries(Object.entries(s.kinds).map(([k, v]) => [k, v === 'now' ? s.roundUp : v])) } : s);
/** How a new one begins: live rooms right away, the rest once a day. */
export const thingStart = (t: ThingTarget): KeepUpSetting => calm(t, newKeepUp(t as KeepUpTarget));
/** A ready choice for one, or its setting unchanged where that choice means nothing for it. */
export const applyThing = (t: ThingTarget, p: KeepUpPreset, was: KeepUpSetting): KeepUpSetting => (thingPresets(t).includes(p) ? calm(t, applyPreset(t as KeepUpTarget, p, was)) : was);
/** Which ready choice a setting is, for the tick. */
export function thingPreset(t: ThingTarget, s: KeepUpSetting): KeepUpPreset {
  const all = thingPresets(t);
  const p = presetOf(t as KeepUpTarget, s);
  if (all.includes(p)) return p;
  // Without anything live, the start is the daily round-up.
  const daily = thingKinds(t).every((k) => s.kinds[k] === 'daily');
  const weekly = thingKinds(t).every((k) => s.kinds[k] === 'weekly');
  return daily ? 'daily' : weekly ? 'weekly' : all.includes('choice') ? 'choice' : 'daily';
}
/**
 * Not kept up with any more: nothing, nowhere. Sent like every change to a setting, so stopping works without a
 * connection too; the server then lets the row go.
 */
export const stoppedThing = (t: ThingTarget): KeepUpSetting => ({ ...newKeepUp(t as KeepUpTarget), level: 'nothing', where: [] });
export const isStopped = (s: Pick<KeepUpSetting, 'level' | 'where'>): boolean => s.level === 'nothing' && s.where.length === 0;
