/**
 * The drawings of YuhPassport (registers/passport.v1.json): a place's stamp, a Fusion Moment, the dot map and Your Sky.
 * Each is one picture for a screen reader, or none where words beside it say the same. Never mirrored: a map, a stamp and
 * a person's own drawing look the same in every language.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Image, Pressable, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop, SvgXml } from 'react-native-svg';
import { dotsOf, dotsPath, fusionSvg, MAP_PLACES, middleOf, passport, placeStampSvg, seedOf, skySpots, type MapView, type StampKind } from '@yuhshi/registers/passport';
import { motion, parts } from '@yuhshi/tokens';
import { fontFamilyFor } from '../fonts';
import { move, useReducedMotion } from '../motion';
import { useTheme } from '../theme';
import { HUES } from './Thread';

const P = parts.passportPage;
const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', 'aria-hidden': true } as object;
const said = (label?: string) => (label ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label } : hidden);
export const spectrumHue = (n: number): string => HUES[((n % HUES.length) + HUES.length) % HUES.length]!;

/** A stamp's way onto the page: down in YuhShi's one pace, then a ring of its ink that fades. */
function Pressed({ on, after, size, ink, children }: { on: boolean; after: number; size: number; ink: string; children: ReactNode }) {
  const reduced = useReducedMotion();
  const plays = useRef(on).current;
  const down = useRef(new Animated.Value(plays ? 0 : 1)).current;
  const ring = useRef(new Animated.Value(plays ? 0 : 1)).current;
  useEffect(() => {
    if (!plays) return;
    if (reduced) { down.setValue(1); ring.setValue(1); return; }
    const go = Animated.sequence([
      Animated.delay(Math.min(after, P.living.atMost) * P.living.gap),
      Animated.parallel([
        Animated.timing(down, { toValue: 1, ...move('in'), useNativeDriver: true }),
        Animated.timing(ring, { toValue: 1, duration: motion.celebration, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]);
    go.start();
    // Left early, it stands on the page as if it had always been there.
    return () => go.stop();
  }, [plays, reduced, after, down, ring]);
  return (
    <View style={{ width: size, height: size }}>
      {plays && !reduced ? <Animated.View pointerEvents="none" {...hidden} style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: ink, opacity: ring.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.5, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.8, P.living.ring] }) }] }} /> : null}
      <Animated.View style={{ opacity: down.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform: [{ scale: down.interpolate({ inputRange: [0, 1], outputRange: [P.living.from, 1] }) }, { rotate: down.interpolate({ inputRange: [0, 1], outputRange: ['-9deg', '0deg'] }) }] }}>{children}</Animated.View>
    </View>
  );
}

/** A page that turns in from its side: from the end for the next one, from the start for the one before, and the cover as it opens. */
export function TurnedPage({ from, children, style }: { /** 1 from the end, -1 from the start, 0 it was simply there. */ from: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const { rtl } = useTheme();
  const at = useRef(new Animated.Value(from ? 0 : 1)).current;
  const side = useRef((rtl ? -1 : 1) * from).current;
  useEffect(() => {
    if (!side) return;
    if (reduced) return at.setValue(1);
    const go = Animated.timing(at, { toValue: 1, ...move('in'), useNativeDriver: true });
    go.start();
    return () => go.stop();
  }, [at, side, reduced]);
  return <Animated.View style={[style, { opacity: at.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }), transform: [{ perspective: 900 }, { translateX: at.interpolate({ inputRange: [0, 1], outputRange: [side * P.living.slide, 0] }) }, { rotateY: at.interpolate({ inputRange: [0, 1], outputRange: [`${side * P.living.turn}deg`, '0deg'] }) }] }]}>{children}</Animated.View>;
}

/** `art`: the stamp an artist of the place drew, once advisors approved it. Until it is in, or without a connection, YuhShi's own shows. */
export function PlaceStamp({ code, kind, size = P.stamp, label, art, fresh = false, after = 0 }: { code: string; kind: StampKind; size?: number; label?: string; art?: string; /** It comes down on its page as it is opened, and its ink spreads (C6); still with reduced motion. */ fresh?: boolean; /** How many stamps come down before it. */ after?: number }) {
  const [there, setThere] = useState(false);
  const { scheme } = useTheme();
  const xml = useMemo(() => placeStampSvg({ code, kind, size, inks: P.inks[scheme], font: `${fontFamilyFor(700)}, Figtree, system-ui, sans-serif` }), [code, kind, size, scheme]);
  return <Pressed on={fresh} after={after} size={size} ink={P.inks[scheme][seedOf(code) % P.inks[scheme].length]!}><View style={{ width: size, height: size, direction: 'ltr' }} {...said(label)}>{art && there ? null : <SvgXml xml={xml} width={size} height={size} />}{art ? <Image source={{ uri: art }} onLoad={() => setThere(true)} onError={() => setThere(false)} style={{ position: 'absolute', width: size, height: size, opacity: there ? 1 : 0 }} resizeMode="contain" /> : null}</View></Pressed>;
}

/** Two colours blending. `fresh`: it opens once, when the moment happens (motion.celebration; still with reduced motion). */
export function FusionArt({ id, hues, size, fresh = false, label }: { id: string; hues: readonly [number, number] | readonly number[]; size: number; fresh?: boolean; label?: string }) {
  const { scheme } = useTheme();
  const reduced = useReducedMotion();
  const open = useRef(new Animated.Value(fresh && !reduced ? 0 : 1)).current;
  useEffect(() => {
    if (fresh && !reduced) Animated.timing(open, { toValue: 1, duration: motion.celebration, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [fresh, reduced, open]);
  const xml = useMemo(() => fusionSvg({ id, from: spectrumHue(hues[0]!), to: spectrumHue(hues[1]!), size }), [id, hues[0], hues[1], size, scheme]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Animated.View style={{ width: size, height: size, opacity: open, transform: [{ scale: open.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }, { rotate: open.interpolate({ inputRange: [0, 1], outputRange: ['-40deg', '0deg'] }) }] }} {...said(label)}>
      <SvgXml xml={xml} width={size} height={size} />
    </Animated.View>
  );
}

/** The world as dots, with no border drawn; the places met are lit, the small ones with a ring so they are never missed. */
export function WorldMap({ met, view = 'world', width, label }: { met: readonly string[]; view?: MapView; width: number; label: string }) {
  const { scheme } = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const c = P.map[scheme];
  const box = passport.map.views[view] as [number, number, number, number];
  const lit = useMemo(() => met.filter((m) => MAP_PLACES.includes(m)), [met]);
  const rest = useMemo(() => dotsPath(MAP_PLACES.filter((m) => !lit.includes(m))), [lit]);
  const bright = useMemo(() => dotsPath(lit, 0.92), [lit]);
  return (
    <View style={{ width, height: Math.round((width * box[3]) / box[2]), direction: 'ltr' }} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Svg width="100%" height="100%" viewBox={box.join(' ')}>
        <Defs><LinearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="360" y2="177"><Stop offset="0" stopColor={c.lit[0]} /><Stop offset="0.5" stopColor={c.lit[1]} /><Stop offset="1" stopColor={c.lit[2]} /></LinearGradient></Defs>
        <Path d={rest} fill={c.dot} />
        <Path d={bright} fill={`url(#${id})`} />
        {lit.filter((m) => dotsOf(m) <= P.ringUpTo).map((m) => { const [x, y] = middleOf(m); return <Circle key={m} cx={x} cy={y} r={view === 'world' ? 3.4 : 2.4} fill="none" stroke={`url(#${id})`} strokeWidth={view === 'world' ? 0.9 : 0.6} />; })}
      </Svg>
    </View>
  );
}

export type SkyMoment = { id: string; hues: readonly number[] };
/** Every Fusion Moment as a star in its two colours, joined in the order they came. A tap opens the nearest one. */
export function SkyArt({ moments, width, height = P.sky, label, onPick }: { moments: readonly SkyMoment[]; width: number; height?: number; label: string; onPick: (id: string) => void }) {
  const { scheme } = useTheme();
  const key = useId().replace(/[^a-zA-Z0-9]/g, '');
  const c = P.night[scheme];
  const spots = useMemo(() => skySpots(moments.map((m) => m.id), width, height), [moments, width, height]);
  const dust = useMemo(() => Array.from({ length: 46 }, (_, i) => { const s = seedOf(`dust ${i}`); return [((s % 997) / 997) * width, (((s >>> 10) % 991) / 991) * height, 0.6 + (i % 3) * 0.4] as const; }), [width, height]);
  const nearest = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    const best = spots.map((s) => ({ s, far: Math.hypot(s.x - x, s.y - y) })).sort((a, b) => a.far - b.far)[0];
    if (best && best.far <= P.starReach) onPick(best.s.id);
  };
  const hue = new Map(moments.map((m) => [m.id, m.hues]));
  return (
    // The list under it says the same in words, so for a screen reader and the keyboard this is one picture, never a button.
    <Pressable onPress={nearest} focusable={false} tabIndex={-1 as never} accessible accessibilityRole="image" accessibilityLabel={label} style={{ width, height, borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: c.ground, direction: 'ltr' }} testID="sky-art">
      <Svg width={width} height={height} pointerEvents="none">
        <Defs>{spots.map((s) => <LinearGradient key={s.id} id={`${key}${s.id}`} x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={spectrumHue(hue.get(s.id)![0]!)} /><Stop offset="1" stopColor={spectrumHue(hue.get(s.id)![1]!)} /></LinearGradient>)}</Defs>
        {dust.map(([x, y, r], i) => <Circle key={i} cx={x} cy={y} r={r} fill={c.dust} />)}
        {spots.slice(1).map((s, i) => <Line key={s.id} x1={spots[i]!.x} y1={spots[i]!.y} x2={s.x} y2={s.y} stroke={c.line} strokeWidth={1} strokeDasharray="3 4" />)}
        {spots.map((s) => {
          const [r, k] = [s.r + 3, (s.r + 3) * 0.26];
          const star = [[0, -r], [k, -k], [r, 0], [k, k], [0, r], [-k, k], [-r, 0], [-k, -k]].map(([a, b]) => `${s.x + a!} ${s.y + b!}`).join('L');
          return [<Circle key={`${s.id}g`} cx={s.x} cy={s.y} r={r * 1.5} fill={`url(#${key}${s.id})`} fillOpacity={0.2} />, <Path key={s.id} d={`M${star}z`} fill={`url(#${key}${s.id})`} />];
        })}
      </Svg>
    </Pressable>
  );
}
