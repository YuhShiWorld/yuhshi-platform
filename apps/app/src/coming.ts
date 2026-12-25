/**
 * Coming dates on this device (NOTICE part 2; registers/notice.v1.json coming and away): the list the server made with
 * every choice applied, kept so it shows and rings without internet, and when this person was last here.
 */
import { useEffect, useState } from 'react';
import { notice, type Coming } from '@yuhshi/registers/notice';
import type { Platform } from './platform';

type Kept = { me: string; seen: number; dates: Coming[] };
const DAY = 86_400_000;
let list: Coming[] = [];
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
const write = (p: Platform, me: string) => p.prefs.set('yuh_coming', JSON.stringify({ me, seen: Date.now(), dates: list } satisfies Kept));

/** Someone is here (again): what was kept comes back, and how long they were away is known. `keep`: not on a shared device. */
export function here(p: Platform, me: string, keep: boolean): void {
  const k = read(p, me);
  if (k && Date.now() - k.seen >= notice.away.fromHours * 3_600_000) since = k.seen;
  if (k && !list.length) list = k.dates;
  if (keep) write(p, me);
  else p.prefs.remove('yuh_coming');
  say();
}
export function setComing(p: Platform, me: string, next: Coming[], keep: boolean): void {
  list = next;
  if (keep) write(p, me);
  say();
}
export function forgetComing(): void {
  list = [];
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
export function useComing(): { list: Coming[]; since: number | undefined } {
  const [, look] = useState(0);
  useEffect(() => {
    const f = () => look((n) => n + 1);
    heard.add(f);
    return () => void heard.delete(f);
  }, []);
  return { list: comingNow(), since };
}
/** Changing any of these can change what is coming or whether it may ring. */
export const CHANGES = /^\/v1\/(pay|events|explore|learn|day|spaces|notifications\/[^/]+\/act|me\/(push|notification-settings|keep-up))/;
