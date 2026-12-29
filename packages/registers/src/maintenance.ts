// The one switch that closes YuhShi for maintenance (registers/maintenance.v1.json).
import data from '../../../registers/maintenance.v1.json';
import { stops, type Check } from './checks';

export { stops, type Check };

export const maintenance = data;
export type MaintenanceScope = keyof typeof data.scopes;
export type MaintenanceReason = keyof typeof data.reasons;
/** What everyone may know. `on`: closed now. Not on, with `startsAt`: planned. Null: nothing. */
export type Maintenance = { on: boolean; scope: MaintenanceScope; reason: MaintenanceReason; words: string | null; startsAt: string; backAt: string | null };

export const isScope = (v: unknown): v is MaintenanceScope => typeof v === 'string' && Object.hasOwn(data.scopes, v);
export const isReason = (v: unknown): v is MaintenanceReason => typeof v === 'string' && Object.hasOwn(data.reasons, v);

/** Whether an address of the API answers while YuhShi is closed. */
export function staysOpen(path: string): boolean {
  if (data.stays.exact.includes(path)) return true;
  return data.stays.api.some((o) => !data.stays.exact.includes(o) && (o.endsWith('/') ? path.startsWith(o) : path === o || path.startsWith(`${o}/`)));
}
/** Whether a page of yuhshi.com answers while it is closed, in any language. */
export function pageStaysOpen(path: string): boolean {
  const plain = path.replace(/^\/[a-z]{2,3}(-[A-Za-z]{2,4})?(?=\/)/, '');
  return [path, plain].some((p) => data.stays.site.some((o) => (o.endsWith('/') ? p.startsWith(o) : p === o || p.startsWith(`${o}/`))));
}

/** How a page or notice speaks of the way back: about a time, a little longer than thought, or nothing said. */
export const backState = (m: Pick<Maintenance, 'backAt'>, now: Date): 'about' | 'longer' | 'none' => (!m.backAt ? 'none' : Date.parse(m.backAt) > now.getTime() ? 'about' : 'longer');

/** Says a planned one is coming: not yet, quietly (it can be put away), or for the last minutes (it stays). */
export function noticeOf(m: Maintenance | null, now: Date): 'none' | 'quiet' | 'last' {
  if (!m || m.on || !data.scopes[m.scope].app) return 'none';
  const minutes = (Date.parse(m.startsAt) - now.getTime()) / 60_000;
  return minutes > data.notice.quietMinutes ? 'none' : minutes > data.notice.lastMinutes ? 'quiet' : 'last';
}

export type Ask = { scope: unknown; reason: unknown; words: string; when: 'now' | 'later'; startsAt: string | null; backAt: string | null; typed: string; seen: string[] };
export type Running = { calls: number; paying: number };

/** Everything that has to be true before YuhShi closes, worded for the person at the switch. The server asks the same. */
export function closeChecks(a: Ask, now: Date, running: Running | null): Check[] {
  const L = data.limits;
  const out: Check[] = [];
  const start = a.when === 'later' ? (a.startsAt ? Date.parse(a.startsAt) : NaN) : now.getTime();
  const back = a.backAt ? Date.parse(a.backAt) : null;
  if (!isScope(a.scope)) out.push({ id: 'scope', level: 'error', field: 'scope', words: 'Nothing is chosen to close.', todo: 'Choose everything, the app or yuhshi.com.' });
  if (!isReason(a.reason)) out.push({ id: 'reason', level: 'error', field: 'reason', words: 'People won’t know why.', todo: 'Choose a reason.' });
  if (a.when === 'later' && Number.isNaN(start)) out.push({ id: 'start', level: 'error', field: 'startsAt', words: 'The start is missing.', todo: 'Choose a day and time.' });
  else if (a.when === 'later' && start <= now.getTime()) out.push({ id: 'start-past', level: 'error', field: 'startsAt', words: 'That start has passed.', todo: 'Choose a later time, or close now.' });
  else if (a.when === 'later' && start > now.getTime() + L.aheadMaxDays * 86_400_000) out.push({ id: 'start-far', level: 'error', field: 'startsAt', words: `That is more than ${L.aheadMaxDays} days away.`, todo: 'Choose a nearer day.' });
  if (back !== null && (Number.isNaN(back) || back < start + L.backMinMinutes * 60_000)) out.push({ id: 'back', level: 'error', field: 'backAt', words: 'It ends before it has begun.', todo: `Choose a time at least ${L.backMinMinutes} minutes after the start, or leave it empty.` });
  if ([...a.words].length > L.wordsMax) out.push({ id: 'words', level: 'error', field: 'words', words: `Your words are over ${L.wordsMax} letters.`, todo: 'Make them shorter.' });
  if (a.when === 'now' && a.typed.trim().toUpperCase() !== data.typed) out.push({ id: 'typed', level: 'error', field: 'typed', words: 'This closes YuhShi for everyone at once.', todo: `Type ${data.typed} to say you mean it.` });
  if (a.when === 'now' && running && running.calls > 0) out.push({ id: 'calls', level: 'attention', words: 'People are in calls or lives right now.', todo: 'Wait until they are over, or plan it for later so they are told first. Calls between two phones go on; rooms end for people who leave.' });
  if (a.when === 'now' && running && running.paying > 0) out.push({ id: 'paying', level: 'attention', words: 'Someone is in the middle of paying.', todo: 'Wait a few minutes. A payment that goes through now is still given to its buyer.' });
  if (back === null) out.push({ id: 'no-back', level: 'warning', field: 'backAt', words: 'People won’t know when YuhShi is back.', todo: 'Give a time if you can. It is shown as “about”.' });
  else if (back - start > L.longHours * 3_600_000) out.push({ id: 'long', level: 'warning', field: 'backAt', words: `That is longer than ${L.longHours} hours.`, todo: 'Check the time, or do the work in smaller parts.' });
  if (a.when === 'later' && !Number.isNaN(start) && start > now.getTime() && start < now.getTime() + 3_600_000) out.push({ id: 'soon', level: 'warning', field: 'startsAt', words: 'People get less than an hour’s notice.', todo: 'A day before is kinder, if it can wait.' });
  return out;
}
