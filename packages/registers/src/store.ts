// YuhStore (registers/store.v1.json): what apps may ask for, their prices, stars and order. Its own entry point, so the
// app's first download stays small.
import { ecosystemPrices, yuhstoreRules, type PriceBand } from '@yuhshi/contracts';
import storeRegister from '../../../registers/store.v1.json';
import { priceIn } from './market';

export const store = storeRegister;
export type AppKind = 'mini-app' | 'connected-app' | 'business-tool';
export type AppUse = 'name' | 'languages' | 'phrases' | 'save' | 'market-sales';
export type AppWay = 'once' | 'monthly';
/** Free, or one price in US cents for Band A, with lower ones for other bands where the developer wants them. */
export type AppPrice = { free?: true; way?: AppWay; amount?: number; trialDays?: number; bands?: Partial<Record<'B' | 'C' | 'D', number>> };

export const openKinds = storeRegister.kinds.filter((k) => !('opens' in k && k.opens === false)).map((k) => k.id as AppKind);
/** What an app of this kind may ask for. Anything else can't be asked for at all. */
export const usesFor = (kind: string): AppUse[] => storeRegister.uses.filter((u) => u.kinds.includes(kind)).map((u) => u.id as AppUse);
export const readUses = (kind: string, asked: unknown): AppUse[] | null => {
  const ok = usesFor(kind);
  return Array.isArray(asked) && asked.every((x) => ok.includes(x as AppUse)) ? ok.filter((u) => asked.includes(u)) : null;
};

/** Places in an app for the people of a business, as the checkout is asked for them: "app_…|org_…|5|1", the last number telling two purchases apart. */
export type TeamItem = { id: string; appId: string; orgId: string; n: number };
export function teamItem(id: string): TeamItem | null {
  const m = /^([a-z]+_[A-Za-z0-9]+)\|([a-z]+_[A-Za-z0-9]+)\|([1-9]\d{0,3})\|([1-9]\d{0,3})$/.exec(id);
  return m && Number(m[3]) <= storeRegister.team.placesMax ? { id, appId: m[1]!, orgId: m[2]!, n: Number(m[3]) } : null;
}
export const teamItemId = (appId: string, orgId: string, n: number, next: number): string => `${appId}|${orgId}|${n}|${next}`;

export type AppPriceProblem = 'none' | 'both' | 'way' | 'low' | 'high' | 'trial' | 'band';
export function appPriceProblem(p: AppPrice): AppPriceProblem | null {
  const P = storeRegister.price;
  if (p.free) return p.amount !== undefined ? 'both' : null;
  if (p.amount === undefined) return 'none';
  if (!P.ways.includes(p.way ?? '')) return 'way';
  if (!Number.isInteger(p.amount) || p.amount < P.minCents) return 'low';
  if (p.amount > P.maxCents) return 'high';
  if (!P.trialDays.includes(p.trialDays ?? 0)) return 'trial';
  for (const [band, c] of Object.entries(p.bands ?? {})) if (!Number.isInteger(c) || c < 1 || c > priceIn(p.amount, band as PriceBand)) return 'band';
  return null;
}
/** What a buyer in this band pays: the band's price, or the developer's own lower one. */
export function appPriceIn(p: AppPrice, band: PriceBand): number | null {
  if (p.free || p.amount === undefined) return null;
  const own = band === 'A' ? undefined : p.bands?.[band];
  return own === undefined ? priceIn(p.amount, band) : Math.min(own, priceIn(p.amount, band));
}
/** What the developer keeps of a sale, in whole cents (90%; owner, 2026-12-17). */
export const appKept = (cents: number): number => Math.floor((cents * (100 - ecosystemPrices.dev.appSales.sharePercent)) / 100);

/** The star average to one decimal, or null ("New") until there are enough reviews. */
export function starsOf(sum: number, count: number): number | null {
  return count >= yuhstoreRules.starsFromReviews ? Math.round((sum / count) * 10) / 10 : null;
}

/** Fair order (never paid): the person's languages, Lite for people on Lite, stars once shown, then newest. */
export function appScore(a: { languages: readonly string[]; lite: boolean; stars: number | null }, me: { languages: readonly string[]; lite: boolean }): number {
  return (a.languages.some((l) => me.languages.includes(l)) ? 4 : 0) + (me.lite && a.lite ? 2 : 0) + (a.stars === null ? 0.6 : a.stars / 5);
}

/** An address an app may be opened at or send people back to: https, a real host, no name, password or fragment. */
export function safeAddress(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > 300) return null;
  try {
    const u = new URL(text);
    if (u.protocol !== 'https:' || u.username || u.password || u.hash || u.port) return null;
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(u.hostname) || /(^|\.)yuhshi\.com$|\.(local|internal|localhost|test|invalid|example)$/.test(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}
