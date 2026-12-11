import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useKeyboardTop } from '@yuhshi/ui';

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
    const read = () => setWeb(typingOnTouch());
    // focusout fires before the next field takes focus, so read once the move has settled.
    const later = () => setTimeout(read, 0);
    document.addEventListener('focusin', read);
    document.addEventListener('focusout', later);
    read();
    return () => {
      document.removeEventListener('focusin', read);
      document.removeEventListener('focusout', later);
    };
  }, []);
  return top !== null || web;
}
