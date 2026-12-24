/** YuhAds in the app (registers/ads.v1.json): what the server sends, which ad is open, and its words. */
import type { WordKey, Words } from '@yuhshi/i18n';
import { formatMoney } from '@yuhshi/registers';
import type { AdFormat, AdPay, AdThing } from '@yuhshi/registers/ads';
import type { Copies } from './video-data';
import { asPrice } from './price-words';
import type { Navigate } from './screens/Shell';

export type AdSaid = { id: string; state: 'ok' | 'fix' | 'team'; why?: string; said?: string };
export type AdState = 'draft' | 'checking' | 'fix' | 'team' | 'declined' | 'running' | 'ended';
export type AdView = {
  id: string; orgId: string; name: string; format: AdFormat; thing: { kind: AdThing; id: string | null; title: string | null; live: boolean } | null; link: string | null;
  headline: string; words: string; lang: string; subject: string | null; searchWords: string[]; countries: string[]; languages: string[]; topics: string[]; payBy: AdPay; bidCents: number; dailyCents: number;
  startsOn: string; endsOn: string | null; state: AdState; paused: boolean; checks: AdSaid[]; reason: string | null; note: string | null; mine: boolean; picture: string | null; pictureRefused: boolean; missing: string[];
  video: { id: string; title: string | null; seconds: number; live: boolean } | null; tag: string | null; reward: string;
  results: { done: number; views: number; clicks: number; reached: number | null; spentCents: number; todayCents: number };
};
export type AdsHome = {
  orgId: string; name: string; totals: { spentCents: number; reached: number | null; clicks: number; costPerResultCents: number | null }; money: { leftCents: number; backCents: number }; leastDaily: number; test: boolean; ads: AdView[];
};
/** One ad a place was given. */
export type ShownAd = { show: string; id: string; format: AdFormat; by: string; lang: string; headline?: string; words?: string; thing: { kind: AdThing | null; id: string | null }; host: string | null; /** Its moving picture: one of the maker's own posted videos. */ video?: { id: string; seconds: number; aspect: number; copies: Copies }; /** A sponsored mission's own YuhTopic and reward. */ tag?: string; reward?: string; why: { country: boolean; language: boolean; topic: string | null; search: boolean } };

let org: string | null = null;
let ad: string | null = null;
export const adsOrg = () => org;
export const chosenAd = () => ad;
export function openAds(nav: Navigate, orgId: string): void {
  org = orgId;
  nav.open('ads.home');
}
/** A null business is looked up from the ad (opened from a notice). */
export function openAd(nav: Navigate, orgId: string | null, id: string | null): void {
  org = orgId;
  ad = id;
  nav.open('ads.edit');
}
export const keepAd = (id: string): void => void (ad = id);

/** Ads are paid in US dollars, like a seller's own price; the checkout shows the buyer's own money. */
export const usd = (w: Words, cents: number) => asPrice(formatMoney(cents, 'USD', w.lang as never));
/** What people read about where an ad stands. */
export const stateKey = (a: Pick<AdView, 'state' | 'paused' | 'startsOn'>, today: string): WordKey => `ads.state.${a.state === 'running' && a.paused ? 'paused' : a.state === 'running' && a.startsOn > today ? 'soon' : a.state}` as WordKey;
export const adProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')));
/** A day without its clock, said in the reader's language. */
export const dayWords = (w: Words, day: string) => w.date(`${day}T12:00:00.000Z`, { day: 'numeric', month: 'short', timeZone: 'UTC' });
