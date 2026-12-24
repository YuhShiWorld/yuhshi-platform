/** What YuhShi Day's screen works out on the device (registers/yuhshi-day.v1.json): it needs no connection to know the date. */
import { useEffect, useState } from 'react';
import { places } from '@yuhshi/registers';
import { dayFor, dayTimes, worldTimes, type DayPart, type DayPhase } from '@yuhshi/registers/yuhshi-day';
import { timeIn } from './home';

export type DayStampView = { year: number; yours: string; theirs: string; at: string; with: string | null };
export type DayState = { year: number; date: string; timeZone: string; phase: DayPhase; remind: boolean; paused: DayPart[]; stamp: DayStampView | null; todo: { exchange: boolean; phrase: boolean; mission: boolean } | null };
export type DayRecap = { year: number; exchanges: number; countries: string[]; phrases: number; stamp: DayStampView | null; people: { userId: string; name: string | null; username: string | null; country: string | null; minutes: number | null; keepingUp: boolean }[]; next: string };

export const myZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};
/** Whether it is YuhShi Day where this person is, asked again every minute while something shows it. */
export function useDayOn(): boolean {
  const [on, setOn] = useState(() => dayFor(new Date(), myZone()).phase === 'on');
  useEffect(() => {
    const t = setInterval(() => setOn(dayFor(new Date(), myZone()).phase === 'on'), 60_000);
    return () => clearInterval(t);
  }, []);
  return on;
}
/** The Day as this device knows it, with what the server last said when it is about the same year. */
export function dayNow(now: Date, last: DayState | null) {
  const zone = last && last.year === dayFor(now, last.timeZone).year && now >= worldTimes(last.year).from ? last.timeZone : myZone();
  return { ...dayFor(now, zone), zone, last: last?.year === dayFor(now, zone).year ? last : null };
}

/** How far the Day has travelled round the world, 0 to 1. */
export function worldShare(year: number, now: Date): number {
  const w = worldTimes(year);
  return Math.max(0, Math.min(1, (now.getTime() - w.from.getTime()) / (w.to.getTime() - w.from.getTime())));
}
/** The countries whose Day began most recently, newest first. */
export function joinedLately(year: number, now: Date, most = 6): string[] {
  const starts = new Map<string, number>();
  const zones = new Map<string, number>();
  for (const p of places) {
    const z = p.timeZones[0];
    if (!z) continue;
    if (!zones.has(z)) zones.set(z, dayTimes(year, z).startsAt.getTime());
    starts.set(p.code, zones.get(z)!);
  }
  return [...starts].filter(([, t]) => t <= now.getTime()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, most).map(([c]) => c);
}

export const REGIONS = [
  { id: 'asia', zone: 'Asia/Shanghai', flags: ['JP', 'IN'] },
  { id: 'africa', zone: 'Africa/Lagos', flags: ['GH', 'NG', 'KE'] },
  { id: 'americas', zone: 'America/Los_Angeles', flags: ['BR', 'MX'] },
] as const;
export type RegionTime = 'before' | 'early' | 'full' | 'evening' | 'over';
/** Where a part of the world is in its Day. */
export function regionTime(year: number, zone: string, now: Date): RegionTime {
  const d = dayTimes(year, zone);
  if (now < d.startsAt) return 'before';
  if (now >= d.endsAt) return 'over';
  const hour = timeIn(zone, now, 'en')?.hour ?? 12;
  return hour < 7 ? 'early' : hour < 17 ? 'full' : 'evening';
}
