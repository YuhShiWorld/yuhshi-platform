/** YuhEvents' public pages (registers/events.v1.json publicPages): addresses, the calendar file and what is never shown. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stepFor } from '../lib/addresses';
import { priceLine } from '../components/Events';
import { calendarFile, eventIdFrom, eventPath, slugOf, type PublicEvent } from '../lib/events';

const e: PublicEvent = { id: 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2', title: 'Language café: Twi, Sunday edition!', about: 'Practise Twi; bring a friend, a song and questions.', topic: 'language', place: 'GH', language: 'tw', startsAt: '2027-01-10T15:00:00.000Z', minutes: 90, live: false, ended: false, priceCents: null, host: { username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH' } };

describe('YuhEvents public pages', () => {
  it('gives each event one lower-case address and reads the event back from it', () => {
    expect(slugOf(e.title)).toBe('language-cafe-twi-sunday-edition');
    const path = eventPath(e, 'en');
    expect(path).toBe('/en/events/language-cafe-twi-sunday-edition-01jdx4q2m8n5p6r7s8t9v0w1y2');
    expect(eventIdFrom(path.split('/').pop()!)).toBe(e.id);
    expect(eventIdFrom('no-id-here')).toBeNull();
    expect(stepFor(path, '')).toBeNull();
    expect(stepFor('/events', '')).toEqual({ redirect: '/en/events', status: 302 });
  });

  it('makes an Add to calendar file in UTC with the page address and nothing about the reader', () => {
    const ics = calendarFile(e, 'https://yuhshi.com/en/events/x', new Date('2026-12-18T10:00:00Z'));
    expect(ics).toContain('DTSTART:20270110T150000Z');
    expect(ics).toContain('DTEND:20270110T163000Z');
    expect(ics).toContain('SUMMARY:Language café: Twi\\, Sunday edition!');
    expect(ics).toContain('Practise Twi\\; bring a friend\\, a song and questions.');
    expect(ics).toContain('URL:https://yuhshi.com/en/events/x');
    expect(ics.endsWith('\r\n')).toBe(true);
  });

  it('says what a ticket costs, or that it is free', () => {
    expect(priceLine(e, 'en')).toBe('Free');
    expect(priceLine({ ...e, priceCents: 1200 }, 'en')).toBe('Ticket $12');
    expect(priceLine({ ...e, priceCents: 1250 }, 'en')).toBe('Ticket $12.50');
  });

  it('never shows a count or who is going', () => {
    for (const f of ['components/Events.tsx', 'app/[lang]/events/page.tsx', 'app/[lang]/events/[event]/page.tsx']) {
      const src = readFileSync(resolve(__dirname, '..', f), 'utf8');
      expect(src).not.toMatch(/\bgoing\.length|counts|attended|people going/);
    }
  });
});
