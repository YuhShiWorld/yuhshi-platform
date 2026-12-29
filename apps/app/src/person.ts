/**
 * The door to a person's profile (registers/profile-modes.v1.json; owner, 2026-12-29: "At any point you click a
 * profile, it should take you to that users profile"). Any place opens it with their id or their @username; the shell
 * listens. Someone new to it uses `PersonDoor`, which looks like nothing and does this.
 */
import { useSyncExternalStore } from 'react';
import type { PartFor, ProfilePart, ProfileReason, Writing } from '@yuhshi/registers/profile-modes';
import type { ChatPerson } from './chat';
import { keepsThing } from './thing-address';

export type Away = { until: string | null; reason: ProfileReason | null };
export interface ProfileView {
  person: ChatPerson & { nameScript?: string | null; previousUsername?: string | null; changedName?: boolean; pronunciation?: boolean };
  self: boolean; private: boolean; closed: boolean; state: 'here' | 'away' | 'hidden'; away: Away | null;
  keepsUp: boolean; withYou: boolean; asked: boolean; asksYou: boolean;
  write: Writing; call: boolean; languages: string[]; lists: boolean; collections: boolean; videos: boolean;
}
export type PartChoice = Record<ProfilePart, PartFor>;

/** An id ("usr_…") or a username. */
let who: string | null = null;
const subs = new Set<() => void>();
const set = (next: string) => {
  if (next === who) return;
  who = next;
  subs.forEach((f) => f());
};
const ID = /^usr_[A-Za-z0-9]{1,40}$/;
const NAME = /^[a-z0-9._]{2,30}$/i;
keepsThing('discover.person', {
  get: (): Record<string, string> | null => (!who ? null : ID.test(who) ? { id: who } : { name: who }),
  set: (words) => {
    const [id, name] = [words.get('id'), words.get('name')?.replace(/^@/, '')];
    if (id && ID.test(id)) set(id);
    else if (name && NAME.test(name)) set(name);
  },
});
export const usePerson = (): string | null => useSyncExternalStore((f) => { subs.add(f); return () => void subs.delete(f); }, () => who, () => who);

let go: (() => void) | null = null;
export function openPerson(person: { userId?: string | null | undefined; username?: string | null | undefined }): void {
  const next = person.userId && ID.test(person.userId) ? person.userId : person.username?.replace(/^@/, '');
  if (!next) return;
  set(next);
  go?.();
}
export function onPerson(open: () => void): () => void {
  go = open;
  return () => {
    if (go === open) go = null;
  };
}

/** People who were asked and have not answered yet: Keep up says Asked for them, wherever it stands. */
let asked: ReadonlySet<string> = new Set();
const askedSubs = new Set<() => void>();
export function markAsked(userId: string, on: boolean): void {
  if (asked.has(userId) === on) return;
  const next = new Set(asked);
  if (on) next.add(userId);
  else next.delete(userId);
  asked = next;
  askedSubs.forEach((f) => f());
}
export const useAsked = (userId: string | null | undefined): boolean => useSyncExternalStore((f) => { askedSubs.add(f); return () => void askedSubs.delete(f); }, () => !!userId && asked.has(userId), () => false);
