/** Which conversation with YuhShi is open, and how a new one starts (registers/support.v1.json; build session M1). */
import { keepsThing, oneThing } from './thing-address';
import type { Navigate } from './screens/Shell';

let openId: string | null = null;
keepsThing('profile.support.case', oneThing('[a-z]{3}', () => openId, (id) => (openId = id)));
/** `follows`: a new conversation after an old one that can't be reopened any more. */
let start: { topic?: string; words?: string; follows?: string } = {};
const listeners = new Set<() => void>();
export const supportCase = () => openId;
export function onSupportCase(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export function openCase(nav: Navigate, id: string): void {
  openId = id;
  listeners.forEach((l) => l());
  nav.open('profile.support.case');
}
/** Opens "Write to us", filled in if something is known; the person checks it and sends it. */
export function writeToSupport(nav: Navigate, with_: { topic?: string; words?: string; follows?: string } = {}): void {
  start = with_;
  nav.open('profile.support.write');
}
/** Read while the screen is drawn, used up once it stands (`useTaken`). */
export function startAsked(): { topic?: string; words?: string; follows?: string } {
  return start;
}
export function takeStart(): { topic?: string; words?: string; follows?: string } {
  const s = start;
  start = {};
  return s;
}
