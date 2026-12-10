/**
 * The YuhShi Orbit save ring (owner, 2026-12-10, LOCKED: "a progress circle round the save button and no text on
 * screen … stylish and unique to YuhShi"). Round the Save icon while a copy is made:
 * - a thin track; the arc grows clockwise from the top in the Fusion gradient (anticlockwise in right-to-left), easing
 *   between real progress updates so it never jumps;
 * - the Orbit spark (a four-point spark with a soft teal glow, from the avatar's Orbit and sparks, never the logo) rides
 *   the leading end, turning as it goes; the icon dims so the ring reads first;
 * - done: the spark goes, the ring swells, eight tiny sparks burst out and fade, the icon becomes a gradient tick with a
 *   small pop; after about 1.1 s everything fades and the Save icon returns;
 * - failed: ring and spark fade away; the caller shows its short message.
 * No words on screen: screen readers hear the percent at 25, 50, 75 and 100 and "Saved".
 * Reduced motion: the arc still fills, no spark turn, no burst, the tick without the pop.
 * Lite: a flat Spirit arc, no glow, no burst.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { fusion, parts, saveRingColor } from '@yuhshi/tokens';
import { useReducedMotion } from '../motion';
import { announcePlayback } from './PlayPulse';

export type OrbitPhase = 'idle' | 'saving' | 'saved' | 'failed';

const R = parts.saveRing;
const C = 2 * Math.PI * R.radius;
const MID = R.box / 2;

/** The arc and the spark for a share of 0–1 (exported for tests). */
export function orbitGeometry(share: number, rtl = false): { dashOffset: number; spark: { x: number; y: number; angle: number } } {
  const k = Math.max(0, Math.min(1, share));
  const deg = -90 + (rtl ? -1 : 1) * 360 * k;
  const a = (deg * Math.PI) / 180;
  return { dashOffset: C * (1 - k), spark: { x: MID + R.radius * Math.cos(a), y: MID + R.radius * Math.sin(a), angle: deg } };
}

/** The Orbit spark: four points, like the avatar's sparks. */
function spark(x: number, y: number, r: number): string {
  const q = r * 0.3;
  return `M${x} ${y - r}L${x + q} ${y - q}L${x + r} ${y}L${x + q} ${y + q}L${x} ${y + r}L${x - q} ${y + q}L${x - r} ${y}L${x - q} ${y - q}Z`;
}

export interface OrbitProgressProps {
  phase: OrbitPhase;
  /** 0–1 while saving (real progress; uneven is fine). */
  progress: number;
  /** On the dark video stage (white track) or a light screen (indigo track). */
  onStage?: boolean;
  /** The icon inside (the Save icon); hidden by the tick when done. */
  children: ReactNode;
  /** The ring's size in points (the box round the icon). */
  size?: number;
  rtl?: boolean;
  lite?: boolean;
  /** Screen-reader words: the percent ("Saving 50%") and "Saved". */
  words: { progress: (percent: number) => string; saved: string };
  /** Called when the celebration or the fade has finished, so the caller returns to idle. */
  onSettled?: () => void;
  testID?: string;
}

export function OrbitProgress({ phase, progress, onStage = true, children, size = R.box, rtl = false, lite = false, words, onSettled, testID = 'orbit-progress' }: OrbitProgressProps) {
  const reduced = useReducedMotion();
  // The shown share eases towards the real one, so uneven progress never jumps.
  const [shown, setShown] = useState(0);
  const target = phase === 'saving' ? progress : phase === 'saved' ? 1 : shown;
  const from = useRef(0);
  useEffect(() => {
    if (phase === 'idle') {
      setShown(0);
      return;
    }
    const start = Date.now();
    from.current = shown;
    let raf = 0;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / R.easeMs);
      const e = 1 - Math.pow(1 - t, 3);
      setShown(from.current + (target - from.current) * e);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, phase]);

  // Screen readers: 25, 50, 75 and 100, then "Saved".
  const told = useRef(0);
  useEffect(() => {
    if (phase !== 'saving') {
      if (phase === 'idle') told.current = 0;
      return;
    }
    const pct = Math.round(progress * 100);
    const due = [...R.announceAt].filter((m) => pct >= m && m > told.current).pop();
    if (due) {
      told.current = due;
      announcePlayback(words.progress(due));
    }
  }, [phase, progress, words]);

  // The ending: done (swell, burst, tick, fade) or failed (fade), timed from the moment it changes.
  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (phase !== 'saved' && phase !== 'failed') {
      setClock(0);
      return;
    }
    if (phase === 'saved') announcePlayback(words.saved);
    const start = Date.now();
    const total = phase === 'saved' ? R.holdMs + R.fadeMs : R.fadeMs;
    let raf = 0;
    const step = () => {
      const t = Date.now() - start;
      setClock(t);
      if (t < total) raf = requestAnimationFrame(step);
      else onSettled?.();
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  if (phase === 'idle') return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>{children}</View>;

  const { dashOffset, spark: sp } = orbitGeometry(shown, rtl);
  const saved = phase === 'saved';
  const fading = saved ? Math.max(0, clock - R.holdMs) / R.fadeMs : phase === 'failed' ? clock / R.fadeMs : 0;
  const opacity = 1 - Math.min(1, fading);
  const swell = saved && !reduced && clock < R.swellMs ? Math.sin((clock / R.swellMs) * Math.PI) : 0;
  const stroke = R.stroke + (R.strokeSwell - R.stroke) * swell;
  const burstT = saved && !reduced && !lite ? Math.min(1, clock / R.burstMs) : 1;
  const pop = saved ? (reduced ? 1 : 1 + 0.18 * Math.sin(Math.min(1, clock / 260) * Math.PI)) : 1;
  const tickDraw = saved ? (reduced ? 1 : Math.min(1, clock / 220)) : 0;
  const arc = lite ? saveRingColor.lite : 'url(#orbit-fusion)';
  const id = 'orbit-fusion';

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} testID={testID}>
      {/* The icon dims while saving; the tick takes its place when done. */}
      <View style={{ opacity: saved ? 0 : phase === 'saving' ? R.iconDim : 1 }}>{children}</View>
      <Svg width={size} height={size} viewBox={`0 0 ${R.box} ${R.box}`} style={{ position: 'absolute', opacity }} pointerEvents="none">
        <Defs>
          {/* The spark's soft teal glow: strongest at the spark, fading to nothing (no blur filter, so it is cheap). */}
          <RadialGradient id="orbit-glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={saveRingColor.sparkGlow} stopOpacity={0.7} />
            <Stop offset="1" stopColor={saveRingColor.sparkGlow} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={fusion.indigo} />
            <Stop offset="0.5" stopColor={fusion.violet} />
            <Stop offset="1" stopColor={fusion.teal} />
          </LinearGradient>
        </Defs>
        <Circle cx={MID} cy={MID} r={R.radius} fill="none" stroke={onStage ? saveRingColor.trackOnStage : saveRingColor.trackOnLight} strokeWidth={R.stroke} />
        <G transform={rtl ? `translate(${R.box} 0) scale(-1 1) rotate(-90 ${MID} ${MID})` : `rotate(-90 ${MID} ${MID})`}>
          <Circle cx={MID} cy={MID} r={R.radius} fill="none" stroke={arc} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${C} ${C}`} strokeDashoffset={dashOffset} testID={`${testID}-arc`} />
        </G>
        {phase === 'saving' ? (
          <G testID={`${testID}-spark`}>
            {lite ? null : <Circle cx={sp.x} cy={sp.y} r={R.sparkSize * 1.1} fill="url(#orbit-glow)" />}
            <Path d={spark(sp.x, sp.y, R.sparkSize / 2 + 1)} fill={onStage ? saveRingColor.spark : saveRingColor.sparkOnLight} transform={reduced ? undefined : `rotate(${sp.angle * 2} ${sp.x} ${sp.y})`} />
          </G>
        ) : null}
        {saved && burstT < 1
          ? Array.from({ length: R.burst }, (_, k) => {
              const a = (k / R.burst) * Math.PI * 2;
              const d = R.radius + 2 + 9 * burstT;
              return <Path key={k} d={spark(MID + d * Math.cos(a), MID + d * Math.sin(a), 2.2 * (1 - burstT * 0.5))} fill={saveRingColor.burst[k % 2]} opacity={1 - burstT} />;
            })
          : null}
        {saved ? (
          <G transform={`translate(${MID} ${MID}) scale(${pop}) translate(${-MID} ${-MID})`} testID={`${testID}-tick`}>
            <Path d={`M${MID - 8} ${MID + 0.5}l5.5 5.5L${MID + 9} ${MID - 6.5}`} fill="none" stroke={lite ? saveRingColor.lite : `url(#${id})`} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="30" strokeDashoffset={30 * (1 - tickDraw)} />
          </G>
        ) : null}
      </Svg>
    </View>
  );
}
