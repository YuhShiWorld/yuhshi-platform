import type { MetadataRoute } from 'next';
import { ORIGIN, siteLanguages, sitemapEntries } from '@yuhshi/registers';
import { blogList } from '../lib/blog';

export const dynamic = 'force-dynamic';

/**
 * Generated from the address register: live, indexable pages in every site language. YuhBlog (B25) adds its home and
 * every public post; scheduled and embargoed posts are never listed before their time (the API leaves them out).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages = sitemapEntries().map((e) => ({ url: e.url, alternates: { languages: e.languages } }));
  const posts: { slug: string; updatedAt: string | null; publishedAt: string | null }[] = [];
  for (let page = 1, pages = 1; page <= pages && page <= 50; page++) {
    const r = await blogList({ page: String(page) });
    if (!r?.data) break;
    posts.push(...r.data.posts);
    pages = r.data.pages;
  }
  const langs = (path: string) => Object.fromEntries(siteLanguages.map((l) => [l, `${ORIGIN}/${l}${path}`]));
  const blog = [{ url: `${ORIGIN}/en/blog`, alternates: { languages: langs('/blog') } }, ...posts.map((p) => ({ url: `${ORIGIN}/en/blog/${p.slug}`, lastModified: p.updatedAt ?? p.publishedAt ?? undefined, alternates: { languages: langs(`/blog/${p.slug}`) } }))];
  return [...pages, ...(posts.length ? blog : [])];
}
