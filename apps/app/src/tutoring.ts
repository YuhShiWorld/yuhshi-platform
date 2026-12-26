/** Tutoring in the app (registers/tutoring.v1.json): what the server sends, which tutor or lesson is open, and what a time says. */
import { idPrefixes } from '@yuhshi/contracts';
import type { Words } from '@yuhshi/i18n';
import type { FreeRange, TutorAudience } from '@yuhshi/registers/tutoring';
import type { WorkPerson } from './work';
import type { Navigate } from './screens/Shell';
import { changes, keepsThing, oneThing } from './thing-address';

export type OfferView = { id: string; title: string; about: string; subject: string; level: string; teaches: string | null; speaks: string[]; minutes: number; priceCents: number | null; firstFree: boolean; freeNow: boolean; audience: TutorAudience; tutor: WorkPerson; yours: boolean; closed: boolean; next: string | null };
export type LessonView = { id: string; offerId: string; title: string; minutes: number; startsAt: string; youTeach: boolean; with: WorkPerson; wish: string; after: string | null; live: boolean; canOpen: boolean; happened: boolean; ended: boolean; cancelled: 'tutor' | 'learner' | 'yuhshi' | null; changeable: boolean; paid: boolean; orderId?: string; backUntil?: string | null };
export type WeekView = { zone: string; week: FreeRange[]; paused: boolean };
export type OfferPage = { offer: OfferView; times: string[]; paused: boolean; lessons: LessonView[] };

let tutor: string | null = null;
let lesson: string | null = null;
keepsThing('learn.tutor', oneThing(idPrefixes.tutorOffer, () => tutor, (id) => (tutor = id)));
keepsThing('learn.tutor-lesson', oneThing(idPrefixes.tutorLesson, () => lesson, (id) => (lesson = id)));
export const offerChanging = changes<OfferView>('learn.tutor-edit', idPrefixes.tutorOffer);
export const chosenTutor = () => tutor;
export const chosenLesson = () => lesson;
export type TutorTab = 'find' | 'lessons' | 'teach';
let tab: TutorTab = 'find';
export const tutorTab = () => tab;
export const keepTutorTab = (t: TutorTab): void => void (tab = t);
export function openTutoring(nav: Navigate, t: TutorTab): void {
  tab = t;
  nav.open('learn.tutoring');
}
export function openTutor(nav: Navigate, id: string): void {
  tutor = id;
  nav.open('learn.tutor');
}
export function openTutorLesson(nav: Navigate, id: string): void {
  lesson = id;
  nav.open('learn.tutor-lesson');
}
/** One you offer; null: a new one. */
export function editOffer(nav: Navigate, o: OfferView | null): void {
  offerChanging.choose(o);
  nav.open('learn.tutor-edit');
}
export const tutorProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('tutor.offline') : (r.message ?? w.t('common.somethingWrong')));
/** "Sat 27 Dec, 19:00", on this device's own clock. */
export const lessonWhen = (w: Words, at: string) => w.date(at, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const pad = (n: number) => String(n).padStart(2, '0');
/** Free times by day, on this device's own clock. */
export function byDay(times: readonly string[]): Map<string, string[]> {
  const days = new Map<string, string[]>();
  for (const t of times) {
    const d = new Date(t);
    const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    days.set(k, [...(days.get(k) ?? []), t]);
  }
  return days;
}
