/** What YuhExplore's screens tell each other: which experience is open, the place asked for, and the one being changed. */
import { addressNow } from './address-now';
import { isId } from '@yuhshi/contracts';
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
export let editingExperience: ExperienceView | null = null;

export function chosenExperience(): string | null {
  if (chosen) return chosen;
  const at = addressNow();
  if (!at) return null;
  const id = new URLSearchParams(at.search).get('id');
  return id && isId(id, 'experience') ? id : null;
}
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
  editingExperience = x;
  nav.open('explore.edit');
}
