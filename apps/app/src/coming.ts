/**
 * Coming dates on this device (NOTICE part 2; registers/notice.v1.json coming and away): the list the server made with
 * every choice applied, kept so it shows and rings without internet, and when this person was last here.
 */
import { useEffect, useState } from 'react';
import { alarmId, notice, type Alarm, type Coming } from '@yuhshi/registers/notice';
import type { Platform } from './platform';

/** `stops`: alarms stopped or put off here without internet, told once there is a connection. */
type Stop = { id: string; later?: true };
type Kept = { me: string; seen: number; dates: Coming[]; alarms?: Alarm[]; stops?: Stop[] };
const DAY = 86_400_000;
let list: Coming[] = [];
let alarms: Alarm[] = [];
let stops: Stop[] = [];
let sharedHere = false;
let since: number | undefined;
const heard = new Set<() => void>();
const say = () => heard.forEach((f) => f());

function read(p: Platform, me: string): Kept | null {
  try {
    const k = JSON.parse(p.prefs.get('yuh_coming') ?? 'null') as Kept | null;
    return k && k.me === me && Array.isArray(k.dates) && Date.now() - k.seen < notice.coming.days * DAY ? k : null;
  } catch {
    return null;
  }
}
const write = (p: Platform, me: string) => p.prefs.set('yuh_coming', JSON.stringify({ me, seen: Date.now(), dates: list, ...(alarms.length ? { alarms } : {}), ...(stops.length ? { stops } : {}) } satisfies Kept));

/** Someone is here (again): what was kept comes back, and how long they were away is known. `keep`: not on a shared device. */
export function here(p: Platform, me: string, keep: boolean): void {
  const k = read(p, me);
  if (k && Date.now() - k.seen >= notice.away.fromHours * 3_600_000) since = k.seen;
  if (k && !list.length) list = k.dates;
  if (k && !alarms.length) alarms = k.alarms ?? [];
  if (k && !stops.length) stops = k.stops ?? [];
  if (keep) write(p, me);
  else p.prefs.remove('yuh_coming');
  say();
}
export function setComing(p: Platform, me: string, next: Coming[], keep: boolean): void {
  list = next;
  if (keep) write(p, me);
  say();
}
/** The alarms as YuhShi's server has them. */
export function setAlarms(p: Platform, me: string, next: Alarm[], keep: boolean): void {
  alarms = next;
  sharedHere = !keep;
  if (keep) write(p, me);
  say();
}
/** Stopped, or put off, on this device: at once, with or without internet. */
export function settleAlarm(p: Platform, me: string, a: Alarm, later: boolean): void {
  const id = alarmId(a);
  alarms = later ? alarms.map((x) => (alarmId(x) === id ? { ...x, at: new Date(Date.now() + notice.alarm.laterMinutes * 60_000).toISOString() } : x)) : alarms.filter((x) => alarmId(x) !== id);
  stops = [...stops.filter((s) => s.id !== id), { id, ...(later ? { later: true as const } : {}) }];
  if (!sharedHere) write(p, me);
  say();
}
export const stopsToTell = (): readonly Stop[] => stops;
export function toldStop(p: Platform, me: string, id: string): void {
  stops = stops.filter((s) => s.id !== id);
  if (!sharedHere) write(p, me);
}
export const allAlarms = (): readonly Alarm[] => alarms;
/** Another tab stopped it: what it wrote counts here too. */
export function hearOtherTab(p: Platform, me: string): void {
  const k = read(p, me);
  if (!k) return;
  alarms = k.alarms ?? [];
  stops = k.stops ?? [];
  say();
}
export function forgetComing(): void {
  list = [];
  alarms = [];
  stops = [];
  since = undefined;
  say();
}
export const allComing = (): readonly Coming[] => list;
export const comingNow = (): Coming[] => list.filter((c) => Date.parse(c.at) > Date.now());
export const awaySince = (): number | undefined => since;
export function closeAway(): void {
  since = undefined;
  say();
}
/** What to open, as an address only this device uses. */
export const comingUrl = (c: Pick<Coming, 'open'>): string => {
  const [kind, id] = Object.entries(c.open)[0] ?? ['day', ''];
  return `/coming/${kind}/${encodeURIComponent(String(id))}`;
};
export function useComing(): { list: Coming[]; since: number | undefined; alarms: readonly Alarm[]; shared: boolean } {
  const [, look] = useState(0);
  useEffect(() => {
    const f = () => look((n) => n + 1);
    heard.add(f);
    return () => void heard.delete(f);
  }, []);
  return { list: comingNow(), since, alarms, shared: sharedHere };
}
/** Changing any of these can change what is coming or whether it may ring. */
export const CHANGES = /^\/v1\/(pay|events|explore|learn|day|spaces|notifications\/[^/]+\/act|me\/(alarms|push|notification-settings|keep-up))/;
