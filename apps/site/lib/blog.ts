import { publicFetch } from './addresses';

/** YuhBlog as the public API gives it (B25). Only approved words; nothing about the reader. */
export type BlogBrief = { slug: string; title: string; summary: string; cover: { id: string; alt: string } | null; topics: string[]; author: string; publishedAt: string | null; updatedAt: string | null; minutes: number };
export type BlogPost = BlogBrief & { words: string; inShort: string[]; correction: string | null; discussion: string | null; series: { id: string; part: number } | null; binding: boolean; lang?: string; translated?: { from: string }; notInLanguage?: boolean };
export type BlogTopic = { id: string; name: string; about: string };
export type BlogList = { page: number; pages: number; total: number; posts: BlogBrief[]; topics: BlogTopic[] };
export type BlogOne = { post: BlogPost; related: BlogBrief[]; series: { slug: string; title: string; part: number }[] | null; topics: BlogTopic[]; preview?: boolean };

export const blogList = (q: Record<string, string | undefined>) => {
  const params = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''));
  return publicFetch<BlogList>(`/v1/public/blog${params.size ? `?${params}` : ''}`);
};
/** A post in the reader's language when its translation passed its checks, otherwise English (said on the page). */
export const blogPost = (slug: string, lang?: string) => publicFetch<BlogOne>(`/v1/public/blog/posts/${encodeURIComponent(slug)}${lang && /^[a-z]{2,3}$/.test(lang) ? `?lang=${lang}` : ''}`);
export const blogPreview = (token: string) => publicFetch<BlogOne>(`/v1/public/blog/preview/${encodeURIComponent(token)}`);
export const blogCorrections = () => publicFetch<{ corrections: { slug: string; title: string; at: string; note: string }[] }>('/v1/public/blog/corrections');

/** A date in the reader's language (the time zone is UTC on the page; it never changes after it is drawn). */
export const dateOf = (iso: string | null, lang: string) => (iso ? new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso)) : '');

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
