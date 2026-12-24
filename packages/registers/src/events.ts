// YuhEvents (MVP2, owner 2026-12-16; registers/events.v1.json): online events with registration, the reader's own
// time zone, reminders, attendance and an event room.
import eventsRegister from '../../../registers/events.v1.json';

export const events = eventsRegister;

export type EventAudience = (typeof eventsRegister.audiences)[number];
export type EventTopic = (typeof eventsRegister.topics)[number];
export type ReminderId = (typeof eventsRegister.reminders)[number]['id'];

const MIN = 60_000;

/** How many people can go: the free room, or the larger one with YuhAddon Event Extras. */
export function capacityFor(extras: boolean): number {
  return extras ? eventsRegister.capacity.withEventExtras : eventsRegister.capacity.free;
}

/** When the host can open the room: from hostOpensMinutesBefore the start until the planned end plus the grace time. */
export function canOpen(o: { startsAt: Date; minutes: number; now: Date }): boolean {
  const from = o.startsAt.getTime() - eventsRegister.hostOpensMinutesBefore * MIN;
  return o.now.getTime() >= from && o.now.getTime() <= endsBy(o).getTime();
}

/** The latest an event can still be running: the planned end plus the grace time. */
export function endsBy(o: { startsAt: Date; minutes: number }): Date {
  return new Date(o.startsAt.getTime() + (o.minutes + eventsRegister.graceMinutesAfter) * MIN);
}

/** Whether a start time is allowed: at least a few minutes ahead and at most startsAtMostDaysAhead days ahead. */
export function startAllowed(startsAt: Date, now: Date): boolean {
  const t = startsAt.getTime();
  return t >= now.getTime() + eventsRegister.startsAtLeastMinutesAhead * MIN && t <= now.getTime() + eventsRegister.startsAtMostDaysAhead * 1440 * MIN;
}

/** The reminders now due for someone going, newest first never repeated: those whose time has come and aren't sent. */
export function remindersDue(o: { startsAt: Date; now: Date; sent: readonly string[] }): ReminderId[] {
  const left = (o.startsAt.getTime() - o.now.getTime()) / MIN;
  if (left <= 0) return [];
  const due = eventsRegister.reminders.filter((r) => left <= r.minutesBefore && !o.sent.includes(r.id));
  // Only the closest one goes out: someone who signs up 5 minutes before gets "soon", never "tomorrow" as well.
  const closest = due.sort((a, b) => a.minutesBefore - b.minutesBefore)[0];
  return closest ? [closest.id as ReminderId] : [];
}

/** The host's price for a ticket, from what they typed: null for free, or why it can't be used. */
export function ticketPrice(cents: unknown): { cents: number | null } | 'invalid' {
  if (cents === null || cents === undefined || cents === 0) return { cents: null };
  const { minCents, maxCents } = eventsRegister.tickets;
  return Number.isInteger(cents) && (cents as number) >= minCents && (cents as number) <= maxCents ? { cents: cents as number } : 'invalid';
}

/** Until when giving a ticket up brings all the money back. */
export const ticketBackUntil = (startsAt: Date): Date => new Date(startsAt.getTime() - eventsRegister.tickets.moneyBackHoursBefore * 60 * MIN);

/** Tickets are sold until the planned end, also while the event is live. */
export const ticketsOnSale = (o: { startsAt: Date; minutes: number; now: Date }): boolean => o.now.getTime() < o.startsAt.getTime() + o.minutes * MIN;
