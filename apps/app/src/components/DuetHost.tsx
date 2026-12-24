/**
 * YuhDuet's recorder (registers/duets.v1.json; Master Blueprint L23), over the whole app: the first video on the left
 * or on top, this person's camera at the same size beside it. A countdown, then both play together until the first
 * video ends or the person stops. It goes on through YuhEdit and YuhStudio like every video, and then waits for the
 * other creator's yes. The camera and microphone open through the one door (rule "permissions") and are let go as soon
 * as recording is over, Quick hide covers YuhShi, or this closes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, Pressable, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { duetFrame, duets, layoutsFor, type DuetLayout } from '@yuhshi/registers/duets';
import { brand, cinemaFor, iconSize, parts, radius, space, stage } from '@yuhshi/tokens';
import { Button, Flag, handleText, Icon, KeyboardRoom, KeyboardScroll, OnVideo, PassThroughBar, PassThroughPill, PassThroughTile, PassThroughTools, PlayWaiting, RailButton, Text, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { editVideo, videoEditorAvailable } from '../create/video/host';
import { canDuet, endMix, recordDuet, type DuetRecording } from '../duet-record';
import { onDuet } from '../duet-bus';
import { onAllowed, openMedia } from '../permissions';
import { isolate } from '../text-breaks';
import { preparePost, requestCreate } from '../viewer-bus';
import { MediaDot } from './PermissionsHost';
import { clock } from './LessonPlayer';

const cinema = cinemaFor('dark');
type First = { id: string; title: string | null; seconds: number; aspect: number; bytes: number; creator: { userId: string; username: string | null; displayName: string | null; country: string | null } | null };

export function DuetHost() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => onDuet(setId), []);
  return id ? <Recorder key={id} id={id} onClose={() => setId(null)} /> : null;
}

/** One picture: a plain video element inside a View, like the ＋ camera's. */
function Picture({ el, mirror = false, label, testID }: { el: HTMLVideoElement | null; mirror?: boolean; label: string; testID: string }) {
  const box = useRef<unknown>(null);
  useEffect(() => {
    const at = box.current as HTMLElement | null;
    if (!at || !el) return;
    Object.assign(el.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover', transform: mirror ? 'scaleX(-1)' : 'none' });
    at.appendChild(el);
    return () => el.remove();
  }, [el, mirror]);
  return <View ref={box as never} accessible accessibilityRole="image" accessibilityLabel={label} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} testID={testID} />;
}

type Phase = 'loading' | 'ready' | 'count' | 'recording' | 'making';

function Recorder({ id, onClose }: { id: string; onClose: () => void }) {
  const { w, session, platform, hidden } = useApp();
  const insets = useSafeAreaInsets();
  const { edge, compact } = useSpacing();
  const [first, setFirst] = useState<First | null>(null);
  const [film, setFilm] = useState<HTMLVideoElement | null>(null);
  const [mine, setMine] = useState<HTMLVideoElement | null>(null);
  const [camera, setCamera] = useState<'asking' | 'on' | 'off' | 'none'>('asking');
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>('loading');
  const [count, setCount] = useState(0);
  const [used, setUsed] = useState(0);
  // YuhEdit opens over the app, so this steps out of its way and is still here if the person goes back.
  const [editing, setEditing] = useState(false);
  const [layout, setLayout] = useState<DuetLayout>('beside');
  const [problem, setProblem] = useState<{ words: string; again: boolean } | null>(canDuet() ? null : { words: w.t('duet.phones'), again: false });
  const [note, setNote] = useState<string | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const stream = useRef<MediaStream | null>(null);
  const take = useRef<DuetRecording | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      void take.current?.stop();
    };
  }, []);
  const who = first?.creator ? (first.creator.username ? handleText(first.creator.username) : isolate(first.creator.displayName ?? w.t('video.someone'))) : w.t('video.someone');

  // The first video, whole, before anything is recorded: it never stops to load in the middle.
  const load = useCallback(async () => {
    setProblem(null);
    setPhase('loading');
    const said = (r: { kind: string; message?: string | null }) => ({ words: r.kind === 'offline' ? w.t('duet.offline') : (r.message ?? w.t('common.somethingWrong')), again: r.kind === 'offline' || !r.message });
    const r = await session.api.get<{ video: First }>(`/v1/videos/${id}/duet`);
    if (!live.current) return;
    if (!r.ok) return setProblem(said(r));
    setFirst(r.data.video);
    setLayout(layoutsFor(r.data.video.aspect).includes('beside') && r.data.video.aspect < parts.duet.besideBelow ? 'beside' : 'stacked');
    try {
      const got = await fetch(`${platform.apiBase}/v1/videos/${id}/file`, { credentials: 'include' });
      if (!got.ok) throw new Error('missing');
      const blob = await got.blob();
      if (!live.current) return;
      const v = document.createElement('video');
      v.playsInline = true;
      v.preload = 'auto';
      v.src = URL.createObjectURL(blob);
      await new Promise<void>((done, no) => {
        v.onloadeddata = () => done();
        v.onerror = () => no(new Error('unreadable'));
      });
      if (!live.current) return URL.revokeObjectURL(v.src);
      setFilm(v);
      setPhase('ready');
    } catch {
      if (live.current) setProblem({ words: w.t('duet.loadFailed'), again: true });
    }
  }, [id, session, platform, w]);
  useEffect(() => {
    if (canDuet()) void load();
    // Once for this video; Try again calls it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => () => {
    if (!film) return;
    endMix(film);
    film.pause();
    URL.revokeObjectURL(film.src);
  }, [film]);

  // The camera, only while it is needed here.
  const wantsCamera = film !== null && phase !== 'making' && !hidden;
  useEffect(() => {
    if (!wantsCamera) return;
    let on = true;
    setCamera('asking');
    void openMedia('film', { video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 1280 } }, again: attempt > 0 }).then((r) => {
      if (!on) return r.stream?.getTracks().forEach((t) => t.stop());
      stream.current = r.stream;
      setCamera(r.camera === 'quiet' ? 'off' : r.camera);
      if (!r.stream) return;
      const v = document.createElement('video');
      v.playsInline = true;
      v.autoplay = true;
      // Only its picture: your own voice is never heard back, and the recording takes it from the microphone.
      v.srcObject = new MediaStream(r.stream.getVideoTracks());
      void v.play().catch(() => undefined);
      setMine(v);
    });
    return () => {
      on = false;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
      setMine(null);
    };
  }, [wantsCamera, facing, attempt]);
  useEffect(() => (camera === 'off' || camera === 'none' ? onAllowed(() => setAttempt((n) => n + 1)) : undefined), [camera]);

  const length = first ? first.seconds : 0;
  const finish = useCallback(async (keep: boolean) => {
    const r = take.current;
    take.current = null;
    if (!r || !first) return;
    if (keep) setPhase('making');
    const made = await r.stop();
    if (!live.current) return;
    if (!keep || !made || made.seconds < duets.minSeconds) {
      setPhase('ready');
      setUsed(0);
      if (keep) setNote(w.t('duet.tooShort', { n: w.number(duets.minSeconds) }));
      return;
    }
    const { joinOnDevice } = await import('../create/video/join');
    // One MP4 for YuhEdit; where the browser can't make one, YuhShi's server reads the recording as it is.
    const one = await joinOnDevice([made.blob]).catch(() => null);
    setEditing(true);
    const edited = one && videoEditorAvailable() ? await editVideo(one.blob) : ('as-chosen' as const);
    if (!live.current) return;
    if (!edited) {
      setEditing(false);
      setPhase('ready');
      setUsed(0);
      return;
    }
    const blob = edited === 'as-chosen' ? (one?.blob ?? made.blob) : edited.blob;
    preparePost({
      format: 'glints', parts: [blob], type: edited === 'as-chosen' && !one ? made.type : 'video/mp4', seconds: edited === 'as-chosen' ? (one?.seconds ?? made.seconds) : edited.seconds,
      caption: '', topic: null, hashtags: [], clipIds: [], draftId: null, duetOf: { id: first.id, name: who }, ...(edited !== 'as-chosen' && edited.music ? { music: true } : {}),
    } as Parameters<typeof preparePost>[0]);
    onClose();
    requestCreate('glints', null, null, { post: true });
  }, [first, onClose, w, who]);

  const begin = useCallback(async () => {
    if (!film || !mine || !stream.current || !first) return setPhase('ready');
    const r = await recordDuet({ first: film, camera: mine, stream: stream.current, aspect: first.aspect, layout });
    if (!live.current) return void r?.stop();
    if (!r) {
      setPhase('ready');
      return setNote(w.t('duet.cantRecord'));
    }
    take.current = r;
    setUsed(0);
    setPhase('recording');
    AccessibilityInfo.announceForAccessibility(w.t('duet.recording'));
  }, [film, mine, first, layout, w]);
  useEffect(() => {
    if (phase !== 'count') return;
    if (count <= 0) return void begin();
    AccessibilityInfo.announceForAccessibility(w.t('create.countdown', { n: w.number(count) }));
    const t = setTimeout(() => setCount((n) => n - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, count]);
  useEffect(() => {
    if (phase !== 'recording' || !film) return;
    const t = setInterval(() => setUsed(film.currentTime), 200);
    const over = () => void finish(true);
    // A page put away can't draw the picture: what was recorded until then is kept.
    const away = () => document.hidden && over();
    film.addEventListener('ended', over);
    document.addEventListener('visibilitychange', away);
    return () => {
      clearInterval(t);
      film.removeEventListener('ended', over);
      document.removeEventListener('visibilitychange', away);
    };
  }, [phase, film, finish]);
  useEffect(() => {
    if (!hidden) return;
    if (phase === 'recording') void finish(true);
    if (phase === 'count') setPhase('ready');
  }, [hidden, phase, finish]);

  const start = () => {
    setNote(null);
    setCount(duets.countSeconds);
    setPhase('count');
  };
  const press = () => {
    if (phase === 'ready') start();
    else if (phase === 'count') setPhase('ready');
    else if (phase === 'recording') void finish(true);
  };
  const back = () => (phase === 'recording' ? void finish(false) : phase === 'count' ? setPhase('ready') : onClose());
  const keys = useRef({ press, back });
  keys.current = { press, back };
  useEffect(() => {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== ' ' || el?.closest?.('button,[role=button]')) return;
      e.preventDefault();
      keys.current.press();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  const frame = duetFrame(first?.aspect ?? 9 / 16, layout);
  const k = room.w && room.h ? Math.min(room.w / frame.width, room.h / frame.height) : 0;
  const size = { width: Math.floor(frame.width * k), height: Math.floor(frame.height * k) };
  const at = (b: typeof frame.first) => ({ position: 'absolute' as const, left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, overflow: 'hidden' as const });
  const busy = phase === 'count' || phase === 'recording';
  const early = phase === 'recording' && used < duets.minSeconds;
  const canStart = phase !== 'ready' || camera === 'on';
  const button = compact ? { size: parts.camera.record * 0.8, inner: parts.camera.recordInner * 0.8 } : { size: parts.camera.record, inner: parts.camera.recordInner };
  const layoutName = w.t(`duet.layout.${layout}`);
  return (
    <Modal visible={!editing} animationType="fade" onRequestClose={back} supportedOrientations={['portrait', 'landscape']}>
    <KeyboardRoom style={{ flex: 1, backgroundColor: stage.night }}>
    <OnVideo>
    <View style={{ flex: 1, paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.sm, paddingHorizontal: edge, gap: space.sm }} testID="duet-recorder">
      <PassThroughBar
        start={<RailButton icon="close" size={iconSize.md} accessibilityLabel={w.t(busy ? 'duet.cancelTake' : 'duet.close')} onPress={back} testID="duet-close" />}
        testID="duet-top"
      >
        <Text variant="heading.card" color={cinema.ink} style={{ fontWeight: '800' }} accessibilityRole="header">YuhDuet</Text>
        {first?.creator && !(compact && busy) ? <PassThroughPill leading={first.creator.country ? <Flag code={first.creator.country} size={20} ring={cinema.ink} /> : undefined} label={who} testID="duet-who" /> : null}
      </PassThroughBar>

      <View style={{ flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center' }} onLayout={(e: LayoutChangeEvent) => setRoom({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {problem ? (
          <KeyboardScroll style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ alignItems: 'center', gap: space.md, padding: space.md }} testID="duet-problem">
            <Icon name={problem.again ? 'offline' : 'video'} color={cinema.ink} />
            <Text variant="body.primary" color={cinema.ink} align="center">{problem.words}</Text>
            <View style={{ alignSelf: 'center' }}><Button size="sm" variant="secondary" label={problem.again ? w.t('common.tryAgain') : w.t('duet.close')} onPress={problem.again ? () => void load() : onClose} testID="duet-again" /></View>
          </KeyboardScroll>
        ) : phase === 'loading' || !film ? (
          <View style={{ alignItems: 'center', gap: space.md }} testID="duet-loading">
            <PlayWaiting on />
            <Text variant="body.secondary" color={cinema.ink} align="center" style={{ marginTop: space.xxl }}>{first ? w.t('duet.gettingSize', { size: w.size(first.bytes) }) : w.t('duet.getting')}</Text>
          </View>
        ) : size.width ? (
          <View style={{ ...size, borderRadius: parts.duet.radius, overflow: 'hidden', backgroundColor: cinema.background }} testID="duet-frame">
            <View style={at(frame.first)}>
              <Picture el={film} label={first?.title ? w.t('duet.firstNamed', { title: isolate(first.title), name: who }) : w.t('duet.first', { name: who })} testID="duet-first" />
            </View>
            <View style={at(frame.you)}>
              {camera === 'on' ? (
                <>
                  <Picture el={mine} mirror={facing === 'user'} label={w.t('duet.you')} testID="duet-you" />
                  {mine ? <MediaDot /> : null}
                </>
              ) : camera === 'asking' ? (
                <PlayWaiting on />
              ) : (
                <KeyboardScroll contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: space.xs, padding: space.sm }} testID="duet-camera-off">
                  <Icon name="camera-off" color={cinema.ink} />
                  <Text variant="body.secondary" color={cinema.ink} align="center">{w.t(camera === 'off' ? 'create.cameraOff' : 'create.noCamera')}</Text>
                  <View style={{ alignSelf: 'center' }}><Button size="sm" variant="secondary" label={w.t('create.tryAgain')} onPress={() => setAttempt((n) => n + 1)} testID="duet-camera-again" /></View>
                </KeyboardScroll>
              )}
            </View>
            {phase === 'count' ? (
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }} testID="duet-count">
                <Text variant="display.hero" color={cinema.ink} style={[{ fontSize: parts.camera.countdown, lineHeight: parts.camera.countdown * 1.1 }, parts.rail.textShadowStrong]} accessibilityLabel={w.t('create.countdown', { n: w.number(count) })}>{w.number(Math.max(1, count))}</Text>
              </View>
            ) : null}
            {phase === 'making' ? <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}><PlayWaiting on /></View> : null}
          </View>
        ) : null}
      </View>

      {problem ? null : (
        <View style={{ width: '100%', maxWidth: parts.duet.toolsMax, alignSelf: 'center', gap: space.sm }}>
          {/* One line that keeps its place, so nothing moves when recording starts: the time, or what to know. */}
          <View style={{ minHeight: parts.passThrough.barMinHeight, alignItems: 'center', justifyContent: 'center' }}>
          {phase === 'recording' ? <PassThroughPill label={`\u2066${clock(used)} / ${clock(length)}\u2069`} accessibilityLabel={w.t('duet.time', { used: clock(used), length: clock(length) })} testID="duet-time" /> : (
            <Text variant="meta.footnote" color={cinema.ink} align="center" accessibilityLiveRegion="polite" testID="duet-note">
              {note ?? (phase === 'making' ? w.t('duet.making') : w.t('duet.headphones'))}
            </Text>
          )}
          </View>
          {/* Before recording: change the layout and the camera. While it runs only Stop shows. */}
          <PassThroughTools testID="duet-tools">
            <View style={{ flex: 1, alignItems: 'center' }}>
              {!busy && phase === 'ready' && first && layoutsFor(first.aspect).length > 1 ? <PassThroughTile icon="split" label={w.t('duet.layout')} accessibilityLabel={w.t('duet.layoutNow', { layout: layoutName })} onPress={() => { const to = layout === 'beside' ? 'stacked' : 'beside'; setLayout(to); AccessibilityInfo.announceForAccessibility(w.t(`duet.layout.${to}`)); }} testID="duet-layout" /> : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={phase === 'recording' ? w.t('create.stop') : phase === 'count' ? w.t('duet.cancelTake') : w.t('duet.record')}
              accessibilityHint={early ? w.t('duet.tooShort', { n: w.number(duets.minSeconds) }) : undefined}
              accessibilityState={{ disabled: !canStart || early || phase === 'loading' || phase === 'making' }}
              disabled={!canStart || early || phase === 'loading' || phase === 'making'}
              onPress={press}
              testID="duet-record"
              style={{ width: button.size, height: button.size, borderRadius: radius.full, borderWidth: parts.camera.ring, borderColor: cinema.ink, alignItems: 'center', justifyContent: 'center', opacity: !canStart || early || phase === 'loading' || phase === 'making' ? 0.5 : 1 }}
            >
              <View style={{ width: phase === 'recording' ? button.inner / 2 : button.inner, height: phase === 'recording' ? button.inner / 2 : button.inner, borderRadius: phase === 'recording' ? radius.sm : radius.full, backgroundColor: brand.pulse }} />
            </Pressable>
            <View style={{ flex: 1, alignItems: 'center' }}>
              {!busy && phase === 'ready' ? <PassThroughTile icon="flip-camera" label={w.t('duet.flip')} onPress={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} testID="duet-flip" /> : null}
            </View>
          </PassThroughTools>
        </View>
      )}
    </View>
    </OnVideo>
    </KeyboardRoom>
    </Modal>
  );
}
