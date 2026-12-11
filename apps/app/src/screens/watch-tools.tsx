/**
 * Player tools (owner, 2026-12-03; tap, hold and More redesign 2026-12-10): the controls circle on every phone
 * (regular or compact, never the old panel), Lock with hold to unlock, and the ambient glow around the video. Every
 * control is a named button; every gesture also has a button (More › Controls).
 */
import { useEffect, useRef, useState, type ComponentRef, type MutableRefObject } from 'react';
import { Animated, Easing, PanResponder, PixelRatio, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { VideoPlayer, VideoView } from 'expo-video';
import { isPictureInPictureSupported } from 'expo-video';
import { borderWidth, brand, cinemaDark, fusion, gradients, iconSize, neutral, parts, radius, space, stage, toCssGradient, touchTarget } from '@yuhshi/tokens';
import { gestureStarts, Icon, OrbitRing, Text, useReducedMotion, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { personalVolume, setPersonalVolume } from '../even-volume';
import { buzz } from '../haptics';

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export type Handle = { player: VideoPlayer; view: VideoView | null };

/** Time, length, playing and muted, kept up to date from the player's own events. */
export function usePlayerState(handle: Handle | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!handle) return;
    const p = handle.player;
    // A quarter second keeps captions in step with the words.
    if (!p.timeUpdateEventInterval || p.timeUpdateEventInterval > 0.25) p.timeUpdateEventInterval = 0.25;
    const subs = [
      p.addListener?.('timeUpdate', () => tick((n) => n + 1)),
      p.addListener?.('playingChange', () => tick((n) => n + 1)),
      p.addListener?.('mutedChange', () => tick((n) => n + 1)),
      p.addListener?.('statusChange', () => tick((n) => n + 1)),
    ];
    return () => subs.forEach((s) => s?.remove());
  }, [handle]);
  const p = handle?.player;
  // Waiting for the network: the player wants to play but has no picture yet.
  return { time: p?.currentTime ?? 0, length: p?.duration ?? 0, playing: p?.playing ?? false, muted: p?.muted ?? true, rate: p?.playbackRate ?? 1, waiting: p?.status === 'loading' };
}

/** iPhone and iPad browsers do not let a page change the volume, only turn the sound on or off. */
export const fixedVolume =
  Platform.OS === 'web' &&
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1));

/** How loud a player is now, from 0 (sound off) to 1. */
export function levelOf(p: VideoPlayer): number {
  if (p.muted) return 0;
  return fixedVolume ? 1 : personalVolume();
}

/**
 * Sets how loud it is, from 0 (sound off) to 1 (owner, 2026-12-11: volume gestures). The level is the person's own,
 * on top of Even volume, and carries to the next video. Where a page can only turn sound on or off (iPhone and iPad
 * browsers), anything above 0 is on. Returns the level now.
 */
export function applyVolume(p: VideoPlayer, v: number): number {
  const level = Math.max(0, Math.min(1, v));
  if (level > 0 && !fixedVolume) setPersonalVolume(level);
  p.muted = level === 0;
  return levelOf(p);
}

/** Which circle fits (owner, 2026-12-10): never the old panel; a compact circle on small phones, short video areas and large text. */
export function circleSize(width: number, height: number, fontScale = PixelRatio.getFontScale()): 'regular' | 'compact' {
  const C = parts.controlsCircle;
  return width < C.compactBelowWidth || height < C.compactBelowHeight || fontScale >= C.compactFontScale ? 'compact' : 'regular';
}

/** The circle's radius for the space it has. */
export function circleRadius(width: number, height: number, kind: 'regular' | 'compact'): number {
  const C = parts.controlsCircle;
  const m = Math.min(width, height);
  const want = kind === 'compact' ? Math.max(C.compactRadiusMin, m * C.compactShare) : Math.max(C.radiusMin, Math.min(C.radiusMax, m * C.radiusShare));
  // Never past the video's edges (browser zoom, very large text): every control stays whole, the centre stays clear.
  const half = (kind === 'compact' ? C.buttonCompact : C.labelWidth) / 2;
  const room = Math.min(width / 2 - half - space.xs, height / 2 - (kind === 'compact' ? C.buttonCompact : C.button) / 2 - space.xs);
  return Math.max(C.centre / 2 + C.buttonCompact / 2, Math.min(want, room));
}

/** The controls clockwise from the top: speed, Even volume, +10 s, small player, Lock, captions, −10 s, Sound. */
export const CIRCLE_ORDER = ['speed', 'even', 'fwd10', 'pip', 'lock', 'captions', 'back10', 'sound'] as const;
/** The angle (degrees, clockwise from the right) of the k-th of n controls: even steps, the first at the top. */
export function circleAngle(k: number, n: number): number {
  return -90 + (k * 360) / n;
}

/** Lets the video's own gesture aim at a control while the finger is still down, and use it on letting go. */
export type CircleAim = { aim: (x: number, y: number) => void; fire: (x: number, y: number) => void };

type Item = { key: string; icon: IconName; label: string; name: string; selected?: boolean; act: () => void; hold?: () => void };

/**
 * The controls circle (owner, 2026-12-03; on every phone from 2026-12-10), opened by pressing and holding the middle
 * of the video. Play or pause in the middle; −10 s left, +10 s right; speed (top), sound, Even volume, captions, small
 * player and Lock around it, kept left to right in every language (video timelines). Controls glide out from the
 * centre; slide to one and let go, or let go first and tap. Speed: tap to step, hold for every speed. No Close
 * button: tap outside, Esc, Back, or it fades by itself after 5 s untouched.
 */
export function ControlsCircle({ handle, solid, onClose, onLock, captions = 'none', aimRef, firstTime, onHintSeen, onAct }: {
  handle: Handle;
  solid: boolean;
  onClose: () => void;
  onLock: () => void;
  captions?: 'none' | 'one' | 'two';
  aimRef?: MutableRefObject<CircleAim | null>;
  firstTime?: boolean;
  onHintSeen?: () => void;
  onAct?: (what: 'back10' | 'fwd10' | 'play' | 'pause' | 'speed' | 'sound' | 'mute' | 'volume', rate?: number) => void;
}) {
  const cinema = cinemaDark;
  const { w, prefs, setPrefs } = useApp();
  const reduced = useReducedMotion();
  const C = parts.controlsCircle;
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const [aimed, setAimed] = useState<string | null>(null);
  const [speeds, setSpeeds] = useState(false);
  // While Sound is held and slid: the level, shown as a percent under it.
  const [adjusting, setAdjusting] = useState<number | null>(null);
  const s = usePlayerState(handle);
  const p = handle.player;
  const out = useRef(new Animated.Value(reduced ? 1 : 0)).current;

  // It fades by itself after 5 s untouched; every use starts the 5 s again.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poke = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(onClose, C.autoCloseMs);
  };
  useEffect(() => {
    poke();
    if (reduced) out.setValue(1);
    else Animated.spring(out, { toValue: 1, friction: 7, tension: 90, useNativeDriver: Platform.OS !== 'web' }).start();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      if (firstTime) onHintSeen?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Esc closes it on computers.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pip = Platform.OS === 'web' ? typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && (document as { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled === true : isPictureInPictureSupported();
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(s.rate as (typeof SPEEDS)[number]) + 1) % SPEEDS.length] ?? 1;
  const setRate = (r: number) => {
    p.preservesPitch = true;
    p.playbackRate = r;
    onAct?.('speed', r);
  };
  const items: Item[] = [
    { key: 'back10', icon: 'skip-back', label: w.t('video.controls.back10'), name: w.t('video.controls.back10Long'), act: () => { p.seekBy(-10); onAct?.('back10'); } },
    { key: 'fwd10', icon: 'skip-forward', label: w.t('video.controls.fwd10'), name: w.t('video.controls.fwd10Long'), act: () => { p.seekBy(10); onAct?.('fwd10'); } },
    { key: 'speed', icon: 'speed', label: `${s.rate}×`, name: w.t('video.controls.speedValue', { n: String(nextSpeed) }), act: () => setRate(nextSpeed), hold: () => setSpeeds(true) },
    { key: 'sound', icon: s.muted ? 'sound-off' : 'sound', label: s.muted ? w.t('video.controls.soundOff') : w.t('video.controls.soundOn'), name: s.muted ? w.t('video.controls.turnSoundOn') : w.t('video.controls.turnSoundOff'), selected: !s.muted, act: () => { p.muted = !s.muted; onAct?.(s.muted ? 'sound' : 'mute'); } },
    { key: 'even', icon: 'settings', label: w.t('video.evenVolume'), name: w.t('video.evenVolumeSwitch'), selected: prefs.evenVolume, act: () => setPrefs({ evenVolume: !prefs.evenVolume }) },
    { key: 'lock', icon: 'lock', label: w.t('video.controls.lock'), name: w.t('video.controls.lockLong'), act: onLock },
    ...(captions !== 'none' ? [{ key: 'captions', icon: 'captions' as IconName, label: w.t('captions.short'), name: prefs.captions ? w.t('captions.turnOff') : w.t('captions.turnOn'), selected: prefs.captions, act: () => setPrefs({ captions: !prefs.captions }) }] : []),
    ...(pip ? [{ key: 'pip', icon: 'picture-in-picture' as IconName, label: w.t('video.controls.pip'), name: w.t('video.controls.pipLong'), act: () => void handle.view?.startPictureInPicture().catch(() => undefined) }] : []),
  ];
  const togglePlay = () => {
    if (s.playing) p.pause();
    else p.play();
    onAct?.(s.playing ? 'pause' : 'play');
  };

  const kind = box ? circleSize(box.width, box.height) : 'regular';
  const compact = kind === 'compact';
  const r = box ? circleRadius(box.width, box.height, kind) : 0;
  const cx = (box?.width ?? 0) / 2;
  const cy = (box?.height ?? 0) * 0.46;
  const size = compact ? C.buttonCompact : C.button;
  // Evenly round the circle (owner, 2026-12-11: "why the empty spaces"): speed at the top, then clockwise in a fixed
  // order, one step of 360° ÷ the number of controls this video has, so there are never gaps.
  const ordered = CIRCLE_ORDER.map((k) => items.find((it) => it.key === k)).filter((it): it is Item => Boolean(it));
  const spots = ordered.map((it, k) => {
    const angle = circleAngle(k, ordered.length);
    return { it, x: cx + r * Math.cos((angle * Math.PI) / 180), y: cy + r * Math.sin((angle * Math.PI) / 180) };
  });

  // Slide to select: the nearest control within reach grows while the finger is on it; letting go there uses it.
  const nearest = (x: number, y: number) => {
    let best: { key: string; d: number } | null = null;
    for (const sp of spots) {
      const d = Math.hypot(sp.x - x, sp.y - y);
      if (!best || d < best.d) best = { key: sp.it.key, d };
    }
    const dc = Math.hypot(cx - x, cy - y);
    if (dc < C.centre / 2 && (!best || dc < best.d)) return 'centre';
    return best && best.d <= C.aimReach ? best.key : null;
  };
  if (aimRef) {
    aimRef.current = {
      aim: (x, y) => setAimed(nearest(x, y)),
      fire: (x, y) => {
        const k = nearest(x, y);
        setAimed(null);
        poke();
        if (k === 'centre') togglePlay();
        else if (k) items.find((it) => it.key === k)?.act();
      },
    };
  }

  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }} testID="video-controls" accessibilityViewIsModal onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      {/* Tapping outside the circle closes it; there is no Close button (owner, 2026-12-10). Nothing dims or covers the
          video (owner, 2026-12-11: "It should be pass through"): each control carries its own contrast instead. */}
      <Pressable accessibilityRole="button" accessibilityLabel={w.t('viewer.circleClose')} onPress={onClose} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }} testID="video-controls-close" />
      {box ? (
        <View style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, direction: 'ltr' }, Platform.OS === 'web' ? ({ userSelect: 'none' } as object) : null]} pointerEvents="box-none" accessibilityLabel={w.t('viewer.circle')} testID={compact ? 'video-circle-compact' : 'video-circle-regular'}>
          {spots.map(({ it, x, y }, k) => {
            const from = out.interpolate({ inputRange: [0, 1], outputRange: [Math.min(1, k * C.stagger / 200), 1], extrapolate: 'clamp' });
            const dx = out.interpolate({ inputRange: [0, 1], outputRange: [(cx - x) * 0.85, 0] });
            const dy = out.interpolate({ inputRange: [0, 1], outputRange: [(cy - y) * 0.85, 0] });
            return (
              <Animated.View key={it.key} style={{ position: 'absolute', left: x - C.labelWidth / 2, top: y - size / 2, width: C.labelWidth, alignItems: 'center', gap: space.xxs, opacity: from, transform: [{ translateX: dx }, { translateY: dy }] }}>
                {it.key === 'sound' ? (
                  <VolumeControl handle={handle} size={size} solid={solid} aimed={aimed === 'sound'} onUse={poke} onLevel={setAdjusting} onAct={(what, n) => onAct?.(what, n)} testID="video-sound" />
                ) : (
                  <CircleButton item={it} size={size} solid={solid} aimed={aimed === it.key} onPress={() => { it.act(); poke(); }} onHold={it.hold ? () => { it.hold!(); poke(); } : undefined} />
                )}
                {compact && !(it.key === 'sound' && adjusting !== null) ? null : <CircleLabel text={it.key === 'sound' && adjusting !== null ? `${Math.round(adjusting * 100)}%` : it.label} />}
              </Animated.View>
            );
          })}
          <Animated.View style={{ position: 'absolute', left: cx - C.centre / 2, top: cy - C.centre / 2, opacity: out, transform: [{ scale: out.interpolate({ inputRange: [0, 1], outputRange: [0.6, aimed === 'centre' ? C.aimScale : 1] }) }] }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={s.playing ? w.t('video.controls.pause') : w.t('video.controls.play')}
              onPress={() => { togglePlay(); poke(); }}
              testID="video-playpause"
              style={[{ width: C.centre, height: C.centre, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: brand.spirit, borderWidth: borderWidth.control, borderColor: cinema.rim }, overVideo(), Platform.OS === 'web' ? ({ backgroundImage: toCssGradient(gradients.signature), boxShadow: `0 0 0 1px ${cinema.halo}, 0 2px 14px ${cinema.halo}, 0 0 44px 6px ${cinema.glow}` } as object) : null]}
            >
              <Icon name={s.playing ? 'pause' : 'play'} color={neutral.white} size={parts.playPulse.glyph} />
            </Pressable>
          </Animated.View>
          {speeds ? (
            // Holding speed: every speed in a row above the circle.
            // Anchored above the speed control, so a second row (narrow screens, large text) grows upward, never over it.
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: box.height - (cy - r - size / 2 - space.sm), alignItems: 'center' }} accessibilityRole="radiogroup" testID="video-speeds">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xxs, paddingHorizontal: space.xs }}>
                {SPEEDS.map((v) => (
                  <Pressable key={v} accessibilityRole="radio" accessibilityState={{ selected: s.rate === v }} aria-checked={s.rate === v} accessibilityLabel={w.t('video.controls.speedValue', { n: String(v) })} onPress={() => { setRate(v); setSpeeds(false); poke(); }} testID={`video-speed-${v}`} style={{ minHeight: touchTarget.min, minWidth: touchTarget.min, paddingHorizontal: space.xs, borderRadius: parts.chip.radius, alignItems: 'center', justifyContent: 'center', backgroundColor: s.rate === v ? brand.spirit : cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder }}>
                    <Text variant="label.control" color={cinema.ink} style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>{`${v}×`}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          {firstTime ? (
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: Math.min(box.height - space.xxxl, cy + r + size + space.md), alignItems: 'center', paddingHorizontal: space.md }} testID="video-circle-hint">
              <Text variant="meta.footnote" color={cinema.inkSoft} align="center" style={parts.rail.textShadow}>{w.t('viewer.circleHint')}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** One control on the circle: a glass disc that grows while a sliding finger is on it; speed also holds. */
function CircleButton({ item, size, solid, aimed, onPress, onHold }: { item: Item; size: number; solid: boolean; aimed: boolean; onPress: () => void; onHold?: () => void }) {
  const cinema = cinemaDark;
  const reduced = useReducedMotion();
  const lit = aimed || item.selected;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.name}
      accessibilityState={item.selected !== undefined ? { selected: item.selected } : undefined}
      onPress={onPress}
      onLongPress={onHold}
      delayLongPress={parts.controlsCircle.speedHoldMs}
      testID={`video-${item.key === 'speed' ? 'speed-next' : item.key === 'captions' ? 'captions-switch' : item.key}`}
      style={({ pressed }) => [
        glassDisc(size, aimed, Boolean(lit), solid),
        { transform: [{ scale: aimed ? parts.controlsCircle.aimScale : pressed && !reduced ? parts.press.scale : 1 }] },
        Platform.OS === 'web' ? ({ transitionProperty: 'transform, background-color', transitionDuration: reduced ? '0ms' : `${parts.press.duration}ms` } as object) : null,
      ]}
    >
      <Icon name={item.icon} size={iconSize.md} color={neutral.white} />
    </Pressable>
  );
}

/**
 * A control drawn straight over the video (owner, 2026-12-11: "should put into consideration different video colors so
 * it does not stay invisible in certain videos"): strong glass with a light rim and a dark halo, so it stands out on
 * bright, dark and busy pictures alike, with nothing else behind it.
 */
function glassDisc(size: number, aimed: boolean, lit: boolean, solid: boolean): object[] {
  const cinema = cinemaDark;
  return [
    { width: size, height: size, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', borderWidth: borderWidth.control, borderColor: cinema.rim, backgroundColor: aimed ? fusion.violet : lit ? cinema.selected : solid ? cinema.glassSolid : cinema.glassStrong },
    overVideo(),
    Platform.OS === 'web' && !solid ? ({ backdropFilter: `blur(${parts.glass.blur}px)` } as object) : {},
  ];
}
/** The dark halo round a control over video (a soft shadow on phones, a ring and shadow on the web). */
function overVideo(): object {
  const cinema = cinemaDark;
  if (Platform.OS === 'web') return { boxShadow: `0 0 0 1px ${cinema.halo}, 0 2px 12px ${cinema.halo}` };
  return { shadowColor: stage.night, shadowOpacity: 0.6, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 6 };
}
/** A control's short word over video, on its own small glass chip so it reads on any picture. */
function CircleLabel({ text }: { text: string }) {
  const cinema = cinemaDark;
  // The chip's own padding sits outside the label width, so a label that fitted before still fits whole.
  const pad = space.xs + space.xxs;
  return (
    <View style={{ width: parts.controlsCircle.labelWidth + pad * 2, alignItems: 'center' }}>
    <View style={[{ maxWidth: '100%', borderRadius: parts.chip.radius, paddingHorizontal: pad, paddingVertical: 1, backgroundColor: cinema.glassStrong }, Platform.OS === 'web' ? ({ backdropFilter: `blur(${parts.glass.blur}px)` } as object) : null]}>
      <Text variant="meta.footnote" color={cinema.ink} style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }} numberOfLines={1}>{text}</Text>
    </View>
    </View>
  );
}

/**
 * Sound with hold and slide (owner, 2026-12-11: "the hold and slide"): a tap turns the sound on or off; holding it
 * (`parts.volume.holdMs`) or sliding up or down from it changes the volume, the YuhShi orbit ring round it filling to
 * the level and the percent shown under it while sliding. It works with a finger, a mouse or a trackpad; the wheel
 * over it, and Up and Down while it has focus, also change the volume (computers and TVs); screen readers adjust it.
 * Where a page can only turn sound on or off (iPhone and iPad browsers), sliding up turns it on and down turns it off.
 */
export function VolumeControl({ handle, size, solid, aimed = false, onUse, onLevel, onAct, testID }: {
  handle: Handle;
  size: number;
  solid: boolean;
  aimed?: boolean;
  /** Any use (to keep the controls open). */
  onUse?: () => void;
  /** The level while sliding, or null once let go. */
  onLevel?: (level: number | null) => void;
  /** Sound turned on or off, or a new volume (0 to 100), for the screen-reader words. */
  onAct?: (what: 'sound' | 'mute' | 'volume', n?: number) => void;
  testID: string;
}) {
  const { w } = useApp();
  const V = parts.volume;
  const s = usePlayerState(handle);
  const p = handle.player;
  const level = s.muted ? 0 : levelOf(p);
  const ring = useRef(new Animated.Value(level)).current;
  const [sliding, setSliding] = useState(false);
  useEffect(() => ring.setValue(level), [level, ring]);
  const toggle = () => {
    const on = s.muted;
    p.muted = !on;
    onAct?.(on ? 'sound' : 'mute');
    onUse?.();
  };
  const set = (v: number) => {
    const now = applyVolume(p, v);
    ring.setValue(now);
    onLevel?.(now);
    return now;
  };
  const end = (now: number) => {
    onLevel?.(null);
    onAct?.(now === 0 ? 'mute' : 'volume', Math.round(now * 100));
  };
  const g = useRef({ t: null as ReturnType<typeof setTimeout> | null, holding: false, from: 1 });
  const responder = PanResponder.create({
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      const st = g.current;
      st.holding = false;
      st.from = levelOf(p);
      onUse?.();
      st.t = setTimeout(() => {
        st.holding = true;
        setSliding(true);
        buzz(8);
        onLevel?.(st.from);
      }, V.holdMs);
    },
    onPanResponderMove: (_e, gs) => {
      const st = g.current;
      if (!st.holding && gestureStarts(gs.dy, gs.dx)) {
        if (st.t) clearTimeout(st.t);
        st.holding = true;
        setSliding(true);
      }
      if (st.holding) {
        set(st.from - gs.dy / V.slide);
        onUse?.();
      }
    },
    onPanResponderRelease: (_e, gs) => {
      const st = g.current;
      if (st.t) clearTimeout(st.t);
      setSliding(false);
      if (st.holding) end(set(st.from - gs.dy / V.slide));
      else if (Math.hypot(gs.dx, gs.dy) <= parts.gesture.start) toggle();
      else onLevel?.(null);
      st.holding = false;
    },
    onPanResponderTerminate: () => {
      const st = g.current;
      if (st.t) clearTimeout(st.t);
      setSliding(false);
      st.holding = false;
      onLevel?.(null);
    },
  });
  // Computers and TVs: the wheel over Sound, and Up and Down while it has focus.
  const ref = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = set(levelOf(p) + (e.deltaY < 0 ? V.wheelStep : -V.wheelStep));
      onUse?.();
      onAct?.(now === 0 ? 'mute' : 'volume', Math.round(now * 100));
      onLevel?.(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      e.stopPropagation();
      const now = set(levelOf(p) + (e.key === 'ArrowUp' ? V.step : -V.step));
      onUse?.();
      onAct?.(now === 0 ? 'mute' : 'volume', Math.round(now * 100));
      onLevel?.(null);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('keydown', key);
    };
  });
  const ringSize = size + V.ring * 2 + space.xxs * 2;
  return (
    <View ref={ref} {...responder.panHandlers} style={{ width: ringSize, height: ringSize, alignItems: 'center', justifyContent: 'center', margin: -(V.ring + space.xxs) }}>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={w.t('video.controls.volume')}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(level * 100), text: s.muted ? w.t('video.controls.soundOff') : `${Math.round(level * 100)}%` }}
        accessibilityActions={[{ name: 'activate', label: s.muted ? w.t('video.controls.turnSoundOn') : w.t('video.controls.turnSoundOff') }, { name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'activate') return toggle();
          const now = set(levelOf(p) + (e.nativeEvent.actionName === 'increment' ? V.step : -V.step));
          end(now);
        }}
        onPress={toggle}
        testID={testID}
        style={glassDisc(size, aimed, !s.muted, solid)}
      >
        <Icon name={s.muted ? 'sound-off' : 'sound'} size={iconSize.md} color={neutral.white} />
      </Pressable>
      <View pointerEvents="none" style={{ position: 'absolute', width: ringSize, height: ringSize, opacity: sliding ? 1 : 0.85 }} testID={`${testID}-level`}>
        <OrbitRing size={ringSize} progress={ring} width={V.ring} />
      </View>
    </View>
  );
}

/**
 * Ambient glow (web): the video's own colours, sampled on the device once a second from a tiny copy of the frame,
 * softened halfway toward Spirit, as a soft light behind the video. Nothing leaves the device and nothing is kept.
 * Off on Lite. If the frame cannot be read, there is simply no glow.
 */
export function AmbientGlow({ id, on }: { id: string; on: boolean }) {
  const [rgb, setRgb] = useState<[number, number, number] | null>(null);
  useEffect(() => {
    if (!on || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 8;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const t = setInterval(() => {
      const video = document.querySelector(`[data-testid="video-player-${id}"] video, video[data-testid="video-player-${id}"]`) as HTMLVideoElement | null;
      if (!ctx || !video || video.readyState < 2) return;
      try {
        ctx.drawImage(video, 0, 0, 8, 8);
        const d = ctx.getImageData(0, 0, 8, 8).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i]!;
          g += d[i + 1]!;
          b += d[i + 2]!;
        }
        const n = d.length / 4;
        // Halfway toward Spirit (#5141D7), so the glow always stays within YuhShi's colours.
        setRgb([Math.round((r / n + 0x51) / 2), Math.round((g / n + 0x41) / 2), Math.round((b / n + 0xd7) / 2)]);
      } catch {
        clearInterval(t);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [id, on]);
  if (!rgb) return null;
  const [r, g, b] = rgb;
  return (
    <View
      pointerEvents="none"
      testID="video-glow"
      style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundImage: `radial-gradient(60% 55% at 50% 45%, rgba(${r}, ${g}, ${b}, 0.55), rgba(${r}, ${g}, ${b}, 0) 72%)`, transitionProperty: 'background-image', transitionDuration: '1s' } as object}
    />
  );
}

/**
 * Locked (owner, 2026-12-10): everything hidden; a small lock disc low in the middle. Hold it for under a second to
 * unlock, the orbit ring filling as you hold; a tap does nothing, so pockets and children can't unlock it. Screen
 * readers unlock with the disc's own action.
 */
export function Locked({ onUnlock }: { onUnlock: () => void }) {
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const C = parts.controlsCircle;
  const fill = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = () => {
    fill.setValue(0);
    if (!reduced) Animated.timing(fill, { toValue: 1, duration: C.unlockMs, easing: Easing.linear, useNativeDriver: false }).start();
    else fill.setValue(1);
    timer.current = setTimeout(() => {
      buzzUnlock();
      onUnlock();
    }, C.unlockMs);
  };
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    fill.stopAnimation();
    fill.setValue(0);
  };
  useEffect(() => stop, []);
  const ring = C.unlockDisc + space.sm;
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }} testID="video-locked">
      <View style={{ position: 'absolute', bottom: insets.bottom + space.giant + space.xl, left: 0, right: 0, alignItems: 'center' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={w.t('video.lock.holdToUnlock')}
          accessibilityActions={[{ name: 'activate', label: w.t('video.controls.unlockLong') }]}
          onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && onUnlock()}
          onPressIn={start}
          onPressOut={stop}
          testID="video-unlock"
          style={{ width: ring, height: ring, alignItems: 'center', justifyContent: 'center' }}
        >
          <OrbitRing size={ring} progress={fill} />
          <View style={[{ width: C.unlockDisc, height: C.unlockDisc, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: cinemaDark.glass, borderWidth: 1, borderColor: cinemaDark.glassBorder }, Platform.OS === 'web' ? ({ backdropFilter: `blur(${parts.glass.blur}px)` } as object) : null]}>
            <Icon name="lock" size={iconSize.md} color={neutral.white} />
          </View>
        </Pressable>
      </View>
    </View>
  );
}

function buzzUnlock() {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined') (navigator as { vibrate?: (ms: number) => boolean }).vibrate?.(8);
}
