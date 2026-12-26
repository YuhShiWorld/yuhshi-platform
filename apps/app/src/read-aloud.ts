/**
 * Listen to this screen (registers/screen-help.v1.json listen): the words on the screen read in order with the device's own
 * voice. Browsers now; the phone apps get it with their device builds. Nothing leaves the device.
 */
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { screenHelp } from '@yuhshi/registers/screen-help';

type State = { on: boolean; paused: boolean; speed: number; noVoice: boolean };
let state: State = { on: false, paused: false, speed: 1, noVoice: false };
let parts: Array<{ el: HTMLElement; words: string; lang: string }> = [];
let at = 0;
let turn = 0;
let marked: { el: HTMLElement; was: string } | null = null;
const listeners = new Set<() => void>();
const set = (s: Partial<State>) => {
  state = { ...state, ...s };
  listeners.forEach((f) => f());
};

export const canListen = (): boolean => Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function';
export const useReading = (): State => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => state, () => state);

const shown = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[aria-hidden="true"], input, textarea, select, [contenteditable="true"], [data-unread]');
/** What is read: each piece of words once, in the order of the page, with the language it is written in. */
export function wordsOf(root: HTMLElement, lang: string): typeof parts {
  const out: typeof parts = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let last: HTMLElement | null = null;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const words = (n.textContent ?? '').replace(/[\u00AD\u200B\u2060]/g, '').trim();
    const el = n.parentElement;
    if (!el || !/[\p{L}\p{N}]/u.test(words) || !shown(el)) continue;
    // Words split over several pieces of one line (a link inside a sentence) are said together.
    let block: HTMLElement = el;
    while (block.parentElement && block !== root && getComputedStyle(block).display.startsWith('inline')) block = block.parentElement;
    const own = el.closest('[lang]')?.getAttribute('lang') ?? lang;
    const before = out[out.length - 1];
    if (before && last === block && before.lang === own) before.words += ` ${words}`;
    else out.push({ el: block, words, lang: own });
    last = block;
  }
  return out;
}

function mark(el: HTMLElement | null) {
  if (marked) marked.el.style.boxShadow = marked.was;
  marked = el ? { el, was: el.style.boxShadow } : null;
  if (!el) return;
  // A line in the words' own colour at their start: seen in both themes and never moving anything.
  el.style.boxShadow = `${getComputedStyle(el).direction === 'rtl' ? '' : '-'}6px 0 0 -3px currentColor`;
  const q = el.getBoundingClientRect();
  if (q.top < 80 || q.bottom > window.innerHeight - 160) el.scrollIntoView({ block: 'center' });
}
function say() {
  const mine = ++turn;
  speechSynthesis.cancel();
  while (at < parts.length && !parts[at]!.el.isConnected) at++;
  const p = parts[at];
  if (!p) return stopReading();
  const u = new SpeechSynthesisUtterance(p.words);
  u.lang = p.lang;
  u.rate = state.speed;
  u.onend = () => {
    if (mine !== turn || state.paused) return;
    at++;
    say();
  };
  u.onerror = (e) => {
    if (mine !== turn || e.error === 'interrupted' || e.error === 'canceled') return;
    stopReading();
    set({ noVoice: true });
  };
  mark(p.el);
  speechSynthesis.speak(u);
}

export function startReading(lang: string): void {
  if (!canListen()) return;
  const root = [...document.querySelectorAll<HTMLElement>('[role="main"]')].find(shown);
  if (!root) return;
  const top = (el: HTMLElement) => el.closest('[data-part="top-bar"], [role="tablist"], [role="navigation"]');
  parts = wordsOf(root, lang).filter((p) => !top(p.el));
  at = 0;
  set({ on: true, paused: false, noVoice: false });
  say();
}
export function stopReading(): void {
  turn++;
  if (canListen()) speechSynthesis.cancel();
  mark(null);
  parts = [];
  if (state.on) set({ on: false, paused: false });
}
/** Stopping and saying the piece again works in every browser; pausing a voice does not (Android). */
export function pauseReading(): void {
  if (state.paused) {
    set({ paused: false });
    return say();
  }
  turn++;
  speechSynthesis.cancel();
  set({ paused: true });
}
export function backALittle(): void {
  at = Math.max(0, at - 1);
  if (state.paused) mark(parts[at]?.el ?? null);
  else say();
}
export function nextSpeed(): void {
  const s = screenHelp.listen.speeds;
  set({ speed: s[(s.indexOf(state.speed) + 1) % s.length]! });
  if (state.on && !state.paused) say();
}
export const hideNoVoice = () => set({ noVoice: false });
