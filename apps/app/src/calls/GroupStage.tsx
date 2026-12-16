/**
 * G-YuhGo, the group call (owner 2026-12-16: "Own LiveKit server (Recommended)"; registers/calls.v1.json gyuhgo).
 * Up to 10 people who each keep up with the host. Every picture and sound goes through YuhShi's own group server, so
 * nobody sees anyone's internet address and each phone sends its picture once. The clean pass-through standard
 * (rule 28): a bare Leave and one glass pill at the top, glass tiles with words at the bottom; in between, everyone's
 * picture the same size (equal presence), a ring round whoever is speaking, and YuhCheck above the pictures, never over
 * Leave, Mic, Camera, Sound, Report or Block. Grid or Overlay is each person's own choice for their own screen.
 */
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { calls as CALLS, type CheckChoice } from '@yuhshi/registers/calls';
import { now as NOW } from '@yuhshi/registers/now';
import { brand, cinemaFor, iconSize, parts, space } from '@yuhshi/tokens';
import { Button, Check, Choice, Flag, Icon, KeyboardRoom, KeyboardScroll, OnVideo, PassThroughBar, PassThroughPill, PassThroughTile, PassThroughTools, RailButton, Text, useReducedMotion, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { PREVIEW } from '../settings';
import { CallCard, SelfCameraOff, SELF_ROOMY, VideoTile, WrapNote } from '../screens/Now';
import { CallCheck } from './CallCheck';

export type RoomPerson = {
  userId: string;
  username: string | null;
  displayName: string | null;
  country: string | null;
  state: 'ringing' | 'in' | 'declined' | 'no-answer' | 'left' | 'removed';
  onBreak: boolean;
  isHost: boolean;
  isYou: boolean;
};
export type RoomView = {
  id: string;
  kind: 'group';
  startedAt: string | null;
  youAreHost: boolean;
  yourState: RoomPerson['state'] | null;
  answeredAt: string | null;
  youJoinedAt: string | null;
  youBreak: boolean;
  wrapUntil: string | null;
  videoSecondsLeft: number | null;
  people: RoomPerson[];
  ended: { at: string | null; reason: string | null } | null;
};
/** How a group call ended for you, for the line ＋ shows afterwards. */
export type RoomEnd = 'left' | 'ended' | 'no-answer' | 'report' | 'block';

type ReasonId = (typeof safety.reasons)[number]['id'];
type Sheet = null | 'report' | 'block' | 'host' | 'person';
const POLL = NOW.calls.signalPollMs;
const EVIDENCE = NOW.safety.reportEvidenceSeconds;

/** Equal tiles: the number of columns that gives every picture the most room in this space (portrait 3:4 tiles). */
export function gridColumns(count: number, width: number, height: number): number {
  let best = 1;
  let bestSide = 0;
  for (let c = 1; c <= Math.max(1, count); c++) {
    const rows = Math.ceil(count / c);
    const side = Math.min(width / c, ((height / rows) * 3) / 4);
    if (side > bestSide + 0.5) {
      best = c;
      bestSide = side;
    }
  }
  return best;
}

/** The smallest a picture may be (its narrow side); below it the pictures scroll instead of shrinking. */
export const TILE_MIN = 72;
/** Below this width a picture shows no words in its middle and no "Host" after the name (both are still read out). */
const NARROW_TILE = 120;

/**
 * Everyone's picture the same size: the columns that give each the most room, never taller than 3:4 and never smaller
 * than TILE_MIN across. When they can't all fit (10 people on a small phone at 200% text), they keep that size and the
 * pictures' space scrolls.
 */
export function tileLayout(count: number, width: number, height: number, gap: number) {
  let cols = gridColumns(count, width, height);
  let rows = Math.max(1, Math.ceil(count / cols));
  let w = (width - gap * (cols - 1)) / cols;
  let h = Math.min((height - gap * (rows - 1)) / rows, (w * 4) / 3);
  if (w >= TILE_MIN && h >= TILE_MIN) return { cols, w, h, scroll: false };
  cols = Math.max(1, Math.min(count, Math.floor((width + gap) / (TILE_MIN + gap))));
  rows = Math.ceil(count / cols);
  w = (width - gap * (cols - 1)) / cols;
  h = Math.max(TILE_MIN, Math.min((w * 4) / 3, (height - gap * (rows - 1)) / rows));
  return { cols, w, h, scroll: rows * h + gap * (rows - 1) > height + 1 };
}

export function GroupStage({ room, onDone }: { room: RoomView; onDone: (how: RoomEnd) => void }) {
  const { w, session, snap } = useApp();
  const cinema = cinemaFor('dark');
  const insets = useSafeAreaInsets();
  const { edge, compact } = useSpacing();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [view, setView] = useState(room);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [speaking, setSpeaking] = useState<ReadonlySet<string>>(() => new Set());
  const [camera, setCamera] = useState<'asking' | 'on' | 'off' | 'none'>('asking');
  const [cameraTry, setCameraTry] = useState(0);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [onBreak, setOnBreak] = useState(room.youBreak);
  const [layout, setLayout] = useState<'grid' | 'overlay'>('grid');
  const [focus, setFocus] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [sending, setSending] = useState(false);
  const [checkShown, setCheckShown] = useState(false);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const frames = useRef<Record<string, string[]>>({});
  const done = useRef(onDone);
  done.current = onDone;
  const finished = useRef(false);
  const finish = (how: RoomEnd) => {
    if (finished.current) return;
    finished.current = true;
    done.current(how);
  };

  const me = snap.me?.userId ?? '';
  const nameOf = (p: Pick<RoomPerson, 'displayName' | 'username'> | undefined | null) => p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone'));
  const inside = view.people.filter((p) => p.state === 'in');
  const ringingPeople = view.people.filter((p) => p.state === 'ringing');
  const others = inside.filter((p) => !p.isYou);
  const host = view.people.find((p) => p.isHost);
  const videoOut = view.videoSecondsLeft === 0;
  const alone = others.length === 0;

  // YuhCheck counts from when the room really started on this phone: the host when the first person joins, a member from joining.
  const [since, setSince] = useState<number | null>(room.youAreHost ? null : Date.now());
  useEffect(() => {
    if (since === null && !alone) setSince(Date.now());
  }, [alone, since]);

  useEffect(() => {
    local?.getAudioTracks().forEach((t) => (t.enabled = micOn && !onBreak));
    local?.getVideoTracks().forEach((t) => (t.enabled = camOn && !onBreak && !videoOut));
  }, [local, micOn, camOn, onBreak, videoOut]);

  // Your camera, at the free height (the group server sends each phone only the size it can show).
  useEffect(() => {
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia) return setCamera('none');
    setCamera('asking');
    let live = true;
    let got: MediaStream | null = null;
    md.getUserMedia({ video: { facingMode: 'user', height: { ideal: NOW.quality.free.height } }, audio: true }).then(
      (s) => {
        if (!live) return s.getTracks().forEach((t) => t.stop());
        got = s;
        setLocal(s);
        setCamera('on');
      },
      (e: DOMException) => live && setCamera(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'off' : 'none'),
    );
    return () => {
      live = false;
      got?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraTry]);

  // Who is in the room, every couple of seconds; the room ending, or you being out of it, ends the screen.
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const r = await session.api.get<{ room: RoomView }>(`/v1/go/rooms/${room.id}`);
      if (!live) return;
      if (r.ok && r.data.room) {
        const v = r.data.room;
        if (v.ended) return finish(v.ended.reason === 'no-answer' ? 'no-answer' : 'ended');
        if (v.yourState !== 'in') return finish('left');
        setView(v);
      } else if (!r.ok && r.status === 404) return finish('ended');
      timer = setTimeout(() => void poll(), POLL);
    };
    timer = setTimeout(() => void poll(), POLL);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [room.id, session]);  // eslint-disable-line react-hooks/exhaustive-deps

  // The group server: your picture goes up once; everyone else's comes down at the size this screen shows.
  useEffect(() => {
    if (PREVIEW || camera === 'asking' || typeof RTCPeerConnection === 'undefined') return;
    let live = true;
    let leave = () => undefined as void;
    void (async () => {
      const pass = await session.api.get<{ url: string; token: string }>(`/v1/go/rooms/${room.id}/pass`);
      if (!live || !pass.ok) return;
      const lk = await import('livekit-client');
      const r = new lk.Room({ adaptiveStream: true, dynacast: true });
      leave = () => void r.disconnect();
      const refresh = () => {
        const next: Record<string, MediaStream> = {};
        for (const p of r.remoteParticipants.values()) {
          const tracks = [...p.trackPublications.values()].map((t) => t.track?.mediaStreamTrack).filter((t): t is MediaStreamTrack => Boolean(t));
          if (tracks.length) next[p.identity] = new MediaStream(tracks);
        }
        setStreams(next);
      };
      r.on(lk.RoomEvent.TrackSubscribed, refresh)
        .on(lk.RoomEvent.TrackUnsubscribed, refresh)
        .on(lk.RoomEvent.ParticipantDisconnected, refresh)
        .on(lk.RoomEvent.ActiveSpeakersChanged, (ps) => setSpeaking(new Set(ps.map((p) => p.identity))));
      await r.connect(pass.data.url, pass.data.token);
      if (!live) return void r.disconnect();
      for (const t of local?.getTracks() ?? []) await r.localParticipant.publishTrack(t, { simulcast: t.kind === 'video' });
      refresh();
    })().catch(() => undefined);
    return () => {
      live = false;
      leave();
    };
  }, [room.id, camera, local, session]);

  // In the preview nobody is on the other end: whoever is in takes turns speaking, so the ring can be seen.
  useEffect(() => {
    if (!PREVIEW) return;
    const t = setInterval(() => {
      const ids = view.people.filter((p) => p.state === 'in').map((p) => p.userId);
      setSpeaking(new Set(ids.length ? [ids[Math.floor(Date.now() / 3000) % ids.length]!] : []));
    }, 1000);
    return () => clearInterval(t);
  }, [view.people]);

  // Evidence for Report: each other picture, one small frame a second, only in memory, only the last 10 seconds.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    const t = setInterval(() => {
      for (const v of document.querySelectorAll<HTMLVideoElement>('video[data-now-tile^="group-"]')) {
        const id = v.dataset.nowTile!.slice('group-'.length);
        if (!v.videoWidth || id === me) continue;
        canvas.width = 240;
        canvas.height = Math.round((240 * v.videoHeight) / v.videoWidth);
        canvas.getContext('2d')?.drawImage(v, 0, 0, canvas.width, canvas.height);
        try {
          frames.current[id] = [...(frames.current[id] ?? []), canvas.toDataURL('image/jpeg', 0.6)].slice(-EVIDENCE);
        } catch {
          // A picture the browser won't let us read: nothing is kept.
        }
      }
    }, 1000);
    return () => clearInterval(t);
  }, [me]);

  const post = (what: string, body?: Record<string, unknown>) => session.api.post<{ room?: RoomView | null }>(`/v1/go/rooms/${room.id}/${what}`, body);
  const leaveRoom = async () => {
    await post('leave');
    finish('left');
  };
  const endForAll = async () => {
    await post('end');
    finish('ended');
  };
  const takeBreak = (on: boolean) => {
    setOnBreak(on);
    void post('break', { on });
  };
  const checkChoice = (c: CheckChoice) => {
    if (c === 'take-break') return takeBreak(true);
    if (c === 'mute-stay') return setMicOn(false);
    if (c === 'end-room') return void endForAll();
    if (c === 'pass-host-leave') return openSheet('host', null);
    if (c === 'wrap-up') {
      setView((v) => ({ ...v, wrapUntil: new Date(Date.now() + CALLS.yuhcheck.wrapUp.minutes * 60_000).toISOString() }));
      void post('wrap').then((r) => r.ok && r.data.room && setView(r.data.room));
      return;
    }
    if (c === 'leave') return void leaveRoom();
  };
  const openSheet = (s: Sheet, who: string | null) => {
    setTarget(who);
    setReason(null);
    setAlsoBlock(false);
    setSheet(s);
  };
  const sendReport = async () => {
    if (!reason || !target) return;
    setSending(true);
    const r = await post('report', { target, reason, alsoBlock, frames: frames.current[target] ?? [] });
    setSending(false);
    if (r.ok || r.kind === 'offline') finish('report');
  };
  const block = async () => {
    if (!target) return;
    setSending(true);
    const r = await post('block', { target });
    setSending(false);
    if (r.ok || r.kind === 'offline') finish('block');
  };
  const passHost = async (leaveToo: boolean) => {
    if (!target) return;
    setSending(true);
    const r = await post('host', { to: target, leave: leaveToo });
    setSending(false);
    setSheet(null);
    if (leaveToo && r.ok) return finish('left');
    if (r.ok && r.data.room) setView(r.data.room);
  };

  const sampleSrc = PREVIEW ? './demo-video.mp4' : undefined;
  const youTile = view.people.find((p) => p.isYou);
  // Everyone in the room and everyone still being rung, you included: the same size for all.
  const tiles = [...inside, ...ringingPeople];
  const large = layout === 'overlay' ? (tiles.find((p) => p.userId === focus) ?? others[0] ?? youTile ?? null) : null;
  const strip = large ? tiles.filter((p) => p.userId !== large.userId) : [];
  // Until the pictures' space is measured (first frame), a fair guess from the screen, so nothing blinks in empty.
  const space_ = { w: area.w || width - 2 * edge, h: area.h || height * 0.5 };
  const grid = tileLayout(tiles.length, space_.w, space_.h, space.xs);
  const middleBusy = onBreak || alone || videoOut || Boolean(view.wrapUntil) || checkShown;
  const stripSide = Math.round(Math.min(110, Math.max(64, Math.min(width, height) * 0.2)));

  const tile = (p: RoomPerson, style: object, small = false) => {
    // A narrow picture keeps only the icon in the middle and the name at the foot (all of it is read out).
    const narrow = small || (layout === 'grid' && grid.w < NARROW_TILE);
    const self = p.isYou;
    const showVideo = p.state === 'in' && !p.onBreak && (self ? camera === 'on' && camOn && !onBreak && !videoOut : Boolean(streams[p.userId] || sampleSrc));
    const talking = speaking.has(p.userId) && p.state === 'in';
    const label = self ? w.t('now.yourPicture') : p.isHost ? `${w.t('now.theirPicture', { name: nameOf(p) })}, ${w.t('group.host')}` : talking ? w.t('group.speaking', { name: nameOf(p) }) : w.t('now.theirPicture', { name: nameOf(p) });
    return (
      <Pressable
        key={p.userId}
        accessibilityRole={self ? undefined : 'button'}
        accessibilityLabel={self ? label : p.state === 'ringing' ? `${nameOf(p)}, ${w.t('group.ringing')}` : w.t('group.personLabel', { name: nameOf(p) })}
        disabled={self && layout === 'grid'}
        onPress={() => (layout === 'overlay' && small ? setFocus(p.userId) : self ? undefined : openSheet('person', p.userId))}
        style={[{ borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: cinema.glassStrong, borderWidth: talking ? 3 : 1, borderColor: talking ? brand.human : cinema.glassBorder }, style]}
        testID={`group-tile-${p.userId}`}
      >
        {self && camera !== 'on' ? (
          <SelfCameraOff state={camera} roomy={!small && grid.w >= SELF_ROOMY} onRetry={() => setCameraTry((n) => n + 1)} />
        ) : showVideo ? (
          <VideoTile stream={self ? local : (streams[p.userId] ?? null)} src={self ? undefined : sampleSrc} muted={self || !soundOn} mirror={self} soft={false} label={label} testID={`group-${p.userId}`} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xxs, padding: space.xs, paddingBottom: small ? space.xs : space.xl }}>
            <Icon name={p.state === 'ringing' ? 'video' : p.onBreak || (self && onBreak) ? 'pause' : 'camera-off'} color={cinema.inkSoft} />
            {narrow ? null : (
              <Text variant="meta.footnote" color={cinema.inkSoft} style={{ textAlign: 'center' }}>
                {p.state === 'ringing' ? w.t('group.ringing') : p.onBreak || (self && onBreak) ? w.t('group.onBreak') : w.t('group.cameraOff')}
              </Text>
            )}
          </View>
        )}
        {/* Who it is, at the foot of each picture: flag, name, Host. Never a number or a rank. */}
        {small ? null : (
          <View style={{ position: 'absolute', bottom: space.xs, start: space.xs, end: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.xxs }} pointerEvents="none">
            {p.country ? <Flag code={p.country} size={iconSize.sm} /> : null}
            <Text variant="meta.footnote" color={cinema.ink} numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }}>{self ? w.t('group.you') : nameOf(p)}</Text>
            {p.isHost && !narrow ? <Text variant="meta.footnote" color={cinema.inkSoft} numberOfLines={1}>{`· ${w.t('group.host')}`}</Text> : null}
          </View>
        )}
      </Pressable>
    );
  };

  const pictures = (
    <View style={{ flex: 1, minHeight: 0 }} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} testID="group-pictures">
      {large ? (
        <View style={{ flex: 1, gap: space.xs }}>
          {tile(large, { flex: 1 })}
          {strip.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }} style={{ flexGrow: 0 }} testID="group-strip">
              {strip.map((p) => tile(p, { width: stripSide, height: Math.round(stripSide * 1.33) }, true))}
            </ScrollView>
          ) : null}
        </View>
      ) : grid.scroll ? (
        <KeyboardScroll style={{ flex: 1 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} showsVerticalScrollIndicator={false} testID="group-pictures-scroll">
          {tiles.map((p) => tile(p, { width: grid.w, height: grid.h }))}
        </KeyboardScroll>
      ) : (
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, alignContent: 'center', justifyContent: 'center' }}>
          {tiles.map((p) => tile(p, { width: grid.w, height: grid.h }))}
        </View>
      )}
    </View>
  );

  const inRoomNames = others.map((p) => ({ value: p.userId, label: nameOf(p) }));
  const targetPerson = view.people.find((p) => p.userId === target);

  return (
    <Modal visible transparent={false} animationType={reduced ? 'none' : 'fade'} onRequestClose={() => void leaveRoom()} statusBarTranslucent>
      <KeyboardRoom style={{ backgroundColor: cinema.background }} testID="group-call" accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel={w.t('group.title')}>
        <OnVideo>
          <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.sm, paddingHorizontal: edge, gap: space.sm }} pointerEvents="box-none">
            {/* Top: Leave as the bare close; the room as one glass pill (who hosts, how many are in). Layout for you sits with the tools. */}
            <PassThroughBar
              start={<RailButton icon="close" size={iconSize.md + 4} accessibilityLabel={w.t('call.leave')} onPress={() => void leaveRoom()} testID="group-leave" />}
            >
              <PassThroughPill
                leading={host?.country ? <Flag code={host.country} size={iconSize.sm} /> : undefined}
                label={w.t('group.title')}
                detail={w.tn('group.inCall', inside.length)}
                testID="group-who"
              />
            </PassThroughBar>

            {/* Notes and YuhCheck sit above the pictures and push them smaller, never over a picture or a tool. */}
            {middleBusy ? (
              <KeyboardScroll style={{ flexGrow: 0, maxHeight: '45%' }} contentContainerStyle={{ gap: space.sm, alignItems: 'center' }} showsVerticalScrollIndicator={false} testID="call-middle">
                {onBreak ? (
                  <CallCard icon="pause" title={w.t('call.breakTitle')} line={w.t('call.breakLine')} testID="call-break">
                    <PassThroughPill icon="play" label={w.t('call.back')} onPress={() => takeBreak(false)} testID="call-break-back" />
                  </CallCard>
                ) : null}
                {/* Ringing: one line; each picture still being rung says so itself. */}
                {alone && !onBreak ? <PassThroughPill icon="video" label={w.tn('group.calling', ringingPeople.length)} accessibilityLabel={`${w.tn('group.calling', ringingPeople.length)} ${w.t('go.callingLine')}`} testID="group-ringing" /> : null}
                {videoOut ? <PassThroughPill icon="camera-off" label={w.t('go.videoUsed')} testID="go-video-used" /> : null}
                {view.wrapUntil ? <WrapNote until={view.wrapUntil} /> : null}
                <CallCheck kind={view.youAreHost ? 'group-host' : 'group-member'} since={since} deferred={sheet !== null || alone || onBreak || camera === 'asking'} onChoice={checkChoice} onShown={setCheckShown} />
              </KeyboardScroll>
            ) : (
              <CallCheck kind={view.youAreHost ? 'group-host' : 'group-member'} since={since} deferred={sheet !== null || alone || onBreak || camera === 'asking'} onChoice={checkChoice} onShown={setCheckShown} />
            )}

            {pictures}

            <View style={{ gap: compact ? space.sm : space.md }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="call-toggles">
                <PassThroughTile icon={micOn ? 'audio' : 'mic-off'} label={w.t('call.mic')} accessibilityLabel={w.t(micOn ? 'call.micOff' : 'call.micOn')} onPress={() => setMicOn((v) => !v)} compactIcon testID="call-mic" />
                <PassThroughTile icon={camOn ? 'video' : 'camera-off'} label={w.t('call.camera')} accessibilityLabel={w.t(camOn ? 'call.cameraOff' : 'call.cameraOn')} onPress={() => setCamOn((v) => !v)} compactIcon testID="call-camera" />
                <PassThroughTile icon={soundOn ? 'sound' : 'sound-off'} label={w.t('call.sound')} accessibilityLabel={w.t(soundOn ? 'call.soundOff' : 'call.soundOn')} onPress={() => setSoundOn((v) => !v)} compactIcon testID="call-sound" />
              </View>
              <PassThroughTools testID="now-tools">
                <PassThroughTile icon="report" label={w.t('now.report')} accessibilityLabel={w.t('group.reportLabel')} onPress={() => openSheet('report', others.length === 1 ? others[0]!.userId : null)} compactIcon testID="now-report" />
                <PassThroughTile
                  icon={layout === 'grid' ? 'picture-in-picture' : 'split'}
                  label={w.t('group.layout')}
                  accessibilityLabel={w.t('group.layoutLabel', { layout: w.t(layout === 'grid' ? 'group.overlay' : 'group.grid') })}
                  onPress={() => setLayout((l) => (l === 'grid' ? 'overlay' : 'grid'))}
                  compactIcon
                  testID="group-layout"
                />
                <PassThroughTile icon="block" label={w.t('now.block')} accessibilityLabel={w.t('group.blockLabel')} onPress={() => openSheet('block', others.length === 1 ? others[0]!.userId : null)} compactIcon testID="now-block" />
                {view.youAreHost ? <PassThroughTile icon="close" label={w.t('group.endAll')} accessibilityLabel={w.t('group.endAllLabel')} onPress={() => void endForAll()} compactIcon testID="group-end-all" /> : null}
              </PassThroughTools>
            </View>
          </View>
        </OnVideo>

        {/* One person: tap their picture. Report and Block always take you out of the call (you are never in one together again). */}
        <AppSheet open={sheet === 'person'} title={nameOf(targetPerson)} onClose={() => setSheet(null)} testID="group-person-sheet">
          <View style={{ gap: space.md }}>
            {targetPerson?.country ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Flag code={targetPerson.country} size={24} />
                <Text variant="body.secondary" tone="secondary">{w.country(targetPerson.country)}</Text>
              </View>
            ) : null}
            {view.youAreHost && targetPerson?.state === 'in' ? <Button fullWidth variant="secondary" icon="friends" label={w.t('group.makeHost')} loading={sending} onPress={() => void passHost(false)} testID="group-make-host" /> : null}
            <Button fullWidth variant="secondary" icon="report" label={w.t('now.report')} onPress={() => openSheet('report', target)} testID="group-person-report" />
            <Button fullWidth variant="destructive" icon="block" label={w.t('group.blockSend')} loading={sending} onPress={() => void block()} testID="group-person-block" />
            <Text variant="meta.footnote" tone="secondary">{w.t('group.blockNote')}</Text>
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'report'} title={targetPerson && sheet === 'report' && target ? w.t('now.reportTitle', { name: nameOf(targetPerson) }) : w.t('group.reportTitle')} onClose={() => setSheet(null)} testID="now-report-sheet">
          <View style={{ gap: space.md }}>
            {others.length > 1 ? <Choice layout="list" label={w.t('group.reportWho')} value={target} onChange={setTarget} options={inRoomNames} testID="group-report-who" flush /> : null}
            <Text variant="body.secondary" tone="secondary">{w.tn('group.evidenceNote', EVIDENCE)}</Text>
            <Choice
              layout="list"
              label={w.t('safety.why')}
              value={reason}
              onChange={setReason}
              options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))}
              testID="now-report-reason"
              flush
            />
            <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="now-report-block" flush />
            <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} disabled={!reason || !target} loading={sending} onPress={() => void sendReport()} testID="now-report-send" />
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'block'} title={w.t('group.blockTitle')} onClose={() => setSheet(null)} testID="group-block-sheet">
          <View style={{ gap: space.md }}>
            {others.length > 1 ? <Choice layout="list" label={w.t('group.blockWho')} value={target} onChange={setTarget} options={inRoomNames} testID="group-block-who" flush /> : null}
            <Text variant="body.secondary" tone="secondary">{w.t('group.blockNote')}</Text>
            <Button fullWidth variant="destructive" icon="block" label={w.t('group.blockSend')} disabled={!target} loading={sending} onPress={() => void block()} testID="group-block-send" />
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'host'} title={w.t('group.passTitle')} onClose={() => setSheet(null)} testID="group-host-sheet">
          <View style={{ gap: space.md }}>
            <Choice layout="list" label={w.t('group.passWho')} value={target} onChange={setTarget} options={inRoomNames} testID="group-host-who" flush />
            <Button fullWidth icon="friends" label={w.t('group.passSend')} disabled={!target} loading={sending} onPress={() => void passHost(true)} testID="group-host-send" />
          </View>
        </AppSheet>
      </KeyboardRoom>
    </Modal>
  );
}

/** The list of people the host can ring, with a tick each; at most maxPeople − 1. */
export const GROUP_MAX_CHOSEN = CALLS.gyuhgo.maxPeople - 1;

/** The line a group call leaves in ＋ afterwards. */
export function roomEndWords(how: RoomEnd): WordKey | null {
  return how === 'no-answer' ? 'group.noAnswer' : how === 'ended' ? 'group.ended' : how === 'report' ? 'now.reported' : how === 'block' ? 'now.blocked' : null;
}

