// Alerts while YuhShi is closed (registers/push.v1.json; build session M1): where they may go, quiet hours and round-up times.
import register from '../../../registers/push.v1.json';

export const push = register;
export type PushDeviceKind = 'web' | 'android' | 'ios';
export interface PushPrefs {
  /** Hours of the day on the person's own clock; null when quiet hours are off. */
  quiet: { from: number; to: number } | null;
  /** Names in alerts; off: only "Something new in YuhShi". */
  names: boolean;
  /** The hour Keep up round-ups come. */
  roundUpHour: number;
  /** Holiday: no news from Keep ups until then. */
  holidayUntil: string | null;
}
const hour = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 23;

/** What is kept, whatever was sent: anything not valid falls back to how it was, or to the start. */
export function pushPrefs(given: unknown, was?: PushPrefs): PushPrefs {
  const g = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
  const base: PushPrefs = was ?? { quiet: null, names: push.names.default, roundUpHour: push.roundUp.hour, holidayUntil: null };
  const q = g.quiet as { from?: unknown; to?: unknown } | null | undefined;
  return {
    quiet: q === null ? null : q && hour(q.from) && hour(q.to) && q.from !== q.to ? { from: q.from, to: q.to } : base.quiet,
    names: typeof g.names === 'boolean' ? g.names : base.names,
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
