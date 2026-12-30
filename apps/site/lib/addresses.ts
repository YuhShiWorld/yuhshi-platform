import { addresses, siteFolder, siteLanguages } from '@yuhshi/registers';
import { isCode, readAddress } from '@yuhshi/registers/links';
import languages from '../../../registers/languages.v1.json';

/**
 * The web address system on yuhshi.com (owner, 2026-12-09; registers/addresses.v1.json items): one lower-case form
 * without a trailing slash, no tracking tags, English at the root, other languages in a folder, people at /@username.
 */
export type Step = { redirect: string; status: 301 | 302 } | { item: { kind: string; code: string; name: string; lang: string } } | { person: { username: string; lang: string } } | { list: { username: string; code: string; lang: string } } | { portfolio: { username: string; lang: string } } | { page: { path: string } } | null;

/** Every live page, without its language, and the first word of every page and item. */
const PAGES = new Set(addresses.pages.filter((p) => p.status === 'live').map((p) => p.path));
const SECTIONS = new Set([...addresses.pages, ...addresses.items.kinds].map((p) => p.path.split('/')[1]!));

const TRACKING = /^(utm_[a-z]+|fbclid|gclid|mc_[a-z]+|igshid|ref_src)$/i;

/** Things never in search have no language in front (Address Framework): the page speaks the reader's language itself. */
const NO_FOLDER = /^(@|(glint|drop|set|yarn|live|invite|partner|certificate|licence|ad-report)$)/;
const KNOWN = new Set(languages.languages.map((l) => l.code.toLowerCase()));
const MOVED = new Map(addresses.redirects.map((r) => [r.from, r.to]));

/**
 * What the site does with an address before showing it (Address Framework, owner 2026-12-09): one tidy form, English at
 * the root and every other language in its folder, never a jump to another language because of the browser or the place.
 * Everything that is wrong with an address is put right in one step.
 */
export function stepFor(pathname: string, search: string, preferred = 'en'): Step {
  if (/^\/(_next|api|\.well-known)\//.test(pathname) || (/\.[a-z0-9]{2,12}$/i.test(pathname) && !pathname.includes('@'))) return null;
  // Rule 16: tracking tags are dropped from the address (counted as totals only, never per person).
  const params = new URLSearchParams(search);
  const kept = [...params.entries()].filter(([k]) => !TRACKING.test(k));
  const query = kept.length ? `?${new URLSearchParams(kept).toString()}` : '';
  // Rule 13: one style, lower case and no trailing slash (usernames and codes are lower case too).
  const parts = pathname.toLowerCase().split('/').filter(Boolean);
  const first = parts[0] ?? '';
  const hasLang = siteLanguages.includes(first);
  // A language the site isn't in yet leads to the English page, only for now.
  const notYet = !hasLang && KNOWN.has(first) && !SECTIONS.has(first);
  const rest = hasLang || notYet ? parts.slice(1) : parts;
  const bare = rest.length > 0 && NO_FOLDER.test(rest[0]!);
  const lang = hasLang ? first : bare ? preferred : 'en';
  const path = `/${rest.join('/')}`;
  const right = `${bare ? '' : siteFolder(lang)}${MOVED.get(path) ?? path}`.replace(/(.)\/$/, '$1');
  if (right !== pathname || query !== (search && search !== '?' ? search : '')) return { redirect: `${right}${query}`, status: notYet ? 302 : 301 };
  // People: yuhshi.com/@username, and a public list of saved videos: /@username/lists/{code} (owner, 2026-12-17).
  const username = /^@([a-z0-9._]{2,30})$/.exec(rest[0] ?? '')?.[1];
  if (username && rest.length === 1) return { person: { username, lang } };
  // Someone's portfolio (registers/portfolios.v1.json): /@username/portfolio.
  if (username && rest.length === 2 && rest[1] === 'portfolio') return { portfolio: { username, lang } };
  if (username && rest.length === 3 && rest[1] === 'lists' && isCode(rest[2]!)) return { list: { username, code: rest[2]!, lang } };
  // Every other page of the site: a page's own address wins over a word that only looks like an item's code.
  const item = PAGES.has(path) || ['blog', 'events'].includes(rest[0] ?? '') ? null : readAddress(path);
  return item ? { item: { ...item, lang } } : { page: { path: `/${lang}${path === '/' ? '' : path}` } };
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

export type PublicItem = { ok: true; kind: string; code: string; private: boolean; /** A YuhPub that is over. */ ended?: boolean; /** The call a drop came from. */ from?: 'yuhhop' | 'yuhpub' | 'yuhgo' | 'g-yuhgo'; title?: string | null; /** A video: which family it is of, its creator's flag, and whether its link may carry a frame of it. */ format?: string; flag?: string; still?: { wide: boolean }; /** The business that paid for it (YuhCampaign). */ paidBy?: string; creator?: { displayName: string | null; username: string | null } | null; index?: boolean; canonical: string };
export type PublicList = {
  ok: true;
  moved?: string;
  list?: { name: string | null; kind: string; owner: { displayName: string | null; username: string | null } | null; canonical: string };
  items?: Array<{ title: string | null; format: string; seconds: number; link: string | null; creator: string | null }>;
};
export type PublicPerson = { ok: true; moved?: string; displayName?: string | null; username?: string; index?: boolean };

/** How long a page waits for YuhShi's server before it says it can't be reached. */
export const WAIT_MS = 5000;
const late = (): Promise<null> => new Promise((done) => void setTimeout(done, WAIT_MS, null));

/** Public facts from YuhShi's server (never anything private); null when the server can't be reached in time. */
export async function publicFetch<T>(path: string): Promise<{ status: number; data: T | null } | null> {
  if (!API_ORIGIN) return null;
  // No abort signal here: with one, the same question asked twice while a page is drawn would go out twice.
  const ask = async () => {
    try {
      const res = await fetch(`${API_ORIGIN}${path}`, { headers: { accept: 'application/json', 'yuhshi-request': '1' }, cache: 'no-store' });
      return { status: res.status, data: res.ok ? ((await res.json()) as T) : null };
    } catch {
      return null;
    }
  };
  return Promise.race([ask(), late()]);
}

/** The server is out of reach or in trouble: nothing is known about what was asked, so nothing is said about it. */
export const away = (r: { status: number } | null): boolean => !r || r.status >= 500;
