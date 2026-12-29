/** YuhMarket's licences in the app (registers/market.v1.json licensing): what the server sends, and which one is open. */
import { idPrefixes } from '@yuhshi/contracts';
import type { WordKey, Words } from '@yuhshi/i18n';
import type { LicenceKind, LicencePlace, LicenceTime } from '@yuhshi/registers/market';
import type { MarketCard, MarketSeller } from './market';
import { isolate } from './market';
import type { Navigate } from './screens/Shell';
import { keepsThing, oneThing } from './thing-address';

export type LicItem = Pick<MarketCard, 'id' | 'category' | 'picture' | 'preview' | 'title' | 'seller'>;
export type ForSale = LicItem & { price: number | null; currency: string };
export type Licence = {
  id: string; number: string; kind: LicenceKind; item: LicItem | null; what: string | null; place: LicencePlace | null; length: LicenceTime | null; only: boolean; videos: boolean;
  at: string; until: string | null; runs: boolean; shown: boolean; named: boolean; orderId: string;
};
export type LicenceAsk = {
  id: string; role: 'asker' | 'maker'; item: LicItem | null; other: MarketSeller; what: string; place: LicencePlace; length: LicenceTime; only: boolean; videos: boolean; state: 'asked' | 'priced' | 'paid' | 'closed';
  why: 'maker-no' | 'asker-no' | 'no-answer' | 'price-ended' | 'gone' | null; price: number | null; currency: string; gets: number | null; goodUntil: string | null; answerBy: string; licenceId: string | null; at: string;
};

let licence: string | null = null;
keepsThing('discover.market-licence', oneThing(idPrefixes.licence, () => licence, (id) => (licence = id)));
let asking: string | null = null;
keepsThing('discover.market-licence-ask', oneThing(idPrefixes.listing, () => asking, (id) => (asking = id)));
let request: string | null = null;
keepsThing('discover.market-licence-request', oneThing(idPrefixes.licenceAsk, () => request, (id) => (request = id)));
export const chosenLicence = () => licence;
export const chosenAsking = () => asking;
export const chosenRequest = () => request;
export function openLicence(nav: Navigate, id: string): void {
  licence = id;
  nav.open('discover.market-licence');
}
/** Asking an item's maker for a licence of its own. `only`: they came to be the only one. */
let onlyOne = false;
export const askedOnly = () => onlyOne;
export function askForLicence(nav: Navigate, listingId: string, only = false): void {
  asking = listingId;
  onlyOne = only;
  nav.open('discover.market-licence-ask');
}
export function openRequest(nav: Navigate, id: string): void {
  request = id;
  nav.open('discover.market-licence-request');
}

export const kindWords = (w: Words, kind: LicenceKind) => w.t(`market.way.${kind}` as WordKey);
const word = (w: Words, key: string) => w.t(`market.lic.${key}` as WordKey);
export const placeWords = (w: Words, p: LicencePlace) => word(w, `place.${p}`);
export const timeWords = (w: Words, t: LicenceTime) => word(w, `time.${t}`);
/** "One country · 3 years · Only me", as it was asked. */
export const askLine = (w: Words, a: Pick<LicenceAsk, 'place' | 'length' | 'only' | 'videos'>) =>
  [placeWords(w, a.place), timeWords(w, a.length), a.only ? w.t('market.lic.only') : null, a.videos ? w.t('market.lic.videos') : null].filter(Boolean).join(' · ');
export const otherName = (w: Words, a: LicenceAsk) => isolate(a.other.displayName ?? (a.other.username ? `@${a.other.username}` : w.t('video.someone')));
/** Where a request stands, in one line. */
export function askState(w: Words, a: LicenceAsk): string {
  if (a.state === 'closed') return w.t(`market.lic.closed.${a.why ?? 'gone'}` as WordKey);
  if (a.state === 'paid') return w.t('market.lic.paid');
  const day = (at: string) => w.date(at, { day: 'numeric', month: 'long' });
  if (a.state === 'asked') return w.t(a.role === 'maker' ? 'market.lic.answerByYou' : 'market.lic.answerBy', { day: day(a.answerBy) });
  return w.t('market.lic.goodUntil', { day: day(a.goodUntil!) });
}
