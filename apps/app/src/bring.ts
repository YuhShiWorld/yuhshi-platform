/** Bring it to people (registers/ads.v1.json bring): the door every owner's screen uses, and what the server says. */
import type { AdFormat, AdPlace, BringThing } from '@yuhshi/registers/ads';
import type { AdState } from './ads';

export type Bring = {
  id: string; orgId: string; title: string; thing: { kind: BringThing; id: string }; dailyCents: number; paused: boolean; state: AdState; endsOn: string | null;
  formats: Array<{ id: string; format: AdFormat; state: AdState; /** The shapes its photo is needed in; none for its own card. */ shapes: string[]; areas: AdPlace[] }>;
  results: { views: number; clicks: number; reached: number | null; spentCents: number; todayCents: number; byPlace: Array<{ place: string; views: number; clicks: number }> };
};
/** What the button knows before anything is made. */
export type BringPlan = {
  title: string; headline: string; own: { formats: AdFormat[]; areas: AdPlace[] }; photo: { formats: AdFormat[]; areas: AdPlace[] }; /** About how many times a day an area could show an ad, in whole thousands; null while it is too early to say. */ areas: Partial<Record<AdPlace, number | null>>;
  amounts: number[]; leastDaily: number; mostDaily: number; tap: { low: number; high: number }; leftCents: number; going: Bring | null; test: boolean;
};
/** A second person for a big daily amount (registers/ads.v1.json second). */
export type SecondPerson = {
  fromCents: number | null; limitCents: number | null; totalCents: number; over: boolean; mayChoose: boolean; others: boolean;
  ask: { cents: number; by: string | null; mine: boolean; mayAnswer: boolean } | null;
};

export type BringAsk = { kind: BringThing; id: string; title: string };
let host: ((a: BringAsk) => void) | null = null;
/** Opens the one sheet, over any screen. */
export const bringToPeople = (a: BringAsk): void => host?.(a);
export function onBring(open: (a: BringAsk) => void): () => void {
  host = open;
  return () => void (host === open && (host = null));
}
