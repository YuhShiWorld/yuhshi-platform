/**
 * Shared addresses that open in the app: a video, a YuhYarn, a person, a person's list ("Open in YuhShi" on yuhshi.com, and
 * the links people send). They are not screens of their own; SharedLinkHost opens what they name over YuhHome.
 */
import { readAddress } from '@yuhshi/registers/links';

export type SharedLink = { kind: 'glint' | 'drop' | 'set' | 'yarn' | 'live'; code: string } | { kind: 'list'; code: string } | { kind: 'person'; username: string };

export function sharedLink(path: string): SharedLink | null {
  const person = /^\/@([a-z0-9._]{2,30})(?:\/lists\/([a-z0-9]{8,16}))?\/?$/i.exec(path.replace(/^\/%40/, '/@'));
  if (person) return person[2] ? { kind: 'list', code: person[2].toLowerCase() } : { kind: 'person', username: person[1]!.toLowerCase() };
  const at = readAddress(path);
  return at && (at.kind === 'glint' || at.kind === 'drop' || at.kind === 'set' || at.kind === 'yarn' || at.kind === 'live') && path.split('/').filter(Boolean).length === 2 ? { kind: at.kind, code: at.code } : null;
}

let waiting: SharedLink | null = null;
let heard: (() => void) | null = null;
export function openShared(l: SharedLink): void {
  waiting = l;
  heard?.();
}
export function sharedWaiting(): SharedLink | null {
  return waiting;
}
export function sharedDone(): void {
  waiting = null;
}
export function onShared(f: () => void): () => void {
  heard = f;
  return () => void (heard === f && (heard = null));
}
