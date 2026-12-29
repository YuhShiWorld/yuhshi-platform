/** YuhCampaign in the app (registers/campaign.v1.json): what the server sends, which brief or place is open, and its words. */
import { keepsThing, oneThing, severalThings } from './thing-address';
import { idPrefixes, isId } from '@yuhshi/contracts';
import type { WordKey, Words } from '@yuhshi/i18n';
import type { CampaignPost } from '@yuhshi/registers/campaign';
import type { Navigate } from './screens/Shell';
import { isolate } from './text-breaks';
import type { WorkPerson } from './work';

export type PlaceState = 'applied' | 'no' | 'withdrawn' | 'chosen' | 'shown' | 'ok' | 'posting' | 'posted' | 'done' | 'stopped';
export type BriefCard = {
  id: string; orgId: string | null; brand: string; logo: string | null; title: string; line: string; lang: string; category: string; post: { kind: CampaignPost; count: number; days: number }; changes: number;
  countries: string[]; languages: string[]; payCents: number; youGetCents: number; applyBy: string; place: { id: string; state: PlaceState } | null;
};
export type BriefPage = BriefCard & { brief: string; cannot: 'closed' | 'full' | 'own' | 'country' | 'age' | 'checks' | null; own: boolean };
export type BrandBrief = BriefCard & { brief: string; places: number; placesLeft: number; feeCents: number; costCents: number; state: 'draft' | 'team' | 'declined' | 'open' | 'closed'; over: boolean; reason: string | null; note: string | null; missing: string[]; isNew: boolean; canChange: boolean };
export type BrandHome = { orgId: string; name: string; daySponsorFrom: number; test: boolean; briefs: BrandBrief[] };
export type CreatorRow = { id: string; state: PlaceState; person: WorkPerson | null; line: string; dueAt: string | null; late: boolean; isNew: boolean };
export type MyPlace = { id: string; campaignId: string; title: string; brand: string; state: PlaceState; step: string | null; post: { kind: CampaignPost; count: number }; dueAt: string | null; late: boolean; youGetCents: number; isNew: boolean; at: string };
export type SomeVideo = { id: string; title: string; format: string; seconds: number; everyone: boolean };
export type MadeVideo = { id: string; title: string; format: string; seconds: number; up: boolean; status: string; visibility: string; aspect: number; /** The business may ask to use it as an ad, and how that stands. */ mayAd?: boolean; ad?: { state: 'asked' | 'yes' | 'no' | 'ended'; until: string } };
export type CampaignNote = { id: string; mine: boolean; by: 'brand' | 'creator' | null; event: string | null; words: string; at: string };
export type PlaceView = {
  id: string; campaign: BriefCard & { brief: string; open: boolean; placesLeft: number | null }; role: 'brand' | 'creator'; person: WorkPerson | null; words: string; samples: Array<{ id: string; title: string; format: string; aspect: number }>; state: PlaceState; dueAt: string | null; late: boolean;
  changesLeft: number; mayPost: boolean; answerBy: string | null; videos: MadeVideo[]; step: string | null; money: string | null; reviewUntil: string | null; orderId: string | null; number: string | null; costCents?: number; feeCents?: number; youGetCents?: number; maySelfStop: boolean; closedToWords: boolean; notes: CampaignNote[];
};

let brief: string | null = null;
let place: string | null = null;
let org: string | null = null;
const orgPart = [idPrefixes.org, () => org, (id: string) => (org = id)] as const;
keepsThing('campaign.brand', severalThings({ org: orgPart }));
keepsThing('campaign.edit', severalThings({ id: [idPrefixes.campaign, () => brief, (id) => (brief = id)], org: orgPart }));
keepsThing(['campaign.brief', 'campaign.creators'], oneThing(idPrefixes.campaign, () => brief, (id) => (brief = id)));
keepsThing('campaign.place', oneThing(idPrefixes.campaignPlace, () => place, (id) => (place = id)));
export const chosenBrief = () => brief;
export const chosenPlace = () => place;
export const campaignOrg = () => org;
export const keepBrief = (id: string | null): void => void (brief = id);
export function openBrief(nav: Navigate, id: string): void {
  brief = id;
  nav.open('campaign.brief');
}
/** One creator in one campaign, for either side. */
export function openPlace(nav: Navigate, id: string): void {
  place = id;
  nav.open('campaign.place');
}
/** A business's briefs. Null: the one this person looks after. */
export function openBrand(nav: Navigate, orgId: string | null): void {
  org = orgId;
  nav.open('campaign.brand');
}
export function editBrief(nav: Navigate, orgId: string, id: string | null): void {
  org = orgId;
  brief = id;
  nav.open('campaign.edit');
}
export function openCreators(nav: Navigate, id: string): void {
  brief = id;
  nav.open('campaign.creators');
}
/** From a notice: a place opens for either side, a brief for its business. */
export function openCampaignNews(nav: Navigate, subject: string): void {
  const id = subject.split(':')[0]!;
  if (isId(id, 'campaignPlace')) openPlace(nav, id);
  else openCreators(nav, id);
}

export const campaignProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('camp.offline') : (r.message ?? w.t('common.somethingWrong')));
export const categoryWords = (w: Words, id: string) => w.t(`camp.cat.${id}` as WordKey);
/** "2 YuhGlints". */
export const postWords = (w: Words, p: { kind: CampaignPost; count: number }) => w.tn(`camp.post.${p.kind}`, p.count, { count: w.number(p.count) });
export const placesWords = (w: Words, codes: string[], all: WordKey) => (codes.length > 3 ? w.tn('camp.countriesN', codes.length, { count: w.number(codes.length) }) : codes.length ? codes.map((c) => w.country(c)).join(', ') : w.t(all));
/** What the other side is called: the business, or the creator's own name. */
export const otherName = (w: Words, p: PlaceView) => (p.role === 'creator' ? isolate(p.campaign.brand) : isolate(p.person?.displayName ?? (p.person?.username ? `@${p.person.username}` : w.t('video.someone'))));
/** Where it stands, for the person reading. */
export function placeState(w: Words, p: { state: PlaceState; step?: string | null; late: boolean }, role: 'brand' | 'creator'): string {
  if (p.state === 'posted' && p.step === 'in-dispute') return w.t('camp.is.problem');
  if (p.late && (p.state === 'chosen' || p.state === 'ok')) return w.t('camp.is.late');
  return w.t(`camp.is.${p.state}.${role}` as WordKey);
}
export const briefState = (w: Words, b: Pick<BrandBrief, 'state' | 'over' | 'placesLeft'>) => w.t(`camp.st.${b.state === 'open' ? (b.placesLeft ? (b.over ? 'choosing' : 'open') : 'full') : b.state}` as WordKey);
export const WORKING: readonly PlaceState[] = ['chosen', 'shown', 'ok', 'posting', 'posted'];
