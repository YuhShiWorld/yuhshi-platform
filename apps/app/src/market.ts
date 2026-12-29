/**
 * YuhMarket in the app: what the server sends, which item or order is open, and the words for prices. What may be seen
 * clean, what a price is and who has what are always the server's answers (apps/api/src/modules/market.ts).
 */
import { keepsThing, oneThing } from './thing-address';
import { addressNow } from './address-now';
import type { FileCheck } from './components/MarketFileCheck';
import { idPrefixes } from '@yuhshi/contracts';
import type { WordKey, Words } from '@yuhshi/i18n';
import { formatMoney } from '@yuhshi/registers';
import { marketCategory, type Prices, type SaleWay } from '@yuhshi/registers/market';
import { parts } from '@yuhshi/tokens';
import { useApp } from './context';
import { useLocalPrice } from './local-price';
import type { Navigate } from './screens/Shell';

export type MarketPicture = { id: string; width: number; height: number };
export type MarketSeller = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type MarketCard = { id: string; code: string; category: string; title: string; from: number | null; currency: string; licence: boolean; monthly: boolean; preview: string; picture: MarketPicture | null; seller: MarketSeller };
export type MarketItem = MarketCard & {
  about: string; languages: string[]; offline: boolean; sample: string | null; free: boolean; onSale: boolean; sellerFull?: boolean; priceCountry?: string | null;
  ways: { way: SaleWay; amount: number; saleId: string }[]; pictures: MarketPicture[];
  clip: { kind: 'audio' | 'video'; seconds: number; width: number | null; height: number | null } | null;
  files: { count: number; bytes: number; types: string[] }; updates: { version: number; note: string; at: string }[];
  mine: boolean; has: boolean; /** The ways they have it, and whether its maker takes requests for a licence of its own. */ held?: string[]; asks?: boolean; clean: boolean; saved: string[];
};
export type LibraryItem = MarketCard & { way: string; gotAt: string; until: string | null; orderId: string | null; files: { id: string; name: string; bytes: number; ext: string; check?: FileCheck }[]; whatsNew: { note: string; at: string } | null };
export type OrderView = {
  id: string; number: string; kind: string; listingId: string; title: string; way: string; terms: string | null; amount: number; currency: string; role: 'buyer' | 'seller'; sellerGets?: number; /** The partner has sent it to the seller. */ sent?: boolean; charged?: { minor: number; currency: string };
  step: string; money: string; steps: { step: string; at: string }[]; at: string; reviewUntil: string | null;
  problem: { kind: string; note: string; at: string; fixBy: string | null; answer: string | null; decision: 'buyer' | 'seller' | null; decisionNote: string | null; appealed: boolean; canAppeal: boolean } | null;
};
export type MyFile = { id: string; name: string; bytes: number; ext: string; check?: FileCheck; clip: { kind: string; status: string; seconds: number } | null };
export type MyListing = {
  id: string; code: string; category: string; title: string; about: string; languages: string[]; offline: boolean; prices: Prices; sample: string | null; culture: 'mine' | 'advisor' | null; whatsNew: string | null;
  state: 'draft' | 'waiting' | 'listed' | 'declined'; reason: string | null; onSale: boolean; paused: boolean; takenDown: boolean; hasLive: boolean; changed: boolean;
  files: MyFile[]; clip: MyFile | null; pictures: { id: string; status: string; width: number; height: number }[]; keeps: Partial<Record<SaleWay, number>>; missing: string[];
};
export type SellerState = { ageChecked: boolean; rulesRead: boolean; asked: boolean; identity: boolean; payout: boolean; approved: boolean; paused: string | null };

/** A link from yuhshi.com opens one thing (app.yuhshi.com/market?id=…): read once, when YuhShi opens on that address. */
export function fromLink(path: string, prefix: string): string | null {
  const at = addressNow();
  if (at?.pathname !== path) return null;
  const id = new URLSearchParams(at.search).get('id');
  return id && new RegExp(`^${prefix}_[A-Za-z0-9]{1,40}$`).test(id) ? id : null;
}
let item: string | null = fromLink('/market', idPrefixes.listing);
let order: string | null = null;
keepsThing('discover.market-order', oneThing(idPrefixes.order, () => order, (id) => (order = id)));
let editing: string | null = null;
keepsThing('discover.market-edit', oneThing(idPrefixes.listing, () => editing, (id) => (editing = id)));
export const chosenItem = () => item;
export const closeItem = () => void (item = null);
export const chosenOrder = () => order;
export const chosenListing = () => editing;
/** Opens YuhMarket on one item (from a list, a card anywhere, or a notice). */
export function openListing(nav: Navigate, id: string): void {
  item = id;
  nav.open('discover.market');
  heard.forEach((f) => f());
}
/** Opens an item at its Report, from a card's own menu (YuhHome). The sheet takes it once it has the item. */
let reporting: string | null = null;
export function reportListing(nav: Navigate, id: string): void {
  reporting = id;
  openListing(nav, id);
}
export function takeReporting(id: string): boolean {
  const yes = reporting === id;
  reporting = null;
  return yes;
}
const heard = new Set<() => void>();
/** YuhMarket already on screen hears that another item was chosen. */
export function onItemChosen(f: () => void): () => void {
  heard.add(f);
  return () => void heard.delete(f);
}
/** Opens YuhMarket on its Apps tab at one kind of app (Find mini apps, from a G-YuhGo). */
let storeKind: string | null = null;
/** The kind asked for, left in place: a screen reads it while it is drawn, which can happen more than once before it stays. */
export function storeKindAsked(): string | null {
  return storeKind;
}
export function takeStoreKind(): string | null {
  const k = storeKind;
  storeKind = null;
  return k;
}
export function openStoreKind(nav: Navigate, kind: string): void {
  storeKind = kind;
  item = null;
  nav.open('discover.market');
  heard.forEach((f) => f());
}
export function openOrder(nav: Navigate, id: string): void {
  order = id;
  nav.open('discover.market-order');
}
export function openEditor(nav: Navigate, id: string | null): void {
  editing = id;
  nav.open('discover.market-edit');
}

export const money = (w: Words, cents: number, currency: string) => formatMoney(cents, currency, w.lang);
/** What someone would pay, in the money of their own country, the same as the checkout says. Sellers' own prices stay in dollars (`money`). */
export type Say = (cents: number, currency: string) => string;
export function useSay(): Say {
  const { w } = useApp();
  const local = useLocalPrice();
  return (cents, currency) => (currency === 'USD' ? local(cents) : money(w, cents, currency));
}
export const categoryName = (w: Words, id: string) => w.t(`market.cat.${id}` as WordKey);
export const groupName = (w: Words, id: string) => w.t(`market.group.${id}` as WordKey);
export const groupColor = (category: string): string => parts.market.colors[marketCategory(category).group.id as keyof typeof parts.market.colors];
/** People's names, titles and file names keep their own direction inside any line. */
export const isolate = (t: string) => `⁨${t}⁩`;
export const sellerName = (w: Words, s: MarketSeller) => (s.username ? isolate(`@${s.username}`) : isolate(s.displayName ?? w.t('video.someone')));
/** "Free", a price, or "From" the lowest of several. */
export function priceWords(w: Words, say: Say, c: Pick<MarketCard, 'from' | 'currency' | 'licence' | 'monthly'>): string {
  if (c.from === null) return w.t('market.free');
  const p = say(c.from, c.currency);
  return c.monthly && !c.licence ? w.t('market.perMonth', { price: p }) : c.licence ? w.t('market.fromPrice', { price: p }) : p;
}
export const problemWords = (w: Words, r: { ok: boolean; kind?: string; field?: string | undefined; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('market.offline') : r.field === 'storage' ? w.t('kept.noRoom') : (r.message ?? w.t('common.somethingWrong')));
/** Services, tickets and the rest live elsewhere: the screen that opens them, or null where it isn't built yet. */
export const ELSEWHERE: Readonly<Record<string, string | null>> = { YuhWork: 'discover.work', YuhExplore: null, YuhStore: null, YuhLearn: 'home.lessons', YuhEvents: 'world.events' };
