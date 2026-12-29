/** What the screens of certificates share (registers/certificates.v1.json): their shape, their words, and the way there. */
import type { Words } from '@yuhshi/i18n';
import type { CertificateKind } from '@yuhshi/registers/certificates';
import { languageName } from './components/HopChoices';
import { isolate } from './text-breaks';
import type { Navigate } from './screens/Shell';

export type Finished = { kind: CertificateKind; title: string | null; teacherName: string | null; language: string | null; hours: number | null; lessons: number; seconds: number; finishedAt: string };
export type Ready = Finished & { item: string };
export type Certificate = Finished & { id: string; item: string; name: string; madeAt: string; shown: boolean; link: string; canFix: boolean };
export type Certificates = { open: boolean; currency: string; prices: Record<CertificateKind, number>; name: string | null; certificates: Certificate[]; ready: Ready[]; learning: Array<{ language: string; seconds: number; next: number }> };

/** "1 hr 20 min", in the reader's language. */
export function lengthWords(w: Words, seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const unit = (n: number, u: 'hour' | 'minute') => w.number(n, { style: 'unit', unit: u, unitDisplay: 'short' });
  return [...(minutes >= 60 ? [unit(Math.floor(minutes / 60), 'hour')] : []), ...(minutes % 60 ? [unit(minutes % 60, 'minute')] : [])].join(' ');
}
export const hourWords = (w: Words, n: number): string => w.tn('cert.hours', n, { count: w.number(n) });
/** What was finished: the YuhShi Course's own title, or "20 hours of Swahili". */
export const whatWords = (w: Words, f: Finished): string => (f.kind === 'course' ? isolate(f.title ?? w.t('cert.courseAlone')) : w.t('cert.hoursOf', { hours: hourWords(w, f.hours ?? 0), language: isolate(languageName(f.language ?? '', w.lang)) }));
/** The same as a line of its own: it starts where the page's lines start, whatever its letters. */
export const whatLine = (w: Words, f: Finished): string => (w.dir === 'rtl' ? '\u200f' : '\u200e') + whatWords(w, f);
export const saysWords = (w: Words, f: Finished): string => w.t(f.kind === 'course' ? 'cert.saysCourse' : 'cert.saysLanguage');
/** The quiet lines under it: whose course, how much, and the day. */
export const factWords = (w: Words, f: Finished): string[] => [
  ...(f.teacherName ? [w.t('cert.with', { name: isolate(f.teacherName) })] : []),
  [w.tn('cert.lessons', f.lessons, { count: w.number(f.lessons) }), ...(f.kind === 'course' ? [isolate(lengthWords(w, f.seconds))] : [])].join(' · '),
  w.t('cert.finishedOn', { date: w.date(f.finishedAt, { dateStyle: 'long' }) }),
];

/** The one thing to make a certificate of when the page opens (from its YuhShi Course). */
let wanted: string | null = null;
export function openCertificates(nav: Navigate, item?: string): void {
  wanted = item ?? null;
  nav.open('profile.certificates');
}
export const wantedItem = () => wanted;
export const wantedTaken = (): void => void (wanted = null);
