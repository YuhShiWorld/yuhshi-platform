import type { Metadata } from 'next';
import { learn as L } from '@yuhshi/registers/learn';
import { PublicPage } from '../../../components/PublicPage';
import { LearnList, PAGE } from '../../../components/Learn';
import { courseList } from '../../../lib/learn';
import { metadataFor } from '../../../lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('courses', (await params).lang);
}

/** yuhshi.com/courses (registers/learn.v1.json publicPages). */
export default async function CoursesHome({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { lang } = await params;
  const asked = (await searchParams).subject;
  const subject = L.subjects.find((s) => s === asked);
  const r = await courseList(subject);
  return (
    <PublicPage pageId="courses" className={PAGE} lang={lang} title="YuhShi Course">
      <LearnList lang={lang} kind="courses" subject={subject} list={r?.data?.courses ?? null} />
    </PublicPage>
  );
}
