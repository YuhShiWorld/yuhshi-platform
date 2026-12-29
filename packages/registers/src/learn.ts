// YuhLearn (registers/learn.v1.json): YuhLessons, YuhSteps and YuhShi Courses. The lengths are the video register's.
import learnRegister from '../../../registers/learn.v1.json';
import { video } from './video';

export const learn = learnRegister;
export type Subject = string;
export type Level = 'any' | 'beginner' | 'intermediate' | 'advanced';

const F = video.formats.find((f) => f.id === 'lessons') as unknown as {
  maxSeconds: number;
  steps: { oneLessonUnderSeconds: number; stepMinSeconds: number };
  course: { minLessons: number; minLessonSeconds: number };
};
/** The lesson lengths, all from registers/video.v1.json. */
export const lessonRules = { maxSeconds: F.maxSeconds, oneUnder: F.steps.oneLessonUnderSeconds, stepMin: F.steps.stepMinSeconds, courseMin: F.course.minLessons, courseLessonMin: F.course.minLessonSeconds };

/** A YuhStep: a part of a longer YuhLesson, from one second to another. A short YuhLesson has one. */
export interface Step { title: string | null; from: number; to: number }
export interface Chapter { title: string; at: number }

/** How many YuhSteps a length can have at most: each at least 5 minutes. */
export const stepsMost = (seconds: number): number => (seconds < lessonRules.oneUnder ? 1 : Math.max(1, Math.floor(seconds / lessonRules.stepMin)));

/**
 * The YuhSteps a video starts with: one under 10 minutes; 2 up to 15 minutes; after that equal parts, as many as fit
 * with each at least 5 minutes. The teacher can move the cuts.
 */
export function stepsFor(seconds: number): Step[] {
  const n = stepsMost(seconds);
  const cut = (k: number) => (k === n ? seconds : Math.round((seconds * k) / n));
  return Array.from({ length: n }, (_, k) => ({ title: null, from: cut(k), to: cut(k + 1) }));
}

export type StepProblem = 'one' | 'order' | 'short' | 'ends';
/** What is wrong with a teacher's own cuts, or null. A video under 10 minutes stays one YuhLesson. */
export function stepProblem(steps: readonly Pick<Step, 'from' | 'to'>[], seconds: number): StepProblem | null {
  if (!steps.length || steps[0]!.from !== 0 || Math.abs(steps[steps.length - 1]!.to - seconds) > 0.5) return 'ends';
  if (steps.some((s, k) => k > 0 && s.from !== steps[k - 1]!.to)) return 'order';
  if (seconds < lessonRules.oneUnder) return steps.length === 1 ? null : 'one';
  if (steps.length < 2) return 'one';
  return steps.some((s) => s.to - s.from < lessonRules.stepMin) ? 'short' : null;
}

/** Which YuhStep a moment is in. */
export function stepAt(steps: readonly Pick<Step, 'from' | 'to'>[], seconds: number): number {
  const k = steps.findIndex((s) => seconds < s.to);
  return k < 0 ? Math.max(0, steps.length - 1) : k;
}

/** The stretches of a video really watched, kept in order and joined, so skipping to the end finishes nothing. */
export type Watched = Array<[number, number]>;
export function addWatched(list: Watched, from: number, to: number): Watched {
  if (!(to > from)) return list;
  const out: Watched = [];
  for (const [a, b] of [...list, [from, to] as [number, number]].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    // A second's gap between two saves is the clock, not a skip.
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
export function watchedShare(list: Watched, step: Pick<Step, 'from' | 'to'>): number {
  const length = step.to - step.from;
  if (length <= 0) return 0;
  const seen = list.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, step.to) - Math.max(a, step.from)), 0);
  return Math.min(1, seen / length);
}
/** The YuhSteps finished: 90% of each really watched. */
export function stepsFinished(list: Watched, steps: readonly Pick<Step, 'from' | 'to'>[]): number[] {
  return steps.map((s, k) => (watchedShare(list, s) >= learnRegister.progress.finishedShare ? k : -1)).filter((k) => k >= 0);
}

/** The public average, one decimal, once enough people have rated; before that null. */
export function shownAverage(stars: readonly number[]): number | null {
  if (stars.length < learnRegister.ratings.averageFrom) return null;
  return Math.round((stars.reduce((a, b) => a + b, 0) / stars.length) * 10) / 10;
}

/** Whether these YuhLessons can be a YuhShi Course: at least 3, each 5 minutes or more. */
export function courseReady(lessonSeconds: readonly number[]): 'few' | 'short' | null {
  if (lessonSeconds.length < lessonRules.courseMin) return 'few';
  return lessonSeconds.some((s) => s < lessonRules.courseLessonMin) ? 'short' : null;
}

/** Chapters in order, each a little after the one before and inside the video; null when they can't be used. */
export function cleanChapters(input: unknown, seconds: number): Chapter[] | null {
  if (!Array.isArray(input) || input.length > learnRegister.chapters.max) return null;
  const out: Chapter[] = [];
  for (const c of input as Array<{ title?: unknown; at?: unknown }>) {
    const title = typeof c?.title === 'string' ? c.title.replace(/\s+/g, ' ').trim() : '';
    const at = Math.floor(Number(c?.at));
    if (!title || [...title].length > learnRegister.chapters.titleMaxChars || !Number.isFinite(at) || at < 0 || at >= seconds) return null;
    out.push({ title, at });
  }
  out.sort((a, b) => a.at - b.at);
  return out.some((c, k) => k > 0 && c.at - out[k - 1]!.at < learnRegister.chapters.minSeconds) ? null : out;
}

/** "4:05" as seconds, or null. */
export function secondsFrom(clock: string): number | null {
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/.exec(clock.trim());
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}
export const clockOf = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Whether a live class may start at this time: at least half an hour ahead and at most 90 days. */
export function classTimeAllowed(startsAt: Date, now: Date): boolean {
  const t = startsAt.getTime();
  return t >= now.getTime() + learnRegister.classes.aheadMinutes * 60_000 && t <= now.getTime() + learnRegister.classes.aheadDays * 86_400_000;
}
/** The same day and hour on this device's own clock, week after week, as far ahead as a class may be planned. */
export function everyWeek(first: string, weeks: number, now: Date): string[] {
  const d = new Date(first);
  return Array.from({ length: Math.min(Math.max(1, weeks), learnRegister.classes.weeksMax) }, (_, k) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * k, d.getHours(), d.getMinutes()))
    .filter((x, k) => k === 0 || x.getTime() <= now.getTime() + learnRegister.classes.aheadDays * 86_400_000)
    .map((x) => x.toISOString());
}
