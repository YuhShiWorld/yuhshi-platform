/**
 * Hand-offs between World and Discover (MVP2): the place a YuhAtlas page shows, and the filters YuhMeet opens with when
 * reached from a country page or YuhLingo. Each is taken once.
 */
import { keepsThing } from './thing-address';

let place: string | null = null;
export function choosePlace(code: string): void {
  place = code;
}
export function chosenPlace(): string | null {
  return place;
}

keepsThing('world.country', { get: () => (place ? { id: place } : null), set: (words) => void (/^[A-Z]{2}$/.test(words.get('id') ?? '') && (place = words.get('id'))) });

export type MeetFilter = { country?: string; language?: string; interest?: string };
let meetFilter: MeetFilter | null = null;
export function openMeetWith(f: MeetFilter): void {
  meetFilter = f;
}
export function meetFilterAsked(): MeetFilter {
  return meetFilter ?? {};
}
export function takeMeetFilter(): MeetFilter {
  const f = meetFilter ?? {};
  meetFilter = null;
  return f;
}
