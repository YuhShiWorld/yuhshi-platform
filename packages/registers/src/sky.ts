/**
 * Sunrise and sunset (Master Blueprint C2; registers/exchanges.v1.json matching "sunrise-sunset"): whether two countries'
 * clocks are about half a day apart. By country only, never by where someone is; a country with several time zones counts
 * with the middle one.
 */
import register from '../../../registers/exchanges.v1.json';
import places from '../../../registers/places.v1.json';

const zonesOf = new Map(places.places.map((p) => [p.code, p.timeZones as string[]]));
const LEAST = register.matching.modes.find((m) => m.id === 'sunrise-sunset')!.minHoursApart!;

const offsets = new Map<string, number>();
/** Hours ahead of UTC on that day, summer time included. */
function hoursOf(zone: string, day: string): number {
  const key = `${zone}|${day}`;
  let h = offsets.get(key);
  if (h === undefined) {
    const at = new Date(`${day}T12:00:00.000Z`);
    const part = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at).map((p) => [p.type, Number(p.value)]));
    h = (Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!) - at.getTime()) / 3600_000;
    if (offsets.size > 2000) offsets.clear();
    offsets.set(key, h);
  }
  return h;
}
function middle(country: string, now: Date): number | null {
  const all = (zonesOf.get(country) ?? []).map((z) => hoursOf(z, now.toISOString().slice(0, 10))).sort((a, b) => a - b);
  return all.length ? all[Math.floor(all.length / 2)]! : null;
}
/** How far apart two countries' clocks are, 0 to 12 hours. */
export function hoursApart(a: string, b: string, now: Date): number | null {
  const x = middle(a, now);
  const y = middle(b, now);
  if (x === null || y === null) return null;
  const d = Math.abs(x - y) % 24;
  return Math.min(d, 24 - d);
}
export const sunriseMeetsSunset = (a: string | null, b: string | null, now: Date): boolean => !!a && !!b && a !== b && (hoursApart(a, b, now) ?? 0) >= LEAST;
/** Countries whose sun rises near this one's sunset, the closest to half a day first. */
export const skyPlaces = (country: string, now: Date): string[] =>
  places.places
    .filter((p) => p.kind === 'country' && sunriseMeetsSunset(country, p.code, now))
    .map((p) => ({ code: p.code, h: hoursApart(country, p.code, now)! }))
    .sort((a, b) => b.h - a.h || a.code.localeCompare(b.code))
    .map((p) => p.code);
