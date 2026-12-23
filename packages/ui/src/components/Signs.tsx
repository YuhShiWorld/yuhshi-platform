/**
 * YuhShi's message signs, "the bridge" (owner approved, 2026-12-23): the left dot is you, the right dot is them, in
 * every language. Each state has its own shape as well as its colour and is read aloud in words. `NewSpark` marks what is
 * new, never a number; `DoingRing` and `DoingNow` show what someone is doing now. Everything is still with reduced
 * motion. Sizes and times from `parts.signs`; the words come from the screen.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { fusion, neutral, parts, space } from '@yuhshi/tokens';
import { useReducedMotion } from '../motion';
import { useTheme } from '../theme';
import { SPARK_PATH } from './ProgressSpark';
import { Text } from './Text';

const S = parts.signs;
const native = Platform.OS !== 'web';
export type BridgeState = 'waiting' | 'sent' | 'received' | 'read' | 'failed';

/** 0 to 1, over and over, only while `on`. */
function useLoop(on: boolean, ms: number) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) return v.setValue(0);
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: native }));
    a.start();
    return () => a.stop();
  }, [on, ms, v]);
  return v;
}

let made = 0;
export function Bridge({ state, label, hue, size = S.bridge, onDark = false, testID }: {
  state: BridgeState;
  /** The state in words; without one the sign is decorative and the words beside it say it. */
  label?: string;
  /** The other person's own colour, for Read. */
  hue?: string;
  size?: number;
  /** On a dark note over a video. */
  onDark?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const wait = useLoop(state === 'waiting' && !reduced, S.breatheMs);
  const lit = useRef(new Animated.Value(1)).current;
  const was = useRef(state);
  useEffect(() => {
    if (was.current === state) return;
    was.current = state;
    if (reduced) return lit.setValue(1);
    lit.setValue(0.7);
    Animated.timing(lit, { toValue: 1, duration: S.changeMs, useNativeDriver: native }).start();
  }, [state, reduced, lit]);
  const id = useRef(`bridge${(made += 1)}`).current;
  const me = state === 'failed' ? colors.state.error.text : onDark ? neutral.white : colors.brand.text;
  const quiet = onDark ? neutral.white : colors.text.secondary;
  const them = hue ?? fusion.teal;
  const read = state === 'read';
  return (
    <Animated.View
      {...(label ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label } : { 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' as const })}
      testID={testID ?? `sign-${state}`}
      style={{ width: size, height: size * 0.7, opacity: state === 'waiting' ? wait.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.4, 1] }) : 1, transform: [{ scale: lit }] }}
    >
      <Svg width={size} height={size * 0.7} viewBox="0 -3 30 21">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={fusion.indigo} />
            <Stop offset="0.5" stopColor={fusion.violet} />
            <Stop offset="1" stopColor={fusion.teal} />
          </LinearGradient>
        </Defs>
        {state === 'waiting' ? <Circle cx={5} cy={14} r={2.6} fill="none" stroke={quiet} strokeWidth={1.6} /> : <Circle cx={5} cy={14} r={3.4} fill={me} />}
        {state === 'sent' ? <Path d="M6.6 10.2 Q9 7 12 6" fill="none" stroke={me} strokeWidth={1.8} strokeLinecap="round" /> : null}
        {state === 'failed' ? <Path d="M6.6 10.2 Q9 7 12 6 M18 6 Q21 7 23.4 10.2" fill="none" stroke={me} strokeWidth={1.8} strokeLinecap="round" /> : null}
        {state === 'received' || read ? <Path d="M6.4 10.4 Q15 1.6 23.6 10.4" fill="none" stroke={read ? `url(#${id})` : me} strokeWidth={read ? 2.6 : 1.8} strokeLinecap="round" /> : null}
        {state === 'waiting' ? null : <Circle cx={25} cy={14} r={read ? 3.4 : 2.7} fill={read ? them : 'none'} stroke={read ? 'none' : quiet} strokeWidth={1.5} />}
        {read ? <Path d={SPARK_PATH} fill={them} stroke={colors.background.canvas} strokeWidth={0.8} transform="translate(8.4 -2.6) scale(1.32)" /> : null}
      </Svg>
    </Animated.View>
  );
}

/** Something new to read: YuhShi's spark, never a number. */
export function NewSpark({ label, size = S.spark, color, testID = 'sign-new' }: { label?: string; size?: number; color?: string; testID?: string }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const v = useLoop(!reduced, S.sparkMs);
  return (
    <Animated.View {...(label ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label } : { 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' as const })} testID={testID} style={{ width: size, height: size, transform: [{ scale: v.interpolate({ inputRange: [0, 0.15, 0.3, 1], outputRange: [1, 1.22, 1, 1] }) }] }}>
      <Svg width={size} height={size} viewBox="0 0 10 10">
        <Path d={SPARK_PATH} fill={color ?? colors.brand.bright} />
      </Svg>
    </Animated.View>
  );
}

/** A spark travels round their picture while they write or choose; coral while they record a video. */
export function DoingRing({ hue, recording = false, size = S.ring, children }: { hue: string; recording?: boolean; size?: number; children: ReactNode }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const turn = useLoop(!reduced, S.turnMs);
  const color = recording ? colors.pulse.bright : hue;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} testID="doing-ring">
      {children}
      <Animated.View pointerEvents="none" aria-hidden style={{ position: 'absolute', width: size, height: size, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
        <Svg width={size} height={size} viewBox="0 0 44 44">
          <Path d="M22 3 A19 19 0 1 0 41 22" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" opacity={0.45} />
          <Path d={SPARK_PATH} fill={color} transform="translate(29 2.5) scale(1.2)" />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** "Kwame is writing", with the ring round their picture; read aloud once when it starts. */
export function DoingNow({ words, hue, recording = false, children, testID = 'doing-now' }: { words: string; hue: string; recording?: boolean; children: ReactNode; testID?: string }) {
  return (
    <View accessible accessibilityLiveRegion="polite" accessibilityLabel={words} testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <DoingRing hue={hue} recording={recording}>{children}</DoingRing>
      <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{words}</Text>
    </View>
  );
}

/** The line above the first message you haven't read. */
export function NewLine({ label, testID = 'new-line' }: { label: string; testID?: string }) {
  const { colors } = useTheme();
  const line = <View style={{ flex: 1, height: 1, backgroundColor: colors.brand.bright, opacity: 0.4 }} />;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={label} testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'stretch' }}>
      {line}
      <NewSpark />
      <Text variant="meta.footnote" color={colors.brand.text} style={{ fontWeight: '700' }}>{label}</Text>
      {line}
    </View>
  );
}
