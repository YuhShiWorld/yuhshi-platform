import { ORIGIN, siteFolder } from '@yuhshi/registers';
import { market as M } from '@yuhshi/registers/market';
import { store as S } from '@yuhshi/registers/store';
import { work as W } from '@yuhshi/registers/work';
import type { Metadata } from 'next';
import { itemMetadata } from './learn-meta';
import { publicFetch, type PublicItem } from './addresses';

/** YuhMarket, YuhStore and YuhWork on yuhshi.com (registers/market.v1.json publicPages): never a count of people, never a price. */
export type ShopKind = 'market' | 'app' | 'work';
export type Maker = { username: string | null; displayName: string | null; country: string | null } | null;
export type ShopCard = { code: string; title: string; line: string | null; category: string; group: string | null; free: boolean | null; picture: string | null; icon: string | null; by: Maker; path: string };
export type Thing = ShopCard & {
  id: string; /** Its maker's shop, when that is on yuhshi.com too. */ shop?: string | null; about: string; languages: string[]; pictures: string[]; files?: { count: number; types: string[] }; sample?: string | null; clip?: boolean; offline?: boolean | 'yes' | 'partly' | 'no'; lite?: boolean;
  appKind?: string; uses?: string[]; days?: number | null;
};
export const shopList = (kind: ShopKind, group?: string, category?: string) => {
  const q = new URLSearchParams({ ...(group ? { group } : {}), ...(category ? { category } : {}) }).toString();
  return publicFetch<{ items: ShopCard[] }>(`/v1/public/shop/${kind}${q ? `?${q}` : ''}`);
};
export const shopItem = (kind: ShopKind, code: string) => publicFetch<PublicItem & { thing?: Thing }>(`/v1/public/items/${kind}/${code}`);
export const pictureOf = (kind: ShopKind, code: string, id: string) => `/api/shop/${kind}/${code}/${id}`;

const APP = `https://app.${new URL(ORIGIN).host}`;
/** Where each opens in the YuhShi app. One that isn't open to everyone has no id here, so the app opens at its home. */
const OPENS: Record<ShopKind, [one: string, all: string]> = { market: ['/market', '/market'], app: ['/market/app', '/market'], work: ['/work/service', '/work'] };
export const inApp = (kind: ShopKind, id?: string) => `${APP}${id ? `${OPENS[kind][0]}?id=${id}` : OPENS[kind][1]}`;

type Words = { page: string; base: string; name: string; one: string; lead: string; open: string; none: string };
export const SHOPS: Record<ShopKind, Words> = {
  market: { page: 'yuhmarket', base: '/market', name: 'YuhMarket', one: 'YuhMarket item', lead: 'Digital things made by people on YuhShi: books, music, art, templates and more. A person checks every item before anyone sees it.', open: 'Open in YuhShi', none: 'Nothing here yet. People choose what shows on yuhshi.com.' },
  app: { page: 'yuhstore', base: '/apps', name: 'YuhStore', one: 'YuhStore app', lead: 'Apps that work with YuhShi. A person checks each one, and it can use only what you switch on.', open: 'Open in YuhShi', none: 'No apps here yet. Developers choose what shows on yuhshi.com.' },
  work: { page: 'yuhwork', base: '/work', name: 'YuhWork', one: 'YuhWork service', lead: 'Digital work done by people on YuhShi. Say what you need, get a quote, and follow the work in one place.', open: 'Ask for a quote in YuhShi', none: 'No services here yet. People choose what shows on yuhshi.com.' },
};
const APP_KINDS: Record<string, string> = { learning: 'Learning', calls: 'For calls', business: 'Business', tools: 'Tools' };
/** What an app may ask for, in the same words as the app says it. */
export const USES: Record<string, string> = { name: 'Your name and @username', languages: 'The languages you speak', phrases: 'Your saved phrases', save: 'A small place to keep your progress', 'market-sales': 'Your YuhMarket sales' };
/** YuhMarket's groups with something of their own: Courses are YuhShi Courses and Apps are YuhStore, each with its own pages. */
export const GROUPS = M.groups.filter((g) => !('opensIn' in g));
export type Tab = { id: string; label: string; href: string };
export const categoryLabel = (kind: ShopKind, id: string): string => (kind === 'market' ? M.groups.flatMap((g) => g.categories).find((c) => c.id === id)?.label.en : kind === 'app' ? APP_KINDS[id] : W.categories.find((c) => c.id === id)?.label.en) ?? id;
/** The kinds to choose from, A–Z by the words shown (rule "menu-order"). */
export function tabsFor(kind: ShopKind, lang: string): Tab[] {
  const base = `${siteFolder(lang)}${SHOPS[kind].base}`;
  const all = kind === 'market' ? GROUPS.map((g) => ({ id: g.id, label: g.label.en, href: `${base}/${g.id}` })) : (kind === 'app' ? [...S.categories] : W.categories.map((c) => c.id)).map((id) => ({ id, label: categoryLabel(kind, id), href: `${base}?category=${id}` }));
  return all.sort((a, b) => a.label.localeCompare(b.label, lang));
}
/** /market/books/ebooks read back; null for anything that isn't one of the register's. */
export function readShelf(path: readonly string[] | undefined): { group?: (typeof GROUPS)[number]; category?: string } | null {
  const [g, c, ...more] = path ?? [];
  if (!g) return {};
  const group = GROUPS.find((x) => x.id === g);
  if (!group || more.length || (c && !group.categories.some((x) => x.id === c))) return null;
  return { group, ...(c ? { category: c } : {}) };
}
export const makerName = (by: Maker) => by?.displayName ?? (by?.username ? `@${by.username}` : 'Someone on YuhShi');

/** Title, sharing card and whether search engines may keep it: only when its maker turned that on. */
export async function shopMetadata(kind: ShopKind, lang: string, code: string): Promise<Metadata> {
  const r = await shopItem(kind, code);
  const t = r?.data?.private ? undefined : r?.data?.thing;
  const m = itemMetadata({ lang, what: SHOPS[kind].one, item: r?.data ?? null, about: t ? t.line || t.about || null : null, by: t ? makerName(t.by) : null, picture: null });
  const picture = t?.picture ?? t?.icon;
  return picture ? { ...m, openGraph: { ...m.openGraph, images: [{ url: pictureOf(kind, code, picture), alt: '' }] } } : m;
}
