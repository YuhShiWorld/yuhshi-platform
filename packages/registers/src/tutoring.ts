// Tutoring (registers/tutoring.v1.json): one-to-one lessons at the times a tutor is free. The room, the reminders and the
// money back follow YuhExplore and YuhEvents, so everything live in YuhShi has one rule.
import register from '../../../registers/tutoring.v1.json';

export const tutoring = register;
export type TutorAudience = 'keep-ups' | 'public';
/** 0 is Sunday. Times as "09:00", up to "24:00", in the tutor's own time zone. */
export type FreeRange = { day: number; from: string; to: string };

const MIN = 60_000;
const DAY = 1440 * MIN;
export const minuteOf = (t: string): number => (/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : NaN);

export function zoneOk(zone: unknown): zone is string {
  if (typeof zone !== 'string' || !zone || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Why these weekly hours can't be kept, or null. */
export function weekProblem(week: readonly FreeRange[], shortest = Math.min(...register.minutes)): 'range' | 'short' | 'many' | 'overlap' | null {
  for (const r of week) {
    const from = minuteOf(r.from);
    const to = minuteOf(r.to);
    if (!Number.isInteger(r.day) || r.day < 0 || r.day > 6 || Number.isNaN(from) || Number.isNaN(to) || to <= from || from % register.week.stepMinutes || to % register.week.stepMinutes) return 'range';
    if (to - from < shortest) return 'short';
  }
  for (let day = 0; day < 7; day++) {
    const today = week.filter((r) => r.day === day).sort((a, b) => minuteOf(a.from) - minuteOf(b.from));
    if (today.length > register.week.rangesPerDay) return 'many';
    if (today.some((r, i) => i > 0 && minuteOf(r.from) < minuteOf(today[i - 1]!.to))) return 'overlap';
  }
  return null;
}

const clocks = new Map<string, Intl.DateTimeFormat>();
/** What a clock in that place shows, written as if it were UTC. */
function shown(zone: string, at: number): number {
  let f = clocks.get(zone);
  if (!f) clocks.set(zone, (f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })));
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(at)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!);
}
/** The moment a clock there shows this time; null when that night's change of clocks leaves it out. */
export function momentAt(zone: string, wall: number): number | null {
  let at = wall - (shown(zone, wall) - wall);
  at = wall - (shown(zone, at) - at);
  return shown(zone, at) === wall ? at : null;
}

/** Every time a lesson of this length could start, soonest first. `taken`: what the tutor already has then. */
export function openTimes(o: { week: readonly FreeRange[]; zone: string; minutes: number; now: Date; taken: readonly { startsAt: Date; minutes: number }[]; most?: number }): Date[] {
  const first = o.now.getTime() + register.times.aheadHours * 60 * MIN;
  const last = o.now.getTime() + register.times.aheadDays * DAY;
  const today = Math.floor(shown(o.zone, o.now.getTime()) / DAY) * DAY;
  const busy = o.taken.map((t) => [t.startsAt.getTime(), t.startsAt.getTime() + t.minutes * MIN] as const);
  const out: number[] = [];
  for (let d = 0; d <= register.times.aheadDays + 1; d++) {
    const date = today + d * DAY;
    for (const r of o.week.filter((x) => x.day === new Date(date).getUTCDay())) {
      for (let m = minuteOf(r.from); m + o.minutes <= minuteOf(r.to); m += register.week.stepMinutes) {
        const at = momentAt(o.zone, date + m * MIN);
        if (at === null || at < first || at > last || busy.some(([a, b]) => at < b && a < at + o.minutes * MIN)) continue;
        out.push(at);
      }
    }
  }
  return [...new Set(out)].sort((a, b) => a - b).slice(0, o.most ?? register.times.show).map((t) => new Date(t));
}
