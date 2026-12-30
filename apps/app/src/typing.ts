import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useKeyboardTop } from '@yuhshi/ui';

/** How long the bar waits after the field lets go before it comes back. */
export const SETTLE_MS = 400;

const TEXT_INPUTS = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', '']);

/** Whether someone is typing in a field on a page whose main pointer is a finger (so a keyboard is on screen). */
export function typingOnTouch(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  if (!window.matchMedia?.('(pointer: coarse)')?.matches) return false;
  const a = document.activeElement as HTMLElement | null;
  if (!a) return false;
  if (a.isContentEditable || a.tagName === 'TEXTAREA') return true;
  return a.tagName === 'INPUT' && TEXT_INPUTS.has(((a as HTMLInputElement).getAttribute('type') ?? '').toLowerCase());
}

/**
 * Whether the keyboard is up. Rule 24 (owner, 2026-12-11): the app's bottom bar steps aside while people type, so the
 * docked writing bar (its attach tools and Send) sits straight on the keyboard. Phones' browsers often shrink the page
 * for the keyboard rather than drawing over it, so a focused field on a touch screen counts too.
 */
export function useKeyboardOpen(): boolean {
  const top = useKeyboardTop();
  const [web, setWeb] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(timer);
      setWeb(typingOnTouch());
    };
    // Pressing Send moves the focus from the field to Send before the press lands; bringing the bar back then would
    // move Send from under the finger. So the bar hides at once and comes back only once nothing has been typed in for
    // SETTLE_MS.
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, SETTLE_MS);
    };
    const read = () => (typingOnTouch() ? settle() : later());
    document.addEventListener('focusin', read);
    document.addEventListener('focusout', later);
    settle();
    return () => {
      clearTimeout(timer);
      document.removeEventListener('focusin', read);
      document.removeEventListener('focusout', later);
    };
  }, []);
  return top !== null || web;
}

/*
 * Rule 24 (owner, 2026-12-11: "the bottom bar should not be shown here as it should be replaced by the bar above it.
 * This should be applicable in both case where the keyboard is popped up or collapsed"): while a docked writing bar is
 * on screen (comments, YuhShi turns), it takes the bottom bar's place, keyboard up or down. Each writing bar says it is
 * there with useWritingBar(); the shell reads useWritingBarShown().
 */
let bars = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const shown = () => bars > 0;

/** Whether the tab a screen belongs to is the one shown: the others stay open behind it, with their writing bars. */
export const TabShown = createContext(true);

/** Call in a docked writing bar: while it is on screen, the app's bottom bar stays away. One in a tab behind doesn't count. */
export function useWritingBar(wanted = true): void {
  const on = useContext(TabShown) && wanted;
  useEffect(() => {
    if (!on) return;
    bars += 1;
    tell();
    return () => {
      bars -= 1;
      tell();
    };
  }, [on]);
}

/** Whether a docked writing bar is on screen, so the bottom bar gives it its place. */
export function useWritingBarShown(): boolean {
  return useSyncExternalStore(subscribe, shown, shown);
}
