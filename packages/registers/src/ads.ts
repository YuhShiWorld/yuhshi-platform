import { bandPriceUsd, ecosystemPrices, type PriceBand } from '@yuhshi/contracts';
import register from '../../../registers/ads.v1.json';
import { foldForSearch } from './find';

/** YuhAds (registers/ads.v1.json): where ads show, what each kind looks like, what it costs, and what its words may say. */
export const ads = register;

export type AdPlace = keyof typeof register.places;
export type AdFormat = keyof typeof register.formats;
export type AdThing = 'listing' | 'event' | 'lesson' | 'course' | 'experience' | 'app' | 'service' | 'link';
/** What is paid for: 1,000 views, a tap, or a sponsored mission someone finished. */
export type AdPay = 'views' | 'clicks' | 'done';
export type AdCheck = (typeof register.checks)[number];
export const adPlaces = Object.keys(register.places) as AdPlace[];
export const isAdPlace = (p: unknown): p is AdPlace => typeof p === 'string' && Object.hasOwn(register.places, p);
export const isAdFormat = (f: unknown): f is AdFormat => typeof f === 'string' && Object.hasOwn(register.formats, f);
type FormatRules = { shape: string; things: string[]; own?: boolean; headline?: number; text?: number; searchWords?: number; seconds?: number; /** A moving picture: one of the maker's own posted videos. */ video?: 'needed' | 'optional'; /** A sponsored mission's own YuhTopic, and its reward in words. */ tag?: number; reward?: number; pay?: 'done' };
export const adFormat = (f: AdFormat): FormatRules => register.formats[f] as FormatRules;
export const formatsAt = (p: AdPlace): AdFormat[] => register.places[p].formats as AdFormat[];
/** The places an ad of this kind shows in. A search ad shows in YuhMarket's search and in Search. */
export const placesOf = (f: AdFormat): AdPlace[] => adPlaces.filter((p) => formatsAt(p).includes(f));
export const topicsOf = (f: AdFormat): string[] => (f === 'search' ? [] : placesOf(f).flatMap((p) => register.places[p].topics as string[]));
export const shapeOf = (f: AdFormat): number => {
  const [w, h] = adFormat(f).shape.split(':').map(Number) as [number, number];
  return w / h;
};

/** The lowest price where prices are full, in US cents: for 1,000 views, or for one tap. */
export const lowestCents = (pay: AdPay): number => (pay === 'done' ? ecosystemPrices.campaign.sponsoredMission.perCompletion : pay === 'views' ? ecosystemPrices.ads.cpmFloor : ecosystemPrices.ads.cpcFloor);
/** What a business needs in YuhAds to start a sponsored mission. */
export const missionFrom = ecosystemPrices.campaign.sponsoredMission.minimum;
export const highestCents = (pay: AdPay): number => lowestCents(pay) * (pay === 'done' ? 1 : register.limits.bidMaxTimes);
/** The least a day, at the price level of the advertiser's country. */
export const leastDaily = (band: PriceBand): number => (band === 'A' ? ecosystemPrices.ads.minDaily : bandPriceUsd(ecosystemPrices.ads.minDaily, band).minor);

/** Money inside YuhAds is counted in thousandths of a US cent, because one view costs less than a cent. */
export const MILLI = 1000;
/** One view or one tap at a price, in thousandths of a cent, at the price level of the country where it is seen. */
export const unitMilli = (pay: AdPay, cents: number, bandShare: number): number => Math.round((pay === 'views' ? cents : cents * MILLI) * bandShare);

/** How often an ad is tapped, from what it has had so far; a new ad starts at one tap in 100 views. */
export const tapShare = (views: number, clicks: number): number => (clicks + 1) / (Math.max(views, clicks) + 100);
export interface Bidder { id: string; pay: AdPay; cents: number; views: number; clicks: number; /** 0.25 to 1: how little it is hidden and reported (`qualityOf`). */ quality?: number }
/** Which ad shows and what one view or tap of it costs, in thousandths of a cent. `spin` (0 to 1) settles a draw. */
export function auction<T extends Bidder>(all: readonly T[], bandShare: number, spin: number): { ad: T; milli: number } | null {
  if (!all.length) return null;
  // Everything compared as what one view is worth.
  const worth = (a: T) => (a.pay === 'views' ? unitMilli('views', a.cents, bandShare) : unitMilli('clicks', a.cents, bandShare) * tapShare(a.views, a.clicks)) * (a.quality ?? 1);
  const best = Math.max(...all.map(worth));
  const top = all.filter((a) => worth(a) === best);
  const ad = top[Math.min(top.length - 1, Math.floor(spin * top.length))]!;
  const next = Math.max(0, ...all.filter((a) => a !== ad).map(worth));
  const low = unitMilli(ad.pay, lowestCents(ad.pay), bandShare);
  // A better ad (fewer hides and reports) pays less to win the same place.
  const toWin = (ad.pay === 'views' ? next : next / tapShare(ad.views, ad.clicks)) / (ad.quality ?? 1);
  return { ad, milli: Math.max(low, Math.min(unitMilli(ad.pay, ad.cents, bandShare), Math.ceil(toWin))) };
}

const inWords = (text: string, list: readonly string[]): string | null => {
  const t = ` ${foldForSearch(text).replace(/[^\p{L}\p{N}%]+/gu, ' ').trim()} `;
  return list.find((p) => t.includes(` ${foldForSearch(p).replace(/[^\p{L}\p{N}%]+/gu, ' ').trim()} `)) ?? null;
};
/** What an ad's words say that isn't allowed: the words found, for each kind of problem. */
export function wordProblems(text: string): { scams: string | null; claims: string | null; notAllowed: string | null } {
  return { scams: inWords(text, register.phrases.scams), claims: inWords(text, register.phrases.claims), notAllowed: inWords(text, register.phrases.notAllowed) };
}
/** Whether what someone searched for now has one of the ad's search words in it, by the start of a word. */
export function searchFits(query: string, words: readonly string[]): boolean {
  const q = foldForSearch(query).split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 1);
  return words.some((w) => foldForSearch(w).split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((part) => q.some((x) => x === part || (x.length > 3 && part.startsWith(x)))));
}

/** What the checkout is asked for: money for a business's ads ("org_…|money|2500", in US cents). */
export const adMoneyId = (orgId: string, cents: number): string => `${orgId}|money|${cents}`;
export function adMoney(id: string): { orgId: string; cents: number } | null {
  const [orgId, what, n, more] = id.split('|');
  if (!orgId || what !== 'money' || !n || more !== undefined || !/^[1-9]\d{2,5}$/.test(n)) return null;
  const cents = Number(n);
  return cents >= register.money.addMin && cents <= register.money.addMax ? { orgId, cents } : null;
}

/**
 * Better ads cost less (registers/ads.v1.json `quality`): an ad people hide or report is worth less in the auction, so
 * it reaches fewer people for the same money and pays more to win; one nobody hides keeps its full worth.
 */
export function qualityOf(views: number, hides: number, reports: number): number {
  const Q = register.quality;
  const lost = (hides * Q.hideWeight + reports * Q.reportWeight) / Math.max(views, 100);
  return Math.max(Q.floor, Math.min(1, 1 - lost));
}

/** Where a list place puts its ad: after the `after`th item, then after every `every` more (0: once). */
export function adSpots(place: AdPlace, count: number): number[] {
  const L = (register.places[place] as { list?: { after: number; every: number } }).list;
  if (!L || count < L.after) return [];
  const at: number[] = [];
  for (let k = L.after; k <= count; k += L.every || Infinity) at.push(k);
  return at;
}

/** One ad in any `visit.oneEveryMinutes` of use, across places (kept on the device). Search, missions and YuhLetter count apart. */
export const visitApart = (p: AdPlace): boolean => p === 'search' || p === 'missions' || p === 'letter';
export function visitAllows(lastShownAt: number | null, now: number, place: AdPlace): boolean {
  return visitApart(place) || lastShownAt === null || now - lastShownAt >= register.visit.oneEveryMinutes * 60_000;
}

/** YuhShi's own card for an empty list place, or null (never between matches or sets). */
export type HouseCard = (typeof register.house.cards)[number];
export function houseFor(place: AdPlace, turn: number): HouseCard | null {
  if (!(register.house.places as readonly string[]).includes(place)) return null;
  // Never YuhShi's own card for the place it is already in.
  const cards = register.house.cards.filter((c) => c !== place);
  return cards[Math.abs(turn) % cards.length] ?? null;
}
