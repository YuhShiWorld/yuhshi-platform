/**
 * Slider (owner, 2026-12-09: minimal controls). One slider in place of − and + rows: drag the handle, tap the track,
 * use the arrow keys (Page keys move further, Home and End go to the ends), or swipe up and down with a screen reader
 * (an adjustable control). It snaps to its steps, and to the centre value (usually 0) with a small pull; a double tap
 * puts it back to the centre. The value is shown beside the label, and right-to-left mirrors the track.
 */
import { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, View, type LayoutChangeEvent } from 'react-native';
import { parts, radius, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Text } from './Text';

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  /** What people read for a value (for example "+20" or "1.5×"). */
  format?: (value: number) => string;
  /** The value a double tap goes back to, marked on the track; it pulls the handle a little when near. */
  centre?: number;
  /** Words only for screen readers when the visible label is not enough. */
  accessibilityHint?: string;
  /** Hide the visible label (the tabs above already say what it is); it is still read out. */
  hideLabel?: boolean;
  testID?: string;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** The value for a raw position: on a step, and, while dragging (pull), drawn to the centre when within most of a step. */
export function snapValue(raw: number, { min, max, step, centre }: { min: number; max: number; step: number; centre?: number }, pull = false): number {
  if (pull && centre !== undefined && Math.abs(raw - centre) < step * 0.75) return centre;
  const v = Math.round((clamp(raw, min, max) - min) / step) * step + min;
  return Number(clamp(v, min, max).toFixed(4));
}

export function Slider({ label, value, min, max, step, onChange, format = (v) => String(v), centre, accessibilityHint, hideLabel = false, testID }: SliderProps) {
  const { colors, rtl } = useTheme();
  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  const lastTap = useRef(0);
  const span = max - min || 1;
  const frac = (clamp(value, min, max) - min) / span;
  const set = (v: number, pull = false) => {
    const s = snapValue(v, { min, max, step, centre }, pull);
    if (s !== value) onChange(s);
  };
  const fromX = (x: number) => {
    const f = clamp(x / Math.max(1, width), 0, 1);
    return min + (rtl ? 1 - f : f) * span;
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 2,
        onPanResponderGrant: (e) => {
          setDragging(true);
          const now = Date.now();
          if (centre !== undefined && now - lastTap.current < 300) {
            onChange(centre);
            lastTap.current = 0;
            return;
          }
          lastTap.current = now;
          set(fromX(e.nativeEvent.locationX), true);
        },
        onPanResponderMove: (e) => set(fromX(e.nativeEvent.locationX), true),
        onPanResponderRelease: () => setDragging(false),
        onPanResponderTerminate: () => setDragging(false),
      }),
    // The responder reads the latest value and width through these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, value, min, max, step, centre, rtl],
  );
  const shown = format(value);
  const keys = (e: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
    const k = e.nativeEvent.key;
    const big = Math.max(step, span / 10);
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    let next: number | null = null;
    if (k === forward || k === 'ArrowUp') next = value + step;
    else if (k === back || k === 'ArrowDown') next = value - step;
    else if (k === 'PageUp') next = value + big;
    else if (k === 'PageDown') next = value - big;
    else if (k === 'Home') next = min;
    else if (k === 'End') next = max;
    if (next === null) return;
    e.preventDefault?.();
    set(next);
  };
  const thumb = parts.slider.thumb;
  const at = frac * Math.max(0, width - thumb);
  const centreAt = centre === undefined ? null : ((centre - min) / span) * Math.max(0, width - thumb) + thumb / 2;
  return (
    <View style={{ gap: space.xs }} testID={testID}>
      {hideLabel ? null : (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' }}>
          <Text variant="label.control" tone="primary" style={{ flexShrink: 1 }}>{label}</Text>
          <Text variant="data.value" tone={dragging ? 'primary' : 'secondary'} testID={testID ? `${testID}-value` : undefined}>{shown}</Text>
        </View>
      )}
      <View
        accessible
        focusable
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        accessibilityValue={{ min, max, now: value, text: shown }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => set(value + (e.nativeEvent.actionName === 'increment' ? step : -step))}
        {...(Platform.OS === 'web'
          ? ({ role: 'slider', 'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': value, 'aria-valuetext': shown, tabIndex: 0, onKeyDown: keys } as object)
          : {})}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        testID={testID ? `${testID}-track` : undefined}
        style={{ height: parts.slider.hit, justifyContent: 'center', borderRadius: radius.md }}
        {...responder.panHandlers}
      >
        <View pointerEvents="none" style={{ height: parts.slider.track, borderRadius: parts.slider.track, backgroundColor: colors.border.control, marginHorizontal: thumb / 2 }} />
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            height: parts.slider.track,
            borderRadius: parts.slider.track,
            backgroundColor: colors.brand.fill,
            // Filled from the centre when there is one (so + and − read at a glance), else from the start.
            ...(() => {
              const from = centreAt ?? thumb / 2;
              const to = at + thumb / 2;
              const a = Math.min(from, to);
              const len = Math.abs(to - from);
              return rtl ? { right: a, width: len } : { left: a, width: len };
            })(),
          }}
        />
        {centreAt !== null ? (
          <View pointerEvents="none" style={{ position: 'absolute', [rtl ? 'right' : 'left']: centreAt - 1, width: 2, height: parts.slider.centreMark, borderRadius: 1, backgroundColor: colors.text.secondary }} />
        ) : null}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            [rtl ? 'right' : 'left']: at,
            width: thumb,
            height: thumb,
            borderRadius: thumb / 2,
            backgroundColor: colors.background.card,
            borderWidth: parts.slider.thumbBorder,
            borderColor: colors.brand.fill,
            transform: [{ scale: dragging ? 1.15 : 1 }],
          }}
        />
      </View>
    </View>
  );
}
