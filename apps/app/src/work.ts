/**
 * YuhWork in the app: what the server sends, which service or work is open, and the plain words for how far work has
 * come. What may happen next, what something costs and who may see a file are always the server's answers
 * (apps/api/src/modules/work.ts).
 */
import { keepsThing, oneThing } from './thing-address';
import type { FileCheck } from './components/MarketFileCheck';
import { idPrefixes } from '@yuhshi/contracts';
import type { WordKey, Words } from '@yuhshi/i18n';
import { fromLink, isolate, problemWords } from './market';
import type { Navigate } from './screens/Shell';
import { breakable } from './text-breaks';

export type WorkPerson = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type WorkCard = { id: string; code: string; category: string; title: string; line: string; from: number | null; days: number | null; currency: string; languages: string[]; picture: string | null; person: WorkPerson | null; verified: boolean; mine: boolean };
export type WorkService = WorkCard & { about: string; shown: boolean; pictures: { id: string; width: number; height: number }[]; openJob: string | null };
export type WorkFile = { id: string; name: string; bytes: number; ext: string; check?: FileCheck };
export type WorkStage = {
  id: string; n: number; title: string; what: string; amount: number; days: number; revisions: number; revisionsLeft: number; youGet?: number; orderId: string | null; number: string | null; step: string | null; money: string | null;
  dueAt: string | null; late: boolean; newDueAt: string | null; cancelAsked: string | null; reviewUntil: string | null; payable: boolean; deliveries: { id: string; n: number; words: string; changes: string | null; at: string; files: WorkFile[] }[];
};
export type WorkNote = { id: string; mine: boolean; by: 'buyer' | 'seller' | null; event: string | null; words: string; at: string };
export type WorkJob = {
  id: string; serviceId: string; title: string; category: string; brief: string; wantedDays: number | null; budget: number | null; currency: string; state: 'asked' | 'quoted' | 'agreed' | 'done' | 'closed'; closedWhy: string | null; role: 'buyer' | 'seller';
  other: WorkPerson | null; quoteNote: string | null; quoteUntil: string | null; at: string; briefFiles: WorkFile[]; drafts: WorkFile[]; closedToWords: boolean; stages: WorkStage[]; notes: WorkNote[];
};
export type WorkRow = { id: string; title: string; category: string; state: WorkJob['state']; closedWhy: string | null; step: string | null; late: boolean; role: 'buyer' | 'seller'; other: WorkPerson | null; movedAt: string; isNew: boolean };
export type MyService = { id: string; code: string; category: string; title: string; about: string; languages: string[]; from: number | null; days: number | null; state: 'draft' | 'waiting' | 'listed' | 'declined'; reason: string | null; takenDown: boolean; paused: boolean; hasLive: boolean; missing: string[]; pictures: { id: string; status: string; width: number; height: number }[] };
export type WorkSeller = { ageChecked: boolean; rulesRead: boolean; asked: boolean; identity: boolean; payout: boolean; approved: boolean; paused: string | null; keepsPercent: number };

let service: string | null = null;
let job: string | null = null;
keepsThing(['discover.work-service', 'discover.work-ask'], oneThing(idPrefixes.workService, () => service, (id) => (service = id)));
keepsThing('discover.work-job', oneThing('[a-z]{3}', () => job, (id) => (job = id)));
let editing: string | null = null;
keepsThing('discover.work-edit', oneThing(idPrefixes.workService, () => editing, (id) => (editing = id)));
export const chosenService = () => service;
export const chosenJob = () => job;
export const chosenOffer = () => editing;
export function openService(nav: Navigate, id: string): void {
  service = id;
  nav.open('discover.work-service');
}
export function askFor(nav: Navigate, id: string): void {
  service = id;
  nav.open('discover.work-ask');
}
/** Opens one piece of work, by its own id or a stage's (an order points to its stage). */
export function openWork(nav: Navigate, id: string): void {
  job = id;
  nav.open('discover.work-job');
}
export function openOffer(nav: Navigate, id: string | null): void {
  editing = id;
  nav.open('discover.work-edit');
}

export const kindWords = (w: Words, id: string) => w.t(`work.cat.${id}` as WordKey);
export const personName = (w: Words, p: WorkPerson | null | undefined) => isolate(p?.displayName ?? (p?.username ? `@${breakable(p.username)}` : w.t('video.someone')));
/** The first part of a name, for a bar with little room. */
export const shortPersonName = (w: Words, p: WorkPerson | null | undefined) => isolate(p?.displayName?.split(' ')[0] ?? (p?.username ? `@${breakable(p.username)}` : w.t('video.someone')));
/** "Translation · Ghana · Verified", as on the approved card. */
export const underName = (w: Words, c: Pick<WorkCard, 'category' | 'person' | 'verified'>) => [kindWords(w, c.category), c.person?.country ? w.country(c.person.country) : null, c.verified ? w.t('work.verified') : null].filter(Boolean).join(' · ');
export const workProblem = (w: Words, r: { ok: boolean; kind?: string; code?: string | undefined; message?: string | null }) => (r.ok ? null : r.code === 'ageCheckNeeded' ? w.t('work.ageFirst') : problemWords(w, r));
export const roundsWords = (w: Words, n: number) => (n ? w.tn('work.rounds', n) : w.t('work.noRounds'));
export const roundsLeftWords = (w: Words, n: number) => (n ? w.tn('work.roundsLeft', n) : w.t('work.noRoundsLeft'));
/** How far one piece of work has come, for the person reading. */
export function stateOf(w: Words, x: { state: string; closedWhy: string | null; step: string | null; late: boolean; role: 'buyer' | 'seller' }): string {
  if (x.state === 'done') return w.t('work.is.done');
  if (x.state === 'closed') return w.t(`work.closed.${x.closedWhy ?? 'by-buyer'}` as WordKey);
  const at = x.state !== 'agreed' ? x.state : x.late ? 'late' : x.step === 'paid-out' ? 'received' : (x.step ?? 'accepted');
  return at === 'cancelled' || at === 'refunded' ? w.t(`work.is.${at}` as WordKey) : w.t(`work.is.${at}.${x.role}` as WordKey);
}
/** One stage, said the same way; `more` when another stage follows it. */
export function stageState(w: Words, s: WorkStage, role: 'buyer' | 'seller'): string {
  if (!s.step) return w.t('work.is.stage-later');
  if (s.step === 'received' || s.step === 'paid-out') return w.t('work.is.stage-received');
  return stateOf(w, { state: 'agreed', closedWhy: null, step: s.step, late: s.late, role });
}
