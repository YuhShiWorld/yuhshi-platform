import register from '../../../registers/profile-modes.v1.json';
import { WEEKDAYS, type QuietSpan, type Weekday } from './push';

/** A person's profile, who may reach them, and its modes (registers/profile-modes.v1.json). */
export const profileModes = register;
export type ProfileState = 'here' | 'away' | 'hidden';
export type ProfileReason = 'resting' | 'studying' | 'travelling' | 'family' | 'working' | 'celebrating';
export type ProfilePart = 'country' | 'languages' | 'lists' | 'collections';
export type PartFor = 'everyone' | 'keep-ups' | 'me';
export type AwayLength = '1h' | '8h' | '1d' | '1w' | 'back' | 'day';
export type AwayWeek = QuietSpan & { days: Weekday[] };
export interface ProfileMode {
  private: boolean;
  state: ProfileState;
  /** When it ends by itself; null: until the person comes back. */
  until: string | null;
  reason: ProfileReason | null;
  /** The same hours every week, on the person's own clock. */
  week: AwayWeek | null;
  /** Who still comes through while away. */
  reach: string[];
  parts: Record<ProfilePart, PartFor>;
}
export const STATES = register.states as ProfileState[];
export const REASONS = register.reasons as ProfileReason[];
export const PARTS = register.parts as ProfilePart[];
export const LENGTHS = register.lengths.map((l) => l.id) as AwayLength[];
export const modeStart = (): ProfileMode => ({ private: false, state: 'here', until: null, reason: null, week: null, reach: [], parts: { country: 'everyone', languages: 'everyone', lists: 'everyone', collections: 'everyone' } });

/** When a length ends: a moment, null for "until I come back", or false when a day isn't chosen or can't be. */
export function endOf(length: AwayLength, now: Date, day?: string | null): string | null | false {
  const hours = register.lengths.find((l) => l.id === length)?.hours;
  if (hours) return new Date(now.getTime() + hours * 3_600_000).toISOString();
  if (length === 'back') return null;
  const at = day ? Date.parse(day) : NaN;
  return Number.isNaN(at) || at <= now.getTime() || at > now.getTime() + register.farthestDays * 86_400_000 ? false : new Date(at).toISOString();
}
const inWeek = (w: AwayWeek, clock: { weekday: string; hour: number }): boolean => {
  const d = clock.weekday as Weekday;
  const before = WEEKDAYS[(WEEKDAYS.indexOf(d) + 6) % 7]!;
  return w.from < w.to
    ? w.days.includes(d) && clock.hour >= w.from && clock.hour < w.to
    : (w.days.includes(d) && clock.hour >= w.from) || (w.days.includes(before) && clock.hour < w.to);
};
/** The state right now: what was chosen until it ends, else the weekly hours on the person's own clock. */
export function stateNow(m: Pick<ProfileMode, 'state' | 'until' | 'week'>, now: Date, clock: { weekday: string; hour: number }): ProfileState {
  if (m.state !== 'here' && (m.until === null || Date.parse(m.until) > now.getTime())) return m.state;
  return m.week && inWeek(m.week, clock) ? 'away' : 'here';
}
/** What of a profile someone sees: `self`, everything; `gone`, as if nobody were there; `closed`, only who they are. */
export type Look = 'self' | 'open' | 'closed' | 'gone';
export function lookOf(o: { self: boolean; blocked: boolean; state: ProfileState; private: boolean; keepsUp: boolean }): Look {
  if (o.self) return 'self';
  if (o.blocked || o.state === 'hidden') return 'gone';
  return o.private && !o.keepsUp ? 'closed' : 'open';
}
export const partShown = (p: PartFor, o: { self: boolean; keepsUp: boolean }): boolean => o.self || p === 'everyone' || (p === 'keep-ups' && o.keepsUp);
/** Whether someone may write now. `first`: one message as a request; `waiting`: it is sent and not answered; `answer`: theirs waits for an answer. */
export type Writing = 'yes' | 'first' | 'waiting' | 'answer' | 'no';
