import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { blog } from '@yuhshi/registers/blog';
import { BlogFrame, PostCard, TopicChips } from '../../../../../components/Blog';
import { blogList, SLUG } from '../../../../../lib/blog';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string; topic: string }> }): Promise<Metadata> {
  const { lang, topic } = await params;
  const r = SLUG.test(topic) ? await blogList({ topic }) : null;
  const t = r?.data?.topics.find((x) => x.id === topic);
  const url = `${ORIGIN}${siteFolder(lang)}/blog/topics/${topic}`;
  return { metadataBase: new URL(ORIGIN), title: `${t?.name ?? blog.name.product} · ${blog.name.product} · ${company.name}`, description: t?.about, alternates: { canonical: url, types: { 'application/atom+xml': `${ORIGIN}${siteFolder(lang)}/blog/feed?topic=${topic}` } } };
}

/** One topic's posts, newest first, paged (B25). */
export default async function Topic({ params, searchParams }: { params: Promise<{ lang: string; topic: string }>; searchParams: Promise<{ page?: string }> }) {
  const { lang, topic } = await params;
  const { page } = await searchParams;
  if (!SLUG.test(topic)) notFound();
  const r = await blogList({ topic, page, lang });
  const d = r?.data;
  const t = d?.topics.find((x) => x.id === topic);
  if (d && !t) notFound();
  return (
    <BlogFrame lang={lang} title={t?.name ?? blog.name.product}>
      {t?.about ? <p className="lead">{t.about}</p> : null}
      <TopicChips topics={d?.topics ?? []} lang={lang} current={topic} />
      {!d ? (
        <p className="notice" role="status">{blog.name.product} can’t be reached right now. Try again in a moment.</p>
      ) : d.posts.length ? (
        <ul className="blog-list">{d.posts.map((p) => <li key={p.slug}><PostCard p={p} lang={lang} topics={d.topics} /></li>)}</ul>
      ) : (
        <p className="notice">No posts in this topic yet.</p>
      )}
      {d && d.pages > 1 ? (
        <nav className="blog-pages" aria-label="Pages">
          {d.page > 1 ? <a href={`${siteFolder(lang)}/blog/topics/${topic}?page=${d.page - 1}`}>Newer posts</a> : <span />}
          <span className="blog-meta">Page {d.page} of {d.pages}</span>
          {d.page < d.pages ? <a href={`${siteFolder(lang)}/blog/topics/${topic}?page=${d.page + 1}`}>Older posts</a> : <span />}
        </nav>
      ) : null}
    </BlogFrame>
  );
}
