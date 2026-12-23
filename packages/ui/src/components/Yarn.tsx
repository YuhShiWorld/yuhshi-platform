/**
 * The YuhYarn player's own parts (owner, 2026-12-23: "It should play with the progress line showing as stories do play
 * ... a unique style for YuhShi"), from `parts.yarn` only:
 *
 * - `YarnProgress`: one segment per YuhYarn of the person, filling in white, with YuhShi's four-point Orbit spark on
 *   the front edge of the playing one (a gentle twinkle; still with reduced motion).
 * - `YarnRing`: the ring round a person's picture: Fusion for a new YuhYarn, grey once all are watched, coral for Live.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Platform, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { brand, fusion, neutral, parts, radius } from '@yuhshi/tokens';
import { useReducedMotion } from '../motion';

const Y = parts.yarn;
/** A four-point spark, drawn once: long points up, down, start and end. */
const SPARK = 'M5 0 C5.4 3 7 4.6 10 5 C7 5.4 5.4 7 5 10 C4.6 7 3 5.4 0 5 C3 4.6 4.6 3 5 0 Z';

export type YarnRingState = 'new' | 'watched' | 'live';

/** How far along (0 to 1) each segment is: watched ones full, the playing one its own share, the rest empty. */
export function yarnFill(k: number, at: number, share: number): number {
  return k < at ? 1 : k > at ? 0 : Math.max(0, Math.min(1, share));
}

export function YarnProgress({ count, at, share, paused = false, label, testID = 'yarn-progress' }: { count: number; at: number; share: number; paused?: boolean; /** Said by screen readers ("YuhYarn 1 of 2 from Adaeze Okafor"). */ label: string; testID?: string }) {
  const reduced = useReducedMotion();
  const twinkle = useRef(new Animated.Value(1)).current;
  const moving = !reduced && !paused;
  useEffect(() => {
    if (!moving) return twinkle.setValue(1);
    const native = Platform.OS !== 'web';
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(twinkle, { toValue: Y.sparkSwell, duration: Y.twinkleMs / 2, useNativeDriver: native }),
        Animated.timing(twinkle, { toValue: 1, duration: Y.twinkleMs / 2, useNativeDriver: native }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [moving, twinkle]);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: count, now: Math.min(count, at + 1) }} style={{ flexDirection: 'row', gap: Y.segmentGap, direction: 'ltr', height: Y.spark, alignItems: 'center' }} testID={testID}>
      {Array.from({ length: count }, (_, k) => {
        const fill = yarnFill(k, at, share);
        return (
          <View key={k} style={{ flex: 1, height: Y.segment, justifyContent: 'center' }} testID={`${testID}-${k + 1}`} {...({ dataSet: { fill: fill >= 1 ? 'full' : fill <= 0 ? 'empty' : 'playing' } } as object)}>
            <View style={{ height: Y.segment, borderRadius: radius.full, backgroundColor: `rgba(255,255,255,${Y.trackAlpha})`, overflow: 'hidden' }}>
              <View style={{ width: `${fill * 100}%`, height: Y.segment, borderRadius: radius.full, backgroundColor: neutral.white }} />
            </View>
            {k === at ? (
              <Animated.View
                aria-hidden
                pointerEvents="none"
                testID={`${testID}-spark`}
                {...({ dataSet: { spark: moving ? 'twinkling' : 'still' } } as object)}
                style={[
                  { position: 'absolute', left: `${fill * 100}%`, marginLeft: -Y.spark / 2, top: '50%', marginTop: -Y.spark / 2, width: Y.spark, height: Y.spark, transform: [{ scale: twinkle }] },
                  Platform.OS === 'web' ? ({ filter: `drop-shadow(0 0 ${Y.sparkGlow}px ${fusion.teal})` } as object) : { shadowColor: fusion.teal, shadowOpacity: 1, shadowRadius: Y.sparkGlow, shadowOffset: { width: 0, height: 0 } },
                ]}
              >
                <Svg width={Y.spark} height={Y.spark} viewBox="0 0 10 10">
                  <Path d={SPARK} fill={neutral.white} />
                </Svg>
              </Animated.View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** The ring's colours: Fusion (indigo into teal) for new, grey for watched, coral for Live. */
export function yarnRingColors(state: YarnRingState): { top: string; bottom: string } {
  if (state === 'live') return { top: brand.pulse, bottom: brand.pulse };
  if (state === 'watched') return { top: neutral.borderGrey, bottom: neutral.borderGrey };
  return { top: fusion.indigo, bottom: fusion.teal };
}

export function YarnRing({ state, children, testID }: { state: YarnRingState; children: ReactNode; testID?: string }) {
  const c = yarnRingColors(state);
  return (
    <View
      style={{ borderRadius: radius.full, padding: Y.ringGap, borderWidth: Y.ring, borderTopColor: c.top, borderStartColor: c.top, borderBottomColor: c.bottom, borderEndColor: c.bottom }}
      testID={testID}
      {...({ dataSet: { ring: state } } as object)}
    >
      {children}
    </View>
  );
}
