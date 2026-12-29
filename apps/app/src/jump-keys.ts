/** Ctrl or Command and K opens Search from anywhere; ? says what this screen is for. */
import { useEffect } from 'react';
import { Platform as RNPlatform } from 'react-native';
import { writingIn } from '@yuhshi/ui';

/**
 * Search (owner, 2026-12-03: the search circle at the top right of every main screen and the viewer), also opened
 * with Ctrl+K or ⌘K (L16 section 10): screens by name in the person's language, and countries, each opening a set
 * of videos from there. Esc closes it and never counts toward Quick hide. People, videos and apps come from the server
 * (`SearchResults`; blocked people never show, and finding someone never opens a message).
 */
export function useJumpKeys(open: () => void, about?: () => void) {
  useEffect(() => {
    if (RNPlatform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open();
      } else if (about && e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !writingIn(e.target) && !document.querySelector('[aria-modal="true"], video')) about();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, about]);
}
