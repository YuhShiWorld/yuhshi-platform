// YuhShi Day (registers/yuhshi-day.v1.json, Master Blueprint L37): when it is, everywhere, from one rule. No network and
// no server time are needed, so the countdown works offline.
import dayRegister from '../../../registers/yuhshi-day.v1.json';

export const yuhshiDay = dayRegister;
export type DayPart = 'events' | 'exchange' | 'learn' | 'live' | 'market' | 'missions' | 'stamp' | 'studio';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The date of a year's YuhShi Day: "2027-10-09". */
export function dayDate(year: number): string {
  const { month, weekday, nth } = dayRegister.when;
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const d = 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7;
  return `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** How far a time zone is from UTC at a moment, in milliseconds. */
function offset(at: Date, timeZone: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(at.getTime() / 1000) * 1000;
}
/** The moment a date and hour happen in a time zone. */
export function momentIn(date: string, hour: number, timeZone: string): Date {
  const plain = new Date(`${date}T00:00:00.000Z`).getTime() + hour * HOUR;
  const guess = plain - offset(new Date(plain), timeZone);
  // Asked again at the moment found, for the hours beside a clock change.
  return new Date(plain - offset(new Date(guess), timeZone));
}
const later = (date: string, days: number) => new Date(new Date(`${date}T00:00:00.000Z`).getTime() + days * DAY).toISOString().slice(0, 10);

export type DayTimes = { year: number; date: string; startsAt: Date; endsAt: Date };
/** A year's YuhShi Day for someone in this time zone. */
export function dayTimes(year: number, timeZone: string): DayTimes {
  const date = dayDate(year);
  return { year, date, startsAt: momentIn(date, 0, timeZone), endsAt: momentIn(later(date, 1), 0, timeZone) };
}
/** From its first midnight on Earth to its last one. */
export function worldTimes(year: number): { from: Date; to: Date } {
  const at = new Date(`${dayDate(year)}T00:00:00.000Z`).getTime();
  return { from: new Date(at - dayRegister.world.firstOffsetHours * HOUR), to: new Date(at + DAY - dayRegister.world.lastOffsetHours * HOUR) };
}

/** `far` until the countdown starts, then `soon`, `on`, and `after` while the recap shows. */
export type DayPhase = 'far' | 'soon' | 'on' | 'after';
/** Where someone is with YuhShi Day: this year's until its recap is over, then next year's. */
export function dayFor(now: Date, timeZone: string): DayTimes & { phase: DayPhase; next: DayTimes } {
  let year = Math.max(dayRegister.when.firstYear, now.getUTCFullYear() - 1);
  let d = dayTimes(year, timeZone);
  while (now.getTime() >= d.endsAt.getTime() + dayRegister.after.recapDays * DAY) d = dayTimes(++year, timeZone);
  const phase = now >= d.endsAt ? 'after' : now >= d.startsAt ? 'on' : now.getTime() >= d.startsAt.getTime() - dayRegister.before.countdownDays * DAY ? 'soon' : 'far';
  return { ...d, phase, next: dayTimes(year + 1, timeZone) };
}

/** What is left until a moment, as whole days, hours and minutes. */
export function leftUntil(at: Date, now: Date): { days: number; hours: number; minutes: number } {
  const m = Math.max(0, Math.ceil((at.getTime() - now.getTime()) / 60_000));
  return { days: Math.floor(m / 1440), hours: Math.floor((m % 1440) / 60), minutes: m % 60 };
}
/** The four colours of a year's stamp: each year has its own order. */
export const stampColours = (year: number): readonly string[] => dayRegister.stamp.orders[(((year - dayRegister.when.firstYear) % dayRegister.stamp.orders.length) + dayRegister.stamp.orders.length) % dayRegister.stamp.orders.length]!;
/** Whether something that began then belongs to someone's Day; it may end after midnight. */
export const beganOn = (at: Date, d: DayTimes) => at >= d.startsAt && at < d.endsAt;

/** An Add to calendar file: all day, on that date wherever the calendar is. */
export function dayCalendar(year: number, words: { title: string; about: string }, now: Date): string {
  const plain = (s: string) => s.replace(/-/g, '');
  const safe = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const date = dayDate(year);
  return `${['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CruxOmni Group//YuhShi Day//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:yuhshi-day-${year}@yuhshi.com`, `DTSTAMP:${now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`, `DTSTART;VALUE=DATE:${plain(date)}`, `DTEND;VALUE=DATE:${plain(later(date, 1))}`, `SUMMARY:${safe(words.title)}`, `DESCRIPTION:${safe(words.about)}`, 'URL:https://yuhshi.com/yuhshi-day', 'TRANSP:TRANSPARENT', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')}\r\n`;
}
