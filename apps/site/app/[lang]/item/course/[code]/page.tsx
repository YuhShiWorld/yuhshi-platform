import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import { About, Closed, Facts, LearnCard, Outcomes, PAGE, TeacherLine, teacherName } from '../../../../../components/Learn';
import { OpenCourse } from '../../../../../components/OpenCourse';
import s from '../../../../../components/learn.module.css';
import { PublicPage } from '../../../../../components/PublicPage';
import { courseItem, duration, inApp, jsonLd } from '../../../../../lib/learn';
import { itemMetadata } from '../../../../../lib/learn-meta';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, code } = await params;
  const r = isCode(code) ? await courseItem(code) : null;
  const c = r?.data?.private ? undefined : r?.data?.course;
  return itemMetadata({ lang, what: 'YuhShi Course', item: r?.data ?? null, about: c?.about ?? null, by: c ? teacherName(c.teacher) : null, picture: c?.still ?? null });
}

/** One YuhShi Course (yuhshi.com/courses/{name}-{code}; registers/learn.v1.json publicPages). A paid one names none of its lessons but the free preview. */
export default async function CoursePublicPage({ params }: Props) {
  const { lang, code } = await params;
  if (!isCode(code)) notFound();
  const r = await courseItem(code);
  if (r && r.status !== 200 && r.status < 500) notFound();
  const c = r?.data?.course;
  if (!c || r?.data?.private) return <Closed lang={lang} kind="course" why={r?.data ? 'private' : 'unreachable'} open={inApp('course')} />;
  const url = `${ORIGIN}${siteFolder(lang)}${c.path}`;
  return (
    <PublicPage pageId="courses" className={PAGE} lang={lang} title={c.title ?? 'A YuhShi Course'} inside>
      <div className={s.page}>
        <div className={`${s.group} ${s.links}`}>
          <Facts x={c} lang={lang} />
          <TeacherLine x={c} lang={lang} />
        </div>
        <div className={s.group}><OpenCourse href={inApp('course', c.id)} />
          <p className="blog-meta">{c.paid ? 'This course is paid. YuhShi shows the price where you live before you buy anything.' : 'Joining is free with a YuhShi account.'}</p>
        </div>
        <About text={c.about} />
        <Outcomes list={c.outcomes} />
        {c.lessons.length ? (
          <>
            <h2>{c.paid ? 'Free preview' : 'YuhLessons in this course'}</h2>
            <ul className={s.cards}>{c.lessons.map((l) => <li key={l.code}><LearnCard x={l} lang={lang} /></li>)}</ul>
          </>
        ) : null}
        <p><a href={`${siteFolder(lang)}/courses`}>More courses</a></p>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={jsonLd({ '@context': 'https://schema.org', '@type': 'Course', name: c.title, description: c.about ?? `A course by ${teacherName(c.teacher)}.`, url, inLanguage: c.language ?? undefined, teaches: c.outcomes.length ? c.outcomes : undefined, isAccessibleForFree: !c.paid, author: { '@type': 'Person', name: teacherName(c.teacher) }, provider: { '@type': 'Organization', name: company.name, url: company.url }, hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'Online', courseWorkload: duration(c.seconds) } })}
        />
      </div>
    </PublicPage>
  );
}
