/**
 * Motion for every tappable part (Hybrid Premium Layout V1, owner 2026-12-08): a slight press-in on the micro curve,
 * and none of it when the person asked their device for less motion.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing, Platform } from 'react-native';
import { easing, motion, parts } from '@yuhshi/tokens';

/** Whether the person asked their device for less motion (system setting); decorative movement then stops. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled?.().then((v) => live && setReduced(v)).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduced);
    return () => {
      live = false;
      sub?.remove();
    };
  }, []);
  return reduced;
}

/** The press-in: scale while pressed, eased on the web; nothing moves with reduced motion. */
export function pressStyle(pressed: boolean, reduced: boolean, enabled = true): object {
  if (reduced) return {};
  const web = Platform.OS === 'web'
    ? { transitionProperty: 'transform, background-color, opacity', transitionDuration: `${parts.press.duration}ms`, transitionTimingFunction: easing.micro }
    : {};
  return { ...web, transform: [{ scale: pressed && enabled ? parts.press.scale : 1 }] };
}

/** The move between clean and immersive mode, and screen colour changes: eased on the web, instant when reduced. */
export function moodStyle(reduced: boolean): object {
  if (reduced || Platform.OS !== 'web') return {};
  return { transitionProperty: 'background-color, color', transitionDuration: `${parts.mood.duration}ms`, transitionTimingFunction: easing.mode };
}

/**
 * YouTube's pace for every move (rule "speed", owner 2026-12-17): `move('in')` for something arriving (a sheet, a panel,
 * the pushed-up video), `move('out')` for something leaving, `move('small')` for small changes. Use it in every
 * `Animated.timing`; no screen sets its own duration.
 */
export function move(kind: 'in' | 'out' | 'small'): { duration: number; easing: (t: number) => number } {
  const [a, b, c, d] = kind === 'out' ? easing.bezier.exit : kind === 'in' ? easing.bezier.enter : easing.bezier.micro;
  return { duration: kind === 'out' ? motion.panelOut : kind === 'in' ? motion.panel : motion.fast, easing: Easing.bezier(a, b, c, d) };
}

/** The same pace for web styles: `transition` values for a property that moves in or changes. */
export function moveCss(kind: 'in' | 'out' | 'small'): string {
  const ms = kind === 'out' ? motion.panelOut : kind === 'in' ? motion.panel : motion.fast;
  return `${ms}ms ${kind === 'out' ? easing.exit : kind === 'in' ? easing.enter : easing.micro}`;
}
