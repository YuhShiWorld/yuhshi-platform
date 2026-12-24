import { addresses, siteLanguages } from '@yuhshi/registers';
import { isCode, readAddress } from '@yuhshi/registers/links';

/**
 * The web address system on yuhshi.com (owner, 2026-12-09; registers/addresses.v1.json items): one lower-case form
 * without a trailing slash, no tracking tags, a language in front of every page, and people at /@username.
 */
export type Step = { redirect: string; status: 301 | 302 } | { item: { kind: string; code: string; name: string; lang: string } } | { person: { username: string; lang: string } } | { list: { username: string; code: string; lang: string } } | null;

/** Every live page and every old address that is sent on, without its language. */
const PAGES = new Set([...addresses.pages.filter((p) => p.status === 'live').map((p) => p.path), ...addresses.redirects.map((r) => r.from)]);

const TRACKING = /^(utm_[a-z]+|fbclid|gclid|mc_[a-z]+|igshid|ref_src)$/i;

/** What the site does with an address before showing it: tidy it, add a language, or read an item or person. */
export function stepFor(pathname: string, search: string, preferred = 'en'): Step {
  if (/^\/(_next|api|\.well-known)\//.test(pathname) || /\.(js|css|png|jpe?g|svg|ico|webp|gif|json|txt|xml|map|woff2?|ttf|mp4|mp3|webmanifest)$/i.test(pathname)) return null;
  // Rule 16: tracking tags are dropped from the address (counted as totals only, never per person).
  const params = new URLSearchParams(search);
  const kept = [...params.entries()].filter(([k]) => !TRACKING.test(k));
  const query = kept.length ? `?${new URLSearchParams(kept).toString()}` : '';
  // Rule 13: one style, lower case and no trailing slash (usernames and codes are lower case too).
  const clean = (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname).toLowerCase();
  if (clean !== pathname || query !== (search && search !== '?' ? search : '')) return { redirect: `${clean}${query}`, status: 301 };
  const parts = clean.split('/').filter(Boolean);
  const hasLang = parts.length > 0 && siteLanguages.includes(parts[0]!);
  const lang = hasLang ? parts[0]! : preferred;
  const rest = hasLang ? parts.slice(1) : parts;
  // People: yuhshi.com/@username.
  if (rest.length === 1 && rest[0]!.startsWith('@') && /^@[a-z0-9._]{2,30}$/.test(rest[0]!)) {
    if (!hasLang) return { redirect: `/${lang}/${rest[0]}${query}`, status: 302 };
    return { person: { username: rest[0]!.slice(1), lang } };
  }
  // A public list of saved videos: yuhshi.com/@username/lists/{code} (owner, 2026-12-17).
  if (rest.length === 3 && /^@[a-z0-9._]{2,30}$/.test(rest[0]!) && rest[1] === 'lists' && isCode(rest[2]!)) {
    if (!hasLang) return { redirect: `/${lang}/${rest.join('/')}${query}`, status: 302 };
    return { list: { username: rest[0]!.slice(1), code: rest[2]!, lang } };
  }
  // YuhBlog (B25): yuhshi.com/blog and everything under it, in the reader's language.
  if (rest[0] === 'blog') return hasLang ? null : { redirect: `/${lang}/${rest.join('/')}${query}`, status: 302 };
  // YuhEvents' public pages: yuhshi.com/events and /events/{title}-{id}, in the reader's language.
  if (rest[0] === 'events') return hasLang ? null : { redirect: `/${lang}/${rest.join('/')}${query}`, status: 302 };
  // Every live page typed without a language (yuhshi.com/support, /letter, /faq) opens in the reader's language.
  if (!hasLang && rest.length && PAGES.has(`/${rest.join('/')}`)) return { redirect: `/${lang}/${rest.join('/')}${query}`, status: 302 };
  const item = readAddress(`/${rest.join('/')}`);
  if (!item) return null;
  // Rule 1: a link without a language opens in the reader's language.
  if (!hasLang) return { redirect: `/${lang}/${rest.join('/')}${query}`, status: 302 };
  return { item: { ...item, lang } };
}

/** The reader's language from Accept-Language, among the site's languages. */
export function preferredLanguage(accept: string | null): string {
  for (const part of (accept ?? '').split(',')) {
    const tag = part.split(';')[0]!.trim().toLowerCase().split('-')[0]!;
    if (siteLanguages.includes(tag)) return tag;
  }
  return 'en';
}

export const API_ORIGIN = process.env.YUHSHI_API_ORIGIN ?? null;

export type PublicItem = { ok: true; kind: string; code: string; private: boolean; title?: string | null; /** The business that paid for it (YuhCampaign). */ paidBy?: string; creator?: { displayName: string | null; username: string | null } | null; index?: boolean; canonical: string };
export type PublicList = {
  ok: true;
  moved?: string;
  list?: { name: string | null; kind: string; owner: { displayName: string | null; username: string | null } | null; canonical: string };
  items?: Array<{ title: string | null; format: string; seconds: number; link: string | null; creator: string | null }>;
};
export type PublicPerson = { ok: true; moved?: string; displayName?: string | null; username?: string; index?: boolean };

/** Public facts from YuhShi's server (never anything private); null when the server can't be reached. */
export async function publicFetch<T>(path: string): Promise<{ status: number; data: T | null } | null> {
  if (!API_ORIGIN) return null;
  try {
    const res = await fetch(`${API_ORIGIN}${path}`, { headers: { accept: 'application/json', 'yuhshi-request': '1' }, cache: 'no-store' });
    return { status: res.status, data: res.ok ? ((await res.json()) as T) : null };
  } catch {
    return null;
  }
}
