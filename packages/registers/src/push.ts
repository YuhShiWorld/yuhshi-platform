// Alerts while YuhShi is closed (registers/push.v1.json; build session M1): where they may go, quiet hours and round-up times.
import register from '../../../registers/push.v1.json';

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
  /** Holiday: no news from Keep ups until then. */
  holidayUntil: string | null;
}
const hour = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 23;

/** What is kept, whatever was sent: anything not valid falls back to how it was, or to the start. */
export function pushPrefs(given: unknown, was?: PushPrefs): PushPrefs {
  const g = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
  const base: PushPrefs = was ?? { quiet: null, names: push.names.default, sounds: push.sounds.default, roundUpHour: push.roundUp.hour, holidayUntil: null };
  const q = g.quiet as { from?: unknown; to?: unknown } | null | undefined;
  return {
    quiet: q === null ? null : q && hour(q.from) && hour(q.to) && q.from !== q.to ? { from: q.from, to: q.to } : base.quiet,
    names: typeof g.names === 'boolean' ? g.names : base.names,
    sounds: typeof g.sounds === 'boolean' ? g.sounds : base.sounds,
    roundUpHour: hour(g.roundUpHour) ? g.roundUpHour : base.roundUpHour,
    holidayUntil: g.holidayUntil === null ? null : typeof g.holidayUntil === 'string' && !Number.isNaN(Date.parse(g.holidayUntil)) ? new Date(g.holidayUntil).toISOString() : base.holidayUntil,
  };
}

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

export type AlertAction = 'join' | 'remind-1h' | 'watch-later' | 'pause';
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
