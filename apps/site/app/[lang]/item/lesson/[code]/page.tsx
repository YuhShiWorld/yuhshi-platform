import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import { About, Chapters, Closed, Facts, Outcomes, Picture, PAGE, TeacherLine, teacherName } from '../../../../../components/Learn';
import s from '../../../../../components/learn.module.css';
import { PublicPage } from '../../../../../components/PublicPage';
import { duration, inApp, jsonLd, lessonItem, minutes } from '../../../../../lib/learn';
import { itemMetadata } from '../../../../../lib/learn-meta';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, code } = await params;
  const r = isCode(code) ? await lessonItem(code) : null;
  const l = r?.data?.private ? undefined : r?.data?.lesson;
  return itemMetadata({ lang, what: 'YuhLesson', item: r?.data ?? null, about: l?.about ?? null, by: l ? teacherName(l.teacher) : null, picture: l?.still ? code : null });
}

/** One YuhLesson (yuhshi.com/lessons/{name}-{code}; registers/learn.v1.json publicPages). The proxy has already sent old names and a paid course's lessons on. */
export default async function LessonPublicPage({ params }: Props) {
  const { lang, code } = await params;
  if (!isCode(code)) notFound();
  const r = await lessonItem(code);
  if (r && r.status !== 200 && r.status < 500) notFound();
  const l = r?.data?.lesson;
  if (!l || r?.data?.private) return <Closed lang={lang} kind="lesson" why={r?.data ? 'private' : 'unreachable'} open={inApp('lesson')} />;
  const url = `${ORIGIN}${siteFolder(lang)}${l.path}`;
  return (
    <PublicPage pageId="yuhlessons" className={PAGE} lang={lang} title={l.title ?? 'A YuhLesson'} inside>
      <div className={s.page}>
        {l.still ? <Picture code={l.code} big /> : null}
        <div className={`${s.group} ${s.links}`}>
          <Facts x={l} lang={lang} />
          <TeacherLine x={l} lang={lang} />
          {l.courses.length ? <p>Part of {l.courses.map((c, i) => <span key={c.path}>{i ? ', ' : ''}<a href={`${siteFolder(lang)}${c.path}`}><bdi>{c.title}</bdi></a></span>)}</p> : null}
        </div>
        <div className={s.group}><a className="button primary" href={inApp('lesson', l.id)}>Watch in YuhShi</a>
          <p className="blog-meta">Watching is free with a YuhShi account.</p>
        </div>
        <About text={l.about} />
        <Outcomes list={l.outcomes} />
        {l.stepList.length > 1 ? <><h2>YuhSteps</h2><ol>{l.stepList.map((x, i) => <li key={i}><bdi>{x.title ?? `Part ${i + 1}`}</bdi> · {minutes(x.seconds)}</li>)}</ol></> : null}
        <Chapters list={l.chapters} />
        <p><a href={`${siteFolder(lang)}/lessons`}>More YuhLessons</a></p>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={jsonLd({ '@context': 'https://schema.org', '@type': 'LearningResource', name: l.title ?? undefined, description: l.about ?? undefined, url, inLanguage: l.language ?? undefined, timeRequired: duration(l.seconds), teaches: l.outcomes.length ? l.outcomes : undefined, educationalLevel: l.level === 'any' ? undefined : l.level, datePublished: l.postedAt ?? undefined, isAccessibleForFree: true, author: { '@type': 'Person', name: teacherName(l.teacher) }, provider: { '@type': 'Organization', name: company.name, url: company.url } })}
        />
      </div>
    </PublicPage>
  );
}
