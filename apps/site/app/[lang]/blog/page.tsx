import type { Metadata } from 'next';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { blog } from '@yuhshi/registers/blog';
import { JsonLd, PostCard, TopicChips } from '../../../components/Blog';
import { PublicPage } from '../../../components/PublicPage';
import { blogList } from '../../../lib/blog';
import { cardOf } from '../../../lib/card-link';

export const dynamic = 'force-dynamic';

/** yuhshi.com/blog (B25): the newest post large, then the rest; topics; search from the start of words; paged; archive by month. */
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const url = `${ORIGIN}${siteFolder(lang)}/blog`;
  return { metadataBase: new URL(ORIGIN), title: `${blog.name.product} (${blog.name.plain}) · ${company.name}`, description: 'News, safety and culture from YuhShi, in your language.', alternates: { canonical: url, types: { 'application/atom+xml': `${url}/feed` } }, openGraph: { type: 'website', siteName: company.name, title: blog.name.product, url, images: cardOf(url), locale: lang } };
}

export default async function BlogHome({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { lang } = await params;
  const q = await searchParams;
  const r = await blogList({ page: q.page, q: q.q, year: q.year, month: q.month, lang });
  const d = r?.data ?? null;
  const page = d?.page ?? 1;
  const [first, ...rest] = d?.posts ?? [];
  const searching = Boolean(q.q || q.year);
  return (
    <PublicPage pageId="blog" lang={lang} title={blog.name.product}>
      <div className="blog stack">
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'Blog', name: blog.name.product, url: `${ORIGIN}${siteFolder(lang)}/blog`, inLanguage: lang, publisher: { '@type': 'Organization', name: company.name } }} />
      <p className="lead">News, safety and culture from YuhShi, in your language.</p>
      <form role="search" action={`${siteFolder(lang)}/blog`} method="get" className="field">
        <label htmlFor="blog-search">Search {blog.name.product}</label>
        <input id="blog-search" name="q" type="search" defaultValue={q.q ?? ''} maxLength={60} />
      </form>
      <TopicChips topics={d?.topics ?? []} lang={lang} />
      {!d ? (
        <p className="notice" role="status">{blog.name.product} can’t be reached right now. Try again in a moment.</p>
      ) : !first ? (
        <p className="notice">{searching ? 'No posts match. Try other words.' : 'The first posts are on their way.'}</p>
      ) : (
        <>
          {page === 1 && !searching ? <PostCard p={first} lang={lang} big topics={d.topics} /> : null}
          <ul className="blog-list">
            {(page === 1 && !searching ? rest : d.posts).map((p) => (
              <li key={p.slug}><PostCard p={p} lang={lang} topics={d.topics} /></li>
            ))}
          </ul>
          {d.pages > 1 ? (
            <nav className="blog-pages" aria-label="Pages">
              {page > 1 ? <a href={`${siteFolder(lang)}/blog?page=${page - 1}`}>Newer posts</a> : <span />}
              <span className="blog-meta">Page {page} of {d.pages}</span>
              {page < d.pages ? <a href={`${siteFolder(lang)}/blog?page=${page + 1}`}>Older posts</a> : <span />}
            </nav>
          ) : null}
        </>
      )}
      <p className="blog-meta">
        <a href={`${siteFolder(lang)}/blog/corrections`}>Corrections</a> · <a href={`${siteFolder(lang)}/blog/feed`}>Feed</a> · <a href={`${siteFolder(lang)}/letter`}>YuhLetter, by email</a>
      </p>
      </div>
    </PublicPage>
  );
}
