import { bandPriceUsd, ecosystemPrices, type PriceBand } from '@yuhshi/contracts';
import register from '../../../registers/ads.v1.json';
import { foldForSearch } from './find';

/** YuhAds (registers/ads.v1.json): where ads show, what each kind looks like, what it costs, and what its words may say. */
export const ads = register;

export type AdPlace = keyof typeof register.places;
export type AdFormat = keyof typeof register.formats;
export type AdThing = 'listing' | 'event' | 'lesson' | 'course' | 'experience' | 'app' | 'service' | 'link' | /** A boosted post: one of the maker's own posted videos. */ 'video' | /** Their Shop, with its YuhMarket items. */ 'shop' | /** A lead form. */ 'form' | /** A conversation with the business. */ 'talk';
/** What is paid for: 1,000 views, a tap, a sponsored mission someone finished, a lead form sent, or a conversation started. */
export type AdPay = 'views' | 'clicks' | 'done' | 'leads' | 'messages';
export type AdGoal = 'awareness' | 'traffic' | 'engagement' | 'leads' | 'installs' | 'sales';
export const adGoals = ['awareness', 'traffic', 'engagement', 'leads', 'installs', 'sales'] as const satisfies readonly AdGoal[];
export const isAdGoal = (g: unknown): g is AdGoal => typeof g === 'string' && (adGoals as readonly string[]).includes(g);
/** A result paid for once, not a view or a tap. */
export const perResult = (p: AdPay): boolean => p === 'done' || p === 'leads' || p === 'messages';
export type AdCheck = (typeof register.checks)[number];
export const adPlaces = Object.keys(register.places) as AdPlace[];
export const isAdPlace = (p: unknown): p is AdPlace => typeof p === 'string' && Object.hasOwn(register.places, p);
export const isAdFormat = (f: unknown): f is AdFormat => typeof f === 'string' && Object.hasOwn(register.formats, f);
type FormatRules = {
  shape: string; things: string[]; own?: boolean; headline?: number; text?: number; searchWords?: number; seconds?: number; /** A moving picture: one of the maker's own posted videos. */ video?: 'needed' | 'optional'; /** A sponsored mission's own YuhTopic, and its reward in words. */ tag?: number; reward?: number; pay?: 'done';
  /** Every shape one photo is made into. */ shapes?: string[]; /** A video of any shape. */ anyShape?: boolean; /** Has a button (Learn more, Shop now…). */ button?: boolean;
  /** A carousel's cards. */ cards?: { min: number; max: number; headline: number }; /** A collection's items and its full-screen page. */ items?: { min: number; max: number; kinds: string[] }; page?: boolean;
  /** A slideshow's photos. */ photos?: { min: number; max: number; secondsEach: number }; boosted?: boolean; shopItems?: number; form?: boolean; pays?: AdPay[]; skipAfter?: number;
};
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
export const lowestCents = (pay: AdPay): number => (pay === 'done' ? ecosystemPrices.campaign.sponsoredMission.perCompletion : pay === 'views' ? ecosystemPrices.ads.cpmFloor : pay === 'leads' ? ecosystemPrices.ads.cplFloor : pay === 'messages' ? ecosystemPrices.ads.cpmsgFloor : ecosystemPrices.ads.cpcFloor);
/** What a business needs in YuhAds to start a sponsored mission. */
export const missionFrom = ecosystemPrices.campaign.sponsoredMission.minimum;
export const highestCents = (pay: AdPay): number => lowestCents(pay) * (pay === 'done' ? 1 : register.limits.bidMaxTimes);
/** What a kind of ad can be paid by, for a campaign's goal: the goal's first, then what the kind allows. */
export function paysFor(f: AdFormat, goal?: AdGoal | null): AdPay[] {
  const own = adFormat(f).pay ? [adFormat(f).pay!] : (adFormat(f).pays ?? (['views', 'clicks'] as AdPay[]));
  const g = goal ? (register.goals[goal].pays as AdPay[]) : own;
  const both = g.filter((p) => own.includes(p));
  return both.length ? both : own;
}
/** The kinds of ad a goal offers first; every other kind follows. */
export const formatsForGoal = (goal: AdGoal): AdFormat[] => (register.goals[goal].formats as string[]).filter(isAdFormat);
/** The shapes a kind of ad needs pictures in. */
export const shapesOf = (f: AdFormat): string[] => adFormat(f).shapes ?? [adFormat(f).shape];
/** Which shape a place shows a picture in, of the shapes the kind has. */
export function shapeAt(f: AdFormat, place: AdPlace): string {
  const s = shapesOf(f);
  const want = place === 'yarns' || place === 'sets' ? '9:16' : place === 'watch' || place === 'country' || place === 'instream' || place === 'letter' ? '16:9' : place === 'market' || place === 'home' ? '4:5' : '1:1';
  return s.includes(want) ? want : s[0]!;
}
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

/**
 * A/B test (registers/ads.v1.json abTest): of two versions, the one fewer people saw today shows, so each gets half.
 * Once both have `minViews`, the better is the one with more results per view; null until then or when they are even.
 */
export function evenSplit<T extends { id: string; testOf: string | null; viewsToday: number }>(rows: readonly T[]): T[] {
  const group = (r: T) => r.testOf ?? r.id;
  const best = new Map<string, T>();
  for (const r of rows) {
    const g = group(r);
    const was = best.get(g);
    if (!was || r.viewsToday < was.viewsToday || (r.viewsToday === was.viewsToday && r.id < was.id)) best.set(g, r);
  }
  const keep = new Set(best.values());
  return rows.filter((r) => keep.has(r));
}
export function betterOf(a: { id: string; views: number; results: number }, b: { id: string; views: number; results: number }): string | null {
  if (a.views < register.abTest.minViews || b.views < register.abTest.minViews) return null;
  const ra = a.results / a.views;
  const rb = b.results / b.views;
  return ra === rb ? null : ra > rb ? a.id : b.id;
}

/** In-stream breaks (registers/ads.v1.json places.instream): when, in seconds, ads come in a video of this length. */
export function instreamBreaks(seconds: number, chosen?: number | null): number[] {
  const P = register.places.instream;
  if (!(seconds >= P.minSeconds)) return [];
  const edge = 30;
  const first = chosen && chosen > edge && chosen < seconds - edge ? chosen : Math.round(seconds * P.firstAt);
  const out = [first];
  for (let t = first + P.everySeconds; t < seconds - edge; t += P.everySeconds) out.push(t);
  return out;
}
/** Between YuhYarns: an ad may come after this many people since the last one (never twice in a row). */
export const yarnAdDue = (peopleSinceAd: number): boolean => peopleSinceAd >= register.places.yarns.betweenPeople;

/** Whether an ad set's days and hours (the device's own clock: 0 is Sunday) allow it now. */
export function scheduleAllows(days: readonly number[], hours: readonly number[], weekday: number | null, hour: number | null): boolean {
  if (days.length && (weekday === null || !days.includes(weekday))) return false;
  if (hours.length === 2) {
    if (hour === null) return false;
    const [from, to] = hours as [number, number];
    return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
  }
  return true;
}

/** The reach said before an ad runs: rounded down to thousands, or null for fewer than 1,000. */
export const roundReach = (n: number): number | null => (n < register.estimate.round ? null : Math.floor(n / register.estimate.round) * register.estimate.round);

/** A creator's part of what an in-stream ad in their video earned, in thousandths of a cent. */
export const creatorPart = (milli: number): number => Math.floor(milli * register.instream.creatorShare);

// ---- Bring it to people (registers/ads.v1.json bring) ----

export type BringThing = keyof typeof register.bring.own;
export const isBringThing = (k: unknown): k is BringThing => typeof k === 'string' && Object.hasOwn(register.bring.own, k);
/** The formats one ad takes for what it brings: its own card, and with a photo every format a photo and a few words fit. */
export function bringFormats(kind: BringThing, photo: boolean, searchWords: number): AdFormat[] {
  const own = register.bring.own[kind].filter(isAdFormat);
  if (!photo || !register.bring.photoThings.includes(kind)) return own;
  return [...own, ...register.bring.withPhoto.filter(isAdFormat).filter((f) => f !== 'search' || searchWords > 0)];
}
/** Every area those formats show in, each once, in the register's order. */
export const bringAreas = (formats: readonly AdFormat[]): AdPlace[] => adPlaces.filter((p) => formats.some((f) => formatsAt(p).includes(f)));
/** Search words from a title: its longer words, else the start of a title written without spaces. */
export function bringSearchWords(title: string): string[] {
  const all = title.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const long = [...new Set(all.map((x) => x.toLowerCase()))].filter((x) => [...x].length > 3 && x.length <= register.limits.searchWordMax);
  const short = [...title.trim()].slice(0, 12).join('');
  return long.length ? long.slice(0, register.bring.searchWords) : [...short].length >= 2 && all.length === 1 ? [short] : [];
}
/** The amounts a day offered, from the least at the advertiser's price level. */
export const bringAmounts = (band: PriceBand): number[] => register.bring.amountTimes.map((n) => leastDaily(band) * n);
/** The most one tap costs, where prices are full. */
export const bringBid = lowestCents('clicks') * register.bring.bidTimes;

/** What all of a business's ads may use in a day while a second person is asked for: null when the choice is off. */
export const secondLimit = (fromCents: number | null, okCents: number | null): number | null => (fromCents === null ? null : Math.max(fromCents, okCents ?? 0));
/** Whether this person may say yes: never the one who asked, nor the only one who raised it. */
export const maySecond = (me: string, askedBy: string | null, raisers: readonly string[]): boolean => me !== askedBy && !(raisers.length > 0 && raisers.every((r) => r === me));
