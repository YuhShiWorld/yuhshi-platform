/**
 * The on-screen keyboard (owner, 2026-12-10: "the text field should stay above the keyboard area at all times it is
 * clicked so typing can be done easily ... across the entire YuhShi ecosystem ... across all devices").
 *
 * Phones and browsers treat the keyboard in two ways. Some make the page shorter (Android with "resize", Chrome and
 * Firefox on Android with `interactive-widget=resizes-content`); others draw the keyboard over the page and leave its
 * size alone (iOS, Safari, Android edge-to-edge, many in-app browsers). YuhShi does the same thing on all of them:
 *
 * 1. `KeyboardRoom` (the app's root and every Modal) ends its content where the keyboard starts, so nothing sits under it.
 * 2. `KeyboardScroll` (every scrolling area) brings the field being typed in back into view, `parts.keyboard.gap` clear
 *    of the keyboard and of its own edges, when the field is focused and again each time the keyboard or the layout moves.
 * 3. `TextField` and `HandleField` tell the nearest `KeyboardScroll` when they are focused (`useFieldReveal`).
 * 4. A search field and its suggestions sit in one `KeyboardGroup`: the field goes to the top of the room above the
 *    keyboard and the suggestions fill the rest (owner, 2026-12-11).
 * 5. Bottom bars (the tab bar, Create's mode strip) step aside while someone types on a touch screen (`KeyboardHides`),
 *    so what is typed in sits on the keyboard with `parts.keyboard.dock` clear, the same space as the docked writing
 *    bar of comments (owner, 2026-12-11: "should be same as that of the Comment ... through out the entire YuhShi
 *    ecosystem").
 *
 * 6. Some pages are never told about the keyboard: a page shown inside another app's window (the preview inside the
 *    Claude app, many in-app browsers) keeps its full size while the keyboard covers its bottom. There, from the moment
 *    a field is focused on a touch screen until it is left, YuhShi takes the keyboard to be where it is expected
 *    (`useKeyboardTop`), so the room still ends above it and nothing typed in, or suggested, is hidden under it (owner's
 *    screenshot, 2026-12-11: "The input field is cut ... I already established this as a rule over and over").
 *
 * It moves as the keyboard opens, not after (owner, 2026-12-11: "it should appear at the top of the keyboard the same
 * time with the Keyboard"): the field moves in the next frame, without an animation of its own, and on touch screens
 * it already makes room for the keyboard the moment it is focused, the size the keyboard had last time (or
 * `parts.keyboard.expectedShare` of the screen before any was seen), so it is in place as the keyboard rises.
 *
 * Rule "keyboard" in `registers/universal.v1.json`; `packages/ui/test/keyboard.test.tsx` refuses anything else.
 */
import { createContext, forwardRef, type ComponentRef, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Dimensions, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps, type ViewProps } from 'react-native';
import { parts } from '@yuhshi/tokens';

const K = parts.keyboard;

/**
 * How much of the bottom of a web page the keyboard covers, from the browser's visual viewport. A browser that makes
 * the page shorter reports nothing (the page already ends at the keyboard); pinch zoom and small bars are not a keyboard.
 */
export function keyboardInsetFromViewport(v: { innerHeight: number; height: number; offsetTop: number; scale?: number }): number {
  if (v.scale !== undefined && Math.abs(v.scale - 1) > 0.01) return 0;
  const inset = Math.round(v.innerHeight - (v.height + v.offsetTop));
  return inset >= K.minInset ? inset : 0;
}

/** How far a view reaches under the keyboard (its bottom and the keyboard's top in the same window coordinates). */
export function keyboardOverlap(viewBottom: number, keyboardTop: number | null): number {
  if (keyboardTop === null) return 0;
  const overlap = Math.round(viewBottom - keyboardTop);
  return overlap >= K.minInset ? overlap : 0;
}

/**
 * How far to scroll so a field sits inside the visible part of its scrolling area, `gap` clear of both edges: down when
 * it is under the keyboard or below the area, up when it is above. A field taller than the room keeps its top in view.
 */
export function revealDelta(g: { fieldTop: number; fieldBottom: number; viewTop: number; viewBottom: number; gap?: number }): number {
  const gap = g.gap ?? K.gap;
  const top = g.viewTop + gap;
  const bottom = g.viewBottom - gap;
  if (bottom <= top) return Math.round(g.fieldTop - g.viewTop);
  if (g.fieldBottom > bottom) return Math.round(Math.min(g.fieldBottom - bottom, g.fieldTop - top));
  if (g.fieldTop < top) return Math.round(g.fieldTop - top);
  return 0;
}

// One shared watch of the keyboard: where its top edge is, in window coordinates (null while it is down).
let keyboardTop: number | null = null;
// How tall the keyboard was the last time it opened, so the next field can make room for it before it arrives.
let lastInset: number | null = null;
// The page's height without a keyboard (web), at its width: a page made shorter while typing is a keyboard.
let fullHeight = 0;
let fullWidth = 0;
const listeners = new Set<() => void>();
let watching = false;

// The field the device has shown a keyboard for since it was focused: once one was seen, the device can be trusted
// for that field, and a keyboard it puts away (Android's back button) is away.
let seenFor: FieldRef | null = null;

function tellAll() {
  listeners.forEach((l) => l());
}

// When the person puts the keyboard away themselves (the phone's down arrow, Android's back button), typing is over:
// the field is left, so a writing bar folds back at once with it (owner, 2026-12-18: "Collapse the comment section with
// keyboard at every time ... through out the YuhShi ecosystem across all applicable devices and browsers").
let putAwayAt = 0;
/** Whether the keyboard was just put away by the person (a writing bar then folds at once, with no lingering tools). */
export function keyboardJustPutAway(): boolean {
  return Date.now() - putAwayAt < 600;
}
const putAwayListeners = new Set<() => void>();
// The field last put away: several signals (the page, the visible area, the field losing focus) say it once.
let putAwayField: FieldRef | null = null;
function oncePerField(): boolean {
  if (Date.now() - putAwayAt < 300 && putAwayField === typingField) return false;
  putAwayField = typingField;
  putAwayAt = Date.now();
  return true;
}
function keyboardPutAway() {
  if (!oncePerField()) return;
  leaveField();
  putAwayListeners.forEach((l) => l());
}

/**
 * A section opened to write in closes with the keyboard, as one unit (NEW UPDATE, owner 2026-12-18: "It should collapse
 * as one locked unit with the keyboard when that arrow down button is clicked ... for all applicable sections"): when
 * the person puts the keyboard away (the phone's down arrow, Android's back button) while typing in it, `onClose` runs.
 * Every signal a page gets is used: the browser's own keyboard report (VirtualKeyboard), the visible area growing back,
 * and the field losing focus while a keyboard was up. What was typed stays as a draft (the section keeps it).
 */
export function useCloseWithKeyboard(active: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!active) return;
    const l = () => close.current();
    putAwayListeners.add(l);
    return () => {
      putAwayListeners.delete(l);
    };
  }, [active]);
}

function set(next: number | null) {
  if (next !== null && typingField) seenFor = typingField;
  if (next === keyboardTop) return;
  const wentDown = keyboardTop !== null && next === null;
  keyboardTop = next;
  tellAll();
  // Down while a field still has the focus: the person closed the keyboard, so the field is left too.
  if (wentDown && typingField) keyboardPutAway();
}

// Chromium (Chrome and Android's WebView, so also pages shown inside other apps) can say exactly where its keyboard is
// (the VirtualKeyboard API). Where it can, YuhShi asks it to draw the keyboard over the page and lays out by what it
// reports, so a page inside another app is told too, with no guessed room and no gap (owner's screenshot, 2026-12-18).
type VirtualKeyboard = { overlaysContent: boolean; boundingRect: { y: number; height: number }; addEventListener: (t: 'geometrychange', l: () => void) => void };
let virtualKeyboard: VirtualKeyboard | null = null;

function readViewport() {
  if (virtualKeyboard) {
    const r = virtualKeyboard.boundingRect;
    if (r && r.height >= K.minInset) {
      lastInset = Math.round(r.height);
      return set(Math.round(r.y));
    }
  }
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!vv) return set(null);
  grewBack(vv.width, vv.height, 'viewport');
  const inset = keyboardInsetFromViewport({ innerHeight: window.innerHeight, height: vv.height, offsetTop: vv.offsetTop, scale: vv.scale });
  if (inset) lastInset = inset;
  set(inset ? Math.round(vv.offsetTop + vv.height) : null);
}

function typing(): boolean {
  const a = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable === true);
}

/**
 * The keyboard put away where nothing says so (NEW UPDATE, 2026-12-22: "It leave an empty space"): a page shown inside
 * another app's window (the Claude app) is made shorter for the keyboard and grows back when it goes, but is never told
 * where a keyboard is. The page or the visible area growing back by a keyboard's height at the same width, while a field
 * still has the focus, is the keyboard put away: the field is left, so the room and the writing bar fold with it and the
 * section shows whole again, with no empty space.
 */
const lastSize: Record<'viewport' | 'window', { w: number; h: number }> = { viewport: { w: 0, h: 0 }, window: { w: 0, h: 0 } };
function grewBack(w: number, h: number, which: 'viewport' | 'window') {
  const last = lastSize[which];
  lastSize[which] = { w, h };
  // It was shorter than the page by a keyboard's height (not a browser bar folding), and grew back by as much.
  if (!last.h || Math.abs(w - last.w) > 1 || h - last.h < K.minInset || fullHeight - last.h < K.minInset) return;
  if (typingField && typing()) keyboardPutAway();
}

function readWindow() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  grewBack(w, h, 'window');
  // A new width (turned round), a taller page or a change while nothing is typed in is the page itself.
  if (w !== fullWidth || h >= fullHeight || !typing()) {
    fullWidth = w;
    fullHeight = h;
  } else if (fullHeight - h >= K.minInset) lastInset = fullHeight - h;
  if (keyboardUp() && typingField) seenFor = typingField;
  readViewport();
  // The page's size changed: where the keyboard is expected changes with it.
  tellAll();
}

/** Whether the keyboard is up now: drawn over the page, or the page made shorter for it. */
function keyboardUp(): boolean {
  if (keyboardTop !== null) return true;
  return Platform.OS === 'web' && typeof window !== 'undefined' && fullHeight - window.innerHeight >= K.minInset;
}

/**
 * Where the keyboard's top will be once it opens, while a field has just been focused and it is still on its way: the
 * size it had last time, or `expectedShare` of the screen before any was seen. Null where it is already up, and on
 * computers (no touch screen), where none comes.
 */
export function expectedKeyboardTop(): number | null {
  if (keyboardUp()) return null;
  let h: number;
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)')?.matches) return null;
    h = window.innerHeight;
  } else h = Dimensions.get('window').height;
  return Math.round(h - expectedInset(h));
}

/**
 * How tall the keyboard is expected to be on a page `h` tall: its height last time, or else `expectedShare` of the
 * screen's height (`expectedShareWide` on its side), never over `expectedMax` nor over the page itself. Measured on the
 * screen, not the page: a page shown inside another app's window is shorter than the screen, and the keyboard is not.
 */
export function expectedKeyboardInset(d: { page: number; screenWidth: number; screenHeight: number; wide: boolean; last: number | null }): number {
  if (d.last !== null) return d.last;
  const tall = d.wide ? Math.min(d.screenWidth, d.screenHeight) : Math.max(d.screenWidth, d.screenHeight);
  const share = d.wide ? K.expectedShareWide : K.expectedShare;
  return Math.round(Math.min((tall || d.page) * share, K.expectedMax, d.page * K.expectedShareWide));
}

function expectedInset(h: number): number {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const s = window.screen;
    return expectedKeyboardInset({ page: h, screenWidth: s?.width ?? window.innerWidth, screenHeight: s?.height ?? h, wide: window.innerWidth > window.innerHeight, last: lastInset });
  }
  const s = Dimensions.get('screen');
  const win = Dimensions.get('window');
  return expectedKeyboardInset({ page: h, screenWidth: s.width, screenHeight: s.height, wide: win.width > win.height, last: lastInset });
}

function watchKeyboard() {
  if (watching) return;
  watching = true;
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return;
    fullWidth = window.innerWidth;
    fullHeight = window.innerHeight;
    const vk = (navigator as unknown as { virtualKeyboard?: VirtualKeyboard }).virtualKeyboard;
    if (vk && onScreenKeyboard()) {
      try {
        vk.overlaysContent = true;
        virtualKeyboard = vk;
        vk.addEventListener('geometrychange', readViewport);
      } catch {
        virtualKeyboard = null;
      }
    }
    readViewport();
    window.visualViewport?.addEventListener('resize', readViewport);
    window.visualViewport?.addEventListener('scroll', readViewport);
    window.addEventListener('resize', readWindow);
    // A third signal (NEW UPDATE, owner 2026-12-18): a field that loses its focus with nothing touched, clicked or
    // tabbed to, while a keyboard was up, means the person put the keyboard away (Android's down arrow and back button
    // blur the field in many browsers even when the page is never told the keyboard moved).
    let touchedAt = 0;
    const touched = () => {
      touchedAt = Date.now();
    };
    window.addEventListener('pointerdown', touched, true);
    window.addEventListener('pointerdown', pressed, true);
    for (const up of ['pointerup', 'pointercancel', 'dragend', 'blur']) window.addEventListener(up, (e) => (up !== 'blur' || e.target === window) && released(), true);
    window.addEventListener('pointerdown', touchUnderKeyboard, true);
    // One more signal for a page inside another app's window (NEW UPDATE, 2026-12-23): where the app makes its own
    // window shorter for the keyboard but not this page, the page's size never changes, yet the window's does
    // (`outerHeight`). Shorter by a keyboard's height while a field is typed in, then back: the keyboard was put away.
    let outerFull = window.outerHeight || 0;
    let outerShort = false;
    const outerWatch = setInterval(() => {
      // The page is gone (a test's page taken down, a window closed): stop looking, rather than fail on it.
      if (typeof window === 'undefined') {
        clearInterval(outerWatch);
        return;
      }
      const h = window.outerHeight || 0;
      if (!h) return;
      if (!typingField) {
        outerFull = Math.max(outerFull, h);
        outerShort = false;
        return;
      }
      if (outerFull - h >= K.minInset) outerShort = true;
      else if (outerShort && typing()) {
        outerShort = false;
        keyboardPutAway();
      }
      outerFull = Math.max(outerFull, h);
    }, K.outerCheckMs);
    window.addEventListener('keydown', touched, true);
    document.addEventListener('focusout', (e) => {
      const t = e.target as HTMLElement | null;
      const field = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable === true);
      if (!field || (e as FocusEvent).relatedTarget || Date.now() - touchedAt < K.putAwayTouchMs) return;
      if (keyboardTop === null && !onScreenKeyboard()) return;
      if (!oncePerField()) return;
      putAwayListeners.forEach((l) => l());
    }, true);
    return;
  }
  // iOS tells us before the keyboard moves (so the layout moves with it); Android once it has.
  const show = (e: { endCoordinates: { screenY: number; height: number } }) => {
    if (e.endCoordinates.height > 0) lastInset = Math.round(e.endCoordinates.height);
    set(e.endCoordinates.height > 0 ? Math.round(e.endCoordinates.screenY) : null);
  };
  const hide = () => set(null);
  if (Platform.OS === 'ios') {
    Keyboard.addListener('keyboardWillChangeFrame', show);
    Keyboard.addListener('keyboardWillHide', hide);
  } else {
    Keyboard.addListener('keyboardDidShow', show);
    Keyboard.addListener('keyboardDidHide', hide);
  }
}

function subscribe(l: () => void) {
  watchKeyboard();
  listeners.add(l);
  typingListeners.add(l);
  return () => {
    listeners.delete(l);
    typingListeners.delete(l);
  };
}

/**
 * Where the keyboard's top is for laying out: where the device says it is, or, while a field is typed in on a touch
 * screen and the device has not shown a keyboard for it, where it is expected. A page shown inside another app's window
 * is never told, so it keeps that room until the field is left (owner's screenshot, 2026-12-11).
 */
export function coverTop(): number | null {
  if (keyboardTop !== null) return keyboardTop;
  if (!typingField || seenFor === typingField || !onScreenKeyboard()) return null;
  return expectedKeyboardTop();
}

// Writing bars (the docked `Composer`): where the keyboard is only expected (a page never told about it, like the preview
// inside another app), the room is NOT taken for them. Nothing tells such a page that the keyboard went away, so a room
// kept for it stayed as an empty space under the bar after the phone's down arrow (owner, 2026-12-22 and 2026-12-23:
// "still leaves the empty space instead of showing the section it was opened on top"). The section keeps its whole
// place instead, and only the bar is lifted onto the expected keyboard (`useBarLift`): with the keyboard up it sits on
// it, and with the keyboard gone the whole section shows with nothing empty; the next touch folds the bar.
const barFields = new WeakSet<object>();
/** A docked writing bar's own field: it floats over its section while the keyboard is only expected. */
export function markBarField(field: FieldRef): void {
  barFields.add(field);
}
function barTyping(): boolean {
  return keyboardTop === null && !!typingField && barFields.has(typingField);
}

/**
 * Where the room for the keyboard ends (the app's root, sheets): where the device says the keyboard is, or where it is
 * expected, except while a writing bar is typed in and nothing was reported (the bar lifts itself; the room stays whole).
 */
export function roomTop(): number | null {
  if (barTyping()) return null;
  return coverTop();
}
export function useRoomTop(): number | null {
  return useSyncExternalStore(subscribe, roomTop, () => null);
}

/** For a writing bar: where the expected keyboard starts while its own field is typed in and nothing reported one; else null. */
export function useBarLift(field: FieldRef): number | null {
  return useSyncExternalStore(subscribe, () => (barTyping() && typingField === field ? coverTop() : null), () => null);
}

/**
 * A touch that lands where the keyboard was expected proves it is not there (a keyboard takes its own touches): the
 * field is left at once, so a floating bar folds back and the section is whole. A touch on the bar itself never counts.
 */
function touchUnderKeyboard(e: Event) {
  if (!barTyping()) return;
  // On a very short window the bar itself sits lower than that line (`drop`): a touch on its own camera, ＋ or Send is a
  // tap on that button, never the keyboard put away (it folded the bar before the finger lifted, so nothing happened).
  if ((e.target as Element | null)?.closest?.('[data-part="composer"]')) return;
  const top = coverTop();
  const y = (e as PointerEvent).clientY;
  if (top !== null && typeof y === 'number' && y > top) keyboardPutAway();
}

/**
 * How tall the on-screen keyboard is, or will be: its height the last time it opened, or `expectedShare` of the screen
 * before any was seen. The writing bar's panels (emoji, stickers, attach) take exactly this place while the keyboard
 * is down, so switching between typing and a panel never moves the bar (owner, 2026-12-11).
 */
export function keyboardHeight(): number {
  watchKeyboard();
  const h = Platform.OS === 'web' ? (typeof window !== 'undefined' ? window.innerHeight : 800) : Dimensions.get('window').height;
  return expectedInset(h);
}

/**
 * The keyboard's top edge in window coordinates, or null while no keyboard covers the page: where the device says it is,
 * or where it is expected while a field is typed in on a touch screen and the device says nothing (`coverTop`). Every
 * part that makes room for the keyboard (KeyboardRoom, KeyboardScroll, the writing bar and its panels) reads this one.
 */
export function useKeyboardTop(): number | null {
  return useSyncExternalStore(subscribe, coverTop, () => null);
}

/** The part of the window people can see now (top and bottom), above the keyboard. */
export function visibleArea(): { top: number; bottom: number } {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const vv = window.visualViewport;
    if (vv) return { top: vv.offsetTop, bottom: vv.offsetTop + vv.height };
    return { top: 0, bottom: window.innerHeight };
  }
  const h = Dimensions.get('window').height;
  return { top: 0, bottom: keyboardTop === null ? h : Math.min(h, keyboardTop) };
}

type Measurable = { measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void };

type Box = { x: number; y: number; width: number; height: number };

function measure(node: unknown): Promise<Box | null> {
  const m = node as Measurable | null;
  if (!m?.measureInWindow) return Promise.resolve(null);
  return new Promise((done) => m.measureInWindow!((x, y, width, height) => done(Number.isFinite(y) ? { x, y, width, height } : null)));
}

// The buttons on screen, each with the scrolling area it is in (or the page): the one right after a field comes up
// above the keyboard with it.
type Actions = Set<FieldRef>;
const pageActions: Actions = new Set();
const ActionContext = createContext<Actions>(pageActions);

/** The button that finishes what a field starts: the nearest one starting within `actionReach` below `end`, in line with the field. */
async function nextAction(actions: Actions, field: Box, end: number): Promise<(Box & { node: unknown }) | null> {
  const found = await Promise.all([...actions].map(async (a) => {
    const node = a.current;
    const b = await measure(node);
    return b ? { ...b, node } : null;
  }));
  let best: (Box & { node: unknown }) | null = null;
  for (const a of found) {
    if (!a || a.height <= 0) continue;
    const below = a.y - end;
    if (below < -1 || below > K.actionReach) continue;
    if (a.x + a.width <= field.x || a.x >= field.x + field.width) continue;
    if (!best || a.y < best.y) best = a;
  }
  return best;
}

/**
 * For buttons: a ref for the button itself, so that when a field just above it is typed in, it comes up above the
 * keyboard with the field (owner, 2026-12-11: "the action button that is needed right after should show up same time
 * with the input or tect field").
 */
export function useKeyboardAction<T>() {
  const actions = useContext(ActionContext);
  const ref = useRef<T>(null);
  useEffect(() => {
    actions.add(ref);
    return () => void actions.delete(ref);
  }, [actions]);
  return ref;
}

/** Act in the next frame, once for everything that moved in this one (the keyboard, the layout, the content). */
function useNextFrame(run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  const frame = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    },
    [],
  );
  return useCallback(() => {
    if (frame.current !== undefined) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      latest.current();
    });
  }, []);
}

/**
 * A view that ends where the keyboard starts: the app's root and the content of every Modal (a Modal is its own
 * window, outside the root). Where the device already made the page shorter, it measures no overlap and adds nothing.
 */
export function KeyboardRoom({ style, children, onLayout, ...rest }: ViewProps & { children?: ReactNode }) {
  const top = useRoomTop();
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [pad, setPad] = useState(0);
  // The newest place of the keyboard: measuring takes a moment, and an answer for a keyboard that has since gone (the
  // field left at once) must not put the room back with no keyboard there.
  const newest = useRef(top);
  newest.current = top;
  const check = useCallback(() => {
    if (top === null) return setPad(0);
    void measure(ref.current).then((r) => {
      if (newest.current !== top) return;
      setPad(r ? keyboardOverlap(r.y + r.height, top) : 0);
    });
  }, [top]);
  const settled = useNextFrame(check);
  useEffect(() => {
    if (top === null) setPad(0);
    else check();
  }, [top, check]);
  const own = StyleSheet.flatten(style) ?? {};
  const base = (own.paddingBottom ?? own.paddingVertical ?? own.padding ?? 0) as number;
  return (
    <View
      ref={ref}
      // Marked for the screen checks: what is in the room ends where the keyboard starts.
      {...({ dataSet: { part: 'keyboard-room' } } as object)}
      style={[{ flex: 1 }, style, pad ? { paddingBottom: (typeof base === 'number' ? base : 0) + pad } : null]}
      onLayout={(e: LayoutChangeEvent) => {
        onLayout?.(e);
        if (top !== null) settled();
      }}
      {...rest}
    >
      {children}
      {/* Where the keyboard was only expected (a page never told about it) and it has gone, or never came, a tap on that
          empty room leaves the field, so the room closes and nothing waits on a keyboard that is not there (owner's
          screenshot, 2026-12-18). Where a keyboard is up, it covers this place and takes the taps itself. */}
      {pad && keyboardTop === null ? (
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          onPress={leaveField}
          style={{ position: 'absolute', start: 0, end: 0, bottom: 0, height: pad }}
          testID="keyboard-room-away"
        />
      ) : null}
    </View>
  );
}

function leaveField() {
  if (Platform.OS === 'web' && typeof document !== 'undefined') (document.activeElement as HTMLElement | null)?.blur?.();
  else Keyboard.dismiss();
}

/**
 * A text field's own ref. The field passes the ref itself, not what it holds: a field that focuses as it appears
 * (autoFocus) is focused before React fills its ref, so the node is read only when it is measured.
 */
export type FieldRef = { readonly current: unknown };

/** What a text field tells the nearest scrolling area when it is focused or left. */
export interface FieldReveal {
  /**
   * `group`: the field's `KeyboardGroup` (the field and its suggestions), kept in view with it. `label`: the words above
   * its box, kept in view with it wherever they, the box and the button right after it fit together. `note`: what is wrong,
   * said under the box, in view with it wherever both fit (rule "before-sending").
   */
  focus: (field: FieldRef, group?: FieldRef | null, label?: FieldRef | null, note?: FieldRef | null) => void;
  blur: (field: FieldRef) => void;
}

type Scrollable = { scrollIntoView?: (o: ScrollIntoViewOptions) => void } | null;

// Outside any KeyboardScroll the browser brings the field into view itself (the page's own scrolling); a field with
// suggestions takes its group to the top (its label with it), so they show under it; the button right after a field
// comes into view with it, the field first if both do not fit.
const pageReveal: FieldReveal = {
  focus: (field, group, label) => {
    if (Platform.OS !== 'web' || typeof requestAnimationFrame === 'undefined') return;
    requestAnimationFrame(() => {
      if (group?.current) {
        (group.current as Scrollable)?.scrollIntoView?.({ block: 'start' });
        return;
      }
      (label?.current as Scrollable)?.scrollIntoView?.({ block: 'nearest' });
      (field.current as Scrollable)?.scrollIntoView?.({ block: 'nearest' });
      void measure(field.current).then(async (box) => {
        const act = box ? await nextAction(pageActions, box, box.y + box.height) : null;
        if (!act) return;
        (act.node as Scrollable)?.scrollIntoView?.({ block: 'nearest' });
        (field.current as Scrollable)?.scrollIntoView?.({ block: 'nearest' });
      });
    });
  },
  blur: () => undefined,
};

const RevealContext = createContext<FieldReveal>(pageReveal);

// The field being typed in now, anywhere (null while none is). A field left for another one in the same moment hands
// over without a gap, so bottom bars do not flash back between two fields.
let typingField: FieldRef | null = null;
// A finger or a mouse button is down on the page (web), and what waits until it is up.
let pressing = false;
let afterPress: (() => void) | null = null;
function pressed() {
  pressing = true;
}
function released() {
  pressing = false;
  const run = afterPress;
  afterPress = null;
  // After the click itself, which comes right behind the release.
  if (run) requestAnimationFrame(run);
}
const typingListeners = new Set<() => void>();
function setTyping(next: FieldRef | null) {
  if (next === typingField) return;
  typingField = next;
  typingListeners.forEach((l) => l());
}
function subscribeTyping(l: () => void) {
  typingListeners.add(l);
  return () => void typingListeners.delete(l);
}

/** Whether this device brings up a keyboard on the screen when a field is focused (phones, tablets, touch browsers). */
export function onScreenKeyboard(): boolean {
  if (Platform.OS !== 'web') return true;
  return typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)')?.matches;
}

/**
 * True while someone types with the on-screen keyboard: from the moment a field is focused on a touch screen (before
 * the keyboard has risen, so nothing jumps after it), or whenever a keyboard covers the page. False on computers.
 */
export function useKeyboardOpen(): boolean {
  const field = useSyncExternalStore(subscribeTyping, () => typingField, () => null);
  const top = useKeyboardTop();
  return top !== null || (field !== null && onScreenKeyboard());
}

/**
 * A bottom bar (the tab bar, Create's mode strip): it steps aside while someone types on a touch screen, so the field,
 * its suggestions and its button sit on the keyboard with `parts.keyboard.dock` clear, as the comments bar does
 * (owner, 2026-12-11), and comes back when the keyboard goes.
 */
export function KeyboardHides({ children }: { children?: ReactNode }) {
  return useKeyboardOpen() ? null : <>{children}</>;
}

/** Whether this part sits inside a scrolling area that brings its fields into view (then it is not docked at a foot). */
export function useInKeyboardScroll(): boolean {
  return useContext(RevealContext) !== pageReveal;
}

/** For text fields: call `focus(ref, group)` on focus and `blur(ref)` on blur (ref objects) so the field stays above the keyboard. */
export function useFieldReveal(): FieldReveal {
  const reveal = useContext(RevealContext);
  // A field that goes away while focused (its sheet closed) is never blurred: it stops counting as typed in.
  const mine = useRef<FieldRef | null>(null);
  useEffect(
    () => () => {
      if (mine.current && typingField === mine.current) setTyping(null);
    },
    [],
  );
  return useMemo<FieldReveal>(
    () => ({
      focus: (field, group, label, note) => {
        mine.current = field;
        setTyping(field);
        reveal.focus(field, group, label, note);
      },
      blur: (field) => {
        reveal.blur(field);
        // Wait a frame: when focus moves straight to another field, that field takes over first.
        const leave = () => {
          if (typingField !== field) return;
          // Pressing a button takes the focus from the field at once. The room closes only once the finger or the mouse is
          // up: closing it earlier moved the button away under the press, and the press was lost (M1, 2026-12-25).
          if (pressing) afterPress = leave;
          else setTyping(null);
        };
        if (typeof requestAnimationFrame === 'undefined') leave();
        else requestAnimationFrame(leave);
      },
    }),
    [reveal],
  );
}

const GroupContext = createContext<FieldRef | null>(null);

/** For text fields: the `KeyboardGroup` the field is in, if any. */
export function useFieldGroup(): FieldRef | null {
  return useContext(GroupContext);
}

/**
 * A field and the suggestions or results that belong under it (every search field with its list): while the field is
 * typed in, it sits at the top of the room above the keyboard and as many suggestions as fit show under it, never
 * hidden below it (owner, 2026-12-11: "the suggestions pushed up as well and not hidden below the text field").
 */
export function KeyboardGroup({ children, ...rest }: ViewProps & { children?: ReactNode }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  return (
    <GroupContext.Provider value={ref}>
      <View ref={ref} {...rest}>
        {children}
      </View>
    </GroupContext.Provider>
  );
}

/**
 * The one scrolling area for YuhShi (a ScrollView): it keeps the field being typed in visible above the keyboard.
 * When a field inside it is focused, and again whenever the keyboard opens, moves, the area changes size or what it
 * holds grows or shrinks, it scrolls
 * the field back into view; if the area itself reaches under the keyboard it adds that much room at the end, so even
 * the last field can come up. Horizontal strips may stay plain ScrollViews.
 */
export const KeyboardScroll = forwardRef<ComponentRef<typeof ScrollView>, ScrollViewProps>(function KeyboardScroll(
  { onScroll, onLayout, onContentSizeChange, contentContainerStyle, keyboardShouldPersistTaps = 'handled', scrollEventThrottle = 32, children, ...rest },
  ref,
) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useImperativeHandle(ref, () => scroll.current as ComponentRef<typeof ScrollView>);
  const y = useRef(0);
  const field = useRef<{ field: FieldRef; group: FieldRef | null; label: FieldRef | null; note: FieldRef | null } | null>(null);
  const top = useKeyboardTop();
  const [room, setRoom] = useState(0);
  const actions = useMemo<Actions>(() => new Set(), []);

  const offset = () => {
    const node = (scroll.current as unknown as { getScrollableNode?: () => { scrollTop?: number } } | null)?.getScrollableNode?.();
    return typeof node?.scrollTop === 'number' ? node.scrollTop : y.current;
  };
  const run = useCallback(async () => {
    const f = field.current;
    const [area, box, group, label, note] = await Promise.all([measure(scroll.current), f ? measure(f.field.current) : Promise.resolve(null), f?.group ? measure(f.group.current) : Promise.resolve(null), f?.label ? measure(f.label.current) : Promise.resolve(null), f?.note?.current ? measure(f.note.current) : Promise.resolve(null)]);
    if (!area) return;
    // Room at the end for an area that reaches under the keyboard (one that the layout could not make shorter).
    const under = keyboardOverlap(area.y + area.height, top);
    if (under !== room) setRoom(under);
    if (!box || field.current !== f) return;
    const v = visibleArea();
    // Still on its way: make room for it now, so the field is in place as it rises.
    const soon = expectedKeyboardTop();
    const bottom = Math.min(area.y + area.height, v.bottom, soon ?? Infinity);
    // With suggestions, the field and they together (taller than the room: the field at the top, they fill the rest).
    // The group's top, not the box's: the field's label stays in view above it (owner's screenshot, 2026-12-11).
    const start = group ? Math.min(box.y, group.y) : box.y;
    const fieldEnd = group ? Math.max(box.y + box.height, group.y + group.height) : box.y + box.height;
    // The button right after it (Add this YuhTopic, Send, Continue) comes up with it.
    const act = await nextAction(actions, box, fieldEnd);
    if (field.current !== f) return;
    // What is wrong with it, under the box, is read with it wherever both fit.
    const noteEnd = note?.height && note.y + note.height - start <= bottom - Math.max(area.y, v.top) - 2 * K.gap ? note.y + note.height : fieldEnd;
    const end = Math.max(fieldEnd, noteEnd, act ? act.y + act.height : 0);
    // Its label stays above the box wherever everything fits; in less room the box and its button come first.
    const above = Math.max(area.y, v.top);
    // Where only the space round them is short, that space gives way, so the label is never cut in half.
    const spare = label?.height && label.y < start ? Math.floor((bottom - above - (end - label.y)) / 2) : -1;
    let d = revealDelta(spare >= 0 && label ? { fieldTop: label.y, fieldBottom: end, viewTop: above, viewBottom: bottom, gap: Math.min(K.gap, spare) } : { fieldTop: start, fieldBottom: end, viewTop: above, viewBottom: bottom });
    // And where it can't fit, it leaves the room whole.
    if (label?.height && label.y - d < above - 1 && label.y + label.height - d > above) d = Math.ceil(label.y + label.height - above);
    // No animation of its own: it moves with the keyboard, not after it.
    if (d) scroll.current?.scrollTo({ y: Math.max(0, offset() + d), animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [top, room, actions]);
  const reveal = useNextFrame(() => void run());
  useEffect(() => {
    reveal();
  }, [top, room, reveal]);

  // The view comes back (owner, 2026-12-23: "collapsing the keyboard should give the view that was in sight before
  // keyboard being activated ... through out YuhShi ecosystem across all devices and browsers"): where this area
  // stood when typing began is kept, and when typing ends (the keyboard put away, the field left) it stands there
  // again, once at the next frame and once when the room has grown back: always when the keyboard was put away, also
  // when the person scrolled meanwhile. Only a tap on something in an area they scrolled themselves, which ends typing
  // too, leaves it where it is, so the tap lands on what they aimed at. A new scroll of their own stops it.
  const before = useRef<number | null>(null);
  const moved = useRef(false);
  useEffect(() => {
    let was: FieldRef | null = typingField;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const un = subscribeTyping(() => {
      const now = typingField;
      if (!was && now) {
        timers.forEach(clearTimeout);
        timers = [];
        before.current = offset();
        moved.current = false;
      } else if (was && !now && before.current !== null) {
        const to = before.current;
        before.current = null;
        if (!moved.current || keyboardJustPutAway()) {
          moved.current = false;
          const back = () => {
            if (typingField === null && !moved.current && Math.abs(offset() - to) > 0.5) scroll.current?.scrollTo({ y: to, animated: false });
          };
          timers = [setTimeout(back, 0), setTimeout(back, K.viewBackMs)];
        }
      }
      was = now;
    });
    return () => {
      un();
      timers.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ctx = useMemo<FieldReveal>(
    () => ({
      focus: (f, group, label, note) => {
        field.current = { field: f, group: group ?? null, label: label ?? null, note: note ?? null };
        reveal();
      },
      blur: (f) => {
        if (field.current?.field === f) field.current = null;
      },
    }),
    [reveal],
  );

  const own = StyleSheet.flatten(contentContainerStyle) ?? {};
  const end = (own.paddingBottom ?? own.paddingVertical ?? own.padding ?? 0) as number;
  return (
    <RevealContext.Provider value={ctx}>
      <ActionContext.Provider value={actions}>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        scrollEventThrottle={scrollEventThrottle}
        onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
          y.current = e.nativeEvent.contentOffset.y;
          onScroll?.(e);
        }}

        onLayout={(e: LayoutChangeEvent) => {
          onLayout?.(e);
          if (field.current || top !== null) reveal();
        }}
        // What is above the field can grow while it is focused (a narrower screen wraps the words above it, a note
        // appears): the field moves down without the area changing size, so bring it back then too.
        onContentSizeChange={(w: number, h: number) => {
          onContentSizeChange?.(w, h);
          if (field.current) reveal();
        }}
        contentContainerStyle={[contentContainerStyle, room ? { paddingBottom: (typeof end === 'number' ? end : 0) + room } : null]}
        {...rest}
        // The person's own scroll (a finger or a wheel, never ours).
        onScrollBeginDrag={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
          moved.current = true;
          (rest as ScrollViewProps).onScrollBeginDrag?.(e);
        }}
        {...(Platform.OS === 'web' ? ({ onWheel: () => { moved.current = true; }, onTouchMove: () => { moved.current = true; } } as object) : {})}
      >
        {children}
      </ScrollView>
      </ActionContext.Provider>
    </RevealContext.Provider>
  );
});
