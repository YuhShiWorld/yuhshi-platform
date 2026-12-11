import type { ComponentRef, ReactNode } from 'react';
import { AccessibilityInfo, Animated, Modal, PanResponder, Platform, Pressable, useWindowDimensions, View, type LayoutChangeEvent, type PanResponderGestureState } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cinema, motion, parts, radius, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';
import { Button } from './Button';
import { gestureEnd, gestureStarts, showsGestureButtons, useInputKind, type InputKind } from '../gesture';
import { KeyboardRoom, KeyboardScroll } from '../keyboard';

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

/** What the device can do (the shared input check, `useInputKind` in `gesture.ts`). */
export type SheetDevice = InputKind;

/** Close shows only where swiping isn't possible (the shared rule, `showsGestureButtons`). */
export const sheetShowsClose = showsGestureButtons;

export type SheetStop = 'natural' | 'half' | 'full';

/**
 * Where a drag ends (owner, 2026-12-10: "as sensitive as that of YouTube"), with the shared gesture setting
 * (`parts.gesture`): a flick down (0.3 points per ms) or a drag past 20% of the sheet (at most 120 points) closes it
 * from any stop. A tall sheet has half and full stops: a slow release near the middle settles at half, and a flick or
 * short drag up from half opens it fully. Anything less springs back.
 */
export function sheetDragEnd(g: { dy: number; vy: number; start: number; half: number; full: number; resizable: boolean }): { to: 'close' } | { to: SheetStop; height: number } {
  const G = parts.gesture;
  const back = { to: (g.resizable ? (g.start <= g.half + 1 ? 'half' : 'full') : 'natural') as SheetStop, height: g.start };
  const end = g.start - g.dy;
  if (g.dy > 0) {
    if (g.resizable && g.start > g.half + 1 && Math.abs(g.vy) < G.slow && Math.abs(end - g.half) <= g.full * G.settleNearHalf) return { to: 'half', height: g.half };
    return gestureEnd({ delta: g.dy, velocity: g.vy, size: g.start }) === 'complete' ? { to: 'close' } : back;
  }
  if (g.resizable && g.start <= g.half + 1) return gestureEnd({ delta: -g.dy, velocity: -g.vy, size: g.full }) === 'complete' ? { to: 'full', height: g.full } : back;
  return back;
}

/** A drag inside the content closes the sheet only when the content is already at the top and the drag is downwards. */
export function sheetContentTakesDrag(scrollTop: number, g: Pick<PanResponderGestureState, 'dx' | 'dy'>): boolean {
  return scrollTop <= 0 && g.dy > 0 && gestureStarts(g.dy, g.dx);
}

const HALF = 0.5;

/**
 * The standard line (owner, 2026-12-11: "the same height used by YouTube … none goes above that height"): the highest
 * point, measured from the top of the screen, that any sheet or pop-up panel may reach (`parts.sheet`). Upright: under a
 * full-width 16:9 video below the top safe area, where YouTube's panels start. Sideways and on computers: a third of the
 * way down, so a panel is never taller than YouTube's player (two thirds of the screen).
 */
export function sheetTopLine(s: { width: number; height: number; top?: number }): number {
  const S = parts.sheet;
  const top = s.top ?? 0;
  if (s.width < s.height) return Math.round(top + s.width * S.frame);
  return Math.round(Math.max(top, s.height * (1 - S.wideShare)));
}

/**
 * How tall a sheet may be: from the bottom of the space it sits in (the screen, the video stage, or the room above the
 * keyboard) up to the standard line, never more than that space, and never less than `parts.sheet.minHeight` while the
 * space allows it, so the field being typed in and its suggestions keep room above the keyboard.
 */
export function sheetMaxHeight(s: { line: number; roomTop: number; room: number }): number {
  const below = s.roomTop + s.room - s.line;
  return Math.round(Math.min(s.room, Math.max(below, Math.min(s.room, parts.sheet.minHeight))));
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
 * and a tap outside always close it. Reduced motion moves it at once. It never reaches above the standard line
 * (`sheetTopLine`, YouTube's panel height), at any text size and with the keyboard open.
 */
export function Sheet({ open, title, closeLabel, words, onClose, children, footer, insets = { top: 0, bottom: 0 }, layer = 'modal', side = false, sideWidth = 420, testID }: SheetProps) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const { edge } = useSpacing();
  const device = useInputKind();
  const screenReader = useScreenReader();
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled?.().then(setReduced).catch(() => undefined);
  }, []);
  // The sheet measures the space it sits in: the video stage for an overlay, and for both the room left above the
  // keyboard (rule "keyboard"), so a sheet never reaches under the keyboard or off the top of the screen.
  // Where that space starts on the screen, so every sheet stops at the same standard line whatever it sits in.
  const [area, setArea] = useState<number | null>(null);
  const [roomTop, setRoomTop] = useState(0);
  const roomRef = useRef<ComponentRef<typeof View>>(null);
  const room = area ?? height;
  const swipes = !side;
  const closeShown = side || device.buttons;

  // Size and drag. The natural height is measured once open; a set height takes over only while dragging or at a stop.
  const maxHeight = sheetMaxHeight({ line: sheetTopLine({ width, height, top: insets.top }), roomTop, room });
  const half = Math.round(room * HALF);
  const [natural, setNatural] = useState<number | null>(null);
  const [stop, setStop] = useState<SheetStop>('natural');
  const [sized, setSized] = useState(false);
  const size = useRef(new Animated.Value(0)).current;
  const drop = useRef(new Animated.Value(0)).current;
  const startHeight = useRef(0);
  const scrollTop = useRef(0);
  const native = Platform.OS !== 'web';
  // Opening: the sheet slides up with its own `drop` (the Modal itself never animates, so nothing trails behind it).
  useEffect(() => {
    if (!open) return;
    setNatural(null);
    setStop('natural');
    setSized(false);
    if (reduced) {
      drop.setValue(0);
      return;
    }
    drop.setValue(room);
    Animated.timing(drop, { toValue: 0, duration: motion.panel, useNativeDriver: Platform.OS !== 'web' }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, drop, reduced]);
  const fullHeight = Math.min(natural ?? maxHeight, maxHeight);
  const resizable = swipes && fullHeight > half + space.xxl;
  const current = () => (stop === 'half' ? half : stop === 'full' ? fullHeight : (natural ?? fullHeight));
  // The veil follows the sheet (owner, 2026-12-10: no faint shadow after a swipe down): full while the sheet is up, fading
  // as it moves down, gone when it is down; it comes back if the sheet settles back.
  const veil = drop.interpolate({ inputRange: [0, Math.max(1, natural ?? maxHeight)], outputRange: [1, 0], extrapolate: 'clamp' });

  const closing = useRef(false);
  useEffect(() => {
    if (open) closing.current = false;
  }, [open]);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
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

  // The drag reads the latest sizes through a ref, so its tracker is made once and never rebuilt mid-drag (a rebuilt
  // tracker starts again from zero, and a sheet over the video then never went far enough to close).
  const latest = useRef({ current, resizable, half, fullHeight, close, settle, swipes });
  latest.current = { current, resizable, half, fullHeight, close, settle, swipes };
  const pan = useMemo(() => {
    const begin = () => {
      startHeight.current = latest.current.current();
      size.setValue(startHeight.current);
      setSized(true);
    };
    const move = (_: unknown, g: PanResponderGestureState) => {
      const { resizable: tall, half: mid, fullHeight: top } = latest.current;
      const lowest = tall ? mid : startHeight.current;
      const highest = tall ? top : startHeight.current;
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
      const L = latest.current;
      const r = sheetDragEnd({ dy: g.dy, vy: g.vy, start: startHeight.current, half: L.half, full: L.fullHeight, resizable: L.resizable });
      if (r.to === 'close') L.close();
      else L.settle(r.to, r.height);
    };
    const handlers = { onPanResponderGrant: begin, onPanResponderMove: move, onPanResponderRelease: end, onPanResponderTerminate: end };
    return {
      // The handle and the title row claim the touch from its start and keep it, so nothing behind the sheet (the video
      // stage's own gestures) can take the drag; a press without movement springs back and changes nothing.
      bar: PanResponder.create({ onStartShouldSetPanResponder: () => latest.current.swipes, onMoveShouldSetPanResponder: (_e, g) => latest.current.swipes && gestureStarts(g.dy, g.dx), onPanResponderTerminationRequest: () => false, ...handlers }),
      content: PanResponder.create({ onMoveShouldSetPanResponderCapture: (_e, g) => latest.current.swipes && sheetContentTakesDrag(scrollTop.current, g), onPanResponderTerminationRequest: () => false, ...handlers }),
    };
  }, [size, drop]);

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
        borderTopLeftRadius: parts.sheet.radius,
        borderTopRightRadius: parts.sheet.radius,
      };

  const body = (
    <View style={[{ flex: 1, justifyContent: 'flex-end' }, layer === 'overlay' ? { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 } : null]} ref={roomRef} onLayout={(e) => {
        setArea(Math.round(e.nativeEvent.layout.height));
        (roomRef.current as { measureInWindow?: (cb: (x: number, y: number) => void) => void } | null)?.measureInWindow?.((_x, y) => {
          if (Number.isFinite(y)) setRoomTop(Math.round(y));
        });
      }} testID={testID}>
      <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, opacity: veil }} testID={testID ? `${testID}-veil` : 'sheet-veil'}>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={close} style={{ flex: 1, backgroundColor: cinema.veil }} />
      </Animated.View>
      <Animated.View style={[side ? { position: 'absolute', top: 0, bottom: 0, end: 0, width: sideWidth } : { width: '100%', maxWidth: parts.sheet.maxWidth, alignSelf: 'center' }, { transform: [{ translateY: drop }] }]}>
        <Animated.View
          accessibilityViewIsModal
          aria-modal
          role="dialog"
          aria-label={title}
          onAccessibilityEscape={close}
          onLayout={onLayout}
          style={[{ backgroundColor: colors.background.card, paddingBottom: insets.bottom + space.sm, overflow: 'hidden' }, panel, sized && !side ? { height: size, maxHeight: room } : null]}
          {...({ dataSet: { part: side ? 'side-panel' : 'sheet' } } as object)}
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
                  else if (a === 'escape') close();
                }}
                style={{ alignItems: 'center', paddingTop: space.sm, paddingBottom: space.xxs }}
                testID={testID ? `${testID}-handle` : 'sheet-handle'}
              >
                <View style={{ width: parts.sheet.handleWidth, height: parts.sheet.handleHeight, borderRadius: radius.full, backgroundColor: colors.border.default }} />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingTop: space.sm, minHeight: closeShown ? undefined : parts.sheet.handleHeight }}>
              <Text variant="heading.card" style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }} accessibilityRole="header">{title}</Text>
              {closeShown ? (
                <Button size="sm" variant="secondary" label={closeLabel} onPress={close} testID={testID ? `${testID}-close` : 'sheet-close'} />
              ) : screenReader ? (
                <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={close} style={screenReaderOnly} testID={testID ? `${testID}-close-reader` : 'sheet-close-reader'} />
              ) : null}
            </View>
          </View>
          <View style={{ flexShrink: 1 }} {...(swipes ? pan.content.panHandlers : {})}>
            <KeyboardScroll
              style={{ flexShrink: 1 }}
              scrollEventThrottle={16}
              onScroll={(e) => {
                scrollTop.current = e.nativeEvent.contentOffset.y;
              }}
              contentContainerStyle={{ paddingHorizontal: edge, paddingVertical: space.lg, gap: parts.sheet.gap }}
            >
              {children}
            </KeyboardScroll>
          </View>
          {footer ? <View style={{ paddingHorizontal: edge, paddingTop: space.sm, gap: space.sm }}>{footer}</View> : null}
        </Animated.View>
      </Animated.View>
    </View>
  );

  if (layer === 'overlay') return open ? body : null;
  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <KeyboardRoom>{body}</KeyboardRoom>
    </Modal>
  );
}
