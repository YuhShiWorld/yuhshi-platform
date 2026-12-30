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
export type AdGoal = 'awareness' | 'watched' | 'traffic' | 'engagement' | 'questions' | 'leads' | 'sales' | 'tickets' | 'courses' | 'installs';
export const adGoals = ['awareness', 'watched', 'traffic', 'engagement', 'questions', 'leads', 'sales', 'tickets', 'courses', 'installs'] as const satisfies readonly AdGoal[];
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
export interface Bidder { id: string; pay: AdPay; cents: number; views: number; clicks: number; /** 0.25 to 1: how little it is hidden and reported (`qualityOf`). */ quality?: number; /** Its business: a business's own ads never raise each other's price (registers/ads.v1.json ways.own). */ org?: string | null }
/** Which ad shows and what one view or tap of it costs, in thousandths of a cent. `spin` (0 to 1) settles a draw. */
export function auction<T extends Bidder>(all: readonly T[], bandShare: number, spin: number): { ad: T; milli: number } | null {
  if (!all.length) return null;
  // Everything compared as what one view is worth.
  const worth = (a: T) => (a.pay === 'views' ? unitMilli('views', a.cents, bandShare) : unitMilli('clicks', a.cents, bandShare) * tapShare(a.views, a.clicks)) * (a.quality ?? 1);
  const best = Math.max(...all.map(worth));
  const top = all.filter((a) => worth(a) === best);
  const ad = top[Math.min(top.length - 1, Math.floor(spin * top.length))]!;
  const next = Math.max(0, ...all.filter((a) => a !== ad && (!ad.org || a.org !== ad.org)).map(worth));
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

// ---- Where and when (registers/ads.v1.json where, chances, choices) ----

export type AdDevice = 'phone' | 'tablet' | 'computer';
export const adDevices = register.where.devices as AdDevice[];
export const isAdDevice = (d: unknown): d is AdDevice => typeof d === 'string' && (adDevices as string[]).includes(d);
/** Everything that says where and when an ad shows. An empty list means everything. */
export interface WhereChoice { countries: string[]; countriesOut: string[]; languages: string[]; topics: string[]; avoid: string[]; places: string[]; towns: string[]; days: number[]; hours: number[]; devices: string[] }
export type WhereKey = keyof WhereChoice;
export const whereKeys = register.where.keys as WhereKey[];
export const wherePart = (a: Partial<WhereChoice>): WhereChoice => Object.fromEntries(whereKeys.map((k) => [k, a[k] ?? []])) as unknown as WhereChoice;
/** Two choices say the same, whatever order their lists are in (hours have an order: from and to). */
export const sameWhere = (a: Partial<WhereChoice>, b: Partial<WhereChoice>): boolean =>
  whereKeys.every((k) => {
    const [x, y] = [a, b].map((o) => (k === 'hours' ? (o[k] ?? []) : [...((o[k] ?? []) as Array<string | number>)].sort()));
    return JSON.stringify(x) === JSON.stringify(y);
  });
/** The part of saved choices a kind of ad can use: its own places and topics. */
export function whereFor(f: AdFormat, c: Partial<WhereChoice>): WhereChoice {
  const all = wherePart(c);
  const [places, topics] = [placesOf(f) as string[], topicsOf(f)];
  return { ...all, places: all.places.filter((p) => places.includes(p)), topics: all.topics.filter((t) => topics.includes(t)) };
}

const wordsOf = (t: string): string => ` ${foldForSearch(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** Whether the title of what is open names one of the towns, as whole words. Nothing about where anyone is. */
export const townFits = (near: string | null, towns: readonly string[]): boolean => !!near && towns.some((t) => wordsOf(t).trim().length > 1 && wordsOf(near).includes(wordsOf(t)));
/** A search about something private (health, faith, politics…): no ad shows for it and no business can choose it. */
export const privateSearch = (words: string): string | null => {
  const t = wordsOf(words);
  return register.where.searchPrivate.words.find((p) => t.includes(wordsOf(p))) ?? null;
};
/** Whether a country may see the ad: chosen (or none chosen) and never one left out. */
export const countryFits = (country: string | null, a: { countries: readonly string[]; countriesOut: readonly string[] }): boolean => (!a.countries.length || (!!country && a.countries.includes(country))) && (!a.countriesOut.length || (!!country && !a.countriesOut.includes(country)));

/** What is counted of each area: all of its chances a day, and of those how many had each country, language, topic, device and hour. Whole thousands. */
export type ChanceKind = 'country' | 'language' | 'topic' | 'device' | 'hour';
export type ChanceTable = { /** Enough whole days counted. */ ready: boolean; places: Record<string, { all: number } & Partial<Record<ChanceKind, Record<string, number>>>> };
const thousands = (n: number) => Math.floor(n / register.estimate.round) * register.estimate.round;
const sumOf = (m: Record<string, number> | undefined, ok: (k: string) => boolean): number => Object.entries(m ?? {}).reduce((n, [k, v]) => n + (ok(k) ? v : 0), 0);
/**
 * About how many chances a day an ad with these choices has to be seen, in whole thousands: each area's chances, times
 * the share of them each choice keeps. Null without enough whole days. Towns and search words are never counted, so the
 * number is before them (`before`).
 */
export function chancesOf(t: ChanceTable, f: AdFormat, c: Partial<WhereChoice>): { n: number | null; before: Array<'towns' | 'words'> } {
  const w = wherePart(c);
  const before = [...(w.towns.length ? (['towns'] as const) : []), ...(f === 'search' ? (['words'] as const) : [])];
  if (!t.ready) return { n: null, before };
  let n = 0;
  for (const p of placesOf(f)) {
    const a = t.places[p];
    if (!a?.all || (w.places.length && !w.places.includes(p)) || w.avoid.includes(p)) continue;
    const share = (kind: ChanceKind, on: boolean, ok: (k: string) => boolean) => (on ? Math.min(1, sumOf(a[kind], ok) / a.all) : 1);
    // Left out counts from the whole, so a country too small to be said takes nothing away.
    const without = (kind: ChanceKind, out: readonly string[]) => (out.length ? Math.max(0, 1 - sumOf(a[kind], (k) => out.includes(k)) / a.all) : 1);
    n += a.all
      * (w.countries.length ? share('country', true, (k) => w.countries.includes(k) && !w.countriesOut.includes(k)) : without('country', w.countriesOut))
      * share('language', w.languages.length > 0, (k) => w.languages.includes(k))
      * (w.topics.length ? share('topic', true, (k) => w.topics.includes(k) && !w.avoid.includes(k)) : without('topic', w.avoid))
      * share('device', w.devices.length > 0, (k) => w.devices.includes(k))
      * share('hour', w.hours.length === 2, (k) => scheduleAllows([], w.hours, null, Number(k)))
      * (w.days.length ? new Set(w.days).size / 7 : 1);
  }
  return { n: thousands(Math.round(n)), before };
}
export type ChanceWord = 'narrow' | 'good' | 'wide';
/** How many views a day an amount and a price could buy. */
export const viewsWanted = (pay: AdPay, bidCents: number, dailyCents: number): number => (bidCents > 0 ? Math.ceil((pay === 'views' ? (dailyCents / bidCents) * 1000 : (dailyCents / bidCents) * register.chances.viewsFor[pay])) : 0);
/** Too narrow: fewer chances than the amount could buy. Too wide: so many that the amount is spread thin. */
export const chanceWord = (n: number, wanted: number): ChanceWord => (n < Math.max(wanted, register.estimate.round) ? 'narrow' : n > wanted * register.chances.wideTimes ? 'wide' : 'good');
/** Too narrow: the one choice that brings the most when it is taken out, if any does. */
export function widen(t: ChanceTable, f: AdFormat, c: Partial<WhereChoice>): { key: WhereKey; n: number } | null {
  const now = chancesOf(t, f, c).n;
  if (now === null) return null;
  const all = whereKeys.filter((k) => k !== 'towns' && (c[k]?.length ?? 0) > 0).map((key) => ({ key, n: chancesOf(t, f, { ...c, [key]: [] }).n! }));
  const best = all.sort((a, b) => b.n - a.n)[0];
  return best && best.n > now ? best : null;
}
/** Names from a pasted list (commas, new lines, semicolons or tabs), each found by its name or code; the rest are said back. */
export function readPasted(text: string, options: ReadonlyArray<{ value: string; label: string; keywords?: string }>): { found: string[]; not: string[] } {
  const by = new Map<string, string>();
  for (const o of options) for (const n of [o.keywords, o.label]) if (n) by.set(wordsOf(n), o.value);
  const codes = new Set(options.map((o) => o.value.toUpperCase()));
  const found: string[] = [];
  const not: string[] = [];
  for (const raw of text.slice(0, register.where.pasteMax).split(/[,،;؛\n\r\t]+/)) {
    const x = raw.trim();
    if (!x) continue;
    const v = by.get(wordsOf(x)) ?? (codes.has(x.toUpperCase()) ? options.find((o) => o.value.toUpperCase() === x.toUpperCase())!.value : null);
    if (v) found.push(v);
    else not.push(x);
  }
  return { found: [...new Set(found)], not: [...new Set(not)] };
}

// ---- Goals and money (registers/ads.v1.json goals, ways, learning, gather, left) ----

export type AdWay = 'most' | 'cap' | 'target';
export const adWays = register.ways.all as AdWay[];
export const isAdWay = (x: unknown): x is AdWay => typeof x === 'string' && (adWays as string[]).includes(x);
/** What is counted of an ad each day. */
export type AdCount = 'views' | 'clicks' | 'done' | 'leads' | 'messages' | 'installs' | 'sales' | 'watched' | 'places';
const COUNT: Record<string, AdCount> = { reached: 'views', taps: 'clicks', leads: 'leads', installs: 'installs', sales: 'sales', watched: 'watched', messages: 'messages', places: 'places' };
/** What a goal's result is. */
export const resultOf = (goal: AdGoal): AdCount => COUNT[register.goals[goal].result]!;
/** Whether the goal's result is the very thing that is paid for: then a target is kept, not only aimed at. */
export const targetKept = (pay: AdPay, goal: AdGoal): boolean => resultOf(goal) === pay;
const clampCents = (pay: AdPay, cents: number) => Math.max(lowestCents(pay), Math.min(highestCents(pay), cents));
/** Most results: the most one result (1,000 views, one tap…) may take, from the day's amount. */
export const mostCents = (pay: AdPay, dailyCents: number): number => clampCents(pay, Math.floor(dailyCents * register.ways.mostShare));
/** For how many of what is paid for a price stands: 1,000 views, or one of anything else. */
const per = (pay: AdPay) => (pay === 'views' ? 1000 : 1);
/** What an ad has had since its target was set, in thousandths of a cent and in units paid for. */
export interface SinceTarget { milli: number; units: number; results: number }
/** The most the next unit may cost so that the average stays at the target, in thousandths of a cent. */
export const targetRoom = (pay: AdPay, targetCents: number, since: SinceTarget): number => Math.floor((targetCents * MILLI * (since.units + 1)) / per(pay)) - since.milli;
/** The highest price an ad offers now, in US cents. Only a target moves by itself. */
export function offerCents(a: { way: AdWay; pay: AdPay; goal: AdGoal; bidCents: number; targetCents: number | null }, since: SinceTarget): number {
  if (a.way !== 'target' || !a.targetCents) return a.bidCents;
  if (targetKept(a.pay, a.goal)) return clampCents(a.pay, Math.min((targetRoom(a.pay, a.targetCents, since) * per(a.pay)) / MILLI, a.targetCents * register.ways.targetRoom));
  // Another result: the price follows how many of them a unit has brought so far; a new ad starts at one in startUnits.
  return clampCents(a.pay, (a.targetCents * (since.results + 1)) / (since.units / per(a.pay) + register.ways.startUnits));
}
/** Whether an amount changed enough to start the learning again. */
export const bigChange = (was: number, now: number): boolean => was !== now && Math.abs(now - was) > was * register.learning.bigChange;
/** Still learning: how many views it has had since it started, or null when it has learned. */
export function learning(from: Date | null, views: number, now: Date): { views: number; of: number } | null {
  if (!from || views >= register.learning.views || now.getTime() - from.getTime() >= register.learning.days * 86_400_000) return null;
  return { views, of: register.learning.views };
}
/** What is left of what an ad brought: what came in, less what the results cost the business, less what the ad used. */
export const leftCents = (o: { cameInCents: number; results: number; costCents: number | null; spentCents: number }): number => o.cameInCents - o.results * (o.costCents ?? 0) - o.spentCents;

// ---- Making an ad (registers/ads.v1.json moreWords, versions, cut, starts, rights, phrases.fair) ----

export interface AdVersion { lang: string; headline: string; words: string }
export type AdRight = { what: 'photo' | 'video' | 'song'; who: string; /** The last day it may be used; null for always. */ until: string | null };
export const adStarts = register.starts.list as Array<{ id: string; goal: AdGoal; format: AdFormat; button: string | null; subject: string }>;
/** What a job or home ad says that shuts people out, or null; other ads are never looked at for it. */
export function unfairWords(text: string): string | null {
  return inWords(text, register.phrases.fair.about) ? inWords(text, register.phrases.fair.unfair) : null;
}
/** Every pair of an ad's headlines and texts, each as people would read it. */
export const pairsOf = (headlines: readonly string[], texts: readonly string[]): Array<{ h: number; t: number; text: string }> =>
  headlines.flatMap((a, h) => (texts.length ? texts : ['']).map((b, t) => ({ h, t, text: `${a}. ${b}` })));
/** Which pair shows: alike until each has had enough views, then mostly the one people tap most. `spin` and `turn` are 0 to 1. */
export function pickPair(count: number, had: ReadonlyArray<{ pair: number; views: number; clicks: number }>, spin: number, turn: number): number {
  const any = Math.min(count - 1, Math.floor(spin * count));
  const of = (i: number) => had.find((x) => x.pair === i) ?? { pair: i, views: 0, clicks: 0 };
  const all = Array.from({ length: count }, (_, i) => of(i));
  const fresh = all.filter((x) => x.views < register.moreWords.pairViews);
  if (fresh.length) return fresh[Math.min(fresh.length - 1, Math.floor(spin * fresh.length))]!.pair;
  if (turn < register.moreWords.restShare) return any;
  return all.reduce((a, b) => (b.clicks / b.views > a.clicks / a.views ? b : a)).pair;
}
/** The part of a video an ad plays; null where the whole of it does. */
export function cutOf(seconds: number, from: number | null, long: number | null): { from: number; seconds: number } | null {
  if (!long || long >= seconds) return null;
  return { from: Math.max(0, Math.min(from ?? 0, Math.floor(seconds - long))), seconds: long };
}
/** The first right to end, and whether an ad may still run: never after that day has ended anywhere on Earth. */
export const firstEnd = (rights: readonly AdRight[]): string | null => rights.map((r) => r.until).filter((x): x is string => !!x).sort()[0] ?? null;
export const rightsDay = (now: Date): string => new Date(now.getTime() + register.rights.firstZoneHours * 3_600_000).toISOString().slice(0, 10);

// ---- A poll, a question or a countdown in an ad (registers/ads.v1.json extra) ----

export type AdCountdown = 'starts' | 'opens' | 'ends';
export type AdExtra =
  | { kind: 'poll'; question: string; options: string[] }
  | { kind: 'question'; question: string }
  | { kind: 'countdown'; label: AdCountdown; /** Null where it follows the event the ad opens. */ day: string | null };
export const takesExtra = (f: AdFormat): boolean => (register.extra.formats as string[]).includes(f);
/** How many answers it has. */
export const answersOf = (x: AdExtra): number => (x.kind === 'poll' ? x.options.length : x.kind === 'question' ? register.extra.ready.length : 0);
/** What was sent, as it is kept; or the part that is wrong. */
export function readExtra(x: unknown, o: { event: boolean; today: string }): { extra: AdExtra } | { wrong: 'kind' | 'question' | 'options' | 'day' } {
  const e = register.extra;
  const b = (x ?? {}) as Record<string, unknown>;
  const line = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  if (b.kind === 'countdown') {
    if (!e.countdowns.includes(b.label as string)) return { wrong: 'kind' };
    if (o.event && b.label === 'starts') return { extra: { kind: 'countdown', label: 'starts', day: null } };
    const day = b.day;
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day || day < o.today) return { wrong: 'day' };
    return { extra: { kind: 'countdown', label: b.label as AdCountdown, day } };
  }
  if (b.kind !== 'poll' && b.kind !== 'question') return { wrong: 'kind' };
  const question = line(b.question);
  if (!question || [...question].length > e.questionMax) return { wrong: 'question' };
  if (b.kind === 'question') return { extra: { kind: 'question', question } };
  const options = Array.isArray(b.options) ? b.options.map(line).filter(Boolean) : [];
  if (options.length < e.options.min || options.length > e.options.max || options.some((t) => [...t].length > e.options.textMax) || new Set(options.map((t) => t.toLowerCase())).size < options.length) return { wrong: 'options' };
  return { extra: { kind: 'poll', question, options } };
}

// ---- Looking after running ads (registers/ads.v1.json running) ----

export type AdRole = 'owner' | 'admin' | 'make' | 'look';
const ROLES: readonly AdRole[] = ['look', 'make', 'admin', 'owner'];
/** Whether a role is at least another: looks, makes, manages, owns. */
export const roleAtLeast = (have: AdRole | null, least: AdRole): boolean => have !== null && ROLES.indexOf(have) >= ROLES.indexOf(least);

export type AdSpan = { startsOn: string; endsOn: string | null };
/** Whether an ad can show on a day (YYYY-MM-DD). */
export const onDay = (a: AdSpan, day: string): boolean => a.startsOn <= day && (a.endsOn === null || a.endsOn >= day);
const meet = (a: readonly unknown[], b: readonly unknown[]): boolean => !a.length || !b.length || a.some((x) => b.includes(x));
/** Whether two ads of one business want the same area: an area both can show in, people both can reach, and a day and an hour both run. */
export function sameArea(a: AdSpan & { format: AdFormat; where: Partial<WhereChoice> }, b: AdSpan & { format: AdFormat; where: Partial<WhereChoice> }): boolean {
  const [x, y] = [wherePart(a.where), wherePart(b.where)];
  const at = (f: AdFormat, w: WhereChoice) => placesOf(f).filter((p) => (!w.places.length || w.places.includes(p)) && !w.avoid.includes(p));
  if (!at(a.format, x).some((p) => at(b.format, y).includes(p))) return false;
  if ((a.endsOn !== null && a.endsOn < b.startsOn) || (b.endsOn !== null && b.endsOn < a.startsOn)) return false;
  // Left out counts too: two lists that only share a country one of them leaves out don't meet.
  const countries = x.countries.length && y.countries.length ? x.countries.filter((c) => y.countries.includes(c)) : x.countries.length ? x.countries : y.countries;
  if (x.countries.length && y.countries.length && !countries.length) return false;
  if (countries.length && countries.every((c) => x.countriesOut.includes(c) || y.countriesOut.includes(c))) return false;
  const hours = x.hours.length && y.hours.length ? Array.from({ length: 24 }, (_, h) => h).some((h) => scheduleAllows([], x.hours, null, h) && scheduleAllows([], y.hours, null, h)) : true;
  return hours && meet(x.languages, y.languages) && meet(x.topics, y.topics) && meet(x.days, y.days) && meet(x.devices, y.devices) && meet(x.towns, y.towns);
}

/** How far taps for each view fell from an ad's first days to its last ones, 0 to 1; null while it isn't tired. */
export function tiredBy(first: { views: number; clicks: number }, last: { views: number; clicks: number }): number | null {
  const t = register.running.tired;
  if (first.views < t.minViews || last.views < t.minViews || !first.clicks) return null;
  const fall = 1 - (last.clicks / last.views) / (first.clicks / first.views);
  return fall >= t.fall ? fall : null;
}
/** Far more taps today than this ad usually gets for its views. */
export const oddTaps = (before: { views: number; clicks: number }, today: { views: number; clicks: number }): boolean =>
  before.views >= register.running.tired.minViews && today.clicks >= register.running.watch.tapsFrom && today.clicks / Math.max(1, today.views) >= register.running.watch.tapsTimes * tapShare(before.views, before.clicks);
/** The amount a day from which a new sign-in has to confirm it is them. */
export const suddenCents = (usualCents: number): number => Math.max(register.running.watch.fromCents, usualCents * register.running.watch.timesUsual);
/** Whether a text has a word or words, whole, whatever the capitals and accents. */
export const hasWords = (text: string, words: string): boolean => wordsOf(words).trim().length > 0 && wordsOf(text).includes(wordsOf(words));

/** Sample figures of a practice ad: what its amount could bring in a week, always the same for the same choices. */
export function practiceResults(a: { payBy: AdPay; bidCents: number; dailyCents: number; format: AdFormat; places: readonly string[] }): { views: number; clicks: number; reached: number; spentCents: number; byPlace: Array<{ place: string; views: number; clicks: number }> } {
  const days = register.running.practice.days;
  const views = Math.round(Math.min(viewsWanted(a.payBy, a.bidCents, a.dailyCents) * days * 0.8, 5_000_000));
  const clicks = Math.round(views * 0.012);
  const at = placesOf(a.format).filter((p) => !a.places.length || a.places.includes(p)).slice(0, 3);
  const part = [0.5, 0.3, 0.2].slice(0, at.length);
  const all = part.reduce((n, x) => n + x, 0) || 1;
  return { views, clicks, reached: Math.round(views * 0.55), spentCents: Math.round(a.dailyCents * days * 0.8), byPlace: at.map((place, i) => ({ place, views: Math.round((views * part[i]!) / all), clicks: Math.round((clicks * part[i]!) / all) })) };
}

export type WhereName = { kind: 'country' | 'language' | 'topic'; value: string; names: readonly string[] };
/** The fixed words of a language for times and devices: each a list, separated by commas. */
export type WhereWords = Record<'not' | 'and' | 'to' | 'morning' | 'afternoon' | 'evening' | 'night' | 'work' | 'weekdays' | 'weekends' | 'phone' | 'tablet' | 'computer', string>;
const HOURS_OF = { morning: [6, 12], afternoon: [12, 18], evening: [18, 24], night: [0, 6], work: [9, 17] } as const;
/**
 * "Show my shoes in Cameroon and Gabon, evenings only": the choices a sentence names, by whole names and fixed words. The
 * longest name wins (Equatorial Guinea before Guinea). Null when nothing in it was understood.
 */
export function readWhere(text: string, names: readonly WhereName[], words: readonly WhereWords[]): Partial<WhereChoice> | null {
  let t = wordsOf(text.slice(0, register.where.pasteMax)).replace(/ /g, '  ');
  const esc = (x: string) => x.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ +/g, ' +');
  // Arabic writes "and", "in" and "for" onto the word.
  const glued = (n: string) => (/^\p{Script=Arabic}/u.test(n.trim()) ? '[وفبلك]{0,2}' : '');
  const got: WhereName[] = [];
  const all = names.flatMap((n) => n.names.filter((x) => wordsOf(x).trim().length > 1).map((x) => ({ n, x: wordsOf(x) }))).sort((a, b) => b.x.length - a.x.length);
  for (const { n, x } of all) t = t.replace(new RegExp(` ${glued(x)}${esc(x)} `, 'gu'), () => (got.push(n), ` \u0001${got.length - 1}\u0002 `));
  const list = (k: keyof WhereWords) => words.flatMap((w) => w[k].split(/[,،]/)).map((x) => wordsOf(x)).filter((x) => x.trim()).sort((a, b) => b.length - a.length);
  const any = (k: keyof WhereWords) => `(?:${list(k).map((x) => `${glued(x)}${esc(x)}`).join('|')})`;
  const out = new Set<number>();
  for (const m of t.matchAll(new RegExp(` ${any('not')} +((?:(?:${any('and')}|\\p{L}{1,3}) +)*\u0001\\d+\u0002(?: +(?:${any('and')} +)?\u0001\\d+\u0002)*)`, 'gu'))) for (const i of m[1]!.matchAll(/\u0001(\d+)\u0002/g)) out.add(Number(i[1]));
  const pick = (kind: WhereName['kind'], left: boolean) => [...new Set(got.filter((n, i) => n.kind === kind && out.has(i) === left).map((n) => n.value))];
  const has = (k: keyof WhereWords) => new RegExp(` ${any(k)} `, 'u').test(t);
  const c: Partial<WhereChoice> = {};
  const put = <K extends WhereKey>(k: K, v: WhereChoice[K]) => void ((v as readonly unknown[]).length && (c[k] = v));
  put('countries', pick('country', false));
  put('countriesOut', pick('country', true));
  put('languages', pick('language', false));
  put('topics', pick('topic', false));
  put('avoid', pick('topic', true));
  const clock = t.match(new RegExp(` (\\d{1,2})(?: +00)? *(am|pm|h)? +${any('to')} +(\\d{1,2})(?: +00)? *(am|pm|h)? `, 'u'));
  if (clock) {
    const hour = (n: string, half: string | undefined) => (half === 'pm' && Number(n) < 12 ? Number(n) + 12 : half === 'am' && Number(n) === 12 ? 0 : Number(n));
    const [from, to] = [hour(clock[1]!, clock[2] ?? (Number(clock[1]) < Number(clock[3]) ? clock[4] : undefined)), hour(clock[3]!, clock[4])];
    if (from < 24 && to <= 24 && from !== to) put('hours', [from, to === 0 ? 24 : to]);
  } else {
    const when = (Object.keys(HOURS_OF) as Array<keyof typeof HOURS_OF>).filter(has);
    // One part of the day; two that follow each other become one.
    const span = when.map((k) => HOURS_OF[k]).sort((a, b) => a[0] - b[0]);
    if (span.length && span.every((x, i) => i === 0 || x[0] <= span[i - 1]![1])) put('hours', [span[0]![0], Math.max(...span.map((x) => x[1]))]);
  }
  if (has('weekdays') !== has('weekends')) put('days', has('weekdays') ? [1, 2, 3, 4, 5] : [0, 6]);
  const on = adDevices.filter((d) => has(d));
  if (on.length && on.length < adDevices.length) put('devices', on);
  return Object.keys(c).length ? c : null;
}

// ---- Results (registers/ads.v1.json results) ----

export type ByKind = 'place' | 'country' | 'language' | 'topic' | 'device' | 'hour';
export const byKinds = register.results.by.kinds as ByKind[];
export interface ByRow { key: string; views: number; clicks: number }
/** Named rows first, most seen on top (hours in the day's order); what too few people saw is one line without a name. */
export function byRows(kind: ByKind, rows: ReadonlyArray<ByRow & { /** Different people; null where only totals are kept. */ people: number | null }>): { rows: ByRow[]; others: { views: number; clicks: number } | null } {
  const enough = (r: { views: number; people: number | null }) => r.people === null || (r.people >= register.few && r.views >= register.few);
  const named = rows.filter(enough).map(({ key, views, clicks }) => ({ key, views, clicks })).sort((a, b) => (kind === 'hour' ? Number(a.key) - Number(b.key) : b.views - a.views || (a.key < b.key ? -1 : 1)));
  const top = kind === 'hour' ? named : named.slice(0, register.results.by.shown);
  const rest = [...named.slice(top.length), ...rows.filter((r) => !enough(r))];
  const others = rest.reduce((n, r) => ({ views: n.views + r.views, clicks: n.clicks + r.clicks }), { views: 0, clicks: 0 });
  return { rows: top, others: others.views || others.clicks ? others : null };
}
/** The first hour of the block an hour is in: 0, 3, 6 and so on. */
export const hourBlock = (hour: number): number => Math.floor(hour / register.results.by.hourBlock) * register.results.by.hourBlock;
/** Where people tap it most for each view, with enough views to say; null when there is nothing to choose between. */
export function bestOf(rows: readonly ByRow[]): string | null {
  const from = rows.filter((r) => r.views >= register.results.by.bestFrom);
  if (from.length < 2) return null;
  const best = [...from].sort((a, b) => b.clicks / b.views - a.clicks / a.views)[0]!;
  return best.clicks ? best.key : null;
}

/** How far a video really played, as a step 0 (started) to 4 (finished). A second is given for its end. */
export function videoStep(played: number, length: number): number {
  if (!(length > 0)) return 0;
  if (played >= length - 1) return register.results.video.steps.length - 1;
  return register.results.video.steps.filter((x) => x < 1 && played >= x * length).length - 1;
}

export type QualityWord = 'early' | 'good' | 'better';
export type QualityFix = 'hidden' | 'tired' | 'leave' | 'taps';
/** An ad's quality in a word, and what to improve, the most important first. */
export function qualityWords(a: { views: number; clicks: number; quality: number; tired: boolean; /** People who started its video, and who were still there at a quarter. */ started: number; quarter: number; /** Taps for each view of the same kind of ad of enough other businesses. */ usual: number | null }): { word: QualityWord; fix: QualityFix[] } {
  const Q = register.results.quality;
  if (a.views < Q.minViews) return { word: 'early', fix: [] };
  const fix: QualityFix[] = [
    ...(a.quality < Q.hiddenUnder ? (['hidden'] as const) : []),
    ...(a.tired ? (['tired'] as const) : []),
    ...(a.started >= Q.minViews / 10 && a.quarter < a.started * Q.leaveBy ? (['leave'] as const) : []),
    ...(a.usual !== null && a.usual > 0 && a.clicks / a.views < a.usual * Q.tapsUnder ? (['taps'] as const) : []),
  ];
  return { word: fix.length ? 'better' : 'good', fix: fix.slice(0, Q.most) };
}

export type AdChange = 'amount' | 'audience' | 'pay' | 'pause' | 'picture' | 'times' | 'words';
/** How far something moved against the days before: a share, 0 for about the same, null where there was nothing to compare with. */
export function moved(before: number, now: number): number | null {
  if (!before) return null;
  const by = (now - before) / before;
  return Math.abs(by) <= register.results.changed.about ? 0 : by;
}
/** The one row most of a rise or a fall came from; null when no single one did. */
export function mostFrom(before: readonly ByRow[], now: readonly ByRow[]): string | null {
  const sum = (l: readonly ByRow[]) => l.reduce((n, r) => n + r.views, 0);
  const all = sum(now) - sum(before);
  const keys = [...new Set([...before, ...now].map((r) => r.key))];
  if (!all || keys.length < 2) return null;
  const of = (l: readonly ByRow[], k: string) => l.find((r) => r.key === k)?.views ?? 0;
  const best = keys.map((key) => ({ key, by: (of(now, key) - of(before, key)) / all })).sort((a, b) => b.by - a.by)[0]!;
  return best.by >= register.results.changed.mostFrom ? best.key : null;
}

export interface Orders { withBefore: number; withNow: number; outBefore: number; outNow: number }
/** The countries kept without the ad: every third by how much was ordered, never the largest; null while there are too few orders. */
export function keptOut(orders: ReadonlyArray<{ country: string; n: number }>): string[] | null {
  const H = register.results.help;
  const all = orders.filter((o) => o.n > 0).sort((a, b) => b.n - a.n || (a.country < b.country ? -1 : 1));
  const out = all.filter((_, i) => i % H.every === 1);
  const n = out.reduce((x, o) => x + o.n, 0);
  return n >= H.minBefore && all.reduce((x, o) => x + o.n, 0) - n >= H.minBefore ? out.map((o) => o.country) : null;
}
/** Whether orders really grew more where the ad was shown, and by how much; not sure unless it is sure. */
export function helped(o: Orders): { word: 'yes' | 'no' | 'unsure'; by: number | null } {
  const [a, b, c, d] = [o.withNow, o.withBefore, o.outNow, o.outBefore].map((n) => n + 0.5) as [number, number, number, number];
  const ratio = (a / b) / (c / d);
  const z = Math.log(ratio) / Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d);
  if (Math.abs(z) < register.results.help.sure) return { word: 'unsure', by: null };
  return z > 0 ? { word: 'yes', by: ratio - 1 } : { word: 'no', by: null };
}

export const takesOffer = (f: AdFormat): boolean => (register.results.offer.formats as string[]).includes(f);
/** A code as people type it: capital letters, digits and dashes. Null when it can't be one. */
export function offerCode(text: unknown): string | null {
  const O = register.results.offer;
  const t = typeof text === 'string' ? text.trim().toUpperCase() : '';
  return new RegExp(`^(?=.*[A-Z0-9])[A-Z0-9-]{${O.min},${O.max}}$`).test(t) ? t : null;
}

/** What a report says, kept as it was (registers/ads.v1.json results.report). */
export interface ReportFacts { views: number; clicks: number; spentCents: number; watched: number | null; video: number[] | null; leads: number | null; messages: number | null; installs: number | null; done: number | null; places: number | null; sales: number | null; returned: number | null; /** Which of the last three this ad has at all; null there means fewer than few. */ has: Array<'places' | 'sales'>; offer: { code: string; count: number; on: string } | null }
export interface AdReport { name: string; business: string; format: AdFormat; from: string; to: string; madeAt: string; salesDays: number; returnDays: number; facts: ReportFacts; by: Partial<Record<ByKind, { rows: ByRow[]; others: { views: number; clicks: number } | null }>> }
/** The word (its key in the language packs) of a YuhTopic from an ad's own lists, by the place it comes from; null for any other topic. */
export function topicWord(f: AdFormat, t: string): string | null {
  if (!topicsOf(f).includes(t)) return null;
  const from = f === 'listing' ? 'market' : f === 'event' ? 'events' : f === 'post' ? 'kin' : f === 'lesson' ? 'learn' : (placesOf(f).find((p) => (register.places[p].topics as string[]).includes(t)) ?? 'learn');
  return `${from === 'market' ? 'market.group' : from === 'events' ? 'events.topic' : from === 'kin' || from === 'space' ? 'interest' : 'learn.subject'}.${t}`;
}

/** What someone wants to see fewer ads about, and when one last came (registers/ads.v1.json less). Kept on their device alone. */
export type LessOf = Record<string, number>;
export const canSeeLess = (subject: string | null | undefined): subject is string => !!subject && (register.subjects as string[]).includes(subject) && !(register.less.notFor as string[]).includes(subject);
export function readLess(raw: string | null): LessOf {
  try {
    const all = JSON.parse(raw ?? '{}') as unknown;
    return all && typeof all === 'object' ? Object.fromEntries(Object.entries(all).filter(([k, at]) => canSeeLess(k) && typeof at === 'number')) : {};
  } catch {
    return {};
  }
}
/** Whether an ad about this may come now. A clock that was set back never holds one longer than the days themselves. */
export const lessAllows = (less: LessOf, subject: string | null | undefined, now: number): boolean => {
  const at = subject ? less[subject] : undefined;
  return at === undefined || Math.abs(now - at) >= register.less.everyDays * 86_400_000;
};

// ---- Rules, busy days, places worth less, more photos, what needs the business (registers/ads.v1.json) ----

export type RuleWhen = 'costOver' | 'costUnder' | 'tired' | 'used';
export type RuleDo = 'tell' | 'pause' | 'less' | 'more';
export interface AdRule { when: RuleWhen; /** Null for tired. */ cents: number | null; /** Over the last so many whole days; not for tired and used. */ days: number; does: RuleDo; /** The most a day, for more. */ mostCents: number | null }
export const ruleWhens = register.rules.whens as RuleWhen[];
export const ruleDos = (when: RuleWhen): RuleDo[] => register.rules.fits[when] as RuleDo[];
/** A rule as it is kept, or what is wrong with it. */
export function readRule(x: unknown): { rule: AdRule } | { wrong: 'when' | 'cents' | 'days' | 'does' | 'mostCents' } {
  const b = (x ?? {}) as Record<string, unknown>;
  const cents = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= register.rules.centsMin && (v as number) <= register.money.addMax;
  if (!ruleWhens.includes(b.when as RuleWhen)) return { wrong: 'when' };
  const when = b.when as RuleWhen;
  if (when !== 'tired' && !cents(b.cents)) return { wrong: 'cents' };
  const timed = when === 'costOver' || when === 'costUnder';
  if (timed && !register.rules.days.includes(b.days as number)) return { wrong: 'days' };
  if (!ruleDos(when).includes(b.does as RuleDo)) return { wrong: 'does' };
  if (b.does === 'more' && (!cents(b.mostCents) || b.mostCents > register.limits.dailyMaxCents)) return { wrong: 'mostCents' };
  return { rule: { when, cents: when === 'tired' ? null : (b.cents as number), days: timed ? (b.days as number) : register.rules.days[0]!, does: b.does as RuleDo, mostCents: b.does === 'more' ? (b.mostCents as number) : null } };
}
/** What a rule looks at: what the ad used and brought in the rule's days, what it used in all, and whether it is tired. A result of views is 1,000 of them. */
export interface RuleFacts { spentCents: number; results: number; usedCents: number; tired: boolean }
/** Whether a rule is so now. A cost needs enough money or enough results behind it, so one bad hour never stops an ad. */
export function ruleHolds(r: Pick<AdRule, 'when' | 'cents'>, f: RuleFacts): boolean {
  if (r.when === 'tired') return f.tired;
  const c = r.cents ?? Infinity;
  if (r.when === 'used') return f.usedCents >= c;
  if (r.when === 'costOver') return f.spentCents >= c * register.rules.costFrom && f.spentCents > c * f.results;
  return f.results >= register.few && f.spentCents < c * f.results;
}
/** The amount a day after a rule: a step less, never under the least; or a step more, never over the most. The same when there is no room. */
export function ruleDaily(does: 'less' | 'more', dailyCents: number, leastCents: number, mostCents: number | null): number {
  const s = register.rules.step;
  return does === 'less' ? Math.min(dailyCents, Math.max(leastCents, Math.round(dailyCents * (1 - s)))) : Math.max(dailyCents, Math.min(mostCents ?? dailyCents, Math.round(dailyCents * (1 + s))));
}

export interface AdBusy { from: string; to: string; cents: number }
/** The amount an ad may use on a day. */
export const dailyOn = (dailyCents: number, busy: AdBusy | null | undefined, day: string): number => (busy && day >= busy.from && day <= busy.to ? busy.cents : dailyCents);
/** The most an ad can use from its first to its last day. */
export function spanCents(dailyCents: number, busy: AdBusy | null | undefined, from: string, to: string): number {
  const count = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1);
  const [a, b] = busy ? [busy.from > from ? busy.from : from, busy.to < to ? busy.to : to] : ['', ''];
  return dailyCents * count(from, to) + (busy ? (busy.cents - dailyCents) * count(a, b) : 0);
}
/** The price an ad offers in a place that is worth less to it: never under the lowest price. */
export const placeCents = (pay: AdPay, cents: number, worth: Readonly<Record<string, number>> | null | undefined, place: string): number => (worth?.[place] ? Math.max(lowestCents(pay), Math.round((cents * worth[place]!) / 100)) : cents);
export const takesPhotos = (f: AdFormat): boolean => (register.photos.formats as string[]).includes(f);
/** Where people can ask the business: there it can have ready answers. */
export const takesReady = (f: AdFormat): boolean => !!adFormat(f).headline && !adFormat(f).form && !['letter', 'today', 'yarn', 'instream', 'glint', 'mission', 'break'].includes(f);

/** What needs the business now (registers/ads.v1.json needs). */
export type AdNeed = 'money' | 'fix' | 'send' | 'answer' | 'total' | 'soldOut' | 'tired' | 'full' | 'photos' | 'words';
const NEEDS: readonly AdNeed[] = ['money', 'fix', 'send', 'answer', 'total', 'soldOut', 'tired', 'full', 'photos', 'words'];
export interface NeedsOf { id: string; format: AdFormat; state: string; paused: boolean; practice?: boolean; ready?: boolean; soldOut?: boolean; tired?: number | null; learning?: unknown; asks: number; dailyCents: number; todayCents: number; views: number; headlines: number; photos: number; video: boolean; campaign: { paused: boolean; dailyCents: number | null; totalCents: number | null; usedCents: number } | null }
export function needsNow(ads: readonly NeedsOf[], o: { leftCents: number; manages: boolean }): Array<{ need: AdNeed; id: string | null }> {
  const out: Array<{ need: AdNeed; id: string | null }> = [];
  const on = ads.filter((a) => a.state === 'running' && !a.paused && !a.practice && !a.campaign?.paused);
  if (o.manages && on.length && o.leftCents <= 0) out.push({ need: 'money', id: null });
  for (const a of ads) {
    if (a.practice) continue;
    const c = a.campaign;
    const running = on.includes(a);
    if (a.state === 'fix' || a.state === 'declined') out.push({ need: 'fix', id: a.id });
    else if (a.ready && a.state === 'draft' && o.manages) out.push({ need: 'send', id: a.id });
    if (o.manages && a.asks) out.push({ need: 'answer', id: a.id });
    if (!running) continue;
    if (c?.totalCents && c.usedCents >= c.totalCents) { out.push({ need: 'total', id: a.id }); continue; }
    if (a.soldOut) out.push({ need: 'soldOut', id: a.id });
    else if (a.tired) out.push({ need: 'tired', id: a.id });
    else if (!a.learning && a.todayCents >= (c?.dailyCents ? Math.min(c.dailyCents, a.dailyCents) : a.dailyCents) * register.needs.fullAt) out.push({ need: 'full', id: a.id });
    // Said only once an ad has learned, so there is something to compare a new photo or line with.
    else if (!a.learning && a.views >= register.moreWords.pairViews && takesPhotos(a.format) && !a.video && a.photos < 2) out.push({ need: 'photos', id: a.id });
    else if (!a.learning && a.views >= register.moreWords.pairViews && adFormat(a.format).headline && a.headlines < 1) out.push({ need: 'words', id: a.id });
  }
  return out.map((x, i) => ({ x, i })).sort((a, b) => NEEDS.indexOf(a.x.need) - NEEDS.indexOf(b.x.need) || a.i - b.i).map((y) => y.x);
}
