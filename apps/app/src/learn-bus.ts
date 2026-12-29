/**
 * What YuhLearn's screens tell each other: which YuhLesson or YuhShi Course is open (one at a time, like an event), and
 * where someone is in a lesson, kept on the phone until YuhShi has it, so learning goes on with no connection.
 */
import { changes, keepsThing, oneThing } from './thing-address';
import { addressNow } from './address-now';
import { idPrefixes } from '@yuhshi/contracts';
import { addWatched, type Chapter, type Step, type Watched } from '@yuhshi/registers/learn';
import type { Navigate } from './screens/Shell';
import type { AppSession as Session } from './session';
import type { Level } from './even-volume';
import type { Captions } from '@yuhshi/registers/video';
import type { Copies } from './video-data';

export type Teacher = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type LessonCardView = {
  id: string; title: string | null; language: string | null; seconds: number; steps: number; subject: string; teaches?: string | null; level: string; aspect: number; still: boolean; tint: string | null;
  captions: string[]; signed: boolean; teacher: Teacher | null; rating: number | null; youTeach: boolean; status: 'checking' | 'removed' | null;
  progress: { at: number; finishedSteps: number[]; finished: boolean } | null;
};
export type Ratings = { average: number | null; yours: { stars: number; words: string | null } | null };
export type LessonView = LessonCardView & {
  about: string | null; outcomes: string[]; chapters: Chapter[]; stepList: Step[]; access: 'teacher' | 'free' | 'course' | 'preview'; copies: Copies; captionTracks: Captions | null; loudness: Level | null;
  visibility: string | null; searchable?: boolean | null; link: string; keepingUp: boolean; listed: boolean; ratings: Ratings; courses: Array<{ id: string; title: string; next: string | null }>; finishedBy: number | null;
};
export type CourseView = {
  id: string; title: string; about: string | null; subject: string; level: string; language: string | null; outcomes: string[]; audience: 'everyone' | 'connected'; priceCents: number | null; link: string; teacher: Teacher | null;
  youTeach: boolean; status: 'draft' | 'review' | 'open' | 'refused' | 'closed'; reason: string | null; searchable?: boolean | null; previewId: string | null; /** The YuhLesson its teacher opens on YuhShi Day; only the teacher is told. */ tasterId?: string | null; lessonCount: number; seconds: number; still: string | null; joined: boolean; finished: boolean; share: number; rating: number | null; learners: number | null;
  /** They paid for it: it stays theirs, with the order to look at. */
  bought?: boolean; orderId?: string | null;
  lessons?: Array<LessonCardView & { open: boolean; preview: boolean }>; ratings?: Ratings; next?: string | null;
};

/** The code in a teacher's own link (yuhshi.com/courses/…?by=code), when this course was opened by one. */
export const cameBy = (): string | null => {
  const at = addressNow();
  if (!at) return null;
  const by = new URLSearchParams(at.search).get('by');
  return by && /^[a-z0-9]{4,20}$/i.test(by) ? by : null;
};
let lesson: string | null = null;
let course: string | null = null;
export const chosenLesson = () => lesson;
export const chosenCourse = () => course;
keepsThing(['learn.lesson', 'learn.lesson-edit'], oneThing(idPrefixes.video, chosenLesson, (id) => (lesson = id)));
keepsThing('learn.course', oneThing(idPrefixes.course, chosenCourse, (id) => (course = id)));
const subs = new Set<() => void>();
/** The lesson's own screen can be asked for another lesson (the next in a course) while it is open. */
export function onLessonChange(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}
export function openLesson(nav: Navigate, id: string): void {
  lesson = id;
  subs.forEach((f) => f());
  nav.open('learn.lesson');
}
export function openCourse(nav: Navigate, id: string): void {
  course = id;
  nav.open('learn.course');
}
export function editLesson(nav: Navigate, id: string): void {
  lesson = id;
  nav.open('learn.lesson-edit');
}
/** A new course (null), or changing one. */
export const courseChanging = changes<CourseView>('learn.course-edit', idPrefixes.course);
export function editCourse(nav: Navigate, c: CourseView | null): void {
  courseChanging.choose(c);
  nav.open('learn.course-edit');
}

type Waiting = Record<string, { at: number; watched: Watched }>;
const KEY = 'learn-progress';
type Kept = Pick<Session, 'api' | 'keep' | 'kept'>;
let chain: Promise<unknown> = Promise.resolve();
/** One at a time, so two saves never overwrite each other's waiting list. */
const inTurn = <T,>(f: () => Promise<T>): Promise<T> => {
  const next = chain.then(f, f);
  chain = next.catch(() => undefined);
  return next;
};
export type Saved = { finishedSteps: number[]; finished: boolean; finishedNow: boolean; coursesFinished: string[] };

/** Saves where someone is; with no connection it waits on the phone, joined with what already waits. Null: still waiting. */
export function saveProgress(session: Kept, id: string, at: number, watched: Watched): Promise<Saved | null> {
  return inTurn(async () => {
    const all = (await session.kept<Waiting>(KEY)) ?? {};
    const mine = watched.reduce((list, [a, b]) => addWatched(list, a, b), all[id]?.watched ?? []);
    const r = await session.api.post<Saved>(`/v1/learn/lessons/${id}/progress`, { at, watched: mine });
    if (r.ok || r.kind !== 'offline') {
      if (all[id]) {
        delete all[id];
        await session.keep(KEY, all);
      }
      return r.ok ? r.data : null;
    }
    await session.keep(KEY, { ...all, [id]: { at, watched: mine } });
    return null;
  });
}
/** Sends what waited, once there is a connection again. */
export function sendWaiting(session: Kept): Promise<void> {
  return inTurn(async () => {
    const all = (await session.kept<Waiting>(KEY)) ?? {};
    let changed = false;
    for (const [id, p] of Object.entries(all)) {
      const r = await session.api.post(`/v1/learn/lessons/${id}/progress`, p);
      if (!r.ok && r.kind === 'offline') break;
      delete all[id];
      changed = true;
    }
    if (changed) await session.keep(KEY, all);
  });
}
