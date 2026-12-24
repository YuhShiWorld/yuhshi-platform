/**
 * Hand-offs between World and Discover (MVP2): the place a YuhAtlas page shows, and the filters YuhMeet opens with when
 * reached from a country page or YuhLingo. Each is taken once.
 */
let place: string | null = null;
export function choosePlace(code: string): void {
  place = code;
}
export function chosenPlace(): string | null {
  return place;
}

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
