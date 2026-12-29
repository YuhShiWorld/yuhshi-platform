/** A profile's modes in words (registers/profile-modes.v1.json): the same on the page, in Settings and in YuhChat. */
import type { WordKey, Words } from '@yuhshi/i18n';
import type { ProfileMode, ProfileState } from '@yuhshi/registers/profile-modes';
import type { ChatPerson } from './chat';
import type { Away } from './person';

export interface MyMode {
  mode: ProfileMode;
  state: ProfileState;
  reach: ChatPerson[];
  asks: { person: ChatPerson; at: string }[];
}
/** "Friday 2 January, 18:00", or only the time when it is today, on the reader's own clock. */
export function untilWords(w: Words, until: string): string {
  const at = new Date(until);
  const today = at.toDateString() === new Date().toDateString();
  return w.date(at, today ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
}
export function awayWords(w: Words, a: Away, name: string): string {
  const line = a.until ? w.t('person.awayUntil', { name, when: untilWords(w, a.until) }) : w.t('person.away', { name });
  return [line, a.reason ? w.t(`pmode.reason.${a.reason}` as WordKey) : null].filter(Boolean).join(' · ');
}
