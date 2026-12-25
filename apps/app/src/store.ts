/**
 * YuhStore in the app: what the server sends, which app is open, and its words. What an app can use, its price and
 * whether it runs are always the server's answers (apps/api/src/modules/store.ts).
 */
import { keepsThing, oneThing } from './thing-address';
import type { FileCheck } from './components/MarketFileCheck';
import { Platform } from 'react-native';
import { idPrefixes } from '@yuhshi/contracts';
import type { WordKey, Words } from '@yuhshi/i18n';
import type { AppKind, AppPrice, AppUse } from '@yuhshi/registers/store';
import type { TogetherWay } from '@yuhshi/registers/together';
import { fromLink, isolate, type Say } from './market';
import type { Navigate } from './screens/Shell';

export type StoreCard = {
  id: string; code: string; name: string; line: string; kind: AppKind; category: string; lite: boolean; icon: string | null; stars: number | null; reviews: number | null;
  price: number | null; currency: string; monthly: boolean; trialDays: number; dev: { id: string; name: string; verified: boolean }; has: boolean; mine: boolean; pick: boolean;
};
export type StoreInstall = { allowed: AppUse[]; toAsk: AppUse[]; openedAt: string; ended: boolean; endsAt: string | null; trialUntil: string | null; mayUse: boolean; paidUntil: string | null; orderId: string | null; fromFamily: boolean; shared: boolean; team: string | null };
export type StoreReview = { id: string; stars: number; words: string; usedDays: number; at: string; reply: string | null; mine: boolean };
export type StoreApp = StoreCard & {
  about: string; uses: AppUse[]; keeps: string; languages: string[]; offline: 'yes' | 'partly' | 'no'; bytes: number | null; family: boolean; /** Showing it to everyone in a G-YuhGo. */ together?: TogetherWay; age: number; version: number; whatsNew: string | null; site: string | null;
  priceCountry: string | null; running: boolean; offReason: string | null; pictures: { id: string; width: number; height: number }[]; install: StoreInstall | null; familyHas: boolean; canShare: boolean; teamHas: { id: string; name: string } | null; notForWork: string[]; teams: { id: string; name: string }[]; refundUntil: string | null; reviewList: StoreReview[]; canReview: boolean;
};
/** An app in one business, for its owner and admins (registers/store.v1.json team). `lines`, `next` and the price only for the owner. */
export type TeamApp = {
  id: string; name: string; line: string; category: string; icon: string | null; free: boolean; state: 'allowed' | 'not-for-work' | null; places: number; used: number; running: boolean;
  next?: number; price?: { amount: number; currency: string; monthly: boolean } | null; lines?: { id: string; places: number; until: string | null; ended: boolean; orderId: string; refundUntil: string | null }[];
};
export type YourApp = StoreCard & { uses: AppUse[]; keeps: string; together?: TogetherWay; install: StoreInstall; running: boolean; offReason: string | null };
type Pic = { id: string; status: string; width: number; height: number };
export type MadeApp = {
  id: string; code: string; kind: AppKind; category: string; name: string; line: string; about: string; uses: AppUse[]; keeps: string; languages: string[]; lite: boolean; offline: 'yes' | 'partly' | 'no'; price: AppPrice; family: boolean; together?: TogetherWay;
  address: string | null; returns: string[]; codeBytes: number | null; codeCheck?: FileCheck; icon: Pic | null; pictures: Pic[]; whatsNew: string | null; state: 'draft' | 'waiting' | 'listed' | 'declined'; reason: string | null; off: boolean; paused: boolean; hasLive: boolean; version: number;
  running: boolean; hasSecret: boolean; missing: string[]; keepsOfPrice: number | null; people: number | null;
};
export type Developer = { ageChecked: boolean; rulesRead: boolean; name: string | null; paused: string | null; verified: boolean; maySell: boolean };

let app: string | null = null;
keepsThing('discover.store-app', oneThing(idPrefixes.app, () => app, (id) => (app = id)));
let run: { id: string; name: string; trying: boolean; two?: boolean } | null = null;
let making: string | null = null;
keepsThing('discover.store-edit', oneThing(idPrefixes.app, () => making, (id) => (making = id)));
export const chosenApp = () => app;
export const runningApp = () => run;
export const chosenMade = () => making;
export function openApp(nav: Navigate, id: string): void {
  app = id;
  nav.open('discover.store-app');
}
export function runApp(nav: Navigate, a: { id: string; name: string }, trying = false, two = false): void {
  run = { id: a.id, name: a.name, trying, two };
  // Back goes to where it was opened from: the developer's form, or this app's own page.
  if (trying) making = a.id;
  else app = a.id;
  nav.open(trying ? 'discover.store-try' : 'discover.store-run');
}
export function openMade(nav: Navigate, id: string | null): void {
  making = id;
  nav.open('discover.store-edit');
}

/** What an outside app asked for in the address (Sign in with YuhShi). Kept only while this page is open. */
export type AllowAsk = { app: string; back: string; want: string; state: string; challenge: string };
let ask: AllowAsk | null = null;
export const ALLOW_PATH = '/apps/allow';
/**
 * Read once, as the app starts: the address is cleaned as soon as a screen shows. Someone who has to sign in first
 * lands on this screen afterwards through "continue where you left off".
 */
export function readAllowAsk(where: { pathname: string; search: string }): AllowAsk | null {
  if (where.pathname.replace(/\/$/, '') !== ALLOW_PATH) return null;
  const q = new URLSearchParams(where.search);
  const of = (k: string) => q.get(k) ?? '';
  return of('app') && of('back') ? { app: of('app'), back: of('back'), want: of('want'), state: of('state'), challenge: of('challenge') } : null;
}
if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location) {
  ask = readAllowAsk(window.location);
  try {
    if (ask) localStorage.setItem('yuh_last_place', JSON.stringify({ path: ALLOW_PATH, at: Date.now() }));
  } catch {
    // Storage is off: they press the app's button again after signing in.
  }
}
export const allowAsk = () => ask;
export const forgetAsk = () => void (ask = null);

/** "Free", a price, or a price a month. */
export const appPriceWords = (w: Words, say: Say, c: Pick<StoreCard, 'price' | 'currency' | 'monthly'>) => (c.price === null ? w.t('store.free') : c.monthly ? w.t('market.perMonth', { price: say(c.price, c.currency) }) : say(c.price, c.currency));
/** "★ 4.6 (128)", or New until there are enough reviews. */
export const starWords = (w: Words, c: Pick<StoreCard, 'stars' | 'reviews'>) => (c.stars === null ? w.t('store.new') : `★ ${w.number(c.stars, { minimumFractionDigits: 1 })} (${w.number(c.reviews ?? 0)})`);
export const starSpoken = (w: Words, c: Pick<StoreCard, 'stars' | 'reviews'>) => (c.stars === null ? w.t('store.new') : w.t('store.stars', { stars: w.number(c.stars, { minimumFractionDigits: 1 }), count: w.number(c.reviews ?? 0) }));
export function usedWords(w: Words, days: number): string {
  if (days < 14) return w.tn('store.usedDays', Math.max(1, days));
  return days < 60 ? w.tn('store.usedWeeks', Math.floor(days / 7)) : w.tn('store.usedMonths', Math.floor(days / 30));
}
export const useWords = (w: Words, u: AppUse) => w.t(`store.use.${u}` as WordKey);
export const useList = (w: Words, uses: readonly AppUse[]) => uses.map((u) => useWords(w, u)).join(' · ');
export const kindWords = (w: Words, k: AppKind) => w.t(`store.kind.${k}` as WordKey);
export const appName = (a: { name: string }) => isolate(a.name);
export const storeProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('store.offline') : (r.message ?? w.t('common.somethingWrong')));
export const daysFrom = (from: number, to: number) => Math.max(0, Math.round((to - from) / 86_400_000));
