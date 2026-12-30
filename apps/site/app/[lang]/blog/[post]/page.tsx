import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { blog } from '@yuhshi/registers/blog';
import { BlogFrame } from '../../../../components/Blog';
import { PostBody } from '../../../../components/BlogPost';
import { away } from '../../../../lib/addresses';
import { blogPost, SLUG } from '../../../../lib/blog';
import { cardOf } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';

async function load(slug: string, lang?: string) {
  if (!SLUG.test(slug)) return null;
  return blogPost(slug, lang);
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string; post: string }> }): Promise<Metadata> {
  const { lang, post } = await params;
  const r = await load(post, lang);
  const p = r?.data?.post;
  const url = `${ORIGIN}${siteFolder(lang)}/blog/${post}`;
  if (!p) return { metadataBase: new URL(ORIGIN), title: company.name, robots: { index: false } };
  return {
    metadataBase: new URL(ORIGIN),
    title: `${p.title} · ${blog.name.product}`,
    description: p.summary,
    alternates: { canonical: url },
    openGraph: { type: 'article', siteName: company.name, title: p.title, description: p.summary, url, locale: lang, publishedTime: p.publishedAt ?? undefined, modifiedTime: p.updatedAt ?? undefined, images: p.cover ? [{ url: `${ORIGIN}/api/blog/pictures/${p.cover.id}?w=1600`, alt: p.cover.alt }] : cardOf(url) },
  };
}

/** One YuhBlog post (B25): title, author, date, reading time, In short, the words, topics, Share (the address only), related. */
export default async function Post({ params }: { params: Promise<{ lang: string; post: string }> }) {
  const { lang, post } = await params;
  if (!SLUG.test(post)) notFound();
  const r = await load(post, lang);
  if (r && r.status !== 200 && !away(r)) notFound();
  const d = r?.data;
  if (!d) {
    return (
      <BlogFrame lang={lang} title={blog.name.product}>
        <p className="notice" role="status">This post can’t be reached right now. Try again in a moment.</p>
      </BlogFrame>
    );
  }
  return <PostBody d={d} lang={lang} />;
}
