/**
 * The look of YuhShi Day (parts.day; Master Blueprint L37, the approved boards): the night sky, the globe with people
 * joining across it, the title, and each year's stamp. Everything here is decorative or read as one picture; with
 * reduced motion nothing moves.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop, SvgXml } from 'react-native-svg';
import * as emblemLight from '@yuhshi/brand/svg/emblem-light';
import { borderWidth, control, iconSize, neutral, parts, radius, space } from '@yuhshi/tokens';
import { GLOBE_ARCS, GLOBE_PLACES, globeSvg, stampSvg } from '@yuhshi/registers/day-art';
import { yuhshiDay } from '@yuhshi/registers/yuhshi-day';
import { fontFamilyFor } from '../fonts';
import type { IconName } from '@yuhshi/icons';
import { pressStyle, useReducedMotion } from '../motion';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

const D = parts.day;
const web = Platform.OS === 'web';
const image = (backgroundImage: string) => (web ? ({ backgroundImage } as object) : {});
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', 'aria-hidden': true } as object;

/** 0 to 1 over and over, only while it may move. */
function useAmbient(on: boolean, ms: number): Animated.Value {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) return v.setValue(0);
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: !web }));
    a.start();
    return () => a.stop();
  }, [on, ms, v]);
  return v;
}

// Where the twinkles sit, in hundredths of the sky, always the same.
const SKY = Array.from({ length: 27 }, (_, i) => ({ x: (i * 75.488 + 6) % 97, y: (i * 56.984 + 3) % 97, r: 1 + ((i * 7) % 10) / 6.5, colour: D.twinkles[i % D.twinkles.length]!, group: i % 3 }));

// Wide enough that the rays reach past the edges of any screen.
const RAYS = 3200;
/** The night sky behind everything: it fills what it is in. `rays` turn slowly behind an earned stamp. */
export function DaySky({ rays = false, round = 0 }: { rays?: boolean; round?: number }) {
  const reduced = useReducedMotion();
  const t = useAmbient(!reduced, D.twinkleMs);
  const spin = useAmbient(rays && !reduced, D.raysMs);
  const glow = useMemo(() => [0, 1, 2].map((g) => t.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: g === 0 ? [0.8, 0.5, 0.15, 0.5, 0.8] : g === 1 ? [0.45, 0.15, 0.5, 0.8, 0.45] : [0.3, 0.6, 0.8, 0.5, 0.3] })), [t]);
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, overflow: 'hidden', borderRadius: round, backgroundColor: D.sky }, image(D.skyImage)]} {...HIDDEN}>
      {rays ? (
        <Animated.View style={{ position: 'absolute', top: 215 - RAYS / 2, left: '50%', marginLeft: -RAYS / 2, width: RAYS, height: RAYS, transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
          <Svg width={RAYS} height={RAYS} viewBox="-100 -100 200 200">
            {Array.from({ length: 18 }, (_, i) => {
              const [a, b] = [(i * 20 * Math.PI) / 180, ((i * 20 + 8) * Math.PI) / 180];
              return <Path key={i} d={`M0 0L${100 * Math.cos(a)} ${100 * Math.sin(a)}A100 100 0 0 1 ${100 * Math.cos(b)} ${100 * Math.sin(b)}Z`} fill={D.ray} fillOpacity={D.rayOpacity} />;
            })}
          </Svg>
        </Animated.View>
      ) : null}
      {SKY.map((s, i) => (
        <Animated.View key={i} style={{ position: 'absolute', left: `${s.x}%`, top: `${s.y}%`, width: s.r * 2, height: s.r * 2, borderRadius: radius.full, backgroundColor: s.colour, opacity: reduced ? 0.5 : glow[s.group] }} />
      ))}
    </View>
  );
}

const Route = Animated.createAnimatedComponent(Path);
let made = 0;
/** The globe: people joining between countries. `label` is what a screen reader says for it. */
export function DayGlobe({ size = D.globeSize, label }: { size?: number; label?: string }) {
  const reduced = useReducedMotion();
  const [id] = useState(() => `globe${(made += 1)}`);
  const xml = useMemo(() => globeSvg(D.globe as unknown as Parameters<typeof globeSvg>[0], { size, routes: false, id }), [size, id]);
  const go = useAmbient(!reduced, D.routeMs);
  const beat = useAmbient(!reduced, D.pulseMs);
  const k = size / 300;
  return (
    <View style={{ width: size, height: size }} {...(label ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label } : HIDDEN)}>
      <SvgXml xml={xml} width={size} height={size} />
      <View style={{ position: 'absolute', top: 0, left: 0 }}>
        <Svg width={size} height={size} viewBox="0 0 300 300">
          <Defs>
            <LinearGradient id={`${id}-r`} x1="0" y1="0" x2="1" y2="0">
              {D.globe.route.map((c, i) => <Stop key={c} offset={i / 2} stopColor={c} />)}
            </LinearGradient>
          </Defs>
          {GLOBE_ARCS.map((d) => <Route key={d} d={d} stroke={`url(#${id}-r)`} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeDasharray="6 6" strokeDashoffset={go.interpolate({ inputRange: [0, 1], outputRange: [0, -60] })} />)}
        </Svg>
      </View>
      {GLOBE_PLACES.map(([x, y], i) => (
        <View key={i} style={{ position: 'absolute', left: (x - 8) * k, top: (y - 8) * k, width: 16 * k, height: 16 * k, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius.full, backgroundColor: D.globe.route[0], ...(reduced ? { opacity: 0.28 } : { opacity: beat.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }), transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.8] }) }] }) }} />
          <View style={{ width: 8 * k, height: 8 * k, borderRadius: radius.full, backgroundColor: D.globe.white }} />
        </View>
      ))}
    </View>
  );
}

/**
 * A year's stamp. Until it is earned it is a faded preview with a lock. The words round it and the year are part of the
 * drawing, like any seal; `label` says it in the reader's language.
 */
export function DayStamp({ year, size = D.stamp, locked = false, label }: { year: number; size?: number; locked?: boolean; label: string }) {
  const { scheme, colors } = useTheme();
  const [id] = useState(() => `stamp${(made += 1)}`);
  const xml = useMemo(() => stampSvg({ year, size, emblem: emblemLight.svg, ink: D.ink, white: neutral.white, font: `${fontFamilyFor(700)}, Figtree, system-ui, sans-serif`, id }), [year, size, id]);
  const badge = Math.max(D.badge, size / 3.2);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: size, height: size, direction: 'ltr' }}>
      <View style={{ opacity: locked ? (scheme === 'dark' ? yuhshiDay.stamp.fadedOnDark : yuhshiDay.stamp.fadedOnLight) : 1 }}>
        <SvgXml xml={xml} width={size} height={size} />
      </View>
      {locked ? (
        <View style={[{ position: 'absolute', right: -size * 0.04, bottom: -size * 0.02, width: badge, height: badge, borderRadius: radius.full, borderWidth: borderWidth.control, borderColor: neutral.white, backgroundColor: colors.brand.fill, alignItems: 'center', justifyContent: 'center' }]}>
          <Icon name="lock" size={badge * 0.55} color={neutral.white} />
        </View>
      ) : null}
    </View>
  );
}

/** "YuhShi Day" in the Day's own colours: the gradient on the web, plain white where words can't carry one. */
export function DayTitle({ children, big = false, align, header = true }: { children: string; big?: boolean; align?: 'center'; header?: boolean }) {
  const paint = web ? { backgroundImage: D.titleImage, backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', alignSelf: align === 'center' ? 'center' : 'flex-start' } : {};
  return (
    <Text variant={big ? 'display.hero' : 'heading.screen'} color={D.title} align={align} {...(header ? { accessibilityRole: 'header' as const } : {})} style={{ fontFamily: fontFamilyFor(700), fontWeight: '700', ...(paint as object) }}>
      {children}
    </Text>
  );
}

/** A button on the night sky, the shared button's size, corners and words: `main` carries the Fusion colours, the other is glass. */
export function DayButton({ label, icon, main = false, onPress, testID }: { label: string; icon: IconName; main?: boolean; onPress: () => void; testID?: string }) {
  const reduced = useReducedMotion();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        { minHeight: control.height, borderRadius: control.radius, paddingHorizontal: control.buttonPaddingInline, paddingVertical: space.sm, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, borderWidth: control.borderWidth, borderColor: main ? 'transparent' : D.glassLine, backgroundColor: main ? D.main : D.glass, opacity: pressed ? 0.9 : 1 },
        main ? image(D.mainImage) : null,
        pressStyle(pressed, reduced),
      ]}
    >
      <Icon name={icon} size={iconSize.sm} color={neutral.white} />
      <View style={{ flexShrink: 1 }}>
        <Text variant="label.button" color={neutral.white} align="center">{label}</Text>
      </View>
    </Pressable>
  );
}
