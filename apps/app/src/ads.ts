/** YuhAds in the app (registers/ads.v1.json): what the server sends, which ad is open, and its words. */
import { Dimensions, Platform } from 'react-native';
import { idPrefixes } from '@yuhshi/contracts';
import { keepsThing, severalThings } from './thing-address';
import type { WordKey, Words } from '@yuhshi/i18n';
import { formatMoney } from '@yuhshi/registers';
import { canSeeLess, needsNow, resultOf, type AdBusy, type AdNeed, lessAllows, readLess, visitAllows, visitApart, type AdDevice, type AdExtra, type AdFormat, type AdGoal, type AdPay, type AdPlace, type AdRight, type AdRole, type AdThing, type AdVersion, type AdWay } from '@yuhshi/registers/ads';
import type { Copies } from './video-data';
import { asPrice } from './price-words';
import type { Navigate } from './screens/Shell';

export type AdSaid = { id: string; state: 'ok' | 'fix' | 'team'; why?: string; said?: string };
export type AdState = 'draft' | 'checking' | 'fix' | 'team' | 'declined' | 'running' | 'ended';
export type AdView = {
  id: string; orgId: string; name: string; format: AdFormat; thing: { kind: AdThing; id: string | null; title: string | null; live: boolean } | null; link: string | null;
  headline: string; words: string; lang: string; subject: string | null; searchWords: string[]; countries: string[]; languages: string[]; topics: string[]; payBy: AdPay; bidCents: number; dailyCents: number;
  startsOn: string; endsOn: string | null; state: AdState; paused: boolean; checks: AdSaid[]; reason: string | null; note: string | null; mine: boolean; picture: string | null; pictureRefused: boolean; missing: string[];
  video: { id: string; title: string | null; seconds: number; /** The whole video, where the ad plays a part of it. */ whole?: number; live: boolean; /** The creator who lent it. */ by?: string | null } | null; tag: string | null; reward: string;
  results: { done: number; views: number; clicks: number; reached: number | null; spentCents: number; todayCents: number; /** Sales inside YuhShi after a tap, from 5 on. */ sales?: number | null; /** Questions not answered yet. */ asks?: number;
    watched?: number; /** Event, experience and course places, from 5 on. */ places?: number | null; leads?: number; messages?: number; installs?: number; /** From 5 on. */ saves?: number | null; byPlace?: Array<{ place: string; views: number; clicks: number }> };
  /** How it pays, amounts that wait until tomorrow, and still learning (registers/ads.v1.json ways, gather, learning). */ bidWay?: AdWay; targetCents?: number | null; later?: { dailyCents?: number; bidCents?: number; targetCents?: number } | null; learning?: { views: number; of: number } | null;
  /** More headlines and texts, other languages, the part of a video, AI and rights (registers/ads.v1.json moreWords, versions, cut, drafts, rights). */ headlines?: string[]; texts?: string[]; versions?: AdVersion[]; cut?: { from: number; seconds: number } | null; aiPicture?: boolean; rights?: AdRight[];
  /** A code for the business's own shop. */ offer?: string | null;
  /** A poll, question or countdown, and the totals of its answers once there are enough (registers/ads.v1.json extra). */ extra?: AdExtra | null; answers?: number[] | null;
  /** Looking after it (registers/ads.v1.json running): what this person may do, practice, finished by a maker, sent before, how far its taps fell, far more taps than usual. */ may?: AdRole | null; practice?: boolean; ready?: boolean; sent?: boolean; tired?: number | null; odd?: boolean;
  pairs?: Array<{ pair: number; views: number; clicks: number }>; /** Nothing left to take of what it opens: it waits. */ soldOut?: boolean;
  /** What is left, for the owner alone. */ left?: { costCents: number | null; worthCents: number | null; results: number | null; cents: number | null };
  campaign?: { id: string; name: string; goal: AdGoal; dailyCents: number | null; totalCents?: number | null } | null; /** One of the formats of an ad over several. */ bring?: string | null; setId?: string | null;
  places?: string[]; days?: number[]; hours?: number[]; cap?: number; avoid?: string[]; countriesOut?: string[]; towns?: string[]; devices?: string[]; /** The saved choices it uses, and whether it was changed by hand since. */ choice?: { id: string; name: string; changed: boolean } | null; button?: string | null; fields?: string[]; questions?: AdQuestion[]; privacyUrl?: string | null;
  /** What a form opens and ends with, ready answers, another amount on some days, places worth less to it, and its photos (registers/ads.v1.json). */ formIntro?: string; formThanks?: string; answersReady?: ReadyAnswer[]; busy?: AdBusy | null; worth?: Record<string, number>;
  photos?: { first: { views: number; clicks: number }; more: Array<{ n: number; id: string; status: 'shown' | 'waits' | 'held'; views: number; clicks: number }> };
  cards?: Array<{ id: string; n: number; headline: string; thing: { kind: AdThing; id: string | null } | null; link: string | null; picture: string | null; /** False while it is sold out or paused: it left the ad by itself. */ here?: boolean }>;
  /** One photo in every shape: the shapes that have their own picture. */ shapes?: Record<string, string>;
  test?: { other: string; isB: boolean; keep: boolean; won: string | null } | null;
};
/** A form's own question, with answers to choose from where the business gave some. */
export type AdQuestion = { id: string; q: string; options?: string[] };
export type ReadyAnswer = { q: string; a: string };
export type Campaign = { id: string; name: string; goal: AdGoal; dailyCents: number | null; /** The most it uses in all, and what it has used. */ totalCents?: number | null; usedCents?: number; paused: boolean; /** One ad over several formats (bring.ts): what it brings to people. */ bring?: { kind: string; id: string } | null; sets: Array<{ id: string; name: string }> };
export type AdsHome = {
  orgId: string; name: string; totals: { spentCents: number; reached: number | null; clicks: number; costPerResultCents: number | null }; money: { leftCents: number; backCents: number }; leastDaily: number; test: boolean; /** What this person may do. */ may?: AdRole; /** Spending stopped after a new sign-in raised it to this a day. */ hold?: { cents: number; at: string } | null; ads: AdView[]; campaigns?: Campaign[];
};
/** One ad a place was given. */
export type ShownAd = {
  show: string; id: string; format: AdFormat; by: string; lang: string; /** What it is about, for See less of this. */ subject?: string | null; headline?: string; words?: string; thing: { kind: AdThing | null; id: string | null; /** What it promotes, for an app, a service or an experience. */ title?: string }; host: string | null;
  /** Its moving picture: one of the maker's own posted videos. */ video?: { id: string; seconds: number; /** Where the part it plays begins. */ from?: number; aspect: number; copies: Copies }; /** A creator's video, lent with their yes: their username, and who paid. */ creator?: string | null; paidLabel?: string; /** A code for the business's own shop. */ offer?: string; /** `done`: this person has answered. */ extra?: Exclude<AdExtra, { kind: 'countdown' }> & { done: boolean } | (Extract<AdExtra, { kind: 'countdown' }> & { at: string | null }); /** Its picture was made with AI. */ ai?: boolean; /** A free event they can be reminded of. */ remind?: boolean; /** A sponsored mission's own YuhTopic and reward. */ tag?: string; reward?: string;
  /** What was open when it was asked for: told with the view, never kept with the person. */ of?: { language: string; topic: string | null; device: string; hour: number };
  why: { country: boolean; language: boolean; topic: string | null; search: boolean; hour?: boolean; device?: boolean; town?: boolean };
  /** Its picture in the shape of this place (one photo, every shape). */ picture?: string | null; shape?: string;
  /** A carousel's cards, a collection's items, a slideshow's photos. */ cards?: Array<{ id: string; headline: string; thing: { kind: AdThing | null; id: string | null }; host: string | null; picture: string | null; /** Its price now, in US cents; 0 is free. */ priceCents?: number }>;
  /** A shop's YuhMarket items. */ items?: string[]; secondsEach?: number;
  /** A boosted post: the maker's own video. */ boosted?: { id: string; title: string; seconds: number; aspect: number; copies: Copies };
  button?: string; form?: { fields: string[]; questions: AdQuestion[]; privacy: string | null; sent: boolean; intro?: string; thanks?: string }; /** Questions people often ask, answered at once. */ ready?: ReadyAnswer[]; skipAfter?: number; saved?: boolean;
};

/**
 * One ad in any few minutes of use, across every place (registers/ads.v1.json visit): kept here on the device only,
 * never sent. Search, sponsored missions and YuhLetter count apart.
 */
let lastShown: number | null = null;
export const adAllowedNow = (place: AdPlace): boolean => visitAllows(lastShown, Date.now(), place);
export const adShownNow = (place: AdPlace): void => {
  if (!visitApart(place)) lastShown = Date.now();
};
/**
 * The ad this place was given for what is open: kept for the visit's minutes, so a list that draws itself again (its
 * words arrived, a filter went back) shows the same ad and never loses it to the limit above. Never for someone else who signs in.
 */
let given: { key: string; who: string | null; at: number; ad: ShownAd } | null = null;
export const keepShownAd = (key: string, who: string | null, ad: ShownAd): void => {
  // A creator can take their yes back at any moment: an ad with their video is asked for again each time.
  if (!ad.paidLabel) given = { key, who, at: Date.now(), ad };
};
/** Answered: shown again, the same ad says so. */
export const answeredAd = (id: string): void => {
  if (given?.ad.id === id && given.ad.extra && given.ad.extra.kind !== 'countdown') given.ad = { ...given.ad, extra: { ...given.ad.extra, done: true } };
};
export const keptAd = (key: string, who: string | null): ShownAd | null =>
  given && given.key === key && (!given.who || !who || given.who === who) && !visitAllows(given.at, Date.now(), 'events') ? given.ad : null;
export const dropAd = (id: string): void => void (given?.ad.id === id && (given = null));
/** For tests: a fresh visit. */
export const resetVisit = (): void => {
  lastShown = null;
  given = null;
};
/** YuhShi's own card for an empty list place (never an ad, never paid for). */
export type { HouseCard } from '@yuhshi/registers/ads';

let org: string | null = null;
let ad: string | null = null;
const orgPart = [idPrefixes.org, () => org, (id: string) => (org = id)] as const;
keepsThing('ads.home', severalThings({ org: orgPart }));
keepsThing('ads.edit', severalThings({ id: ['adv', () => ad, (id) => (ad = id)], org: orgPart }));
export const adsOrg = () => org;
export const chosenAd = () => ad;
export function openAds(nav: Navigate, orgId: string): void {
  org = orgId;
  nav.open('ads.home');
}
let set: { id: string; goal: AdGoal } | null = null;
/** The ad set a new ad goes into, when it was opened from a campaign. */
export const chosenSet = () => set;
/** A null business is looked up from the ad (opened from a notice). */
let practice = false;
/** Whether the new ad is only practice. */
export const practising = () => practice;
export function openAd(nav: Navigate, orgId: string | null, id: string | null, into: { id: string; goal: AdGoal } | null = null, only = false): void {
  practice = only;
  org = orgId;
  ad = id;
  set = into;
  nav.open('ads.edit');
}
export const keepAd = (id: string): void => void (ad = id);

/** Ads are paid in US dollars, like a seller's own price; the checkout shows the buyer's own money. */
export const usd = (w: Words, cents: number) => asPrice(formatMoney(cents, 'USD', w.lang as never));
/** What people read about where an ad stands. */
export const stateKey = (a: Pick<AdView, 'state' | 'paused' | 'startsOn'> & { practice?: boolean; ready?: boolean }, today: string): WordKey => `ads.state.${a.ready ? 'ready' : a.practice && a.state === 'running' ? 'practice' : a.state === 'running' && a.paused ? 'paused' : a.state === 'running' && a.startsOn > today ? 'soon' : a.state}` as WordKey;
export const adProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')));
/** A day without its clock, said in the reader's language. */
export const dayWords = (w: Words, day: string) => w.date(`${day}T12:00:00.000Z`, { day: 'numeric', month: 'short', timeZone: 'UTC' });

// ---- See less of this (registers/ads.v1.json less): on this device alone, never sent ----

type Kept = { prefs: { get(name: 'yuh_ads_less'): string | null; set(name: 'yuh_ads_less', value: string): void; remove(name: 'yuh_ads_less'): void } };
/** What this person wants to see fewer ads about. */
export const lessOf = (p: Kept): string[] => Object.keys(readLess(p.prefs.get('yuh_ads_less')));
export function seeLess(p: Kept, subject: string, on: boolean): void {
  const less = readLess(p.prefs.get('yuh_ads_less'));
  if (on && canSeeLess(subject)) less[subject] = Date.now();
  else delete less[subject];
  if (Object.keys(less).length) p.prefs.set('yuh_ads_less', JSON.stringify(less));
  else p.prefs.remove('yuh_ads_less');
}
/** Whether an ad that came may show here. One about something they want less of may, once in the register's days. */
export function mayShowAd(p: Kept, ad: Pick<ShownAd, 'subject'>): boolean {
  const less = readLess(p.prefs.get('yuh_ads_less'));
  if (!lessAllows(less, ad.subject, Date.now())) return false;
  if (ad.subject && less[ad.subject] !== undefined) p.prefs.set('yuh_ads_less', JSON.stringify({ ...less, [ad.subject]: Date.now() }));
  return true;
}

/** What an ad is asked for with: the hour and the day by this device's own clock, and its kind; nothing about the person. */
export const adAskNow = () => {
  const now = new Date();
  return { hour: now.getHours(), weekday: now.getDay(), device: deviceKind() };
};
/** An ad as it came, with what was open then, told with its view and its tap. */
export const withOf = (ad: ShownAd, of: { language: string; topic: string | null; device: AdDevice; hour: number }): ShownAd => ({ ...ad, of });

/** Phone, tablet or computer: only the kind, for ads made for one. A TV counts as a computer: a large screen without touch. */
export function deviceKind(): AdDevice {
  const touch = Platform.OS === 'web' ? typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)')?.matches : Platform.isTV !== true;
  if (!touch) return 'computer';
  const { width, height } = Dimensions.get('screen');
  return Math.min(width, height) >= 600 ? 'tablet' : 'phone';
}

/** How many results an ad had, as its goal counts them; null while there are too few to say. Views are counted in thousands. */
export function resultsOf(a: AdView): number | null {
  const n = (a.results as unknown as Record<string, number | null | undefined>)[resultOf(a.campaign?.goal ?? 'traffic')];
  return n === null || n === undefined ? null : resultOf(a.campaign?.goal ?? 'traffic') === 'views' ? n / 1000 : n;
}
/** What needs this person now, the most important first (registers/ads.v1.json needs). */
export function needsOf(d: AdsHome): Array<{ need: AdNeed; id: string | null }> {
  if (d.may === 'look') return [];
  return needsNow(d.ads.map((a) => {
    const c = d.campaigns?.find((x) => x.id === a.campaign?.id);
    return { id: a.id, format: a.format, state: a.state, paused: a.paused, practice: a.practice === true, ready: a.ready === true, soldOut: a.soldOut === true, tired: a.tired ?? null, learning: a.learning ?? null, asks: a.results.asks ?? 0, dailyCents: a.busy && a.busy.from <= new Date().toISOString().slice(0, 10) ? a.busy.cents : a.dailyCents, todayCents: a.results.todayCents, views: a.results.views, headlines: a.headlines?.length ?? 0, photos: 1 + (a.photos?.more.length ?? 0), video: !!a.video, campaign: c ? { paused: c.paused, dailyCents: c.dailyCents, totalCents: c.totalCents ?? null, usedCents: c.usedCents ?? 0 } : null };
  }), { leftCents: d.money.leftCents, manages: d.may !== 'make' });
}
