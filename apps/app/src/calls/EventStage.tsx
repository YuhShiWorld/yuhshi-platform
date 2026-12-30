/**
 * The YuhEvents room (owner 2026-12-16: "Event room (Recommended)"; registers/events.v1.json). The host and up to 9
 * speakers are on stage, every picture the same size with a ring round whoever speaks; everyone else watches and
 * listens. The audience can raise a hand; the host invites, and the person says yes before going on stage. Nobody in
 * the audience is ever seen or heard, and their camera and microphone are never opened. The clean pass-through
 * standard (rule 28): Leave at the top, glass tiles at the bottom; Report and Block always on screen and taking you
 * out at once.
 */
import { CallWindow } from './CallWindow';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { now as NOW } from '@yuhshi/registers/now';
import { brand, cinemaFor, iconSize, parts, promptMs, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Flag, Icon, KeyboardRoom, KeyboardScroll, MenuGroup, OnVideo, PassThroughBar, PassThroughPill, PassThroughTile, PassThroughTools, RailButton, Row, Text, useReducedMotion, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { useCallLens } from './call-lens';
import { LensSheet, LensTile } from './CallLenses';
import { AppSheet } from '../components/AppSheet';
import { AskButton, AskCard, MomentSheets, useLiveMoments } from '../components/LiveMoments';
import { besideStage, WatchTogether } from '../components/WatchTogether';
import { PREVIEW } from '../settings';
import { calls as CALLS_REG, plannedEndOffset, type CheckChoice } from '@yuhshi/registers/calls';
import { CallCaptions } from './CallCaptions';
import { roomLink, useLiveCaptions, type CaptionLink } from './live-captions';
import { SCREEN_TOPIC, screenAllowed, useScreenShare } from './screen-share';
import { ScreenLine, ScreenSheet, ScreenTile } from './ScreenShare';
import { useLiveStill } from './live-still';
import { CallReactions, pairFlags, ReactSheet, useCallReactions, useServedReactions } from './reactions';
import { callsHere } from './here';
import { VideoTile } from './VideoTile';
import { SelfCameraOff, WrapNote } from '../screens/Now';
import { roomSender } from './peer-media';
import { useCallMedia } from './use-media';
import { OverCall, useOnCall } from './over';
import { MediaDot } from '../components/PermissionsHost';
import { CallCheck } from './CallCheck';
import { tileLayout } from './tiles';
import { sendBlock, sendReport as sendCallReport } from './keep-safety';
import { needChoice } from '../needs';
const CAPTIONS = CALLS_REG.liveCaptions;

type StagePerson = { userId: string; username: string | null; displayName: string | null; country: string | null; isHost: boolean; isYou: boolean };
export type EventRoomView = {
  eventId: string;
  title: string;
  live: boolean;
  youAreHost: boolean;
  youInRoom: boolean;
  youOnStage: boolean;
  yourHand: boolean;
  youInvited: boolean;
  stage: StagePerson[];
  hands: StagePerson[];
  inRoom: number | null;
  /** The event is being recorded (YuhAddon Event Extras): said for as long as it lasts. */
  recording?: boolean;
};
type ReasonId = (typeof safety.reasons)[number]['id'];
const POLL = NOW.calls.signalPollMs;
const EVIDENCE = NOW.safety.reportEvidenceSeconds;

/**
 * Also the YuhSpace drop-in room (owner 2026-12-16: "Drop-in live rooms (Recommended)"): the same stage, hands and
 * tools, at the room's own address (`base`), with the room's words where they differ.
 */
export function EventStage({ eventId, title, onDone, base, kind = 'event' }: { eventId: string; title: string; onDone: (how: 'left' | 'ended' | 'report' | 'block' | 'removed') => void; base?: string; kind?: 'event' | 'room' }) {
  const { w, session, prefs, snap } = useApp();
  // Live captions (registers/calls.v1.json liveCaptions): only people on stage are captioned; everyone can read them.
  const [captionsOn, setCaptionsOn] = useState(prefs.captions);
  const [captionLink, setCaptionLink] = useState<CaptionLink | null>(null);
  const at = base ?? `/v1/events/${eventId}`;
  const say = (k: 'takeOut' | 'blockNote' | 'end' | 'endLabel') => w.t((kind === 'room' ? `spaces.room.${k}` : `events.${k}`) as WordKey);
  const cinema = cinemaFor('dark');
  const insets = useSafeAreaInsets();
  const { edge, compact } = useSpacing();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [room, setRoom] = useState<EventRoomView | null>(null);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [speaking, setSpeaking] = useState<ReadonlySet<string>>(() => new Set());
  // Your camera and microphone (rule "permissions") open only on stage; the audience's are never asked for.
  const { local: camLocal, camera, settled, retry: retryCamera } = useCallMedia({ on: Boolean(room?.youOnStage), need: 'stage', height: NOW.quality.free.height });
  const lens = useCallLens(camLocal);
  const local = lens.local;
  // Showing your screen (calls/screen-share.ts), for people on stage: the stream sent goes through `outgoing` below.
  const [screenLink, setScreenLink] = useState<CaptionLink | null>(null);
  const outgoingRef = useRef<MediaStream | null>(local);
  const localNow = outgoingRef;
  const sender = useRef<ReturnType<typeof roomSender> | null>(null);
  const [micOn, setMicOn] = useState(true);
  // In the floating player (owner, 2026-12-23): the room keeps going here while only its picture shows in the window.
  const [floated, setFloated] = useState(false);
  const floatSince = useRef(Date.now()).current;
  const [camOn, setCamOn] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [notSent, setNotSent] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'hands' | 'person' | 'report' | 'block' | 'lens' | 'more' | 'screen' | 'react'>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const frames = useRef<Record<string, string[]>>({});
  const done = useRef(onDone);
  done.current = onDone;
  const finished = useRef(false);
  const finish = (how: 'left' | 'ended' | 'report' | 'block' | 'removed') => {
    if (finished.current) return;
    finished.current = true;
    done.current(how);
  };
  const onStage = Boolean(room?.youOnStage);
  const screen = useScreenShare({ local, link: screenLink, allowed: screenAllowed(kind === 'room' ? 'space' : 'event', onStage) });
  const [screenNote, setScreenNote] = useState(false);
  const outgoing = screen.sending;
  outgoingRef.current = outgoing;
  // The host's check-ins (YuhCheck improvements, owner 2026-12-23): an event room from its planned end, a YuhSpace room
  // from 60 minutes, then every 30. Never shown to the audience or people on stage.
  const joinedAt = useRef(Date.now()).current;
  const [plan, setPlan] = useState<{ startsAt: string; minutes: number } | null>(null);
  const [hostWrap, setHostWrap] = useState<string | null>(null);
  const isHost = Boolean(room?.youAreHost);
  // Asking the room and watching together (registers/live-moments.v1.json): in a YuhEvent, a YuhSpace room, a live class and a YuhExplore session; a watch party only in a YuhEvent.
  // A lesson for two (registers/tutoring.v1.json): both are on stage, so there are no hands, nobody to count and nothing to ask a room.
  const duo = Boolean(base?.startsWith('/v1/tutoring/'));
  const asks = kind === 'event' ? 'event' : base?.startsWith('/v1/learn/classes/') ? 'class' : base?.startsWith('/v1/explore/') ? 'explore' : 'space';
  const moments = useLiveMoments(asks, eventId, Boolean(room) && !duo);
  // Reactions (registers/calls.v1.json reactions): everyone in the room may send one, listeners too, so they go through
  // YuhShi's server and come back with the moments above. In a lesson for two they go straight between the two.
  const [reactLink, setReactLink] = useState<CaptionLink | null>(null);
  const served = useServedReactions((id) => void session.api.post(`/v1/live/${asks}/${eventId}/react`, { react: id }), moments.view?.reactions?.list);
  const personIn = (id: string) => room?.stage.find((p) => p.userId === id);
  const between = useCallReactions(duo ? reactLink : null, { me: 'you', nameOf: (id) => nameOf(personIn(id)) });
  const reactions = duo ? { ...between, nameOf: (id: string) => nameOf(personIn(id)), countryOf: (id: string) => personIn(id)?.country ?? null } : served;
  const [reactChoice, setReactChoice] = useState<boolean | null>(null);
  const reactOn = duo || (reactChoice ?? moments.view?.reactions?.on ?? false);
  const reactHost = !duo && moments.view?.youAreHost && moments.view.reactions ? {
    on: reactOn,
    onChange: (on: boolean) => {
      setReactChoice(on);
      void session.api.post(`/v1/live/${asks}/${eventId}/reactions`, { on }).then((r) => r.ok || setReactChoice(null));
    },
  } : undefined;
  const canReact = Boolean(room) && (reactOn || Boolean(reactHost));
  const myCountry = snap.me?.country ?? null;
  useEffect(() => {
    if (kind !== 'event' || !isHost) return;
    let live = true;
    void session.api.get<{ event: { startsAt: string; minutes: number } }>(`/v1/events/${eventId}`).then((r) => live && r.ok && r.data.event && setPlan({ startsAt: r.data.event.startsAt, minutes: r.data.event.minutes }));
    return () => {
      live = false;
    };
  }, [kind, isHost, eventId, session]);
  // The live picture for YuhLive cards: a YuhEvent's host sends a still of their camera while live (owner, 2026-12-19).
  useLiveStill(local, kind === 'room' ? null : `${at}/picture`, Boolean(room?.youAreHost && room.live && camOn));
  const nameOf = (p: Pick<StagePerson, 'displayName' | 'username'> | undefined | null) => p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone'));

  const speaker = room?.stage.find((p) => !p.isYou);
  const captions = useLiveCaptions(captionLink, {
    on: captionsOn && Boolean(room),
    micOn,
    speak: onStage,
    myLang: w.lang,
    lines: CAPTIONS.groupLines,
    // The preview has nobody on the other end: the first speaker's greeting stands in for their words.
    preview: PREVIEW && speaker ? { text: 'Welcome, everyone. We start with greetings.', lang: 'en', from: speaker.userId } : null,
  });
  // Who is on stage, hands and invitations, every couple of seconds; the event ending or you being out ends the room.
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const r = await session.api.get<{ room: EventRoomView }>(`${at}/room`);
      if (!live) return;
      if (r.ok && r.data.room) {
        if (!r.data.room.live) return finish('ended');
        if (!r.data.room.youInRoom) return finish('removed');
        setRoom(r.data.room);
      } else if (!r.ok && r.status === 404) return finish('ended');
      timer = setTimeout(() => void poll(), POLL);
    };
    void poll();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [at, session]);  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    local?.getAudioTracks().forEach((t) => (t.enabled = micOn));
    local?.getVideoTracks().forEach((t) => (t.enabled = camOn));
  }, [local, micOn, camOn]);

  // The group server: speakers send once; everyone receives the stage at the size this screen shows.
  useEffect(() => {
    if (PREVIEW || !room || !callsHere('room') || (onStage && !settled)) return;
    let live = true;
    let leave = () => undefined as void;
    void (async () => {
      const pass = await session.api.get<{ url: string; token: string }>(`${at}/pass`);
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
      sender.current = roomSender(r);
      sender.current(localNow.current);
      setCaptionLink(roomLink(r as unknown as Parameters<typeof roomLink>[0], lk.RoomEvent.DataReceived));
      setScreenLink(roomLink(r as unknown as Parameters<typeof roomLink>[0], lk.RoomEvent.DataReceived, SCREEN_TOPIC));
      setReactLink(roomLink(r as unknown as Parameters<typeof roomLink>[0], lk.RoomEvent.DataReceived, CALLS_REG.reactions.topic));
      refresh();
    })().catch(() => undefined);
    return () => {
      live = false;
      setCaptionLink(null);
      sender.current = null;
      setScreenLink(null);
      setReactLink(null);
      leave();
    };
  }, [at, onStage, settled, session, Boolean(room)]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => sender.current?.(outgoing), [outgoing]);

  // In the preview nobody is on the other end: whoever is on stage takes turns speaking.
  useEffect(() => {
    if (!PREVIEW || !room) return;
    const t = setInterval(() => {
      const ids = room.stage.map((p) => p.userId);
      setSpeaking(new Set(ids.length ? [ids[Math.floor(Date.now() / 3000) % ids.length]!] : []));
    }, 1000);
    return () => clearInterval(t);
  }, [room]);

  // Evidence for Report: each picture on stage, one small frame a second, only in memory, the last 10 seconds.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    const t = setInterval(() => {
      for (const v of document.querySelectorAll<HTMLVideoElement>('video[data-now-tile^="event-"]')) {
        const id = v.dataset.nowTile!.slice('event-'.length);
        if (!v.videoWidth) continue;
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
  }, []);

  const post = (what: string, body?: Record<string, unknown>) => session.api.post<{ room?: EventRoomView }>(`${at}/${what}`, body);
  const apply = (r: { ok: boolean; data?: { room?: EventRoomView } }) => r.ok && r.data?.room && setRoom(r.data.room);
  const leave = async () => {
    await post('leave');
    finish('left');
  };
  useOnCall(leave, !floated);
  const end = async () => {
    await post('end');
    finish('ended');
  };
  const hostCheck = (c: CheckChoice) => {
    if (c === 'wrap-up') return setHostWrap(new Date(Date.now() + CALLS_REG.yuhcheck.wrapUp.minutes * 60_000).toISOString());
    if (c === 'end-everyone') return void end();
  };
  const openSheet = (s: typeof sheet, who: string | null) => {
    setTarget(who);
    setReason(null);
    setAlsoBlock(false);
    setNotSent(null);
    setSheet(s);
  };
  const report = async () => {
    if (!reason) return;
    setBusy(true);
    const r = await sendCallReport(session, `${at}/report`, target, { target, reason, alsoBlock, frames: (target && frames.current[target]) ?? [] });
    setBusy(false);
    if (r.ok) finish('report');
    else setNotSent(r.message ?? w.t('common.somethingWrong'));
  };
  const block = async () => {
    setBusy(true);
    const r = await sendBlock(session, `${at}/block`, target, { target });
    setBusy(false);
    if (r.ok) finish('block');
    else setNotSent(r.message ?? w.t('common.somethingWrong'));
  };

  const hostName = nameOf(room?.stage.find((p) => p.isHost));
  // Live captions lie over the foot of the stage, like a video's captions, so they never squeeze it. On small
  // screens and at large text a question or a shared video leaves the stage little room: they may rise above it there, so no
  // line is ever cut.
  // On phones Lenses and Small player share one More tile, so the stage's tools never add a row (rule 63).
  const fold = onStage && width < 600;
  const captionsOver = compact && !room?.youInvited && Boolean(isHost || moments.view?.ask || moments.view?.party);
  const captionsBar = captionsOn && room ? (
    <View pointerEvents="none" style={{ position: 'absolute', start: 0, end: 0, bottom: space.xs, alignItems: 'center' }} testID="call-captions-over">
      {/* Over the video's own words a solid ground keeps the caption easy to read. */}
      <View style={{ width: '100%', borderRadius: parts.card.radius, ...(captionsOver && captions.lines.length ? { backgroundColor: cinema.background } : {}) }}>
        <CallCaptions state={captions.state} lines={captions.lines} nameOf={(id) => nameOf(room.stage.find((p) => p.userId === id))} compact />
      </View>
    </View>
  ) : null;
  const others = room?.stage.filter((p) => !p.isYou) ?? [];
  const tiles = room?.stage ?? [];
  const space_ = { w: area.w || width - 2 * edge, h: area.h || height * 0.5 };
  const grid = tileLayout(Math.max(1, tiles.length), space_.w, space_.h, space.xs);
  const sampleSrc = PREVIEW ? './demo-video.mp4' : undefined;
  const targetPerson = room?.stage.find((p) => p.userId === target) ?? room?.hands.find((p) => p.userId === target);

  const tile = (p: StagePerson) => {
    const talking = speaking.has(p.userId);
    const label = p.isYou ? w.t('now.yourPicture') : w.t('now.theirPicture', { name: nameOf(p) });
    const showVideo = p.isYou ? camera === 'on' && camOn : Boolean(streams[p.userId] || sampleSrc);
    return (
      <Pressable
        key={p.userId}
        accessibilityRole={p.isYou ? undefined : 'button'}
        accessibilityLabel={p.isYou ? label : w.t('group.personLabel', { name: nameOf(p) })}
        disabled={p.isYou}
        onPress={() => openSheet('person', p.userId)}
        style={{ width: grid.w, height: grid.h, borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: cinema.glassStrong, borderWidth: talking ? 3 : 1, borderColor: talking ? brand.human : cinema.glassBorder }}
        testID={`event-tile-${p.userId}`}
      >
        {p.isYou && camera !== 'on' ? (
          <SelfCameraOff state={camera} roomy={grid.w >= 150} onRetry={retryCamera} />
        ) : showVideo ? (
          <VideoTile stream={p.isYou ? outgoing : (streams[p.userId] ?? null)} src={p.isYou ? undefined : sampleSrc} muted={p.isYou || !soundOn} mirror={p.isYou && lens.mirror && !screen.sharing} soft={false} whole={p.isYou ? screen.sharing : screen.theirs.has(p.userId)} label={!p.isYou && screen.theirs.has(p.userId) ? w.t('call.screen.theirs', { name: nameOf(p) }) : label} testID={`event-${p.userId}`} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="camera-off" color={cinema.inkSoft} />
          </View>
        )}
        {p.isYou && local ? <MediaDot /> : null}
        {/* While live captions show over the foot of the stage, the names sit at the top instead, as in a G-YuhGo, so a caption never covers one. */}
        <View style={{ position: 'absolute', ...(captionsOn ? { top: space.xs, end: space.lg } : { bottom: space.xs, end: space.xs }), start: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.xxs }} pointerEvents="none">
          {p.country ? <Flag code={p.country} size={iconSize.sm} /> : null}
          <Text variant="meta.footnote" color={cinema.ink} numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }}>{p.isYou ? w.t('group.you') : nameOf(p)}</Text>
          {p.isHost && grid.w >= 120 ? <Text variant="meta.footnote" color={cinema.inkSoft} numberOfLines={1}>{`· ${w.t('group.host')}`}</Text> : null}
        </View>
      </Pressable>
    );
  };

  // Before saying yes, people know they will be in the recording.
  const invitedLine = room?.recording ? `${w.t('events.invitedLine')} ${w.t('extras.recorded')}` : w.t('events.invitedLine');
  if (floated) {
    // Whoever on stage is speaking shows, with their name; otherwise the first person on stage.
    const talkingP = others.find((p) => speaking.has(p.userId)) ?? null;
    const shownP = talkingP ?? others[0] ?? null;
    return <CallWindow title={title} stream={shownP ? (streams[shownP.userId] ?? null) : local} src={shownP ? sampleSrc : undefined} mirror={!shownP && lens.mirror} soundOn={soundOn} {...(onStage ? { micOn, onMic: () => setMicOn((v) => !v) } : {})} onLeave={() => void leave()} onOpen={() => setFloated(false)} since={floatSince} speaking={talkingP ? nameOf(talkingP) : null} testID="event-window" />;
  }

  return (
    <Modal visible transparent={false} animationType={reduced ? 'none' : 'fade'} onRequestClose={() => void leave()} statusBarTranslucent>
      <KeyboardRoom style={{ backgroundColor: cinema.background }} testID="event-room" accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel={title}>
        <OnVideo>
          <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.sm, paddingHorizontal: edge, gap: space.sm }} pointerEvents="box-none">
            <PassThroughBar start={<View style={{ flexDirection: 'row' }}><RailButton icon="close" size={iconSize.md + 4} accessibilityLabel={w.t('call.leave')} onPress={() => void leave()} testID="event-leave" />{isHost && !duo ? <AskButton m={moments} /> : null}</View>}>
              {/* One short line: Live now, with the title (and, for the host, how many are in) where there is room. */}
              <PassThroughPill
                icon="live"
                label={room?.recording ? (compact ? w.t('recordings.recording') : `${w.t('events.liveNow')} · ${w.t('recordings.recording')}`) : w.t('events.liveNow')}
                detail={!duo && room?.inRoom !== null && room?.inRoom !== undefined ? `${title} · ${w.tn(kind === 'room' ? 'learn.class.inRoom' : 'events.inRoom', room.inRoom)}` : title}
                testID="event-who"
              />
            </PassThroughBar>

            <AskCard m={moments} host={hostName} />
            {/* Notes above the stage push it smaller, never over a picture or a tool. */}
            {room && (room.youInvited || (!room.youOnStage && room.yourHand) || (room.youAreHost && room.hands.length > 0) || !room.youOnStage) ? (
              <KeyboardScroll style={{ flexGrow: 0, maxHeight: '45%' }} contentContainerStyle={{ gap: space.sm, alignItems: 'center' }} showsVerticalScrollIndicator={false} testID="call-middle">
                {room.youInvited ? (
                  // Compact on purpose: on a small phone at 200% text both answers stay in view.
                  <View style={{ alignItems: 'center', gap: space.xs }} accessibilityLiveRegion="polite" testID="event-invited">
                    <PassThroughPill icon="friends" label={w.t('events.invited')} accessibilityLabel={`${w.t('events.invited')}. ${invitedLine}`} testID="event-invited-title" />
                    {compact ? null : <Text variant="meta.footnote" color={cinema.inkSoft} style={{ textAlign: 'center' }}>{invitedLine}</Text>}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center' }}>
                      <PassThroughPill icon="check" label={w.t('events.goOnStage')} onPress={() => void post('stage/answer', { yes: true }).then(apply)} testID="event-invited-yes" />
                      <PassThroughPill icon="close" label={w.t('events.notNow')} onPress={() => void post('stage/answer', { yes: false }).then(apply)} testID="event-invited-no" />
                    </View>
                  </View>
                ) : !room.youOnStage && !(compact && (moments.view?.ask || moments.view?.party)) ? (
                  <PassThroughPill icon={room.yourHand ? 'check' : 'hide'} label={w.t(room.yourHand ? 'events.handUpNote' : 'events.listening')} testID="event-listening" />
                ) : null}
                {room.youAreHost && room.hands.length ? <PassThroughPill icon="friends" label={w.tn('events.handsWaiting', room.hands.length)} onPress={() => openSheet('hands', null)} testID="event-hands-note" /> : null}
              </KeyboardScroll>
            ) : null}

            {isHost && room?.live && (kind === 'room' || plan) ? (
              <View style={{ gap: space.sm, alignItems: 'center' }} testID="event-host-check">
                {hostWrap ? <WrapNote until={hostWrap} /> : null}
                <CallCheck
                  kind={kind === 'room' ? 'space-host' : 'event-host'}
                  since={joinedAt}
                  offsetMinutes={kind === 'event' && plan ? plannedEndOffset({ joinedAt, ...plan }) : undefined}
                  deferred={sheet !== null || moments.open || camera === 'asking' || hostWrap !== null}
                  onChoice={hostCheck}
                />
              </View>
            ) : null}

            {/* A video for everyone: over the people, or beside them on wide screens. */}
            <View style={{ flex: 1, minHeight: 0, gap: space.sm, flexDirection: moments.view?.party && besideStage(width) ? 'row' : 'column' }}>
            <ScreenLine mine={screen.sharing} names={[...screen.theirs].map((id) => nameOf(room?.stage.find((p) => p.userId === id)))} onStop={screen.stop} />
            {screenNote ? <View style={{ alignItems: 'center' }}><PassThroughPill icon="show-screen" label={w.t('call.screen.none')} testID="call-screen-none" /></View> : null}
            <WatchTogether m={moments} host={hostName} soundOn={soundOn} />
            <View style={{ flex: 1, minHeight: 0, overflow: 'hidden' }} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} testID="event-stage">
              {grid.scroll ? (
                <KeyboardScroll style={{ flex: 1 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} showsVerticalScrollIndicator={false}>
                  {tiles.map(tile)}
                </KeyboardScroll>
              ) : (
                <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, alignContent: 'center', justifyContent: 'center' }}>{tiles.map(tile)}</View>
              )}
              {captionsOver ? null : captionsBar}
            </View>
            {captionsOver ? captionsBar : null}
            {/* After the captions, so on a small screen the newest one is never hidden under them. */}
            {reactOn ? <CallReactions quiet={!duo} shown={compact ? reactions.shown.slice(-1) : reactions.shown} me="you" nameOf={reactions.nameOf} flagsOf={(id) => pairFlags(id === 'you' ? myCountry : reactions.countryOf(id), [...(room?.stage ?? []).map((p) => p.country), myCountry])} /> : null}
            </View>

            <View style={{ gap: compact ? space.sm : space.md }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="call-toggles">
                {onStage ? <PassThroughTile icon={micOn ? 'audio' : 'mic-off'} label={w.t('call.mic')} accessibilityLabel={w.t(micOn ? 'call.micOff' : 'call.micOn')} onPress={() => setMicOn((v) => !v)} compactIcon testID="call-mic" /> : null}
                {onStage ? <PassThroughTile icon={camOn ? 'video' : 'camera-off'} label={w.t('call.camera')} accessibilityLabel={w.t(camOn ? 'call.cameraOff' : 'call.cameraOn')} onPress={() => setCamOn((v) => !v)} compactIcon testID="call-camera" /> : null}
                <PassThroughTile icon={soundOn ? 'sound' : 'sound-off'} label={w.t('call.sound')} accessibilityLabel={w.t(soundOn ? 'call.soundOff' : 'call.soundOn')} onPress={() => setSoundOn((v) => !v)} compactIcon testID="call-sound" />
                {onStage && !fold ? <LensTile lens={lens} onPress={() => openSheet('lens', null)} /> : null}
                {screen.can && !fold ? <ScreenTile sharing={screen.sharing} onPress={() => (screen.sharing ? screen.stop() : openSheet('screen', null))} /> : null}
                {canReact && !fold ? <PassThroughTile icon="rail-react" label={w.t('call.react')} accessibilityLabel={w.t('call.react.label')} onPress={() => openSheet('react', null)} compactIcon testID="call-react" /> : null}
                {compact ? null : <PassThroughTile icon="captions" label={w.t('call.captions')} accessibilityLabel={w.t(captionsOn ? 'call.captionsOff' : 'call.captionsOn')} onPress={() => setCaptionsOn((v) => !v)} compactIcon testID="call-captions" />}
              </View>
              <PassThroughTools testID="now-tools">
                {room && !room.youAreHost && !room.youOnStage ? (
                  <PassThroughTile icon="friends" label={w.t(room.yourHand ? 'events.handDown' : 'events.handUp')} accessibilityLabel={w.t(room.yourHand ? 'events.handDownLabel' : 'events.handUpLabel')} onPress={() => void post('hand', { up: !room.yourHand }).then(apply)} compactIcon testID="event-hand" />
                ) : null}
                {room?.youAreHost && !duo ? <PassThroughTile icon="friends" label={w.t('events.hands')} accessibilityLabel={w.t('events.handsLabel')} onPress={() => openSheet('hands', null)} compactIcon testID="event-hands" /> : null}
                {fold ? <PassThroughTile icon="more" label={w.t('video.rail.more')} accessibilityLabel={w.t('lens.call.more')} onPress={() => openSheet('more', null)} compactIcon testID="event-more" /> : <PassThroughTile icon="picture-in-picture" label={w.t('float.small')} onPress={() => setFloated(true)} compactIcon testID="event-small" />}
                <PassThroughTile icon="report" label={w.t('now.report')} accessibilityLabel={w.t('events.reportLabel')} onPress={() => openSheet('report', others.length === 1 ? others[0]!.userId : null)} compactIcon testID="now-report" />
                {/* On small screens and large text Captions joins the tools, so no new row takes room from the stage. */}
                {compact ? <PassThroughTile icon="captions" label={w.t('call.captions')} accessibilityLabel={w.t(captionsOn ? 'call.captionsOff' : 'call.captionsOn')} onPress={() => setCaptionsOn((v) => !v)} compactIcon testID="call-captions" /> : null}
                <PassThroughTile icon="block" label={w.t('now.block')} accessibilityLabel={w.t('events.blockLabel')} onPress={() => openSheet('block', others.length === 1 ? others[0]!.userId : null)} compactIcon testID="now-block" />
                {room?.youAreHost ? <PassThroughTile icon="close" label={say('end')} accessibilityLabel={say('endLabel')} onPress={() => void end()} compactIcon testID="event-end" /> : null}
              </PassThroughTools>
            </View>
          </View>
        </OnVideo>

        <MomentSheets m={moments} room={asks} host={hostName} />
        {/* Raised hands, oldest first: the host invites; the person says yes first. */}
        <AppSheet open={sheet === 'more'} title={w.t('video.rail.more')} onClose={() => setSheet(null)} testID="event-more-sheet">
          <MenuGroup>
            {lens.can ? <Row icon="fusion" title={w.t('lens.title')} detail={w.t('lens.call.label')} onPress={() => setSheet('lens')} testID="call-lens" /> : null}
            {canReact ? <Row icon="rail-react" title={w.t('call.react')} detail={w.t('call.react.label')} onPress={() => setSheet('react')} testID="call-react" /> : null}
            <Row icon="picture-in-picture" title={w.t('float.small')} detail={w.t('float.smallCall')} onPress={() => { setSheet(null); setFloated(true); }} testID="event-small" />
            {screen.can ? <Row icon="show-screen" title={w.t(screen.sharing ? 'call.screen.stop' : 'call.screen.show')} detail={w.t(screen.sharing ? 'call.screen.stopLabel' : 'call.screen.showLabel')} onPress={() => { if (screen.sharing) { setSheet(null); screen.stop(); } else setSheet('screen'); }} testID="call-screen" /> : null}
          </MenuGroup>
        </AppSheet>
        <ScreenSheet open={sheet === 'screen'} who={w.t('call.screen.everyone')} onClose={() => setSheet(null)} onGo={() => void screen.start().then((ok) => { setScreenNote(!ok); if (!ok) setTimeout(() => setScreenNote(false), promptMs); })} />
        <ReactSheet open={sheet === 'react'} onClose={() => setSheet(null)} onPick={reactions.send} flags={pairFlags(myCountry, (room?.stage ?? []).map((p) => p.country))} host={reactHost} />
        <LensSheet lens={lens} open={sheet === 'lens'} onClose={() => setSheet(null)} />
        <AppSheet open={sheet === 'hands'} title={w.t('events.hands')} onClose={() => setSheet(null)} testID="event-hands-sheet">
          <View>
            {room?.hands.length ? (
              room.hands.map((p) => (
                <Row
                  key={p.userId}
                  icon="friends"
                  title={nameOf(p)}
                  detail={p.country ? w.country(p.country) : undefined}
                  trailing={<Button size="sm" label={w.t('events.invite')} accessibilityLabel={w.t('events.inviteLabel', { name: nameOf(p) })} onPress={() => void post('stage', { userId: p.userId }).then(apply)} testID={`event-invite-${p.userId}`} />}
                  testID={`event-hand-${p.userId}`}
                />
              ))
            ) : (
              <Text variant="body.secondary" tone="secondary" testID="event-hands-none">{w.t('events.noHands')}</Text>
            )}
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'person'} title={nameOf(targetPerson)} onClose={() => setSheet(null)} testID="event-person-sheet">
          <View style={{ gap: space.md }}>
            {room?.youAreHost && targetPerson && !targetPerson.isHost ? (
              <>
                <Button fullWidth variant="secondary" icon="friends" label={w.t('events.toAudience')} onPress={() => { setSheet(null); void post('stage', { userId: targetPerson.userId, action: 'remove' }).then(apply); }} testID="event-to-audience" />
                <Button fullWidth variant="secondary" icon="close" label={say('takeOut')} onPress={() => { setSheet(null); void post('remove', { userId: targetPerson.userId }).then(apply); }} testID="event-take-out" />
              </>
            ) : null}
            <Button fullWidth variant="secondary" icon="report" label={w.t('now.report')} onPress={() => openSheet('report', target)} testID="event-person-report" />
            {notSent ? <Banner tone="error" icon="failed" message={notSent} testID="safety-not-sent" /> : null}
            <Button fullWidth variant="destructive" icon="block" label={w.t('group.blockSend')} loading={busy} onPress={() => void block()} testID="event-person-block" />
            <Text variant="meta.footnote" tone="secondary">{say('blockNote')}</Text>
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'report'} title={targetPerson ? w.t('now.reportTitle', { name: nameOf(targetPerson) }) : w.t('group.reportTitle')} onClose={() => setSheet(null)} testID="now-report-sheet">
          <View style={{ gap: space.md }}>
            {others.length > 1 ? <Choice layout="list" label={w.t('group.reportWho')} value={target} onChange={setTarget} options={others.map((p) => ({ value: p.userId, label: nameOf(p) }))} testID="event-report-who" flush /> : null}
            <Text variant="body.secondary" tone="secondary">{w.tn('group.evidenceNote', EVIDENCE)}</Text>
            <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="now-report-reason" flush />
            <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="now-report-block" flush />
            {notSent ? <Banner tone="error" icon="failed" message={notSent} testID="safety-not-sent" /> : null}
            <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[(others.length > 1 || Boolean(room?.youAreHost)) && needChoice(w, target, { label: w.t('group.reportWho'), field: 'event-report-who' }), needChoice(w, reason, { label: w.t('safety.why'), field: 'now-report-reason' })]} loading={busy} onPress={() => void report()} testID="now-report-send" />
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'block'} title={w.t('group.blockTitle')} onClose={() => setSheet(null)} testID="group-block-sheet">
          <View style={{ gap: space.md }}>
            {others.length > 1 ? <Choice layout="list" label={w.t('group.blockWho')} value={target} onChange={setTarget} options={others.map((p) => ({ value: p.userId, label: nameOf(p) }))} testID="event-block-who" flush /> : null}
            <Text variant="body.secondary" tone="secondary">{say('blockNote')}</Text>
            <Button fullWidth variant="destructive" icon="block" label={w.t('group.blockSend')} needs={[(others.length > 1 || Boolean(room?.youAreHost)) && needChoice(w, target, { label: w.t('group.blockWho'), field: 'event-block-who' })]} loading={busy} onPress={() => void block()} testID="group-block-send" />
          </View>
        </AppSheet>
        <OverCall />
      </KeyboardRoom>
    </Modal>
  );
}
