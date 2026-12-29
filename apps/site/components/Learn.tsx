import { learn as L } from '@yuhshi/registers/learn';
import { ORIGIN, siteFolder } from '@yuhshi/registers';
import type { ReactNode } from 'react';
import { clock, jsonLd, minutes, type PublicCourse, type PublicLesson } from '../lib/learn';
import s from './learn.module.css';
import { PublicPage } from './PublicPage';

/** The app's words for registers/learn.v1.json subjects and levels. */
const SUBJECTS: Record<string, string> = { art: 'Art', business: 'Business', computers: 'Computers and phones', cooking: 'Cooking', crafts: 'Crafts', culture: 'Culture', history: 'History', languages: 'Languages', maths: 'Maths', music: 'Music', science: 'Science', sport: 'Sport', writing: 'Writing' };
const LEVELS: Record<string, string> = { any: 'For everyone', beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
export const languageName = (code: string | null, lang: string) => {
  try {
    return code ? new Intl.DisplayNames([lang], { type: 'language' }).of(code) : null;
  } catch {
    return code;
  }
};
export const teacherName = (t: PublicLesson['teacher']) => t?.displayName ?? (t?.username ? `@${t.username}` : 'Someone on YuhShi');
/** The section's class: YuhBlog's calmer title size, which also fits small phones with large text. */
export const PAGE = 'facts blog-page';
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const isCourse = (x: PublicLesson | PublicCourse): x is PublicCourse => 'lessonCount' in x;

/** Subject, level, language and length in one quiet line; never a count of people. */
export function Facts({ x, lang }: { x: PublicLesson | PublicCourse; lang: string }) {
  const parts = [isCourse(x) ? many(x.lessonCount, 'YuhLesson') : x.steps > 1 ? many(x.steps, 'YuhStep') : null, minutes(x.seconds), SUBJECTS[x.subject] ?? x.subject, LEVELS[x.level] ?? x.level, languageName(x.language, lang), isCourse(x) ? (x.paid ? 'Paid' : 'Free') : null];
  return (
    <p className="blog-meta">
      {parts.filter(Boolean).join(' · ')}
      {x.rating ? <> · <span role="img" aria-label={`${x.rating} out of 5 stars`}>★ {x.rating}</span></> : null}
    </p>
  );
}
export function TeacherLine({ x, lang }: { x: PublicLesson | PublicCourse; lang: string }) {
  return <p>Taught by {x.teacher?.username ? <a href={`/@${x.teacher.username}`}>{teacherName(x.teacher)}</a> : teacherName(x.teacher)}</p>;
}
/** A lesson's picture. Its title stands beside it, so it says nothing of its own. */
export function Picture({ code, big = false }: { code: string; big?: boolean }) {
  return <img src={`/api/learn/pictures/${code}`} alt="" loading={big ? 'eager' : 'lazy'} decoding="async" style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 'var(--yh-card-radius)' }} />;
}

export function LearnCard({ x, lang, note }: { x: PublicLesson | PublicCourse; lang: string; note?: string }) {
  const still = isCourse(x) ? x.still : x.still ? x.code : null;
  return (
    <article className="blog-card" data-part="card">
      {still ? <Picture code={still} /> : null}
      <h3><a href={`${siteFolder(lang)}${x.path}`} dir="auto">{x.title ?? 'A YuhLesson'}</a></h3>
      {note ? <p className="blog-meta"><strong>{note}</strong></p> : null}
      <Facts x={x} lang={lang} />
      <p className="blog-meta">By {teacherName(x.teacher)}</p>
    </article>
  );
}

/** yuhshi.com/lessons and /courses: what teachers chose to show here, by subject. */
export function LearnList({ lang, kind, subject, list }: { lang: string; kind: 'lessons' | 'courses'; subject?: string; list: Array<PublicLesson | PublicCourse> | null }) {
  const name = kind === 'lessons' ? 'YuhLessons' : 'YuhShi Courses';
  const base = `${siteFolder(lang)}/${kind}`;
  return (
      <div className={s.page}>
        <p className="lead">{kind === 'lessons' ? 'Short lessons taught by people on YuhShi, from languages and cooking to music and crafts. Watching is free with a YuhShi account.' : 'Three or more YuhLessons in order, taught by people on YuhShi. Learn at your own pace.'}</p>
        <nav aria-label="Subjects">
          <ul className="blog-chips">
            <li><a href={base} aria-current={subject ? undefined : 'page'}>All</a></li>
            {[...L.subjects].sort((a, b) => (SUBJECTS[a] ?? a).localeCompare(SUBJECTS[b] ?? b, lang)).map((x) => <li key={x}><a href={`${base}?subject=${x}`} aria-current={subject === x ? 'page' : undefined}>{SUBJECTS[x] ?? x}</a></li>)}
          </ul>
        </nav>
        {list === null ? (
          <p className="notice" role="status">{name} can’t be reached right now. Try again in a moment.</p>
        ) : list.length === 0 ? (
          <p className="notice">{subject ? `No ${name} on this subject here yet.` : `No ${name} here yet. Teachers choose what shows on yuhshi.com.`}</p>
        ) : (
          <ul className={s.cards} aria-label={name}>{list.map((x) => <li key={x.code}><LearnCard x={x} lang={lang} /></li>)}</ul>
        )}
        <p>{kind === 'lessons' ? <a href={`${siteFolder(lang)}/courses`}>See courses</a> : <a href={`${siteFolder(lang)}/lessons`}>See YuhLessons</a>}</p>
        {list?.length ? <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: list.map((x, i) => ({ '@type': 'ListItem', position: i + 1, url: `${ORIGIN}${siteFolder(lang)}${x.path}` })) })} /> : null}
      </div>
  );
}

export const Outcomes = ({ list }: { list: string[] }) => list.length ? <><h2>What you will learn</h2><ul>{list.map((o) => <li key={o} dir="auto">{o}</li>)}</ul></> : null;
export const About = ({ text }: { text: string | null }) => text ? <>{text.split(/\n{2,}/).map((p, i) => <p key={i} dir="auto">{p}</p>)}</> : null;
export function Chapters({ list }: { list: { title: string; at: number }[] }) {
  return list.length ? <><h2>Chapters</h2><ul>{list.map((c) => <li key={c.at}>{clock(c.at)} · <bdi>{c.title}</bdi></li>)}</ul></> : null;
}

/** An address that can't be shown: only for some people, or the server is out of reach. Never says which lesson it is. */
export function Closed({ lang, kind, why, open }: { lang: string; kind: 'lesson' | 'course'; why: 'private' | 'unreachable'; open: string }): ReactNode {
  const what = kind === 'lesson' ? 'YuhLesson' : 'YuhShi Course';
  return (
    <PublicPage pageId={kind === 'lesson' ? 'yuhlessons' : 'courses'} className={PAGE} lang={lang} title={`A ${what}`} inside>
      <div className={s.page}>
        <p className="notice" role="status">{why === 'private' ? `This ${what} opens in the YuhShi app for the people allowed to see it.` : `This ${what} can’t be reached right now. Try again in a moment.`}</p>
        {why === 'private' ? <div className="row"><a className="button primary" href={open}>Open in YuhShi</a></div> : null}
      </div>
    </PublicPage>
  );
}
