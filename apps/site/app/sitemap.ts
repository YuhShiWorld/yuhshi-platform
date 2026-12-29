import type { MetadataRoute } from 'next';
import { ORIGIN, siteLanguages, sitemapEntries, siteFolder } from '@yuhshi/registers';
import { API_ORIGIN, away } from '../lib/addresses';
import { blogList } from '../lib/blog';
import { eventList, eventPath } from '../lib/events';
import { roleList, storyList } from '../lib/company';
import { courseList, lessonList } from '../lib/learn';
import { sellerShops } from '../lib/seller';
import { shopList } from '../lib/shop';
import { showList, showPathOf } from '../lib/exhibitions';
import { reportList } from '../lib/transparency';
import { PLACES, placePath } from '../lib/places';

export const dynamic = 'force-dynamic';

/**
 * Generated from the address register: live, indexable pages in every site language. YuhBlog (B25) adds its home and
 * every public post; scheduled and embargoed posts are never listed before their time (the API leaves them out).
 */
/**
 * A list that couldn't be read is never left out: YuhShi's server reads this sitemap to tell search engines what is gone,
 * so half a sitemap would take every lesson, shop and post out of search. It fails whole instead, and is read again later.
 */
async function whole<T extends { status: number } | null>(ask: Promise<T>): Promise<T> {
  const r = await ask;
  if (API_ORIGIN && away(r)) throw new Error('The sitemap waits: a list could not be read.');
  return r;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages = sitemapEntries().map((e) => ({ url: e.url, alternates: { languages: e.languages } }));
  const posts: { slug: string; updatedAt: string | null; publishedAt: string | null }[] = [];
  for (let page = 1, pages = 1; page <= pages && page <= 50; page++) {
    const r = await whole(blogList({ page: String(page) }));
    if (!r?.data) break;
    posts.push(...r.data.posts);
    pages = r.data.pages;
  }
  const langs = (path: string) => Object.fromEntries(siteLanguages.map((l) => [l, `${ORIGIN}${siteFolder(l)}${path}`]));
  const blog = [{ url: `${ORIGIN}/blog`, alternates: { languages: langs('/blog') } }, ...posts.map((p) => ({ url: `${ORIGIN}/blog/${p.slug}`, lastModified: p.updatedAt ?? p.publishedAt ?? undefined, alternates: { languages: langs(`/blog/${p.slug}`) } }))];
  // YuhEvents' public pages: upcoming public events only (registers/events.v1.json publicPages).
  const events = ((await whole(eventList({})))?.data?.events ?? []).map((e) => ({ url: `${ORIGIN}${eventPath(e, 'en')}`, alternates: { languages: Object.fromEntries(siteLanguages.map((l) => [l, `${ORIGIN}${eventPath(e, l)}`])) } }));
  // YuhLessons and YuhShi Courses: only the ones their teacher put on yuhshi.com (registers/learn.v1.json publicPages).
  const learn = [...((await whole(courseList()))?.data?.courses ?? []), ...((await whole(lessonList()))?.data?.lessons ?? [])].map((x) => ({ url: `${ORIGIN}${x.path}`, alternates: { languages: langs(x.path) } }));
  // YuhMarket items, YuhStore apps and YuhWork services: only the ones their maker put there (registers/market.v1.json publicPages).
  const shops = await Promise.all((['market', 'app', 'work'] as const).map((k) => whole(shopList(k))));
  const shop = shops.flatMap((r) => r?.data?.items ?? []).map((x) => ({ url: `${ORIGIN}${x.path}`, alternates: { languages: langs(x.path) } }));
  // Shops: only the ones their owner put there (registers/shops.v1.json onSite).
  const sellers = ((await whole(sellerShops()))?.data?.shops ?? []).map((x) => ({ url: `${ORIGIN}${x.path}`, alternates: { languages: langs(x.path) } }));
  // Open roles and newsroom stories: written in English only, so each has one address.
  const company = [...((await whole(roleList()))?.data?.items ?? []).map((x) => ({ path: `/careers/${x.slug}`, x })), ...((await whole(storyList()))?.data?.items ?? []).map((x) => ({ path: `/newsroom/${x.slug}`, x }))].map(({ path, x }) => ({ url: `${ORIGIN}${path}`, lastModified: x.changedAt ?? x.shownAt }));
  // Exhibitions their curators put here (registers/exhibitions.v1.json), written in one language.
  const shows = ((await whole(showList()))?.data?.items ?? []).map((x) => ({ url: `${ORIGIN}${showPathOf(x.id, 'en')}`, lastModified: x.at }));
  // The twice-yearly reports on what YuhShi removed: written in English only (registers/transparency.v1.json).
  const reports = ((await whole(reportList()))?.data?.items ?? []).map((x) => ({ url: `${ORIGIN}/transparency/${x.half}`, lastModified: x.changedAt ?? x.shownAt }));
  // A page for each of the 248 countries and territories.
  const places = PLACES.map((p) => ({ url: `${ORIGIN}${placePath(p.code)}`, alternates: { languages: langs(placePath(p.code)) } }));
  return [...pages, ...places, ...(posts.length ? blog : []), ...events, ...learn, ...shop, ...sellers, ...company, ...reports, ...shows];
}
