/** Other calendars beside the usual date (registers/calendars.v1.json). */
import data from '../../../registers/calendars.v1.json';

export const calendars = data;
export type CalendarId = 'buddhist' | 'ethiopic' | 'hebrew' | 'hijri' | 'persian';
/** `place`: the one the person's place uses, if any. */
export type CalendarChoice = 'place' | 'none' | CalendarId;
export const CALENDAR_IDS = data.calendars.map((c) => c.id) as CalendarId[];

export const calendarOfPlace = (country: string | null): CalendarId | null => (data.calendars.find((c) => country !== null && c.places.includes(country))?.id as CalendarId | undefined) ?? null;

/** The name `Intl` knows the shown calendar by; null for the usual date alone. */
export function calendarShown(choice: CalendarChoice | undefined, country: string | null): string | null {
  const id = !choice || choice === 'place' ? calendarOfPlace(country) : choice === 'none' ? null : choice;
  return data.calendars.find((c) => c.id === id)?.intl ?? null;
}
