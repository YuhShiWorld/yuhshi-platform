/**
 * The one mark of where a video is on its line, on every player in YuhShi (owner, 2026-12-23: "Ensure knob is the
 * same across all players in the entire YuhShi ecosystem"): YuhShi's four-point Orbit spark, first drawn for the
 * YuhYarn player. It rides the playhead of the video line, of every YuhBit and of every YuhYarn segment, twinkles
 * gently while the video plays (still with reduced motion, while paused and under the finger) and grows while it is
 * dragged. Sizes from `parts.scrub` only; no player draws its own knob.
 */
import { useEffect, useRef } from 'react';
import { Animated, Platform, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { fusion, neutral, parts } from '@yuhshi/tokens';
import { useReducedMotion } from '../motion';

const S = parts.scrub;
/** A four-point spark, drawn once: long points up, down, start and end. */
export const SPARK_PATH = 'M5 0 C5.4 3 7 4.6 10 5 C7 5.4 5.4 7 5 10 C4.6 7 3 5.4 0 5 C3 4.6 4.6 3 5 0 Z';
/** The same spark for a page that is not drawn by React (the computer's floating window). */
export const sparkSvg = (size: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 10 10"><path d="${SPARK_PATH}" fill="${neutral.white}"/></svg>`;

export function ProgressSpark({ dragging = false, moving = false, style, testID }: {
  /** Under the finger: larger, and still. */
  dragging?: boolean;
  /** The video is playing: a gentle twinkle. */
  moving?: boolean;
  /** Where it sits: the caller gives `left` (the playhead); the spark centres itself on it. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const size = dragging ? S.knobDragging : S.knob;
  const twinkle = useRef(new Animated.Value(1)).current;
  const twinkles = moving && !dragging && !reduced;
  useEffect(() => {
    if (!twinkles) return twinkle.setValue(1);
    const native = Platform.OS !== 'web';
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(twinkle, { toValue: S.sparkSwell, duration: S.twinkleMs / 2, useNativeDriver: native }),
        Animated.timing(twinkle, { toValue: 1, duration: S.twinkleMs / 2, useNativeDriver: native }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [twinkles, twinkle]);
  return (
    <Animated.View
      aria-hidden
      pointerEvents="none"
      testID={testID}
      {...({ dataSet: { spark: twinkles ? 'twinkling' : 'still', size: dragging ? 'dragging' : 'resting' } } as object)}
      style={[
        { position: 'absolute', top: '50%', marginTop: -size / 2, marginLeft: -size / 2, width: size, height: size, transform: [{ scale: twinkle }] },
        Platform.OS === 'web' ? ({ filter: `drop-shadow(0 0 ${S.sparkGlow}px ${fusion.teal})` } as object) : { shadowColor: fusion.teal, shadowOpacity: 1, shadowRadius: S.sparkGlow, shadowOffset: { width: 0, height: 0 } },
        style,
      ]}
    >
      <Svg width={size} height={size} viewBox="0 0 10 10">
        <Path d={SPARK_PATH} fill={neutral.white} />
      </Svg>
    </Animated.View>
  );
}
