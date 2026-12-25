import { ORIGIN, siteFolder } from '@yuhshi/registers';
import { publicFetch } from './addresses';

/**
 * YuhEvents' public pages (registers/events.v1.json publicPages): only events their host made public, never a count or
 * who is going. Addresses are /events/{title}-{id}, lower case like every address on yuhshi.com.
 */
export type PublicEvent = {
  id: string;
  title: string;
  about: string | null;
  topic: string;
  place: string | null;
  language: string | null;
  startsAt: string;
  minutes: number;
  live: boolean;
  ended: boolean;
  /** The host's price for a ticket in US cents; null when it is free. */
  priceCents: number | null;
  host: { username: string | null; displayName: string | null; country: string | null } | null;
};

export const eventList = (q: { place?: string; topic?: string; shop?: string }) => {
  const params = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''));
  return publicFetch<{ events: PublicEvent[] }>(`/v1/public/events${params.size ? `?${params}` : ''}`);
};
export const eventOne = (id: string) => publicFetch<{ event: PublicEvent }>(`/v1/public/events/${encodeURIComponent(id)}`);

const ULID = /([0-9a-hjkmnp-tv-z]{26})$/;
/** The event's id from the last part of its address. */
export function eventIdFrom(segment: string): string | null {
  const m = ULID.exec(segment);
  return m ? `yev_${m[1]!.toUpperCase()}` : null;
}
/** Words of a title for its address: lower case, letters and numbers joined by hyphens, at most six words. */
export function slugOf(title: string): string {
  const words = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.slice(0, 6).join('-') || 'event';
}
export const eventPath = (e: Pick<PublicEvent, 'id' | 'title'>, lang: string) => `${siteFolder(lang)}/events/${slugOf(e.title)}-${e.id.replace(/^yev_/, '').toLowerCase()}`;
/** The event in the YuhShi app, where going, reminders and the room are. */
export const inApp = (e: Pick<PublicEvent, 'id'>) => `https://app.${new URL(ORIGIN).host}/world/events/event?id=${e.id}`;

const ics = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** An Add to calendar file: the time in UTC, the page's address, nothing about the reader. */
export function calendarFile(e: PublicEvent, url: string, now: Date): string {
  const start = new Date(e.startsAt);
  const end = new Date(start.getTime() + e.minutes * 60_000);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CruxOmni Group//YuhShi YuhEvents//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.id}@yuhshi.com`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${ics(e.title)}`,
    `DESCRIPTION:${ics(`${e.about ? `${e.about}\n\n` : ''}Online on YuhShi: ${url}`)}`,
    `URL:${url}`,
    'LOCATION:YuhShi (online)',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}
