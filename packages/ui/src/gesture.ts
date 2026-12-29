import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { parts } from '@yuhshi/tokens';

/**
 * One gesture setting for the whole of YuhShi (owner, 2026-12-10: "as sensitive as that of YouTube … applied to all
 * screen gestures where applicable"). Every swipe and drag ends here, with the numbers in `parts.gesture`.
 */
const G = parts.gesture;

/** The distance that completes a drag on an item of this size: 20% of it, at most 120 points. */
export function gestureDistance(size: number): number {
  return Math.min(Math.max(0, size) * G.share, G.maxDistance);
}

/**
 * Whether a released drag completes (closes, goes to the next or the previous) or springs back.
 * `delta` and `velocity` are measured in the gesture's own direction (positive = towards completing it);
 * `size` is the item's size along that direction.
 */
export function gestureEnd(g: { delta: number; velocity: number; size: number }): 'complete' | 'back' {
  if (g.velocity >= G.flick) return 'complete';
  if (g.velocity <= -G.flick) return 'back';
  return g.delta >= gestureDistance(g.size) ? 'complete' : 'back';
}

/** Whether a move has started a gesture along this axis: past 6 points, and mostly in that direction. */
export function gestureStarts(along: number, across: number): boolean {
  return Math.abs(along) > G.start && Math.abs(along) > Math.abs(across) * G.axisRatio;
}

/** What the device can do (owner, 2026-12-10). */
export interface InputKind {
  web: boolean;
  tv: boolean;
  /** Web: `(any-pointer: fine)` matches (a mouse or trackpad is present). */
  finePointer: boolean;
  /** Web: `(pointer: coarse)` matches (the main pointer is a finger). */
  coarsePointer: boolean;
  /** The person is using the keyboard (the last input was a key, not a pointer). */
  keyboard: boolean;
}

/**
 * Buttons show only where gestures aren't possible (owner, 2026-12-10, every YuhShi app and site): a computer with a
 * mouse or trackpad and no touch as its main pointer, a TV, or keyboard use. Phones and tablets swipe.
 */
export function showsGestureButtons(d: InputKind): boolean {
  if (d.tv || d.keyboard) return true;
  if (!d.web) return false;
  return d.finePointer && !d.coarsePointer;
}

/** Is this where words are typed (a text box, a text area, an editable part)? */
export function writingIn(target: unknown): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean; type?: string } | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA') return true;
  return tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range', 'file', 'color'].includes(String(el.type ?? 'text'));
}

let lastInput: 'pointer' | 'keyboard' = 'pointer';
const inputListeners = new Set<() => void>();
let watching = false;
function watchInput() {
  if (watching || Platform.OS !== 'web' || typeof document === 'undefined') return;
  watching = true;
  const set = (v: 'pointer' | 'keyboard') => {
    if (lastInput === v) return;
    lastInput = v;
    inputListeners.forEach((l) => l());
  };
  // A key pressed after a tap wins over the tap's late switch back.
  const waiting = new Set<ReturnType<typeof setTimeout>>();
  document.addEventListener(
    'keydown',
    (e) => {
      // Words typed into a box are writing, not finding one's way by keys: a phone's own keyboard sends Space, Enter
      // and the arrows too, and counting them brought the Close button and the other no-touch buttons onto a phone
      // after a comment was typed, so the section no longer stood as it did before (owner, 2026-12-23). Tab and
      // Escape still count there: no on-screen keyboard sends them.
      if (writingIn(e.target) && e.key !== 'Tab' && e.key !== 'Escape') return;
      if (['Tab', 'Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) {
        waiting.forEach(clearTimeout);
        waiting.clear();
        set('keyboard');
      }
    },
    true,
  );
  // Back to pointer once the press is over, never on the way down: the layout changes with it (the swipe hint shows,
  // the arrows go), and a change between down and up moves the button from under the finger or the mouse, so the
  // press is lost (a touch laptop or a tablet with a keyboard, after the arrow keys). A tap or a click switches just
  // after it lands; a swipe or a drag, which has no click, a moment after it ends.
  const later = (ms: number) => () => {
    const t = setTimeout(() => { waiting.delete(t); set('pointer'); }, ms);
    waiting.add(t);
  };
  // Enter or Space on a button makes a click too (`detail` 0): that is still the keyboard, and the buttons it needs stay.
  document.addEventListener('click', (e) => { if (e.detail !== 0) later(0)(); }, true);
  document.addEventListener('pointerup', later(G.pointerSettleMs), true);
  document.addEventListener('pointercancel', later(0), true);
}

function media(q: string): boolean {
  return Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
}

/** The one input check every screen uses (sheets, the player, full-screen views). */
export function useInputKind(): InputKind & { buttons: boolean } {
  const [, tick] = useState(0);
  useEffect(() => {
    watchInput();
    const l = () => tick((n) => n + 1);
    inputListeners.add(l);
    return () => void inputListeners.delete(l);
  }, []);
  const d: InputKind = {
    web: Platform.OS === 'web',
    tv: Platform.isTV === true,
    finePointer: media('(any-pointer: fine)'),
    coarsePointer: media('(pointer: coarse)'),
    keyboard: lastInput === 'keyboard',
  };
  return { ...d, buttons: showsGestureButtons(d) };
}
