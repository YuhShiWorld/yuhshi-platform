/**
 * The floating player's window (owner, 2026-12-23; registers/video.v1.json `floating`; `parts.floating`): a small
 * window over any YuhShi screen that keeps the video's shape.
 *
 * - Drag it anywhere; on letting go it snaps to the nearest side, clear of the edges and of the safe places.
 * - The round corner handle, on the side away from the screen's edge, makes it bigger or smaller for its shape.
 * - A tap shows its buttons, which hide by themselves; a drag off the side closes it.
 * - With a keyboard or a screen reader every button is reachable, and the handle has bigger and smaller as actions.
 *
 * These gestures belong to the window alone: it adds none to the screen under it (rule "control-conflicts").
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PanResponder, Platform, Pressable, View } from 'react-native';
import { cinemaDark, parts, touchTarget } from '@yuhshi/tokens';
import { moveCss, useReducedMotion } from '../motion';
import { gestureEnd } from '../gesture';

const F = parts.floating;
export type FloatShape = 'upright' | 'wide';
export type FloatSide = 'start' | 'end';
export type FloatPlace = { side: FloatSide; /** How far down the free room it sits, 0 (top) to 1 (bottom). */ down: number };
export type FloatBox = { width: number; height: number };
/** What the window keeps clear of: the top bar or status area, and whatever sits at the foot (bar, writing bar, keyboard). */
export type FloatSafe = { top: number; bottom: number };

export const floatShape = (aspect: number): FloatShape => (aspect >= 1 ? 'wide' : 'upright');

/** The smallest and largest width for a shape on this screen, never wider than the screen allows. */
export function floatLimits(shape: FloatShape, screen: FloatBox): { min: number; max: number; start: number } {
  const k = screen.width >= F.largeFrom ? F.largeScale : 1;
  const room = Math.max(60, screen.width - F.margin * 2);
  const max = Math.min(Math.round(F[shape].max * k), room);
  const min = Math.min(Math.round(F[shape].min * k), max);
  return { min, max, start: Math.max(min, Math.min(max, Math.round(F[shape].start * k))) };
}

/** A width kept inside the limits; the height follows the video's own shape and never passes the free room. */
export function floatSize(width: number, aspect: number, screen: FloatBox, safe: FloatSafe): FloatBox {
  const lim = floatLimits(floatShape(aspect), screen);
  const tall = Math.max(60, screen.height - safe.top - safe.bottom - F.margin * 2);
  let w = Math.max(lim.min, Math.min(lim.max, Math.round(width)));
  if (w / aspect > tall) w = Math.max(Math.min(lim.min, Math.round(tall * aspect)), Math.round(tall * aspect));
  return { width: w, height: Math.round(w / aspect) };
}

/** Where the window's top-left corner sits for a place: at its side, clear of the edges and the safe places. */
export function floatSpot(place: FloatPlace, box: FloatBox, screen: FloatBox, safe: FloatSafe, rtl: boolean): { left: number; top: number } {
  const onLeft = (place.side === 'start') !== rtl;
  const free = Math.max(0, screen.height - safe.top - safe.bottom - F.margin * 2 - box.height);
  return { left: onLeft ? F.margin : screen.width - F.margin - box.width, top: safe.top + F.margin + Math.round(free * Math.max(0, Math.min(1, place.down))) };
}

/** The place a dropped window snaps to: the nearest side, as far down as it was let go. */
export function floatSnap(drop: { left: number; top: number }, box: FloatBox, screen: FloatBox, safe: FloatSafe, rtl: boolean): FloatPlace {
  const onLeft = drop.left + box.width / 2 < screen.width / 2;
  const free = Math.max(1, screen.height - safe.top - safe.bottom - F.margin * 2 - box.height);
  return { side: onLeft !== rtl ? 'start' : 'end', down: Math.max(0, Math.min(1, (drop.top - safe.top - F.margin) / free)) };
}

/**
 * Safe places (rule "floating-player"): a settled window never covers Send, Report, a payment button or anything
 * else marked `floatClear`. It moves aside by itself: to the other side at the same height, or else up or down to
 * the nearest free place; it comes back when the way is clear. With nowhere free it stays where the person put it.
 */
export function floatAside(place: FloatPlace, box: FloatBox, screen: FloatBox, safe: FloatSafe, rtl: boolean, keepClear: readonly { left: number; top: number; width: number; height: number }[]): FloatPlace {
  if (keepClear.length === 0) return place;
  const free = (p: FloatPlace) => {
    const at = floatSpot(p, box, screen, safe, rtl);
    return !keepClear.some((k) => at.left < k.left + k.width && k.left < at.left + box.width && at.top < k.top + k.height && k.top < at.top + box.height);
  };
  if (free(place)) return place;
  const other: FloatSide = place.side === 'start' ? 'end' : 'start';
  const tries: FloatPlace[] = [{ side: other, down: place.down }];
  for (let step = 1; step <= 10; step += 1) {
    for (const down of [place.down - step / 10, place.down + step / 10]) {
      if (down < 0 || down > 1) continue;
      tries.push({ side: place.side, down }, { side: other, down });
    }
  }
  return tries.find(free) ?? place;
}
/** Marks a control a floating window keeps clear of: spread on its pressable (the shared buttons do it by their icon). */
export const floatClear = Platform.OS === 'web' ? ({ dataSet: { floatClear: 'yes' } } as object) : {};
export const floatClearFor = (icon: string | undefined | null): object => (icon && (F.clearIcons as readonly string[]).includes(icon) ? floatClear : {});
/** The marked controls on screen now (the web; the phone apps mark theirs with their device builds). */
function keepClearNow(skip: Element | null): { left: number; top: number; width: number; height: number }[] {
  if (typeof document === 'undefined') return [];
  const out: { left: number; top: number; width: number; height: number }[] = [];
  document.querySelectorAll('[data-float-clear]').forEach((e) => {
    if (skip && skip.contains(e)) return;
    const r = e.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth) out.push({ left: r.left, top: r.top, width: r.width, height: r.height });
  });
  return out;
}

/** Swiped off its own side: the one gesture setting decides (a flick, or a drag far enough), never towards the middle. */
export function floatClosed(dx: number, vx: number, place: FloatPlace, box: FloatBox, rtl: boolean): boolean {
  const onLeft = (place.side === 'start') !== rtl;
  const off = onLeft ? -dx : dx;
  return off > 0 && gestureEnd({ delta: off, velocity: onLeft ? -vx : vx, size: box.width }) === 'complete';
}

export function FloatingPlayer({
  aspect, screen, safe, width, place, rtl, onChange, onClose, onTap, shown, label, handleLabel, biggerLabel, smallerLabel, children, buttons, testID = 'floating-player',
}: {
  aspect: number;
  screen: FloatBox;
  safe: FloatSafe;
  /** The remembered width for this shape (null: the starting size). */
  width: number | null;
  place: FloatPlace;
  rtl: boolean;
  onChange: (next: { width: number; place: FloatPlace }) => void;
  onClose: () => void;
  /** A tap on the window (shows its buttons). */
  onTap: () => void;
  /** Whether the buttons show now. */
  shown: boolean;
  label: string;
  handleLabel: string;
  biggerLabel: string;
  smallerLabel: string;
  children: ReactNode;
  buttons: ReactNode;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const shape = floatShape(aspect);
  const lim = floatLimits(shape, screen);
  const box = floatSize(width ?? lim.start, aspect, screen, safe);
  // Moved aside for a marked control, until the way is clear again; the place the person chose is kept.
  const [aside, setAside] = useState<FloatPlace | null>(null);
  const frame = useRef<unknown>(null);
  const settled = useRef({ place, box, screen, safe, rtl });
  settled.current = { place, box, screen, safe, rtl };
  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const look = () => {
      const c = settled.current;
      const next = floatAside(c.place, c.box, c.screen, c.safe, c.rtl, keepClearNow(frame.current as unknown as Element | null));
      const moved = next.side !== c.place.side || next.down !== c.place.down;
      setAside((was) => (moved ? (was && was.side === next.side && was.down === next.down ? was : next) : null));
    };
    look();
    const t = setInterval(look, F.asideMs);
    return () => clearInterval(t);
  }, []);
  const rest = floatSpot(aside ?? place, box, screen, safe, rtl);
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const [sizing, setSizing] = useState<number | null>(null);
  const live = useRef({ box, rest, place, screen, safe, rtl, aspect, onChange, onClose, onTap, lim });
  live.current = { box, rest, place, screen, safe, rtl, aspect, onChange, onClose, onTap, lim };

  const mover = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.max(Math.abs(g.dx), Math.abs(g.dy)) > parts.gesture.start,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => setDrag({ dx: g.dx, dy: g.dy }),
        onPanResponderRelease: (_e, g) => {
          const L = live.current;
          setDrag(null);
          if (Math.max(Math.abs(g.dx), Math.abs(g.dy)) <= parts.gesture.start) return L.onTap();
          if (Math.abs(g.dx) > Math.abs(g.dy) && floatClosed(g.dx, g.vx, L.place, L.box, L.rtl)) return L.onClose();
          L.onChange({ width: L.box.width, place: floatSnap({ left: L.rest.left + g.dx, top: L.rest.top + g.dy }, L.box, L.screen, L.safe, L.rtl) });
        },
        onPanResponderTerminate: () => setDrag(null),
      }),
    [],
  );
  // The handle sits on the side away from the screen's edge: pulling it away from that edge makes the window bigger.
  const onLeft = ((aside ?? place).side === 'start') !== rtl;
  const sizer = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => {
          const L = live.current;
          const left = (L.place.side === 'start') !== L.rtl;
          setSizing(floatSize(L.box.width + (left ? g.dx : -g.dx), L.aspect, L.screen, L.safe).width);
        },
        onPanResponderRelease: (_e, g) => {
          const L = live.current;
          const left = (L.place.side === 'start') !== L.rtl;
          setSizing(null);
          L.onChange({ width: floatSize(L.box.width + (left ? g.dx : -g.dx), L.aspect, L.screen, L.safe).width, place: L.place });
        },
        onPanResponderTerminate: () => setSizing(null),
      }),
    [],
  );
  const step = (way: 1 | -1) => onChange({ width: floatSize(box.width + way * F.step, aspect, screen, safe).width, place });

  const shownBox = sizing === null ? box : floatSize(sizing, aspect, screen, safe);
  const spot = sizing === null ? rest : floatSpot(place, shownBox, screen, safe, rtl);
  const left = spot.left + (drag?.dx ?? 0);
  const top = spot.top + (drag?.dy ?? 0);
  // It settles at once while dragged; otherwise it moves to its place inside the one speed rule (none with reduced motion).
  const settle = Platform.OS === 'web' && !drag && sizing === null && !reduced ? ({ transition: `left ${moveCss('small')}, top ${moveCss('small')}, width ${moveCss('small')}, height ${moveCss('small')}` } as object) : null;
  useEffect(() => setDrag(null), [place.side, place.down]);

  return (
    <View
      ref={frame as never}
      accessibilityRole="toolbar"
      accessibilityLabel={label}
      style={[
        { position: Platform.OS === 'web' ? ('fixed' as 'absolute') : 'absolute', left, top, width: shownBox.width, height: shownBox.height, borderRadius: F.radius, overflow: 'hidden', backgroundColor: cinemaDark.background, zIndex: 800 },
        Platform.OS === 'web' ? ({ boxShadow: `0 6px 24px ${cinemaDark.halo}`, touchAction: 'none', userSelect: 'none' } as object) : { elevation: 12 },
        settle,
      ]}
      testID={testID}
      {...({ dataSet: { shape, side: (aside ?? place).side, aside: aside ? 'yes' : 'no', buttons: shown ? 'shown' : 'hidden' } } as object)}
    >
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>{children}</View>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} {...mover.panHandlers} testID={`${testID}-surface`} />
      {buttons}
      {/* The resize handle: its own drag, with bigger and smaller as actions for a screen reader, a keyboard or a TV. */}
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={handleLabel}
        accessibilityActions={[{ name: 'increment', label: biggerLabel }, { name: 'decrement', label: smallerLabel }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        {...(Platform.OS === 'web' ? ({ onKeyDown: (e: { key: string; preventDefault: () => void }) => { if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') { e.preventDefault(); step(1); } else if (e.key === '-' || e.key === 'ArrowDown') { e.preventDefault(); step(-1); } } } as object) : {})}
        style={[{ position: 'absolute', bottom: 0, width: touchTarget.min, height: touchTarget.min, alignItems: 'center', justifyContent: 'center', opacity: shown || sizing !== null ? 1 : 0 }, onLeft ? { right: 0 } : { left: 0 }]}
        testID={`${testID}-handle`}
        {...sizer.panHandlers}
      >
        <View style={{ width: F.handle, height: F.handle, borderRadius: F.handle / 2, backgroundColor: cinemaDark.glassStrong, borderWidth: 1, borderColor: cinemaDark.rim }} />
      </Pressable>
    </View>
  );
}
