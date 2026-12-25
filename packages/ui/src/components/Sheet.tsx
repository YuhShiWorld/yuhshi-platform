import type { ComponentRef, ReactNode } from 'react';
import { AccessibilityInfo, Animated, Modal, PanResponder, Platform, Pressable, useWindowDimensions, View, type LayoutChangeEvent, type PanResponderGestureState } from 'react-native';
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cinema, parts, radius, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';
import { Button } from './Button';
import { gestureEnd, gestureStarts, showsGestureButtons, useInputKind, type InputKind } from '../gesture';
import { KeyboardRoom, KeyboardScroll, useRoomTop } from '../keyboard';
import { move } from '../motion';

export interface SheetProps {
  open: boolean;
  title: string;
  /** Beside the title, such as the YuhComments panel's YuhComment word (owner, 2026-12-11). */
  titleAside?: ReactNode;
  /** The word for Close in the person's language. */
  closeLabel: string;
  /** The handle's words for screen readers: "Drag down to close". */
  words?: { handle: string };
  onClose: () => void;
  children: ReactNode;
  /** Shown fixed under the scrolling content, so the sheet's main action is always in view. */
  footer?: ReactNode;
  /** The screen's safe-area insets (the app passes them; this package has no safe-area dependency). */
  insets?: { top: number; bottom: number };
  /**
   * Where a side panel lives: `modal` (default, over everything) or `overlay` (inside its parent, such as the video
   * stage, so the picture stays in view). A sheet from the bottom always opens over the whole app and covers the bottom
   * bar, like Facebook's (owner, 2026-12-11: "If a menu or what ever is opened, it fills out the bottom bar"), so
   * `overlay` changes only side panels. `side` turns it into a panel at the end side on wide screens.
   */
  layer?: 'modal' | 'overlay';
  side?: boolean;
  /** The side panel's width, when `side` is on. */
  sideWidth?: number;
  /**
   * YuhComments' pushed-up video (owner, 2026-12-17, YouTube): the sheet starts at this line (from the top of the screen)
   * and fills down to the bottom, whatever its content; what is above (the video) stays clear, undimmed, and a tap there
   * closes the sheet.
   */
  topLine?: number;
  /** What stands beside the raised video, over the clear part above the sheet (Sound and Play/Pause). */
  above?: ReactNode;
  testID?: string;
}

/** What the device can do (the shared input check, `useInputKind` in `gesture.ts`). */
export type SheetDevice = InputKind;

/** Close shows only where swiping isn't possible (the shared rule, `showsGestureButtons`). */
export const sheetShowsClose = showsGestureButtons;

/** The sheet's handle bar, the one grip shape wherever something swipes down to close (sheets, the writing bar's panels). */
export function SheetHandleBar() {
  const { colors } = useTheme();
  return <View style={{ width: parts.sheet.handleWidth, height: parts.sheet.handleHeight, borderRadius: radius.full, backgroundColor: colors.border.default }} />;
}

/**
 * Where a drag ends (owner, 2026-12-10: "as sensitive as that of YouTube"), with the shared gesture setting
 * (`parts.gesture`): a flick down (0.3 points per ms) or a drag past 20% of the sheet (at most 120 points) closes it.
 * Anything less, and any drag up, settles back. A sheet keeps one fixed height while it moves (owner, 2026-12-11:
 * "all should have a fixed height ... There should be no shadows overflow, kicking or any kind of distortion"), so it
 * has no half or full stops and never grows or shrinks under the finger.
 */
export function sheetDragEnd(g: { dy: number; vy: number; height: number }): 'close' | 'back' {
  if (g.dy <= 0) return 'back';
  return gestureEnd({ delta: g.dy, velocity: g.vy, size: g.height }) === 'complete' ? 'close' : 'back';
}

/** How far the sheet sits below its place for a drag: it follows the finger down and never rises above its place. */
export function sheetDragOffset(dy: number): number {
  return Math.max(0, dy);
}

/** A drag inside the content closes the sheet only when the content is already at the top and the drag is downwards. */
export function sheetContentTakesDrag(scrollTop: number, g: Pick<PanResponderGestureState, 'dx' | 'dy'>): boolean {
  return scrollTop <= 0 && g.dy > 0 && gestureStarts(g.dy, g.dx);
}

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

/** Whether a screen reader is on (controls that fade away stay for it). */
export function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled?.().then(setOn).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener?.('screenReaderChanged', setOn);
    return () => sub?.remove?.();
  }, []);
  return on;
}

// On the web the browser must not move the page while a sheet is dragged: the handle and title row take the whole
// touch, and the content never hands its scroll on to the page (no pull-to-refresh or page bounce under a sheet).
const webDragBar = (Platform.OS === 'web' ? { touchAction: 'none' } : {}) as object;
const webScroll = (Platform.OS === 'web' ? { overscrollBehavior: 'contain' } : {}) as object;

/**
 * A writing bar at a sheet's foot tells the sheet when its panel (emoji, stickers, GIFs) is open, so the title folds
 * where the two don't fit together, as it does with the keyboard up.
 */
export const SheetFootContext = createContext<((panelOpen: boolean) => void) | null>(null);

/** Drawn for screen readers only: reachable and announced, never seen. */
const screenReaderOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', top: 0, start: 0, ...(Platform.OS === 'web' ? { clipPath: 'inset(50%)' } : {}) } as const;

/**
 * A pull-up sheet (one styling rule, `parts.sheet`; owner, 2026-12-10 for swiping). On touch devices it swipes: drag
 * the handle or the title row down to close; inside the content a drag down closes only from the top. It keeps one
 * fixed height and only moves (owner, 2026-12-11: no kick or distortion); long content scrolls inside it. Close is drawn only where swiping isn't possible (a mouse or
 * trackpad, a TV, keyboard use); a screen reader always has a Close it can reach, and the escape gesture. Back, Esc
 * and a tap outside always close it. Reduced motion moves it at once. It never reaches above the standard line
 * (`sheetTopLine`, YouTube's panel height), at any text size and with the keyboard open.
 */
export function Sheet({ open, title, titleAside, closeLabel, words, onClose, children, footer, insets = { top: 0, bottom: 0 }, layer = 'modal', side = false, sideWidth = 420, topLine, above, testID }: SheetProps) {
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
  const inside = layer === 'overlay' && side;
  const closeShown = side || device.buttons;

  // Drag (owner, 2026-12-11: one fixed height, no kick): the sheet keeps the height it is drawn at and only moves down
  // with the finger. The drawn height is read from every layout, so a close always starts from where the sheet really
  // is (it once started from a height measured before the sheet knew the space it sits in, and jumped up first).
  const maxHeight = sheetMaxHeight({ line: sheetTopLine({ width, height, top: insets.top }), roomTop, room });
  const shown = useRef(0);
  const drop = useRef(new Animated.Value(0)).current;
  const scrollTop = useRef(0);
  const native = Platform.OS !== 'web';
  // Opening: the sheet slides up with its own `drop` (the Modal itself never animates, so nothing trails behind it).
  useEffect(() => {
    if (!open) return;
    if (reduced) {
      drop.setValue(0);
      return;
    }
    drop.setValue(room);
    Animated.timing(drop, { toValue: 0, ...move('in'), useNativeDriver: native }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, drop, reduced]);
  // The veil follows the sheet (owner, 2026-12-10: no faint shadow after a swipe down): full while the sheet is up, fading
  // as it moves down, gone when it is down; it comes back if the sheet settles back.
  const [veilSpan, setVeilSpan] = useState(maxHeight);
  // With the keyboard up and too little room for the title and the writing bar together (short screens, a browser
  // inside another app, 200% text), the title folds away so the field being typed in is never cut off (rule 23). Its
  // height is remembered from when it showed, so folding never makes it come back and go again.
  // (The room's top: while a writing bar floats on a keyboard that is only expected, the sheet keeps its whole place.)
  const keyboardUp = useRoomTop() !== null;
  const [titleSpan, setTitleSpan] = useState(0);
  const [footSpan, setFootSpan] = useState(0);
  const [footPanel, setFootPanel] = useState(false);
  const [panelSpan, setPanelSpan] = useState(0);
  const veil = drop.interpolate({ inputRange: [0, Math.max(1, veilSpan)], outputRange: [1, 0], extrapolate: 'clamp' });

  const closing = useRef(false);
  useEffect(() => {
    if (open) closing.current = false;
  }, [open]);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (reduced) return onClose();
    drop.stopAnimation();
    Animated.timing(drop, { toValue: (shown.current || maxHeight) + insets.bottom, ...move('out'), useNativeDriver: native }).start(() => onClose());
  }, [reduced, onClose, drop, insets.bottom, native, maxHeight]);
  const back = useCallback(() => {
    if (reduced) return drop.setValue(0);
    Animated.timing(drop, { toValue: 0, ...move('small'), useNativeDriver: native }).start();
  }, [reduced, drop, native]);

  // The drag reads the latest close and settle through a ref, so its tracker is made once and never rebuilt mid-drag (a
  // rebuilt tracker starts again from zero, and a sheet over the video then never went far enough to close).
  const latest = useRef({ close, back, swipes });
  latest.current = { close, back, swipes };
  const pan = useMemo(() => {
    const begin = () => drop.stopAnimation();
    const move = (_: unknown, g: PanResponderGestureState) => drop.setValue(sheetDragOffset(g.dy));
    const end = (_: unknown, g: PanResponderGestureState) => {
      if (sheetDragEnd({ dy: g.dy, vy: g.vy, height: shown.current || 1 }) === 'close') latest.current.close();
      else latest.current.back();
    };
    const handlers = { onPanResponderGrant: begin, onPanResponderMove: move, onPanResponderRelease: end, onPanResponderTerminate: end };
    return {
      // The handle and the title row claim the touch from its start and keep it, so nothing behind the sheet (the video
      // stage's own gestures) can take the drag; a press without movement settles back and changes nothing.
      bar: PanResponder.create({ onStartShouldSetPanResponder: () => latest.current.swipes, onMoveShouldSetPanResponder: (_e, g) => latest.current.swipes && gestureStarts(g.dy, g.dx), onPanResponderTerminationRequest: () => false, ...handlers }),
      content: PanResponder.create({ onMoveShouldSetPanResponderCapture: (_e, g) => latest.current.swipes && sheetContentTakesDrag(scrollTop.current, g), onPanResponderTerminationRequest: () => false, ...handlers }),
    };
  }, [drop]);

  const titleFolds = !!footer && (keyboardUp || footPanel) && panelSpan > 0 && titleSpan + footSpan + space.xl > panelSpan;
  const onLayout = (e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    shown.current = h;
    if (h > 0 && h !== veilSpan) setVeilSpan(h);
    setPanelSpan(h);
  };

  const panel = side
    ? { flex: 1, borderTopStartRadius: parts.sheet.radius, borderBottomStartRadius: parts.sheet.radius, paddingTop: insets.top + space.sm }
    : topLine !== undefined
    ? {
        height: Math.max(parts.sheet.minHeight, roomTop + (area ?? height) - topLine),
        maxHeight: roomTop + (area ?? height),
        borderTopLeftRadius: parts.sheet.radius,
        borderTopRightRadius: parts.sheet.radius,
      }
    : {
        maxHeight,
        borderTopLeftRadius: parts.sheet.radius,
        borderTopRightRadius: parts.sheet.radius,
      };

  const body = (
    <View style={[{ flex: 1, justifyContent: 'flex-end' }, inside ? { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 } : null]} ref={roomRef} onLayout={(e) => {
        setArea(Math.round(e.nativeEvent.layout.height));
        (roomRef.current as { measureInWindow?: (cb: (x: number, y: number) => void) => void } | null)?.measureInWindow?.((_x, y) => {
          if (Number.isFinite(y)) setRoomTop(Math.round(y));
        });
      }} testID={testID}>
      <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, opacity: veil }} testID={testID ? `${testID}-veil` : 'sheet-veil'}>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={close} style={{ flex: 1, backgroundColor: topLine !== undefined ? 'transparent' : cinema.veil }} />
      </Animated.View>
      {topLine !== undefined && !side ? above : null}
      <Animated.View style={[side ? { position: 'absolute', top: 0, bottom: 0, end: 0, width: sideWidth } : { width: '100%', maxWidth: parts.sheet.maxWidth, alignSelf: 'center' }, { transform: [{ translateY: drop }] }]}>
        <Animated.View
          accessibilityViewIsModal
          aria-modal
          role="dialog"
          aria-label={title}
          onAccessibilityEscape={close}
          onLayout={onLayout}
          style={[{ backgroundColor: colors.background.card, paddingBottom: insets.bottom + space.sm, overflow: 'hidden' }, panel]}
          {...({ dataSet: { part: side ? 'side-panel' : 'sheet', ...(topLine !== undefined && !side ? { topLine: String(Math.round(topLine)) } : {}) } } as object)}
        >
          <View style={swipes ? webDragBar : undefined} {...(swipes ? pan.bar.panHandlers : {})}>
            {swipes ? (
              <View
                accessible
                accessibilityLabel={words?.handle ?? closeLabel}
                accessibilityActions={[{ name: 'escape', label: closeLabel }]}
                onAccessibilityAction={(e) => {
                  if (e.nativeEvent.actionName === 'escape') close();
                }}
                style={{ alignItems: 'center', paddingTop: space.sm, paddingBottom: space.xxs }}
                testID={testID ? `${testID}-handle` : 'sheet-handle'}
              >
                <SheetHandleBar />
              </View>
            ) : null}
            <View
              onLayout={(e) => {
                const h = Math.round(e.nativeEvent.layout.height);
                if (h > 0) setTitleSpan(h);
              }}
              style={[{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingTop: space.sm, minHeight: closeShown ? undefined : parts.sheet.handleHeight }, titleFolds ? { display: 'none' } : null]}
            >
              {titleAside ? (
                <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                  <Text variant="heading.card" style={{ flexShrink: 1, minWidth: 0 }} accessibilityRole="header">{title}</Text>
                  {titleAside}
                </View>
              ) : (
                <Text variant="heading.card" style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }} accessibilityRole="header">{title}</Text>
              )}
              {closeShown ? (
                <Button size="sm" variant="secondary" label={closeLabel} onPress={close} testID={testID ? `${testID}-close` : 'sheet-close'} />
              ) : screenReader ? (
                <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={close} style={screenReaderOnly} testID={testID ? `${testID}-close-reader` : 'sheet-close-reader'} />
              ) : null}
            </View>
          </View>
          <View style={topLine !== undefined ? { flex: 1, minHeight: 0 } : { flexShrink: 1 }} {...(swipes ? pan.content.panHandlers : {})}>
            <KeyboardScroll
              style={[topLine !== undefined ? { flex: 1 } : { flexShrink: 1 }, webScroll]}
              scrollEventThrottle={16}
              onScroll={(e) => {
                scrollTop.current = e.nativeEvent.contentOffset.y;
              }}
              contentContainerStyle={{ paddingHorizontal: edge, paddingVertical: space.lg, gap: parts.sheet.gap }}
            >
              {children}
            </KeyboardScroll>
          </View>
          {footer ? <View onLayout={(e) => setFootSpan(Math.round(e.nativeEvent.layout.height))} style={{ paddingHorizontal: edge, paddingTop: space.sm, gap: space.sm }}><SheetFootContext.Provider value={setFootPanel}>{footer}</SheetFootContext.Provider></View> : null}
        </Animated.View>
      </Animated.View>
    </View>
  );

  if (inside) return open ? body : null;
  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <KeyboardRoom>{body}</KeyboardRoom>
    </Modal>
  );
}
