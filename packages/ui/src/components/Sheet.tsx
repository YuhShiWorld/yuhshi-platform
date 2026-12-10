import type { ReactNode } from 'react';
import { AccessibilityInfo, Animated, Modal, PanResponder, Platform, Pressable, ScrollView, useWindowDimensions, View, type LayoutChangeEvent, type PanResponderGestureState } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cinema, motion, parts, radius, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';
import { Button } from './Button';

export interface SheetProps {
  open: boolean;
  title: string;
  /** The word for Close in the person's language. */
  closeLabel: string;
  /** The handle's words for screen readers: "Drag to resize or close", Expand, Shrink. */
  words?: { handle: string; expand: string; shrink: string };
  onClose: () => void;
  children: ReactNode;
  /** Shown fixed under the scrolling content, so the sheet's main action is always in view. */
  footer?: ReactNode;
  /** The screen's safe-area insets (the app passes them; this package has no safe-area dependency). */
  insets?: { top: number; bottom: number };
  /**
   * Where the sheet lives: `modal` (default, over everything) or `overlay` (inside its parent, such as the video
   * stage, so the picture stays in view). `side` turns it into a panel at the end side on wide screens.
   */
  layer?: 'modal' | 'overlay';
  side?: boolean;
  /** The side panel's width, when `side` is on. */
  sideWidth?: number;
  testID?: string;
}

/** What the device can do, for the sheet rule (owner, 2026-12-10). */
export interface SheetDevice {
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
 * Close shows only where swiping isn't possible (owner, 2026-12-10, every YuhShi app and site): a computer with a
 * mouse or trackpad and no touch as its main pointer, a TV, or keyboard-only use. Phones and tablets swipe.
 */
export function sheetShowsClose(d: SheetDevice): boolean {
  if (d.tv || d.keyboard) return true;
  if (!d.web) return false;
  return d.finePointer && !d.coarsePointer;
}

export type SheetStop = 'natural' | 'half' | 'full';

/**
 * Where a drag ends (owner, 2026-12-10): two stops, half and full height, for a sheet taller than half the screen;
 * a drag down past about a quarter of the lowest stop, or a quick flick down, closes it.
 */
export function sheetDragEnd(g: { dy: number; vy: number; start: number; half: number; full: number; resizable: boolean }): { to: 'close' } | { to: SheetStop; height: number } {
  const lowest = g.resizable ? g.half : g.start;
  const end = g.start - g.dy;
  if (g.vy > FLICK || end < lowest - lowest * CLOSE_SHARE) return { to: 'close' };
  if (!g.resizable) return { to: 'natural', height: g.start };
  if (g.vy < -FLICK / 2) return { to: 'full', height: g.full };
  return end > (g.half + g.full) / 2 ? { to: 'full', height: g.full } : { to: 'half', height: g.half };
}

/** A drag inside the content closes the sheet only when the content is already at the top and the drag is downwards. */
export function sheetContentTakesDrag(scrollTop: number, g: Pick<PanResponderGestureState, 'dx' | 'dy'>): boolean {
  return scrollTop <= 0 && g.dy > DRAG_START && g.dy > Math.abs(g.dx) * 1.5;
}

const FLICK = 1.1;
const CLOSE_SHARE = 0.25;
const DRAG_START = 6;
const HALF = 0.5;

// ---------- the device, watched (web: pointer media queries and the last input; native: TV or not) ----------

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
  document.addEventListener('keydown', (e) => {
    if (['Tab', 'Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) set('keyboard');
  }, true);
  document.addEventListener('pointerdown', () => set('pointer'), true);
}

function media(q: string): boolean {
  return Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
}

export function useSheetDevice(): SheetDevice {
  const [, tick] = useState(0);
  useEffect(() => {
    watchInput();
    const l = () => tick((n) => n + 1);
    inputListeners.add(l);
    return () => void inputListeners.delete(l);
  }, []);
  return {
    web: Platform.OS === 'web',
    tv: Platform.isTV === true,
    finePointer: media('(any-pointer: fine)'),
    coarsePointer: media('(pointer: coarse)'),
    keyboard: lastInput === 'keyboard',
  };
}

function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled?.().then(setOn).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener?.('screenReaderChanged', setOn);
    return () => sub?.remove?.();
  }, []);
  return on;
}

/** Drawn for screen readers only: reachable and announced, never seen. */
const screenReaderOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', top: 0, start: 0, ...(Platform.OS === 'web' ? { clipPath: 'inset(50%)' } : {}) } as const;

/**
 * A pull-up sheet (one styling rule, `parts.sheet`; owner, 2026-12-10 for swiping). On touch devices it swipes: drag
 * the handle or the title row up to the full stop and down to hide, with half and full stops for tall sheets; inside
 * the content a drag down closes only from the top. Close is drawn only where swiping isn't possible (a mouse or
 * trackpad, a TV, keyboard use); a screen reader always has a Close it can reach, and the escape gesture. Back, Esc
 * and a tap outside always close it. Reduced motion moves it at once. It grows to the full screen at very large text.
 */
export function Sheet({ open, title, closeLabel, words, onClose, children, footer, insets = { top: 0, bottom: 0 }, layer = 'modal', side = false, sideWidth = 420, testID }: SheetProps) {
  const { colors } = useTheme();
  const { height, fontScale } = useWindowDimensions();
  const { edge } = useSpacing();
  const device = useSheetDevice();
  const screenReader = useScreenReader();
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled?.().then(setReduced).catch(() => undefined);
  }, []);
  // An overlay sheet measures the space it sits in (the video stage), not the whole window.
  const [area, setArea] = useState<number | null>(null);
  const room = layer === 'overlay' ? (area ?? height) : height;
  const full = !side && fontScale >= parts.sheet.fullScreenFontScale;
  const swipes = !side;
  const closeShown = side || sheetShowsClose(device);

  // Size and drag. The natural height is measured once open; a set height takes over only while dragging or at a stop.
  const maxHeight = full ? room : room * parts.sheet.maxHeight;
  const half = Math.round(room * HALF);
  const [natural, setNatural] = useState<number | null>(null);
  const [stop, setStop] = useState<SheetStop>('natural');
  const [sized, setSized] = useState(false);
  const size = useRef(new Animated.Value(0)).current;
  const drop = useRef(new Animated.Value(0)).current;
  const startHeight = useRef(0);
  const scrollTop = useRef(0);
  const native = Platform.OS !== 'web';
  useEffect(() => {
    if (!open) return;
    setNatural(null);
    setStop('natural');
    setSized(false);
    drop.setValue(0);
  }, [open, drop]);
  const fullHeight = Math.min(natural ?? maxHeight, maxHeight);
  const resizable = swipes && !full && fullHeight > half + space.xxl;
  const current = () => (stop === 'half' ? half : stop === 'full' ? fullHeight : (natural ?? fullHeight));

  const close = useCallback(() => {
    if (reduced) return onClose();
    Animated.timing(drop, { toValue: current() + insets.bottom, duration: motion.panel, useNativeDriver: native }).start(() => onClose());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, onClose, drop, insets.bottom, native, stop, natural, fullHeight, half]);

  const settle = useCallback(
    (to: SheetStop, h: number) => {
      setStop(to);
      if (reduced) {
        size.setValue(h);
        drop.setValue(0);
        return;
      }
      Animated.timing(size, { toValue: h, duration: motion.panel, useNativeDriver: false }).start();
      Animated.timing(drop, { toValue: 0, duration: motion.panel, useNativeDriver: native }).start();
    },
    [reduced, size, drop, native],
  );

  const pan = useMemo(() => {
    const begin = () => {
      startHeight.current = current();
      size.setValue(startHeight.current);
      setSized(true);
    };
    const move = (_: unknown, g: PanResponderGestureState) => {
      const lowest = resizable ? half : startHeight.current;
      const highest = resizable ? fullHeight : startHeight.current;
      const target = startHeight.current - g.dy;
      if (target >= lowest) {
        size.setValue(Math.min(target, highest));
        drop.setValue(0);
      } else {
        size.setValue(lowest);
        drop.setValue(lowest - target);
      }
    };
    const end = (_: unknown, g: PanResponderGestureState) => {
      const r = sheetDragEnd({ dy: g.dy, vy: g.vy, start: startHeight.current, half, full: fullHeight, resizable });
      if (r.to === 'close') close();
      else settle(r.to, r.height);
    };
    const handlers = { onPanResponderGrant: begin, onPanResponderMove: move, onPanResponderRelease: end, onPanResponderTerminate: end };
    return {
      bar: PanResponder.create({ onMoveShouldSetPanResponder: (_e, g) => swipes && Math.abs(g.dy) > DRAG_START && Math.abs(g.dy) > Math.abs(g.dx), ...handlers }),
      content: PanResponder.create({ onMoveShouldSetPanResponderCapture: (_e, g) => swipes && sheetContentTakesDrag(scrollTop.current, g), ...handlers }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swipes, resizable, half, fullHeight, close, settle, stop, natural]);

  const onLayout = (e: LayoutChangeEvent) => {
    if (!sized && natural === null) setNatural(Math.round(e.nativeEvent.layout.height));
  };
  const resize = (to: 'expand' | 'shrink') => {
    if (!resizable) return;
    startHeight.current = current();
    size.setValue(startHeight.current);
    setSized(true);
    settle(to === 'expand' ? 'full' : 'half', to === 'expand' ? fullHeight : half);
  };

  const panel = side
    ? { flex: 1, borderTopStartRadius: parts.sheet.radius, borderBottomStartRadius: parts.sheet.radius, paddingTop: insets.top + space.sm }
    : {
        maxHeight,
        ...(full ? { height: room } : {}),
        borderTopLeftRadius: full ? 0 : parts.sheet.radius,
        borderTopRightRadius: full ? 0 : parts.sheet.radius,
        paddingTop: full ? insets.top : 0,
      };

  const body = (
    <View style={[{ flex: 1, justifyContent: 'flex-end' }, layer === 'overlay' ? { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 } : null]} onLayout={layer === 'overlay' ? (e) => setArea(Math.round(e.nativeEvent.layout.height)) : undefined} testID={testID}>
      <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: cinema.veil }} />
      <Animated.View style={[side ? { position: 'absolute', top: 0, bottom: 0, end: 0, width: sideWidth } : full ? null : { width: '100%', maxWidth: parts.sheet.maxWidth, alignSelf: 'center' }, { transform: [{ translateY: drop }] }]}>
        <Animated.View
          accessibilityViewIsModal
          aria-modal
          role="dialog"
          aria-label={title}
          onAccessibilityEscape={onClose}
          onLayout={onLayout}
          style={[{ backgroundColor: colors.background.card, paddingBottom: insets.bottom + space.sm, overflow: 'hidden' }, panel, sized && !side ? { height: size, maxHeight: undefined } : null]}
          {...({ dataSet: { part: 'sheet' } } as object)}
        >
          <View {...(swipes ? pan.bar.panHandlers : {})}>
            {swipes ? (
              <View
                accessible
                accessibilityLabel={words?.handle ?? closeLabel}
                accessibilityActions={[
                  ...(resizable ? [{ name: 'increment', label: words?.expand }, { name: 'decrement', label: words?.shrink }] : []),
                  { name: 'escape', label: closeLabel },
                ]}
                onAccessibilityAction={(e) => {
                  const a = e.nativeEvent.actionName;
                  if (a === 'increment') resize('expand');
                  else if (a === 'decrement') resize('shrink');
                  else if (a === 'escape') onClose();
                }}
                style={{ alignItems: 'center', paddingTop: full ? space.xs : space.sm, paddingBottom: space.xxs }}
                testID={testID ? `${testID}-handle` : 'sheet-handle'}
              >
                <View style={{ width: parts.sheet.handleWidth, height: parts.sheet.handleHeight, borderRadius: radius.full, backgroundColor: colors.border.default }} />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingTop: space.sm, minHeight: closeShown ? undefined : parts.sheet.handleHeight }}>
              <Text variant="heading.card" style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }} accessibilityRole="header">{title}</Text>
              {closeShown ? (
                <Button size="sm" variant="secondary" label={closeLabel} onPress={onClose} testID={testID ? `${testID}-close` : 'sheet-close'} />
              ) : screenReader ? (
                <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={screenReaderOnly} testID={testID ? `${testID}-close-reader` : 'sheet-close-reader'} />
              ) : null}
            </View>
          </View>
          <View style={{ flexShrink: 1 }} {...(swipes ? pan.content.panHandlers : {})}>
            <ScrollView
              style={{ flexShrink: 1 }}
              scrollEventThrottle={16}
              onScroll={(e) => {
                scrollTop.current = e.nativeEvent.contentOffset.y;
              }}
              contentContainerStyle={{ paddingHorizontal: edge, paddingVertical: space.lg, gap: parts.sheet.gap }}
            >
              {children}
            </ScrollView>
          </View>
          {footer ? <View style={{ paddingHorizontal: edge, paddingTop: space.sm, gap: space.sm }}>{footer}</View> : null}
        </Animated.View>
      </Animated.View>
    </View>
  );

  if (layer === 'overlay') return open ? body : null;
  return (
    <Modal visible={open} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      {body}
    </Modal>
  );
}
