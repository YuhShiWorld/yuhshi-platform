/** Opening a YuhEvent from anywhere, without loading its screens first (YuhEvents, an ad for an event). */
import { keepsThing, oneThing } from './thing-address';
import type { EventAudience } from '@yuhshi/registers/events';
import type { TicketFacts } from './components/EventTickets';
import type { Navigate } from './screens/Shell';

export type EventView = {
  id: string;
  title: string;
  about: string | null;
  topic: string;
  place: string | null;
  language: string | null;
  startsAt: string;
  minutes: number;
  audience: EventAudience | 'space';
  spaceId: string | null;
  host: { userId: string; username: string | null; displayName: string | null; country: string | null } | null;
  youAreHost: boolean;
  youAreGoing: boolean;
  full: boolean;
  live: boolean;
  canOpen: boolean;
  cancelled: boolean;
  ended: boolean;
  removed: boolean;
  counts: { going: number; attended: number; capacity: number } | null;
  /** A cover chosen by the host (owner, 2026-12-19); only whether there is one. */
  cover?: boolean;
} & Pick<TicketFacts, 'priceCents' | 'ticket' | 'sales' | 'record' | 'extras' | 'recording'>;

// The event a screen shows (one at a time, like the YuhAtlas place).
let chosenEvent: string | null = null;
export function openEvent(nav: Navigate, id: string): void {
  chosenEvent = id;
  nav.open('world.event');
}
export const chooseEvent = (id: string): void => void (chosenEvent = id);
export function chosenEventId(): string | null {
  return chosenEvent;
}

keepsThing('world.event', oneThing('yev', chosenEventId, chooseEvent));

/** When it starts, on this device's own clock and time zone ("Sat 20 Dec, 19:00"). */
export function eventWhen(w: { date: (d: Date | string, o?: Intl.DateTimeFormatOptions) => string }, startsAt: string): string {
  return w.date(startsAt, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
