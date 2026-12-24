// YuhEvents rules (MVP2, owner 2026-12-16; registers/events.v1.json).
import { describe, expect, it } from 'vitest';
import { canOpen, capacityFor, endsBy, events, remindersDue, startAllowed, ticketBackUntil, ticketPrice, ticketsOnSale } from '../src/events';

const at = (iso: string) => new Date(iso);

describe('YuhEvents', () => {
  it('free events for 100 people; Event Extras 1,000; tickets, of which the host keeps 90%', () => {
    expect(capacityFor(false)).toBe(100);
    expect(capacityFor(true)).toBe(1000);
    expect(events.tickets.paid).toBe(true);
    expect(events.stageMax).toBe(10);
    expect(events.defaultAudience).toBe('keep-ups');
  });

  it('the host opens the room from 15 minutes before until an hour after the planned end', () => {
    const startsAt = at('2026-12-20T18:00:00Z');
    expect(canOpen({ startsAt, minutes: 60, now: at('2026-12-20T17:44:00Z') })).toBe(false);
    expect(canOpen({ startsAt, minutes: 60, now: at('2026-12-20T17:45:00Z') })).toBe(true);
    expect(canOpen({ startsAt, minutes: 60, now: at('2026-12-20T20:00:00Z') })).toBe(true);
    expect(canOpen({ startsAt, minutes: 60, now: at('2026-12-20T20:01:00Z') })).toBe(false);
    expect(endsBy({ startsAt, minutes: 60 }).toISOString()).toBe('2026-12-20T20:00:00.000Z');
  });

  it('starts at least 10 minutes and at most 90 days ahead', () => {
    const now = at('2026-12-16T12:00:00Z');
    expect(startAllowed(at('2026-12-16T12:09:00Z'), now)).toBe(false);
    expect(startAllowed(at('2026-12-16T12:10:00Z'), now)).toBe(true);
    expect(startAllowed(at('2027-03-17T12:00:00Z'), now)).toBe(false);
  });

  it('sends only the closest reminder due, each once', () => {
    const startsAt = at('2026-12-20T18:00:00Z');
    expect(remindersDue({ startsAt, now: at('2026-12-18T18:00:00Z'), sent: [] })).toEqual([]);
    expect(remindersDue({ startsAt, now: at('2026-12-19T19:00:00Z'), sent: [] })).toEqual(['day']);
    expect(remindersDue({ startsAt, now: at('2026-12-19T19:00:00Z'), sent: ['day'] })).toEqual([]);
    expect(remindersDue({ startsAt, now: at('2026-12-20T17:55:00Z'), sent: ['day'] })).toEqual(['soon']);
    // Signed up 5 minutes before: only "soon", never a day-before reminder after the fact.
    expect(remindersDue({ startsAt, now: at('2026-12-20T17:55:00Z'), sent: [] })).toEqual(['soon']);
    expect(remindersDue({ startsAt, now: at('2026-12-20T18:01:00Z'), sent: [] })).toEqual([]);
  });

  it('tickets cost US$1 to US$500, or nothing', () => {
    expect(ticketPrice(null)).toEqual({ cents: null });
    expect(ticketPrice(0)).toEqual({ cents: null });
    expect(ticketPrice(100)).toEqual({ cents: 100 });
    expect(ticketPrice(50000)).toEqual({ cents: 50000 });
    for (const bad of [99, 50001, 12.5, '500', NaN, -100]) expect(ticketPrice(bad)).toBe('invalid');
  });

  it('the money comes back until 24 hours before, and tickets are sold until the planned end', () => {
    const startsAt = at('2026-12-20T18:00:00Z');
    expect(ticketBackUntil(startsAt).toISOString()).toBe('2026-12-19T18:00:00.000Z');
    expect(ticketsOnSale({ startsAt, minutes: 60, now: at('2026-12-20T18:59:00Z') })).toBe(true);
    expect(ticketsOnSale({ startsAt, minutes: 60, now: at('2026-12-20T19:00:00Z') })).toBe(false);
  });
});
