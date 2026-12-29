import { ORIGIN } from '@yuhshi/registers';
import { publicFetch, type PublicItem } from './addresses';

/** YuhLessons and YuhShi Courses on yuhshi.com (registers/learn.v1.json publicPages): never a count of people. */
type Teacher = { username: string | null; displayName: string | null; country: string | null } | null;
type Card = { code: string; title: string | null; language: string | null; seconds: number; subject: string; level: string; teacher: Teacher; rating: number | null; path: string };
export type PublicLesson = Card & { steps: number; still: boolean };
export type PublicCourse = Card & { lessonCount: number; paid: boolean; still: string | null };
export type WholeLesson = PublicLesson & { id: string; about: string | null; outcomes: string[]; chapters: { title: string; at: number }[]; stepList: { title: string | null; seconds: number }[]; postedAt: string | null; courses: { title: string; path: string }[] };
export type WholeCourse = PublicCourse & { id: string; about: string | null; outcomes: string[]; lessons: Array<PublicLesson & { preview: boolean }> };

const ask = (subject?: string) => (subject ? `?subject=${encodeURIComponent(subject)}` : '');
export const lessonList = (subject?: string) => publicFetch<{ lessons: PublicLesson[] }>(`/v1/public/learn/lessons${ask(subject)}`);
export const courseList = (subject?: string) => publicFetch<{ courses: PublicCourse[] }>(`/v1/public/learn/courses${ask(subject)}`);
export const lessonItem = (code: string) => publicFetch<PublicItem & { lesson?: WholeLesson }>(`/v1/public/items/lesson/${code}`);
export const courseItem = (code: string) => publicFetch<PublicItem & { course?: WholeCourse }>(`/v1/public/items/course/${code}`);

const APP = `https://app.${new URL(ORIGIN).host}`;
/** Where it opens in the YuhShi app. A private one has no id here, so the app opens at YuhLearn. */
export const inApp = (kind: 'lesson' | 'course', id?: string) => `${APP}${PATHS[kind]}${id ? `?id=${id}` : ''}`;
export const PATHS = { lesson: '/home/lessons/lesson', course: '/home/lessons/course' };
/** 740 as "12:20". */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const minutes = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;
/** Seconds as schema.org wants them. */
export const duration = (s: number) => `PT${Math.floor(s / 60)}M${Math.round(s % 60)}S`;
export const jsonLd = (o: object) => ({ __html: JSON.stringify(o).replace(/</g, '\\u003c') });
