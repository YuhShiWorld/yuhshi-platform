/**
 * Wings, a quick reaction to a turn in a YuhShi (registers/turn-wings.v1.json; Master Blueprint L23): YuhShi's leaf-wings
 * (never the locked logo's wings) in the colour of the person who gave it. Each kind has its own resting shape, so it
 * reads without moving, and plays its gesture once: thanks folds and bows, well done opens and lifts, beautiful
 * flutters under a spark, tell me more beckons. Still with reduced motion. Decorative: the words beside it say it.
 */
import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { fusion, parts } from '@yuhshi/tokens';
import { useReducedMotion } from '../motion';
import { useTheme } from '../theme';

export type WingGestureKind = 'thanks' | 'well-done' | 'beautiful' | 'more';
type Pose = { left: number[]; right: number[]; tilt?: number[]; lift?: number[] };

/** One wing, from the point where both meet (50, 78). */
const LEAF = 'M50 78C28 76 10 60 12 36C32 38 46 54 50 78Z';
const JOINT = '50% 78%';
const SPARK = 'M50 8L53.6 18.4L64 22L53.6 25.6L50 36L46.4 25.6L36 22L46.4 18.4Z';

/** Degrees over the gesture, inwards positive; every line ends in the kind's own resting shape. */
const POSES: Record<WingGestureKind, Pose> = {
  thanks: { left: [0, 34, 34, 34, 34], right: [0, 34, 34, 34, 34], lift: [0, 0, 8, 8, 0] },
  'well-done': { left: [10, -24, 6, -24, -14], right: [10, -24, 6, -24, -14], lift: [0, -5, 1, -5, 0] },
  beautiful: { left: [0, 16, -4, 16, 0], right: [0, 16, -4, 16, 0] },
  more: { left: [0, 0, 0, 0, 0], right: [0, 40, 4, 40, 30], tilt: [0, 6, 6, 6, 6] },
};
const STEPS = [0, 0.25, 0.5, 0.75, 1];

export function WingGesture({ kind, hue, size = parts.wings.size, play = 0, testID }: {
  kind: WingGestureKind;
  /** The colour of the person who gave it. */
  hue?: string;
  size?: number;
  /** Plays again each time this changes; null keeps it still. */
  play?: number | null;
  testID?: string;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const at = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (play === null || reduced) return at.setValue(1);
    at.setValue(0);
    const a = Animated.timing(at, { toValue: 1, duration: parts.wings.playMs, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' });
    a.start();
    return () => a.stop();
  }, [play, kind, reduced, at]);
  const p = POSES[kind];
  const colour = hue ?? fusion.teal;
  const turn = (d: number[], way: 1 | -1) => at.interpolate({ inputRange: STEPS, outputRange: d.map((x) => `${x * way}deg`) });
  const fill = { position: 'absolute', left: 0, top: 0, width: size, height: size, transformOrigin: JOINT } as const;
  return (
    <View style={{ width: size, height: size }} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={testID}>
      <Animated.View
        style={{ width: size, height: size, transformOrigin: JOINT, transform: [{ translateY: at.interpolate({ inputRange: STEPS, outputRange: (p.lift ?? [0, 0, 0, 0, 0]).map((y) => (y * size) / 100) }) }, { rotate: turn(p.tilt ?? [0, 0, 0, 0, 0], 1) }] }}
      >
        <Animated.View style={[fill, { transform: [{ rotate: turn(p.left, 1) }] }]}>
          <Svg width={size} height={size} viewBox="0 0 100 100"><Path d={LEAF} fill={colour} /></Svg>
        </Animated.View>
        <Animated.View style={[fill, { transform: [{ rotate: turn(p.right, -1) }] }]}>
          <Svg width={size} height={size} viewBox="0 0 100 100"><Path d={LEAF} fill={colour} opacity={0.72} transform="matrix(-1 0 0 1 100 0)" /></Svg>
        </Animated.View>
        <View style={fill}>
          <Svg width={size} height={size} viewBox="0 0 100 100">
            <Circle cx={50} cy={82} r={9} fill={colour} stroke={colors.background.card} strokeWidth={3} />
            {kind === 'beautiful' ? <Path d={SPARK} fill={colour} /> : null}
          </Svg>
        </View>
      </Animated.View>
    </View>
  );
}
