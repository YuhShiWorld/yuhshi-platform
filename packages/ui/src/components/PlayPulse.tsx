/**
 * Player feedback, symbols only (owner, 2026-12-10: "should not show the Play or Pause words. Just show the symbols …
 * more elegant and unique to YuhShi … the standard across the entire YuhShi ecosystem"). Every YuhShi player uses
 * these parts and nothing else for playback feedback:
 * - PlayPulse: the glyph of what just happened on a frosted disc, gone in under half a second. No ring (owner, 2026-12-30:
 *   "Even when you pause or replay after pause, there is a quick loader"): a turning or drawing ring means waiting, only;
 * - PlayResting: a small, calm play disc while paused;
 * - PlayWaiting: the same disc with the orbit turning while waiting for the network, and only once that has lasted
 *   `waitAfterMs`: a video that starts at once never shows it;
 * - PlayPill: holding an edge, speed and volume as a symbol and a number at the top.
 * - PlayPrompt: any other short notice over a video (sharing off, Data Saver on, YuhBit 2 of 3) as one small line,
 *   for the one prompt duration (owner, 2026-12-11).
 * Over video they are always white on dark glass (both themes). Nothing here is read out: the player announces
 * "Paused", "Playing" and the rest to screen readers itself (announcePlayback).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { cinemaDark, fusion, neutral, parts, radius, space } from '@yuhshi/tokens';
import { useReducedMotion } from '../motion';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

const P = parts.playPulse;
const native = Platform.OS !== 'web';
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** The YuhShi orbit gradient (indigo → violet → teal), for rings drawn with react-native-svg. */
function OrbitGradient({ id }: { id: string }) {
  return (
    <Defs>
      <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor={fusion.indigo} />
        <Stop offset="0.5" stopColor={fusion.violet} />
        <Stop offset="1" stopColor={fusion.teal} />
      </LinearGradient>
    </Defs>
  );
}

/** Frosted glass disc, dark in both themes over video. */
function Disc({ size, children }: { size: number; children?: ReactNode }) {
  return (
    <View
      style={[
        { width: size, height: size, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: cinemaDark.glass, borderWidth: 1, borderColor: cinemaDark.glassBorder },
        Platform.OS === 'web' ? ({ backdropFilter: `blur(${parts.glass.blur}px)` } as object) : null,
      ]}
    >
      {children}
    </View>
  );
}

/**
 * A ring that fills from 0 to 1 along the orbit gradient (the tap trace, hold to unlock; from the bottom, the volume
 * ring). `progress` is an
 * Animated value between 0 and 1.
 */
export function OrbitRing({ size, progress, width = P.ring, from = 'top' }: { size: number; progress: Animated.Value; width?: number; from?: 'top' | 'bottom' }) {
  const r = size / 2 - width;
  const length = 2 * Math.PI * r;
  const id = useRef(`orbit-${Math.random().toString(36).slice(2, 8)}`).current;
  return (
    <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: from === 'bottom' ? '90deg' : '-90deg' }] }} pointerEvents="none">
      <OrbitGradient id={id} />
      <AnimatedCircle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={`url(#${id})`}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={`${length} ${length}`}
        strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [length, 0] })}
      />
    </Svg>
  );
}

export type PlayCue = { key: number; glyph: 'play' | 'pause' };

/** The tap: what just happened, as a glyph on frosted glass; gone in under half a second. */
export function PlayPulse({ cue }: { cue: PlayCue | null }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState<PlayCue | null>(null);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!cue) return;
    setShown(cue);
    fade.stopAnimation();
    if (reduced) {
      // Reduced motion: shown still, then gone.
      fade.setValue(1);
      const t = setTimeout(() => setShown(null), P.reducedMs);
      return () => clearTimeout(t);
    }
    fade.setValue(0);
    Animated.sequence([
      Animated.timing(fade, { toValue: 1, duration: P.showMs * 0.18, easing: Easing.out(Easing.cubic), useNativeDriver: native }),
      Animated.delay(P.showMs * 0.47),
      Animated.timing(fade, { toValue: 0, duration: P.showMs * 0.35, useNativeDriver: native }),
    ]).start(({ finished }) => finished && setShown(null));
    return undefined;
  }, [cue, reduced, fade]);
  if (!shown) return null;
  const scale = reduced ? 1 : fade.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] });
  return (
    <View pointerEvents="none" style={centre} testID="play-pulse" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={{ width: P.box, height: P.box, alignItems: 'center', justifyContent: 'center', opacity: fade, transform: [{ scale }] }}>
        <Disc size={P.disc}>
          <Icon name={shown.glyph} size={P.glyph} color={neutral.white} />
        </Disc>
      </Animated.View>
    </View>
  );
}

/** Paused: a small calm play disc stays in the middle until the next tap. */
export function PlayResting({ on }: { on: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!on) return setShown(false);
    const t = setTimeout(() => setShown(true), P.restAfterMs);
    return () => clearTimeout(t);
  }, [on]);
  if (!shown) return null;
  return (
    <View pointerEvents="none" style={centre} testID="play-resting" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Disc size={P.rest}>
        <Icon name="play" size={P.restGlyph} color={neutral.white} />
      </Disc>
    </View>
  );
}

/** Waiting for the network for a while: the disc with the orbit arc turning; no words. A short wait shows nothing. */
export function PlayWaiting({ on: waiting }: { on: boolean }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!waiting) return setOn(false);
    const t = setTimeout(() => setOn(true), P.waitAfterMs);
    return () => clearTimeout(t);
  }, [waiting]);
  const reduced = useReducedMotion();
  const spin = useRef(new Animated.Value(0)).current;
  const id = useRef(`wait-${Math.random().toString(36).slice(2, 8)}`).current;
  useEffect(() => {
    if (!on) return;
    spin.setValue(0);
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: reduced ? P.spinReducedMs : P.spinMs, easing: Easing.linear, useNativeDriver: native }));
    loop.start();
    return () => loop.stop();
  }, [on, reduced, spin]);
  if (!on) return null;
  const r = P.rest / 2 - P.ring * 4;
  const length = 2 * Math.PI * r;
  return (
    <View pointerEvents="none" style={centre} testID="play-waiting" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Disc size={P.rest}>
        <Animated.View style={{ position: 'absolute', transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
          <Svg width={P.rest} height={P.rest}>
            <OrbitGradient id={id} />
            <Circle cx={P.rest / 2} cy={P.rest / 2} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={P.ring} strokeLinecap="round" strokeDasharray={`${length * 0.32} ${length}`} />
          </Svg>
        </Animated.View>
      </Disc>
    </View>
  );
}

export type PlayPillValue = { icon: IconName; text?: string } | null;

/** Holding an edge, speed or volume: the symbol and the number only, at the top, never a sentence. */
export function PlayPill({ value }: { value: PlayPillValue }) {
  if (!value) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: space.xl, left: 0, right: 0, alignItems: 'center' }} testID="play-pill" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: parts.chip.gap, paddingHorizontal: parts.chip.paddingInline + space.xxs, paddingVertical: parts.chip.paddingBlock + space.xxs, borderRadius: parts.chip.radius, backgroundColor: cinemaDark.glassStrong, borderWidth: 1, borderColor: cinemaDark.glassBorder, direction: 'ltr' }}>
        <Icon name={value.icon} size={space.lg + space.xxs} color={neutral.white} />
        {value.text ? <Text variant="label.control" color={neutral.white} style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>{value.text}</Text> : null}
      </View>
    </View>
  );
}

export type PromptCue = {
  /** When it was asked for (Date.now()); a new key shows it again. */
  key: number;
  /** One short line shown on screen. */
  text: string;
  /** The full sentence for screen readers, when the line is shortened. Defaults to the line. */
  said?: string;
  icon?: IconName;
};

/**
 * A notice over the video (owner, 2026-12-11: "shown in a minimal way that does not crowd the screen and last at most
 * same time like the reaction stamp"): one line on a small glass chip (two, never cut off, at very large text sizes),
 * an optional symbol before it, centred low on the video (just above the name and captions with `above`, across the
 * whole width), fading in and out over the one prompt timing (`parts.prompt`, the same as the reaction seal). It reads the full sentence to screen readers.
 */
/** The notice last drawn and when its time is up, shared by every place a notice can be drawn. */
const promptSeen = { key: 0, until: 0 };

export function PlayPrompt({ cue, above = false, shift = 0 }: { cue: PromptCue | null; above?: boolean; shift?: number }) {
  const S = parts.prompt;
  const reduced = useReducedMotion();
  const [shown, setShown] = useState<PromptCue | null>(null);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!cue) return;
    // Drawn again (the details shown or hidden) after its time is up: it is not shown a second time. The time counts
    // from when it was first drawn, not from when it was asked for, so a slow screen still shows it.
    if (cue.key === promptSeen.key && Date.now() > promptSeen.until) return;
    if (cue.key !== promptSeen.key) {
      promptSeen.key = cue.key;
      promptSeen.until = Date.now() + (reduced ? S.reducedMs : S.inMs + S.holdMs);
    }
    setShown(cue);
    announcePlayback(cue.said ?? cue.text);
    fade.stopAnimation();
    if (reduced) {
      fade.setValue(1);
      const t = setTimeout(() => setShown(null), S.reducedMs);
      return () => clearTimeout(t);
    }
    fade.setValue(0);
    Animated.sequence([
      Animated.timing(fade, { toValue: 1, duration: S.inMs, easing: Easing.out(Easing.quad), useNativeDriver: native }),
      Animated.delay(S.holdMs),
      Animated.timing(fade, { toValue: 0, duration: S.outMs, useNativeDriver: native }),
    ]).start(({ finished }) => finished && setShown(null));
    return undefined;
  }, [cue, reduced, fade, S]);
  if (!shown) return null;
  return (
    <View
      pointerEvents="none"
      style={[
        // Above the details it spans the whole video, the rail's side included, so a short line has the full width
        // before it would wrap; `shift` is half the rail and its gap, on the rail's side.
        above ? { position: 'absolute', left: shift < 0 ? shift * 2 : 0, right: shift > 0 ? -shift * 2 : 0, bottom: '100%', paddingBottom: space.sm, alignItems: 'center' } : { position: 'absolute', left: 0, right: 0, bottom: `${S.fromBottom * 100}%`, alignItems: 'center', paddingHorizontal: space.md },
        !above && shift ? { transform: [{ translateX: shift }] } : null,
      ]}
      testID="play-prompt"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={{ width: '100%', maxWidth: S.maxWidth, alignItems: 'center' }}>
        <Animated.View
          style={[
            { flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%', borderRadius: parts.chip.radius, backgroundColor: cinemaDark.glassStrong, borderWidth: 1, borderColor: cinemaDark.glassBorder, paddingHorizontal: parts.chip.paddingInline, paddingVertical: parts.chip.paddingBlock, opacity: fade },
            Platform.OS === 'web' ? ({ backdropFilter: `blur(${parts.glass.blur}px)` } as object) : null,
          ]}
        >
          {shown.icon ? <Icon name={shown.icon} size={S.glyph} color={neutral.white} /> : null}
          <Text variant="label.control" color={neutral.white} numberOfLines={2} style={{ flexShrink: 1, fontWeight: '600', textAlign: 'center' }} testID="play-prompt-text">{shown.text}</Text>
        </Animated.View>
      </View>
    </View>
  );
}

export type SealCue = { key: number; icon: IconName; word: string };

/**
 * The reaction seal (owner, 2026-12-10, option A): the same family as PlayPulse (frosted disc, orbit ring tracing
 * once) with the reaction's glyph and its word in a pill under it, in the lower third of the video so it stays off
 * faces and apart from the play/pause disc. Private to the person who reacted. Gone in about 1.4 s; with reduced
 * motion it shows still, then goes. The caller announces it to screen readers.
 */
export function ReactionSeal({ cue, above = false, compact = false, shift = 0 }: {
  cue: SealCue | null;
  /** Sits just above the box it is placed in (the captions and name), instead of a share of the stage. */
  above?: boolean;
  /** Small screens, browser zoom, very large text: the ring and glyph only (the word is still announced). */
  compact?: boolean;
  /** Points to move it sideways so it is centred across the whole video, not just the column it sits in. */
  shift?: number;
}) {
  const S = parts.reactionSeal;
  const reduced = useReducedMotion();
  const [shown, setShown] = useState<SealCue | null>(null);
  const fade = useRef(new Animated.Value(0)).current;
  const trace = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!cue) return;
    setShown(cue);
    fade.stopAnimation();
    trace.stopAnimation();
    if (reduced) {
      fade.setValue(1);
      trace.setValue(1);
      const t = setTimeout(() => setShown(null), S.reducedMs);
      return () => clearTimeout(t);
    }
    fade.setValue(0);
    trace.setValue(0);
    Animated.parallel([
      Animated.timing(trace, { toValue: 1, duration: S.traceMs, easing: Easing.bezier(0.3, 0.7, 0.2, 1), useNativeDriver: false }),
      Animated.sequence([
        Animated.timing(fade, { toValue: 1, duration: S.inMs, easing: Easing.out(Easing.back(1.6)), useNativeDriver: native }),
        Animated.delay(S.holdMs),
        Animated.timing(fade, { toValue: 0, duration: S.outMs, useNativeDriver: native }),
      ]),
    ]).start(({ finished }) => finished && setShown(null));
    return undefined;
  }, [cue, reduced, fade, trace, S]);
  if (!shown) return null;
  const scale = reduced ? 1 : fade.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });
  return (
    <View
      pointerEvents="none"
      style={[
        above ? { position: 'absolute', left: 0, right: 0, bottom: '100%', paddingBottom: space.sm, alignItems: 'center' } : { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
        shift ? { transform: [{ translateX: shift }] } : null,
      ]}
      testID="reaction-seal"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {/* One chip, centred, as wide as its word (it wraps only when the screen is too narrow). Not above: a share of
          the video's height from the bottom (positions, unlike padding, are measured against the height). */}
      <View style={above ? { alignItems: 'center', alignSelf: 'stretch' } : { position: 'absolute', left: 0, right: 0, bottom: `${S.fromBottom * 100}%`, alignItems: 'center' }}>
        <Animated.View
          style={[
            { flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%', borderRadius: parts.chip.radius, backgroundColor: cinemaDark.glass, borderWidth: 1, borderColor: cinemaDark.glassBorder, padding: space.xxs, opacity: fade, transform: [{ scale }] },
            compact ? null : { paddingEnd: parts.chip.paddingInline },
            Platform.OS === 'web' ? ({ backdropFilter: `blur(${parts.glass.blur}px)` } as object) : null,
          ]}
        >
          <View style={{ width: S.ring, height: S.ring, alignItems: 'center', justifyContent: 'center' }}>
            <OrbitRing size={S.ring} progress={trace} width={S.ringWidth} />
            <Icon name={shown.icon} size={S.glyph} color={neutral.white} />
          </View>
          {compact ? null : (
            <Text variant="label.control" color={neutral.white} style={{ fontWeight: '700', flexShrink: 1 }} testID="reaction-seal-word">{shown.word}</Text>
          )}
        </Animated.View>
      </View>
    </View>
  );
}

/** Tells screen readers what the player did ("Paused", "Back 10 seconds"); nothing is shown. */
export function announcePlayback(words: string) {
  if (Platform.OS !== 'web') return AccessibilityInfo.announceForAccessibility?.(words);
  // The web has no announcer of its own here: one polite live region, drawn for screen readers only.
  if (typeof document === 'undefined') return;
  let el = document.getElementById('yh-announce');
  if (!el) {
    el = document.createElement('div');
    el.id = 'yh-announce';
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('role', 'status');
    el.setAttribute('style', 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap');
    document.body.appendChild(el);
  }
  const region = el;
  region.textContent = '';
  setTimeout(() => {
    region.textContent = words;
  }, 30);
}

const centre = { position: 'absolute' as const, top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center' as const, justifyContent: 'center' as const };
