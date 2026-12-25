/** What YuhExplore's screens tell each other: which experience is open, the place asked for, and the one being changed. */
import { changes, keepsThing, oneThing } from './thing-address';
import { idPrefixes } from '@yuhshi/contracts';
import type { ExploreAudience } from '@yuhshi/registers/explore';
import type { Teacher } from './learn-bus';
import type { Navigate } from './screens/Shell';

export type SessionView = { id: string; startsAt: string; live: boolean; canOpen: boolean; cancelled: boolean; ended: boolean; booked: boolean; removed: boolean; full: boolean; guests: Teacher[] | null;
  /** Their own payment for this place: its order, until when giving up brings the money back, and whether it is going back. */
  orderId?: string; backUntil?: string | null; moneyBack?: boolean;
};
export type ExperienceView = {
  id: string; title: string; about: string | null; kind: string; place: string | null; language: string | null; minutes: number; groupSize: number; ready: string[]; priceCents: number | null; audience: ExploreAudience;
  host: Teacher | null; youHost: boolean; closed: boolean; cover: boolean; sessions: SessionView[]; reminds: boolean;
};

let chosen: string | null = null;
let place: string | null = null;
/** The experience being changed; null is a new one. */
export const experienceChanging = changes<ExperienceView>('explore.edit', idPrefixes.experience);

export const chosenExperience = (): string | null => chosen;
keepsThing('explore.experience', oneThing(idPrefixes.experience, chosenExperience, (id) => (chosen = id)));
export function openExperience(nav: Navigate, id: string): void {
  chosen = id;
  nav.open('explore.experience');
}
/** YuhExplore, showing what is hosted from one place (a country page), or everywhere. */
export function openExplore(nav: Navigate, from: string | null = null): void {
  place = from;
  nav.open('explore.home');
}
/** The place a country page asked for, once. */
export function placeAsked(): string | null {
  const p = place;
  place = null;
  return p;
}
export function editExperience(nav: Navigate, x: ExperienceView | null): void {
  experienceChanging.choose(x);
  nav.open('explore.edit');
}
