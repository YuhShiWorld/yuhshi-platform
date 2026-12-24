/**
 * The YuhLesson player (Video Framework, YuhLessons inside YuhLearn), made from the parts every player shares: the
 * segments with the Orbit spark (one per YuhStep; a tap or a drag seeks), a tap for play and pause, the one hold rule
 * (2×, back, the controls circle with speed), captions, Even volume, sound first, Data Saver's still with Play, and
 * "Next in 5" between YuhSteps and into a course's next lesson. It tells its page what was really watched.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, PanResponder, Platform, useWindowDimensions, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { addWatched, learn, stepAt, type Watched } from '@yuhshi/registers/learn';
import { cinemaDark as cinema, iconSize, parts, space, stage } from '@yuhshi/tokens';
import { announcePlayback, Button, gestureStarts, OnVideo, PassThroughScrims, PlayPill, PlayPulse, PlayResting, PlayWaiting, RailButton, Text, YarnProgress, type PlayCue, type PlayPillValue } from '@yuhshi/ui';
import { useApp } from '../context';
import { autoNextRules } from '../auto-next';
import { useEvenVolume } from '../even-volume';
import { buzz } from '../haptics';
import { holdZone, startHoldSeek } from '../hold-seek';
import { CaptionLines } from '../screens/captions';
import { ControlsCircle, Timed, usePlayerState, type CircleAim, type Handle } from '../screens/watch-tools';
import { allowSound, onSoundAllowed, onSoundRefused, soundAllowed } from '../sound-first';
import { playPlan } from '../video-data';
import { NextUp, StillWatching, useAutoNext } from './AutoNext';
import { PictureImage } from './Still';
import type { LessonView } from '../learn-bus';

/** The viewer's own hold, and the step of ±10 s that its controls circle and keys use. */
const HOLD_MS = 450;
const NUDGE = 10;
const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;
export const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  return `${h ? `${h}:` : ''}${h ? String(Math.floor((t % 3600) / 60)).padStart(2, '0') : Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

export type Played = Pick<LessonView, 'id' | 'title' | 'aspect' | 'seconds' | 'copies' | 'still' | 'captionTracks' | 'loudness' | 'stepList'>;
export type LessonPlayerHandle = { seek: (s: number) => void };

export function LessonPlayer({ lesson, path = `/v1/learn/lessons/${lesson.id}`, kind, startAt, next, onStep, onWatched, onNext, control }: {
  /** What this player reads of a lesson; a YuhDuet waiting for a yes gives the same. */
  lesson: Played;
  /** Its own address on the server, where it isn't a YuhLesson. */
  path?: string;
  /** What a screen reader calls it. */
  kind?: string;
  startAt: number;
  /** There is a next lesson in the course. */
  next: boolean;
  onStep: (k: number) => void;
  onWatched: (at: number, spans: Watched) => void;
  onNext: () => void;
  control: { current: LessonPlayerHandle | null };
}) {
  const { w, platform, prefs, lite } = useApp();
  const win = useWindowDimensions();
  const plan = playPlan(lesson.copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite, reduced: platform.reducedData() });
  const [go, setGo] = useState(!plan.tapFirst);
  const [width, setWidth] = useState(0);
  const height = Math.max(parts.learn.playerMin, Math.min((width || win.width) / lesson.aspect, win.height * parts.learn.playerShare));
  const name = lesson.title ?? w.t('learn.untitled');
  const picture = lesson.still ? <PictureImage path={`${path}/still`} /> : null;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ width: '100%', height, backgroundColor: stage.night, overflow: 'hidden' }} testID="lesson-player" {...({ dataSet: { part: 'video-stage' } } as object)}>
      {go ? (
        <Watching key={lesson.id} {...{ lesson, path, kind, startAt, next, onStep, onWatched, onNext, control, width, height, name }} copy={plan.copy} />
      ) : (
        <View style={[fill, { alignItems: 'center', justifyContent: 'center' }]} testID="lesson-still">
          {picture}
          <Button size="sm" icon="play" label={w.t('video.play', { size: w.size(plan.bytes) })} onPress={() => { allowSound(); setGo(true); }} testID="lesson-play" />
        </View>
      )}
    </View>
  );
}

function Watching({ lesson, path, kind, startAt, next, onStep, onWatched, onNext, control, copy, width, height, name }: Parameters<typeof LessonPlayer>[0] & { copy: 'main' | 'small'; width: number; height: number; name: string }) {
  const { w, platform, prefs, setPrefs, lite } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  // Opened by YuhLearn's own route, so a course's lessons play for the people who have the course.
  const source = useMemo(() => ({ uri: `${platform.apiBase}${path}/file?copy=${copy}`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }), [platform, path, copy, token]);
  const chosenMute = prefs.videoMuted === true;
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    // With sound, unless the person chose to start videos muted (rule "autoplay-sound").
    p.muted = chosenMute;
    if (startAt > 0) p.currentTime = startAt;
    p.play();
  });
  useEvenVolume(player, lesson.loudness);
  const view = useRef<VideoView>(null);
  const [handle, setHandle] = useState<Handle | null>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    setHandle({ player, view: view.current });
    // Carries on where the person stopped; said again once the view is there, as browsers drop it before that.
    if (startAt > 0) player.currentTime = startAt;
    player.play();
    if (chosenMute || Platform.OS !== 'web' || soundAllowed()) return;
    // A browser may refuse sound before the first tap of a visit: muted then, with its sound back at the first tap.
    let cancel = () => undefined as void;
    const stop = onSoundRefused(() => {
      player.muted = true;
      player.play();
      setBlocked(true);
      cancel = onSoundAllowed(() => {
        player.muted = false;
        player.play();
        setBlocked(false);
      });
    });
    return () => {
      stop();
      cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);
  const state = usePlayerState(handle, { time: false });
  const [reader, setReader] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') void AccessibilityInfo.isScreenReaderEnabled().then(setReader);
  }, []);
  const [cue, setCue] = useState<PlayCue | null>(null);
  const [pill, setPill] = useState<PlayPillValue>(null);
  const [circle, setCircle] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const aim = useRef<CircleAim | null>(null);
  const steps = lesson.stepList;
  const length = lesson.seconds;
  // "Next in 5" between YuhSteps: the video waits at the cut, and carries on unless the person stops it.
  const [stepIn, setStepIn] = useState<number | null>(null);
  const [atCut, setAtCut] = useState(false);
  const still = prefs.autoNext === false || reader || lite;

  // What is really watched: only time that ran by itself counts, never a jump.
  const last = useRef<number | null>(null);
  const spans = useRef<Watched>([]);
  const sent = useRef(0);
  const passed = useRef<number | null>(null);
  const latest = useRef({ onWatched, onStep, still, scrubbing });
  latest.current = { onWatched, onStep, still, scrubbing };
  const flush = useCallback(() => {
    if (!spans.current.length) return;
    const list = spans.current;
    spans.current = [];
    sent.current = 0;
    latest.current.onWatched(last.current ?? 0, list);
  }, []);
  const onTime = useCallback((t: number) => {
    const was = last.current;
    last.current = t;
    const k = stepAt(steps, t);
    latest.current.onStep(k);
    const ran = was === null ? 0 : t - was;
    if (was === null || ran <= 0 || ran > 1 * Math.max(1, player.playbackRate) || latest.current.scrubbing) return;
    spans.current = addWatched(spans.current, was, t);
    sent.current += ran;
    if (sent.current >= learn.progress.saveEverySeconds) flush();
    // The end of a YuhStep, reached by watching: wait there, then the next one.
    const before = stepAt(steps, was);
    if (k === before + 1 && passed.current !== before) {
      passed.current = before;
      player.pause();
      setAtCut(true);
      if (!latest.current.still) setStepIn(autoNextRules.nextUp.countdownSeconds);
      flush();
    }
  }, [steps, player, flush]);
  useEffect(() => {
    player.timeUpdateEventInterval = 0.25;
    const a = player.addListener?.('timeUpdate', () => onTime(player.currentTime));
    const b = player.addListener?.('playToEnd', () => { if (last.current !== null && length - last.current < 2) spans.current = addWatched(spans.current, last.current, length); last.current = length; flush(); });
    const c = player.addListener?.('playingChange', () => { if (!player.playing) flush(); });
    return () => { a?.remove(); b?.remove(); c?.remove(); };
  }, [player, onTime, flush, length]);
  useEffect(() => () => flush(), [flush]);
  const on = useCallback(() => {
    setStepIn(null);
    setAtCut(false);
    player.play();
  }, [player]);
  useEffect(() => {
    if (stepIn === null) return;
    if (stepIn <= 0) return on();
    const t = setTimeout(() => setStepIn((n) => (n === null ? null : n - 1)), 1000);
    return () => clearTimeout(t);
  }, [stepIn, on]);

  const seek = useCallback((s: number) => {
    const to = Math.max(0, Math.min(length, s));
    last.current = to;
    passed.current = null;
    setStepIn(null);
    setAtCut(false);
    player.currentTime = to;
    player.play();
    latest.current.onStep(stepAt(steps, to));
  }, [player, length, steps]);
  useEffect(() => {
    control.current = { seek };
    return () => { control.current = null; };
  }, [control, seek]);

  const auto = useAutoNext({ handle, id: lesson.id, seconds: Math.max(length, 181), inSet: false, bits: false, active: true, busy: circle || scrubbing, off: still || !next, metered: platform.meteredData() || prefs.videoQuality === 'data-saver', onNext });

  const toggle = useCallback(() => {
    const playing = player.playing;
    if (playing) player.pause();
    else on();
    setCue({ key: Date.now(), glyph: playing ? 'pause' : 'play' });
    announcePlayback(w.t(playing ? 'video.controls.pause' : 'video.controls.play'));
  }, [player, on, w]);
  const sound = useCallback(() => {
    allowSound();
    const off = player.muted;
    player.muted = !off;
    setBlocked(false);
    setPrefs({ videoMuted: !off });
    announcePlayback(w.t(off ? 'video.controls.soundOn' : 'video.controls.soundOff'));
  }, [player, setPrefs, w]);

  // A tap plays or pauses; a hold is the one hold rule of every player.
  const g = useRef<{ t: ReturnType<typeof setTimeout> | null; kind: 'rw' | 'ff' | 'circle' | null; end: (() => void) | null; x: number; y: number }>({ t: null, kind: null, end: null, x: 0, y: 0 });
  const now = useRef({ width, toggle });
  now.current = { width, toggle };
  const surface = useMemo(() => {
    const stop = () => {
      const s = g.current;
      if (s.t) clearTimeout(s.t);
      s.t = null;
      s.end?.();
      s.end = null;
      if (s.kind === 'rw' || s.kind === 'ff') setPill(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => g.current.kind === null,
      onPanResponderGrant: (e) => {
        const s = g.current;
        s.kind = null;
        s.x = e.nativeEvent.locationX;
        s.y = e.nativeEvent.locationY;
        s.t = setTimeout(() => {
          s.t = null;
          s.kind = holdZone(now.current.width ? s.x / now.current.width : 0.5);
          buzz(8);
          if (s.kind === 'circle') return setCircle(true);
          s.end = startHoldSeek(player, s.kind);
          setPill(s.kind === 'ff' ? { icon: 'speed', text: `${parts.scrub.holdRate}×` } : { icon: 'skip-back' });
          announcePlayback(w.t(s.kind === 'ff' ? 'video.announce.ff' : 'video.announce.rw'));
        }, HOLD_MS);
      },
      onPanResponderMove: (_e, d) => {
        if (g.current.kind === 'circle' && Math.hypot(d.dx, d.dy) > parts.controlsCircle.aimFrom) aim.current?.aim(g.current.x + d.dx, g.current.y + d.dy);
      },
      onPanResponderRelease: (_e, d) => {
        const kind = g.current.kind;
        stop();
        g.current.kind = null;
        if (kind === 'circle' && Math.hypot(d.dx, d.dy) > parts.controlsCircle.aimFrom) aim.current?.fire(g.current.x + d.dx, g.current.y + d.dy);
        // A finger that swiped was scrolling the page, not tapping.
        if (!kind && !gestureStarts(d.dx, d.dy) && !gestureStarts(d.dy, d.dx)) now.current.toggle();
      },
      onPanResponderTerminate: () => { stop(); g.current.kind = null; },
    });
  }, [player, w]);

  // Keys on computers and TVs: Space or K, J and L, ← and →, M, F.
  const keys = useRef({ toggle, sound, seek });
  keys.current = { toggle, sound, seek };
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const press = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (el && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName) || el.isContentEditable || el.getAttribute('role') === 'button'))) return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'k') keys.current.toggle();
      else if (k === 'j' || k === 'arrowleft') keys.current.seek(player.currentTime - NUDGE);
      else if (k === 'l' || k === 'arrowright') keys.current.seek(player.currentTime + NUDGE);
      else if (k === 'm') keys.current.sound();
      else if (k === 'f') void view.current?.enterFullscreen?.();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [player]);

  const label = (k: number) => (steps.length > 1 ? w.t('learn.stepOf', { n: k + 1, of: steps.length }) : (kind ?? w.t('video.kind.lessons')));
  return (
    <>
      {/* The video whole on its own picture, never black bars. Its size is said outright: a browser's video keeps its own pixels otherwise. */}
      {lesson.still ? <View pointerEvents="none" style={[fill, { opacity: 0.35 }]}><PictureImage path={`${path}/still`} /></View> : null}
      <VideoView ref={view} player={player} nativeControls={false} allowsPictureInPicture contentFit="contain" accessibilityLabel={name} style={[fill, { width: '100%', height: '100%' }]} testID={`video-player-${lesson.id}`} />
      <OnVideo>
        <PassThroughScrims />
        <View
          style={fill}
          {...surface.panHandlers}
          accessible
          accessibilityRole="button"
          accessibilityLabel={w.t(state.playing ? 'video.controls.pause' : 'video.controls.play')}
          accessibilityHint={name}
          accessibilityActions={[{ name: 'activate' }]}
          onAccessibilityAction={toggle}
          testID="lesson-surface"
          {...(Platform.OS === 'web' ? ({ style: [fill, { userSelect: 'none', WebkitTouchCallout: 'none', cursor: 'pointer' }] } as object) : {})}
        />
        <View pointerEvents="none" style={[fill, { alignItems: 'center', justifyContent: 'center' }]}>
          <PlayPulse cue={cue} />
          <PlayResting on={!state.playing && !state.waiting && !atCut && !circle && auto.nextIn === null} />
          <PlayWaiting on={state.waiting} />
        </View>
        <PlayPill value={pill} />
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.md, paddingBottom: space.sm, gap: space.xs }}>
          <NextUp seconds={stepIn ?? auto.nextIn} onNow={stepIn !== null ? on : auto.playNow} onCancel={() => (stepIn !== null ? setStepIn(null) : auto.cancelNext())} />
          {atCut && stepIn === null ? <View style={{ alignSelf: 'center' }}><Button size="sm" icon="play" label={w.t('learn.nextStep')} onPress={on} testID="lesson-next-step" /></View> : null}
          <Timed handle={handle}>{(t) => <CaptionLines captions={lesson.captionTracks} time={t.time} />}</Timed>
          <Timed handle={handle}>
            {(t) => {
              const k = stepAt(steps, t.time);
              const s = steps[k]!;
              return (
                <View style={{ gap: space.xs }}>
                  <YarnProgress count={steps.length} at={k} share={(t.time - s.from) / Math.max(1, s.to - s.from)} paused={!state.playing} label={label(k)} onSeek={(n, share) => seek(steps[n]!.from + share * (steps[n]!.to - steps[n]!.from))} onNudge={(way) => seek(player.currentTime + way * NUDGE)} onScrub={setScrubbing} testID="lesson-line" />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    <Text variant="meta.footnote" numberOfLines={1} color={cinema.ink} style={[parts.rail.textShadowStrong, { flexShrink: 0, fontVariant: ['tabular-nums'] }]} testID="lesson-time">{width < parts.learn.stackBelow ? clock(t.time) : `\u2066${clock(t.time)} / ${clock(length)}\u2069`}</Text>
                    {steps.length > 1 && width >= parts.learn.stackBelow ? <Text variant="meta.footnote" color={cinema.ink} style={[parts.rail.textShadowStrong, { flexShrink: 1 }]}>{label(k)}</Text> : null}
                    <View style={{ flex: 1 }} />
                    {blocked ? <RailButton icon="sound-off" size={iconSize.md} accessibilityLabel={w.t('viewer.tapForSound')} onPress={sound} testID="lesson-tap-sound" /> : null}
                    <RailButton icon="speed" size={iconSize.md} accessibilityLabel={w.t('video.controls.open')} onPress={() => setCircle(true)} testID="lesson-controls" />
                    <RailButton icon="full-screen" size={iconSize.md} accessibilityLabel={w.t('video.fullScreen')} onPress={() => void view.current?.enterFullscreen?.()} testID="lesson-full" />
                  </View>
                </View>
              );
            }}
          </Timed>
        </View>
        {circle && handle ? <ControlsCircle handle={handle} solid={false} onClose={() => setCircle(false)} aimRef={aim} captions={lesson.captionTracks ? 'one' : 'none'} /> : null}
      </OnVideo>
      <StillWatching open={auto.asking} onKeep={auto.keep} onStop={auto.stop} />
    </>
  );
}
