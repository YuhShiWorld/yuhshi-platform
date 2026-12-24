import type { Metadata } from 'next';
import { learn as L } from '@yuhshi/registers/learn';
import { PublicPage } from '../../../components/PublicPage';
import { LearnList, PAGE } from '../../../components/Learn';
import { lessonList } from '../../../lib/learn';
import { metadataFor } from '../../../lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('yuhlessons', (await params).lang);
}

/** yuhshi.com/lessons (registers/learn.v1.json publicPages). */
export default async function LessonsHome({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { lang } = await params;
  const asked = (await searchParams).subject;
  const subject = L.subjects.find((s) => s === asked);
  const r = await lessonList(subject);
  return (
    <PublicPage pageId="yuhlessons" className={PAGE} lang={lang} title="YuhLessons">
      <LearnList lang={lang} kind="lessons" subject={subject} list={r?.data?.lessons ?? null} />
    </PublicPage>
  );
}
