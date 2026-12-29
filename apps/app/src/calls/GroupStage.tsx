/**
 * G-YuhGo, the group call (owner 2026-12-16: "Own LiveKit server (Recommended)"; registers/calls.v1.json gyuhgo).
 * Up to 10 people who each keep up with the host. Every picture and sound goes through YuhShi's own group server, so
 * nobody sees anyone's internet address and each phone sends its picture once. The clean pass-through standard
 * (rule 28): a bare Leave and one glass pill at the top, glass tiles with words at the bottom; in between, everyone's
 * picture the same size (equal presence), a ring round whoever is speaking, and YuhCheck above the pictures, never over
 * Leave, Mic, Camera, Sound, Report or Block. Grid or Overlay is each person's own choice for their own screen.
 */
import { CallWindow } from './CallWindow';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { calls as CALLS, type CheckChoice } from '@yuhshi/registers/calls';
import { now as NOW } from '@yuhshi/registers/now';
import { brand, cinemaFor, iconSize, parts, promptMs, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Flag, Icon, KeyboardRoom, Row, KeyboardScroll, OnVideo, PassThroughBar, PassThroughPill, PassThroughTile, PassThroughTools, PlayPrompt, RailButton, Text, useReducedMotion, useSpacing, type PromptCue } from '@yuhshi/ui';
import { gift as giftById, type Gift } from '@yuhshi/registers/gifts';
import { GiftSendBar, GiftsSheetBody } from '../components/GiftsSheet';
import { useApp } from '../context';
import { useCallLens } from './call-lens';
import { LensRow, LensSheet, LensTile } from './CallLenses';
import { AppSheet } from '../components/AppSheet';
import { PREVIEW } from '../settings';
import { CallCard, SelfCameraOff, SELF_ROOMY, VideoTile, WrapNote } from '../screens/Now';
import { roomSender } from './peer-media';
import { useCallMedia } from './use-media';
import { OverCall, useOnCall } from './over';
import { MediaDot } from '../components/PermissionsHost';
import { together as TOGETHER } from '@yuhshi/registers/together';
import { AppTogetherNote } from '../components/AppTogetherNote';
import { CallAppsSheet } from '../components/CallApps';
import { useAppTogether } from '../together';
import { CallCheck, sendWhenBack } from './CallCheck';
import { useDropRecording } from './drop-record';
import { CallCaptions } from './CallCaptions';
import { CallReactions, pairFlags, ReactSheet, useCallReactions } from './reactions';
import { roomLink, useLiveCaptions, type CaptionLink } from './live-captions';
import { SCREEN_TOPIC, screenAllowed, useScreenShare } from './screen-share';
import { ScreenLine, ScreenSheet, ScreenTile } from './ScreenShare';
import { reportedKey, sendBlock, sendReport as sendCallReport } from './keep-safety';
import { heldGroupFloats, leftOut } from './held';
import { useMove } from './move';
import { openStoreKind } from '../market';
import { openApp } from '../store';
import type { Navigate } from '../screens/Shell';
import { needChoice } from '../needs';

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
  /** It goes on on another device of yours. */
  movedAway?: boolean;
  answeredAt: string | null;
  youJoinedAt: string | null;
  youBreak: boolean;
  wrapUntil: string | null;
  /** End for everyone was pressed: when it ends, until the host takes it back. */
  endingAt?: string | null;
  videoSecondsLeft: number | null;
  people: RoomPerson[];
  ended: { at: string | null; reason: string | null } | null;
  /** YuhGifts sent in the last few seconds (owner, 2026-12-16): the gift and who, never a value. */
  gifts?: Array<{ sendId: string; gift: string; from: string; to: string[]; room: boolean; at: string }>;
};
/** How a group call ended for you, for the line ＋ shows afterwards. */
export type RoomEnd = 'left' | 'ended' | 'no-answer' | 'report' | 'block' | 'moved';

type ReasonId = (typeof safety.reasons)[number]['id'];
type Sheet = null | 'report' | 'block' | 'host' | 'person' | 'gift' | 'more' | 'apps' | 'lens' | 'screen' | 'react';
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

/** The line at the top of a picture with who it is, flag included. */
const NAME_LINE = iconSize.md + space.xs;
/**
 * How far the captions sit below the pictures: nothing while the last row has room for its name above them, otherwise
 * just enough that a caption never covers a name (small screens, very large text).
 */
export function captionTuck(count: number, width: number, height: number, gap: number, captions: number): number {
  if (!captions) return 0;
  const most = Math.ceil(captions) + gap;
  for (let t = 0; t < most; t += 4) {
    const g = tileLayout(count, width, height - t, gap);
    if (!g.scroll && g.h + t >= captions + gap + NAME_LINE) return t;
  }
  return most;
}

export function GroupStage({ room, onDone, nav, camera: withCamera = true, mic: withMic = true }: { room: RoomView; /** Moved here with the microphone off. */ mic?: boolean; /** Answered with sound only: the camera stays shut until it is turned on. */ camera?: boolean; onDone: (how: RoomEnd) => void; nav?: Navigate }) {
  const { w, session, snap, prefs } = useApp();
  const cinema = cinemaFor('dark');
  const insets = useSafeAreaInsets();
  const { edge, compact } = useSpacing();
  const { width, height } = useWindowDimensions();
  // The tools fold into More on small screens, large text and phones under 600 CSS px, so they never add a row
  // and the pictures keep their room (rule 63).
  const fold = compact || width < 600;
  const reduced = useReducedMotion();
  const [view, setView] = useState(room);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [speaking, setSpeaking] = useState<ReadonlySet<string>>(() => new Set());
  const [camOn, setCamOn] = useState(withCamera);
  const [wantsCamera, setWantsCamera] = useState(withCamera);
  // Your camera and microphone (rule "permissions"), at the free height: the group server sends each phone only the size it can show.
  const { local: camLocal, camera, settled, retry: retryCamera } = useCallMedia({ on: true, need: wantsCamera ? 'call' : 'talk', height: NOW.quality.free.height });
  const lens = useCallLens(camLocal);
  const local = lens.local;
  // Showing your screen (calls/screen-share.ts): through the room, in place of your camera's picture; your sound stays.
  const [screenLink, setScreenLink] = useState<CaptionLink | null>(null);
  const screen = useScreenShare({ local, link: screenLink, allowed: screenAllowed('gyuhgo') });
  const [screenNote, setScreenNote] = useState(false);
  const outgoing = screen.sending;
  const localNow = useRef(outgoing);
  localNow.current = outgoing;
  const sender = useRef<ReturnType<typeof roomSender> | null>(null);
  const [micOn, setMicOn] = useState(withMic);
  // In the floating player (owner, 2026-12-23): the call keeps going here while only its picture shows in the window.
  const [floated, setFloated] = useState(false);
  const floatSince = useRef(Date.now()).current;
  // In the small player the screen it was started from (＋) steps aside, so the rest of YuhShi can be used (rule 63).
  useEffect(() => {
    if (floated) heldGroupFloats();
  }, [floated]);
  // Live captions (registers/calls.v1.json liveCaptions): words only, through the room, never kept.
  const [captionsOn, setCaptionsOn] = useState(prefs.captions);
  const [captionLink, setCaptionLink] = useState<CaptionLink | null>(null);
  // A mini app shown to everyone travels the same way, on a topic of its own (session M3's part).
  const [appLink, setAppLink] = useState<CaptionLink | null>(null);
  const apps = useAppTogether(room.id, appLink);
  const [soundOn, setSoundOn] = useState(true);
  const [onBreak, setOnBreak] = useState(room.youBreak);
  const [layout, setLayout] = useState<'grid' | 'overlay'>('grid');
  const [focus, setFocus] = useState<string | null>(null);
  const [notSent, setNotSent] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  // Wrap up chosen with no connection: kept and sent when it comes back, while you are still in the room.
  const [wrapWaiting, setWrapWaiting] = useState(false);
  const inRoom = useRef(true);
  useEffect(
    () => () => {
      inRoom.current = false;
    },
    [],
  );
  const [target, setTarget] = useState<string | null>(null);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [sending, setSending] = useState(false);
  const [checkShown, setCheckShown] = useState(false);
  // Send YuhGift in the call (owner, 2026-12-16): to one person, or to the room (half host, half whoever is speaking).
  const [giftTo, setGiftTo] = useState<string>('room');
  const [giftPicked, setGiftPicked] = useState<Gift | null>(null);
  const [giftCue, setGiftCue] = useState<PromptCue | null>(null);
  const [startedAs] = useState(room.id);
  useEffect(() => {
    const names = leftOut(startedAs);
    if (names.length) setGiftCue({ key: Date.now(), text: w.t('group.leftOut', { names: new Intl.ListFormat(w.lang, { type: 'conjunction' }).format(names) }), icon: 'timer' });
    // Once, as the call opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startedAs]);
  // Who was speaking when Send YuhGift opened: the split said in the sheet and the one sent are the same person.
  const [giftSpeaker, setGiftSpeaker] = useState<string | null>(null);
  const giftsSeen = useRef<Set<string>>(new Set());
  const [area, setArea] = useState({ w: 0, h: 0 });
  // How tall the captions over the pictures are now.
  const [captionsTall, setCaptionsTall] = useState(0);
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
  // Whoever is speaking now, other than you and the host: half of a room gift goes to them.
  const speakerNow = inside.find((p) => !p.isYou && !p.isHost && speaking.has(p.userId)) ?? null;

  // A gift sent in the call: one short line for everyone in it, for the one prompt timing (rule 25), never a value.
  useEffect(() => {
    for (const g of view.gifts ?? []) {
      if (giftsSeen.current.has(g.sendId)) continue;
      giftsSeen.current.add(g.sendId);
      const named = (id: string) => {
        const p = view.people.find((x) => x.userId === id);
        return p?.isYou || id === me ? w.t('group.you') : nameOf(p);
      };
      let giftName = g.gift;
      try {
        giftName = giftById(g.gift).name;
      } catch {
        // A gift this app doesn't know yet keeps its id.
      }
      const to = g.to.map(named);
      const toYou = g.to.length === 1 && Boolean(view.people.find((x) => x.userId === g.to[0])?.isYou);
      const text = g.room
        ? w.t('group.giftMomentRoom', { from: named(g.from), gift: giftName })
        : toYou
          ? w.t('group.giftMomentYou', { from: named(g.from), gift: giftName })
        : w.t('group.giftMoment', { from: named(g.from), to: to.length === 2 ? w.t('group.giftAnd', { a: to[0]!, b: to[1]! }) : (to[0] ?? ''), gift: giftName });
      setGiftCue({ key: Date.now(), text, icon: 'rail-gift' });
    }
  }, [view.gifts]);  // eslint-disable-line react-hooks/exhaustive-deps

  // YuhCheck counts from when the room really started on this phone: the host when the first person joins, a member from joining.
  const [since, setSince] = useState<number | null>(room.youAreHost ? null : Date.now());
  // Recording for YuhDrop (open build list B8): the host turns it on and off; everyone sees it; each phone records only
  // its own person.
  const rec = useDropRecording({ api: session.api, kind: 'g-yuhgo', ref: room.id, stream: lens.forRecording, starter: view.youAreHost, active: true });
  // A recording is made from the drawn picture, so a background chosen halfway is in it too.
  const { recording } = lens;
  useEffect(() => recording(rec.on), [recording, rec.on]);
  const canRecord = view.youAreHost && !rec.stopped && !alone;
  // It can go on on another device of yours (registers/calls.v1.json incoming.move); the others see you stay.
  const canMove = !alone && !rec.on;
  const { moving, toggle: move } = useMove({ api: session.api, path: `/v1/go/rooms/${room.id}`, can: canMove, camera: camOn, mic: micOn });
  const recPill = rec.on ? <PassThroughPill icon="live" label={w.t('drops.recording')} accessibilityLabel={w.t(rec.can ? 'drops.recordingLabel' : 'drops.cantRecord')} detail={rec.can ? undefined : w.t('drops.cantRecord')} testID="call-recording" /> : null;
  useEffect(() => {
    if (since === null && !alone) setSince(Date.now());
  }, [alone, since]);

  useEffect(() => {
    local?.getAudioTracks().forEach((t) => (t.enabled = micOn && !onBreak));
    local?.getVideoTracks().forEach((t) => (t.enabled = camOn && !onBreak && !videoOut));
  }, [local, micOn, camOn, onBreak, videoOut]);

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
        if (v.movedAway) return finish('moved');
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
    if (PREVIEW || !settled || typeof RTCPeerConnection === 'undefined') return;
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
      sender.current = roomSender(r);
      sender.current(localNow.current);
      setCaptionLink(roomLink(r as unknown as Parameters<typeof roomLink>[0], lk.RoomEvent.DataReceived));
      setAppLink(roomLink(r as unknown as Parameters<typeof roomLink>[0], lk.RoomEvent.DataReceived, TOGETHER.topic));
      setReactLink(roomLink(r as unknown as Parameters<typeof roomLink>[0], lk.RoomEvent.DataReceived, CALLS.reactions.topic));
      setScreenLink(roomLink(r as unknown as Parameters<typeof roomLink>[0], lk.RoomEvent.DataReceived, SCREEN_TOPIC));
      refresh();
    })().catch(() => undefined);
    return () => {
      live = false;
      setCaptionLink(null);
      setReactLink(null);
      setAppLink(null);
      setScreenLink(null);
      sender.current = null;
      leave();
    };
  }, [room.id, settled, session]);
  useEffect(() => sender.current?.(outgoing), [outgoing]);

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
  useOnCall(leaveRoom, !floated);
  const endForAll = async () => {
    // Everyone sees it coming and the host can take it back (registers/calls.v1.json gyuhgo.endForAll). With no
    // connection there is nobody to tell: this phone leaves at once.
    const at = Date.now() + CALLS.gyuhgo.endForAll.undoSeconds * 1000;
    setView((v) => ({ ...v, endingAt: v.endingAt ?? new Date(at).toISOString() }));
    const r = await post('end', { soon: true });
    if (r.ok && r.data.room) setView(r.data.room);
    else if (!r.ok && !PREVIEW) finish('ended');
  };
  const keepOn = async () => {
    setView((v) => ({ ...v, endingAt: null }));
    const r = await post('end', { undo: true });
    if (r.ok && r.data.room) setView(r.data.room);
  };
  // The time is over: the host's phone ends it, and the others hear it at their next look.
  const closing = useRef(false);
  const closeNow = async () => {
    if (!view.youAreHost || closing.current) return;
    closing.current = true;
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
      void sendWhenBack(() => post('wrap'), { waiting: setWrapWaiting, alive: () => inRoom.current, done: (d) => d.room && setView(d.room) });
      return;
    }
    if (c === 'leave') return void leaveRoom();
    // No always offers Report where the person is looking: the same sheet as the Report tile.
    if (c === 'report') return openSheet('report', others.length === 1 ? others[0]!.userId : null);
  };
  const openGift = (to: string) => {
    setGiftTo(to);
    setGiftSpeaker(speakerNow?.userId ?? null);
    setGiftPicked(null);
    setSheet('gift');
  };
  const openSheet = (s: Sheet, who: string | null) => {
    setTarget(who);
    setReason(null);
    setAlsoBlock(false);
    setNotSent(null);
    setSheet(s);
  };
  const sendReport = async () => {
    if (!reason || !target) return;
    setSending(true);
    const r = await sendCallReport(session, `/v1/go/rooms/${room.id}/report`, target, { target, reason, alsoBlock, frames: frames.current[target] ?? [] });
    setSending(false);
    if (r.ok) finish('report');
    else setNotSent(r.message ?? w.t('common.somethingWrong'));
  };
  const block = async () => {
    if (!target) return;
    setSending(true);
    const r = await sendBlock(session, `/v1/go/rooms/${room.id}/block`, target, { target });
    setSending(false);
    if (r.ok) finish('block');
    else setNotSent(r.message ?? w.t('common.somethingWrong'));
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
  // Captions lie over the foot of the grid; the names then sit at the top of each picture, and stay clear of them.
  const namesTop = captionsOn && !alone && !onBreak && layout === 'grid';
  const tuck = namesTop ? captionTuck(tiles.length, space_.w, space_.h, space.xs, captionsTall) : 0;
  const grid = tileLayout(tiles.length, space_.w, space_.h - tuck, space.xs);
  // The preview has nobody on the other end: one person's greeting stands in for their words.
  const firstOther = view.people.find((p) => !p.isYou && p.state === 'in');
  // Hidden for me (registers/calls.v1.json hideForMe): only here, only in this call.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const hide = (id: string, on: boolean) => {
    setHidden((h) => new Set(on ? [...h, id] : [...h].filter((x) => x !== id)));
    setSheet(null);
  };
  const [reactLink, setReactLink] = useState<CaptionLink | null>(null);
  const myself = view.people.find((p) => p.isYou);
  const personOf = (id: string) => view.people.find((p) => p.userId === id);
  const reactions = useCallReactions(reactLink, { me: myself?.userId ?? 'you', hidden, nameOf: (id) => nameOf(personOf(id)) });
  const captions = useLiveCaptions(captionLink, {
    on: captionsOn && !onBreak,
    micOn,
    myLang: w.lang,
    lines: CALLS.liveCaptions.groupLines,
    preview: PREVIEW && firstOther ? { text: 'Bonjour à tous, ça va ?', lang: 'fr', from: firstOther.userId } : null,
  });
  const middleBusy = onBreak || alone || videoOut || Boolean(view.wrapUntil) || Boolean(view.endingAt) || moving || checkShown;
  const stripSide = Math.round(Math.min(110, Math.max(64, Math.min(width, height) * 0.2)));

  const tile = (p: RoomPerson, style: object, small = false) => {
    // A narrow picture keeps only the icon in the middle and the name at the foot (all of it is read out).
    const narrow = small || (layout === 'grid' && grid.w < NARROW_TILE);
    const self = p.isYou;
    const showVideo = p.state === 'in' && !p.onBreak && (self ? camera === 'on' && camOn && !onBreak && !videoOut : !hidden.has(p.userId) && Boolean(streams[p.userId] || sampleSrc));
    const talking = speaking.has(p.userId) && p.state === 'in' && !hidden.has(p.userId);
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
        {self && camera !== 'on' && camOn ? (
          <SelfCameraOff state={camera} roomy={!small && grid.w >= SELF_ROOMY} onRetry={retryCamera} />
        ) : showVideo ? (
          <VideoTile stream={self ? outgoing : (streams[p.userId] ?? null)} src={self ? undefined : sampleSrc} muted={self || !soundOn} mirror={self && lens.mirror && !screen.sharing} soft={false} whole={self ? screen.sharing : screen.theirs.has(p.userId)} label={!self && screen.theirs.has(p.userId) ? w.t('call.screen.theirs', { name: nameOf(p) }) : label} testID={`group-${p.userId}`} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xxs, padding: space.xs, paddingBottom: small ? space.xs : space.xl }}>
            <Icon name={hidden.has(p.userId) ? 'hide' : p.state === 'ringing' ? 'video' : p.onBreak || (self && onBreak) ? 'pause' : 'camera-off'} color={cinema.inkSoft} />
            {narrow ? null : (
              <Text variant="meta.footnote" color={cinema.inkSoft} style={{ textAlign: 'center' }}>
                {hidden.has(p.userId) ? w.t('group.hidden') : p.state === 'ringing' ? w.t('group.ringing') : p.onBreak || (self && onBreak) ? w.t('group.onBreak') : w.t('group.cameraOff')}
              </Text>
            )}
          </View>
        )}
        {self && local ? <MediaDot /> : null}
        {/* Who it is, at the foot of each picture: flag, name, Host. Never a number or a rank. While live captions show
            over the foot of the grid, the names sit at the top instead, so a caption never covers one. */}
        {small ? null : (
          <View style={{ position: 'absolute', ...(namesTop ? { top: space.xs, end: space.lg } : { bottom: space.xs, end: space.xs }), start: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.xxs }} pointerEvents="none" testID={`group-name-${p.userId}`}>
            {p.country ? <Flag code={p.country} size={iconSize.sm} /> : null}
            {/* A name keeps its own direction, so a long Latin name in Arabic is cut at its end, not its start. */}
            <Text variant="meta.footnote" color={cinema.ink} numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }} {...(self ? {} : ({ dir: 'auto' } as object))}>{self ? w.t('group.you') : nameOf(p)}</Text>
            {p.isHost && !narrow ? <Text variant="meta.footnote" color={cinema.inkSoft} numberOfLines={1}>{`· ${w.t('group.host')}`}</Text> : null}
          </View>
        )}
      </Pressable>
    );
  };

  const pictures = (
    <View style={{ flex: 1, minHeight: 0, marginBottom: tuck }} testID="group-pictures">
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

  const appShower = (id: string) => nameOf(view.people.find((p) => p.userId === id));
  const inRoomNames = others.map((p) => ({ value: p.userId, label: nameOf(p) }));
  const targetPerson = view.people.find((p) => p.userId === target);
  // Who a gift reaches, said before sending (the split preview): never what anyone receives.
  const hostOther = host && !host.isYou && host.state === 'in' ? host : null;
  const speakerHeld = others.find((p) => p.userId === giftSpeaker && !p.isHost) ?? null;
  const giftOptions = [{ value: 'room', label: w.t('group.giftRoom') }, ...others.map((p) => ({ value: p.userId, label: nameOf(p) }))];
  const namedTo = giftTo === 'room' ? null : others.find((p) => p.userId === giftTo) ?? null;
  const giftSplit = namedTo
    ? w.t('group.giftNamed', { name: nameOf(namedTo) })
    : hostOther && speakerHeld
      ? w.t('group.giftSplit', { host: nameOf(hostOther), speaker: nameOf(speakerHeld) })
      : hostOther
        ? w.t('group.giftHostOnly', { host: nameOf(hostOther) })
        : speakerHeld
          ? w.t('group.giftSpeakerOnly', { speaker: nameOf(speakerHeld) })
          : w.t('group.giftNobody');
  const giftTarget = namedTo ? nameOf(namedTo) : hostOther && speakerHeld ? w.t('group.giftAnd', { a: nameOf(hostOther), b: nameOf(speakerHeld) }) : hostOther ? nameOf(hostOther) : speakerHeld ? nameOf(speakerHeld) : null;

  if (floated) {
    // Whoever is speaking shows, with their name; otherwise the first person in the room.
    const seen = others.filter((p) => !hidden.has(p.userId));
    const shown = seen.find((p) => speaking.has(p.userId)) ?? seen[0] ?? null;
    const talking = seen.find((p) => speaking.has(p.userId)) ?? null;
    const say = (p: (typeof others)[number] | null) => (p ? (p.displayName ?? (p.username ? `@${p.username}` : w.t('video.someone'))) : null);
    return <CallWindow title={w.t('float.callWith', { name: say(shown) ?? 'G-YuhGo' })} stream={shown ? (streams[shown.userId] ?? null) : local} src={shown ? sampleSrc : undefined} mirror={!shown && lens.mirror} soundOn={soundOn} micOn={micOn} onMic={() => setMicOn((v) => !v)} onLeave={() => void leaveRoom()} onOpen={() => setFloated(false)} since={floatSince} speaking={say(talking)} testID="group-window" />;
  }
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
                {moving ? <PassThroughPill icon="synced" label={w.t('call.moveOpen')} onPress={() => void move()} accessibilityLabel={`${w.t('call.moveOpen')}. ${w.t('common.cancel')}`} testID="call-moving" /> : null}
                {recPill}
                {view.endingAt ? <EndingNote until={view.endingAt} host={view.youAreHost} onUndo={() => void keepOn()} onOver={() => void closeNow()} /> : null}
                {view.wrapUntil ? <WrapNote until={view.wrapUntil} waiting={wrapWaiting} /> : null}
                <CallCheck kind={view.youAreHost ? 'group-host' : 'group-member'} since={since} deferred={sheet !== null || alone || onBreak || camera === 'asking'} onChoice={checkChoice} onShown={setCheckShown} />
              </KeyboardScroll>
            ) : (
              <>
                {view.endingAt ? <View style={{ alignItems: 'center' }}><EndingNote until={view.endingAt} host={view.youAreHost} onUndo={() => void keepOn()} onOver={() => void closeNow()} /></View> : null}
                {recPill ? <View style={{ alignItems: 'center' }}>{recPill}</View> : null}
                <CallCheck kind={view.youAreHost ? 'group-host' : 'group-member'} since={since} deferred={sheet !== null || alone || onBreak || camera === 'asking'} onChoice={checkChoice} onShown={setCheckShown} />
              </>
            )}

            <ScreenLine mine={screen.sharing} names={[...screen.theirs].map((id) => nameOf(view.people.find((p) => p.userId === id)))} onStop={screen.stop} />
            {screenNote ? <View style={{ alignItems: 'center' }}><PassThroughPill icon="share" label={w.t('call.screen.none')} testID="call-screen-none" /></View> : null}
            <AppTogetherNote
              apps={apps}
              nameOf={appShower}
              hidden={checkShown || alone || onBreak || sheet !== null}
              onJoined={() => setSheet('apps')}
              {...(nav ? { onGet: (id: string) => { setFloated(true); openApp(nav, id); } } : {})}
            />

            {/* Live captions lie over the foot of the pictures, like a video's captions, so they never squeeze them. */}
            <View style={{ flex: 1, minHeight: 0 }} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
              {pictures}
              <CallReactions shown={reactions.shown} me={myself?.userId ?? 'you'} nameOf={(id) => nameOf(personOf(id))} flagsOf={(id) => pairFlags(personOf(id)?.country, view.people.map((p) => p.country))} />
              {captionsOn && !alone && !onBreak ? (
                // Over the foot of the grid; at the top in the overlay layout, whose small pictures sit at the foot.
                <View pointerEvents="none" style={{ position: 'absolute', start: 0, end: 0, alignItems: 'center', ...(layout === 'overlay' ? { top: space.xs } : { bottom: tuck ? 0 : space.xs }) }} onLayout={(e: LayoutChangeEvent) => setCaptionsTall(e.nativeEvent.layout.height)} testID="call-captions-over">
                  <CallCaptions state={captions.state} lines={captions.lines.filter((l) => !hidden.has(l.from))} nameOf={(id) => nameOf(view.people.find((p) => p.userId === id))} compact />
                </View>
              ) : null}
            </View>
            <PlayPrompt cue={giftCue} />

            <View style={{ gap: compact ? space.sm : space.md }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="call-toggles">
                <PassThroughTile icon={micOn ? 'audio' : 'mic-off'} label={w.t('call.mic')} accessibilityLabel={w.t(micOn ? 'call.micOff' : 'call.micOn')} onPress={() => setMicOn((v) => !v)} compactIcon testID="call-mic" />
                <PassThroughTile icon={camOn ? 'video' : 'camera-off'} label={w.t('call.camera')} accessibilityLabel={w.t(camOn ? 'call.cameraOff' : 'call.cameraOn')} onPress={() => { setWantsCamera(true); setCamOn((v) => !v); }} compactIcon testID="call-camera" />
                <PassThroughTile icon={soundOn ? 'sound' : 'sound-off'} label={w.t('call.sound')} accessibilityLabel={w.t(soundOn ? 'call.soundOff' : 'call.soundOn')} onPress={() => setSoundOn((v) => !v)} compactIcon testID="call-sound" />
                {/* Captions beside Sound where the row has room; on small screens and large text it joins the tools, whose
                    rows already wrap, so no new row takes room from the pictures. */}
                {fold ? null : <PassThroughTile icon="captions" label={w.t('call.captions')} accessibilityLabel={w.t(captionsOn ? 'call.captionsOff' : 'call.captionsOn')} onPress={() => setCaptionsOn((v) => !v)} compactIcon testID="call-captions" />}
              </View>
              <PassThroughTools testID="now-tools">
                {alone ? null : <PassThroughTile icon="rail-gift" label={w.t('group.gift')} accessibilityLabel={w.t('group.giftLabel')} onPress={() => openGift('room')} compactIcon testID="group-gift" />}
                {fold || alone ? null : <PassThroughTile icon="rail-react" label={w.t('call.react')} accessibilityLabel={w.t('call.react.label')} onPress={() => setSheet('react')} compactIcon testID="call-react" />}
                {fold ? null : <PassThroughTile icon="link" label={w.t('store.call.title')} onPress={() => setSheet('apps')} compactIcon testID="group-apps" />}
                {fold ? null : <LensTile lens={lens} onPress={() => setSheet('lens')} />}
                {fold || !canMove ? null : <PassThroughTile icon="synced" label={w.t('call.move')} accessibilityLabel={w.t('call.moveLabel')} onPress={() => void move()} compactIcon testID="call-move" />}
                {fold ? null : <PassThroughTile icon="picture-in-picture" label={w.t('float.small')} onPress={() => setFloated(true)} compactIcon testID="group-small" />}
                {fold || !screen.can ? null : <ScreenTile sharing={screen.sharing} onPress={() => (screen.sharing ? screen.stop() : setSheet('screen'))} />}
                <PassThroughTile icon="report" label={w.t('now.report')} accessibilityLabel={w.t('group.reportLabel')} onPress={() => openSheet('report', others.length === 1 ? others[0]!.userId : null)} compactIcon testID="now-report" />
                {/* On small screens and large text the two view choices (Layout, Small player) fold into More, so no row is
                    added and the pictures keep their room; the safety tools stay as tiles. */}
                {fold ? (
                  <PassThroughTile icon="more" label={w.t('video.rail.more')} accessibilityLabel={w.t('group.moreLabel')} onPress={() => setSheet('more')} compactIcon testID="group-more" />
                ) : (
                  <PassThroughTile
                    // One icon, one meaning: picture-in-picture is the small player everywhere, so Layout keeps its own.
                    icon="split"
                    label={w.t('group.layout')}
                    accessibilityLabel={w.t('group.layoutLabel', { layout: w.t(layout === 'grid' ? 'group.overlay' : 'group.grid') })}
                    onPress={() => setLayout((l) => (l === 'grid' ? 'overlay' : 'grid'))}
                    compactIcon
                    testID="group-layout"
                  />
                )}
                {fold ? <PassThroughTile icon="captions" label={w.t('call.captions')} accessibilityLabel={w.t(captionsOn ? 'call.captionsOff' : 'call.captionsOn')} onPress={() => setCaptionsOn((v) => !v)} compactIcon testID="call-captions" /> : null}
                <PassThroughTile icon="block" label={w.t('now.block')} accessibilityLabel={w.t('group.blockLabel')} onPress={() => openSheet('block', others.length === 1 ? others[0]!.userId : null)} compactIcon testID="now-block" />
                {/* On small screens and large text Record joins More too, so the host's tools add no row (rule 63). */}
                {!fold && view.youAreHost && !rec.stopped && !alone ? <PassThroughTile icon="live" label={w.t(rec.on ? 'drops.stop' : 'drops.record')} accessibilityLabel={w.t(rec.on ? 'drops.stop' : 'drops.recordLabel')} onPress={() => void rec.toggle(!rec.on)} compactIcon testID="call-record" /> : null}
                {view.youAreHost ? <PassThroughTile icon="close" label={w.t('group.endAll')} accessibilityLabel={w.t('group.endAllLabel')} onPress={() => void endForAll()} compactIcon testID="group-end-all" /> : null}
              </PassThroughTools>
            </View>
          </View>
        </OnVideo>

        {/* Send YuhGift (owner, 2026-12-16): to the room (half to the host, half to whoever is speaking) or one person. The
            sender sees who gets the gift, never what anyone receives. */}
        <AppSheet
          open={sheet === 'gift'}
          title={w.t('gifts.title')}
          onClose={() => setSheet(null)}
          footer={
            <GiftSendBar
              picked={giftPicked}
              target={giftTarget ? { place: 'group-call', placeId: view.id, to: namedTo ? giftTo : 'room', speakerId: speakerHeld?.userId ?? null, name: giftTarget } : null}
            />
          }
          testID="group-gift-sheet"
        >
          <View style={{ gap: space.md }}>
            <Choice label={w.t('group.giftTo')} value={namedTo ? giftTo : 'room'} onChange={(v) => setGiftTo(v ?? 'room')} options={giftOptions} testID="group-gift-to" flush />
            <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="group-gift-split">{giftSplit}</Text>
            <GiftsSheetBody creator={giftTarget ?? w.t('group.giftRoom')} picked={giftPicked} onPick={setGiftPicked} />
          </View>
        </AppSheet>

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
            {targetPerson?.state === 'in' ? <Button fullWidth variant="secondary" icon="rail-gift" label={w.t('gifts.title')} onPress={() => openGift(target ?? 'room')} testID="group-person-gift" /> : null}
            {targetPerson?.state === 'in' && !targetPerson.isYou ? (
              <View style={{ gap: space.xxs }}>
                <Button fullWidth variant="secondary" icon={hidden.has(targetPerson.userId) ? 'show' : 'hide'} label={w.t(hidden.has(targetPerson.userId) ? 'group.show' : 'group.hide')} onPress={() => hide(targetPerson.userId, !hidden.has(targetPerson.userId))} testID="group-person-hide" />
                {hidden.has(targetPerson.userId) ? null : <Text variant="meta.footnote" tone="secondary">{w.t('group.hideNote', { name: nameOf(targetPerson) })}</Text>}
              </View>
            ) : null}
            <Button fullWidth variant="secondary" icon="report" label={w.t('now.report')} onPress={() => openSheet('report', target)} testID="group-person-report" />
            {notSent ? <Banner tone="error" icon="failed" message={notSent} testID="safety-not-sent" /> : null}
            <Button fullWidth variant="destructive" icon="block" label={w.t('group.blockSend')} loading={sending} onPress={() => void block()} testID="group-person-block" />
            <Text variant="meta.footnote" tone="secondary">{w.t('group.blockNote')}</Text>
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'report'} title={targetPerson && sheet === 'report' && target ? w.t('now.reportTitle', { name: nameOf(targetPerson) }) : w.t('group.reportTitle')} onClose={() => setSheet(null)} testID="now-report-sheet">
          <View style={{ gap: space.md }}>
            {others.length > 1 ? <Choice layout="list" label={w.t('group.reportWho')} value={target} onChange={setTarget} options={inRoomNames} testID="group-report-who" flush /> : null}
            <Text variant="body.secondary" tone="secondary">{w.tn('group.evidenceNote', EVIDENCE)}</Text>
            <Choice order={{ fixed: 'scale' }}
              layout="list"
              label={w.t('safety.why')}
              value={reason}
              onChange={setReason}
              options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))}
              testID="now-report-reason"
              flush
            />
            <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="now-report-block" flush />
            {notSent ? <Banner tone="error" icon="failed" message={notSent} testID="safety-not-sent" /> : null}
            <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'now-report-reason' }), needChoice(w, target, { label: w.t('group.reportWho'), field: 'group-report-who' })]} loading={sending} onPress={() => void sendReport()} testID="now-report-send" />
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'block'} title={w.t('group.blockTitle')} onClose={() => setSheet(null)} testID="group-block-sheet">
          <View style={{ gap: space.md }}>
            {others.length > 1 ? <Choice layout="list" label={w.t('group.blockWho')} value={target} onChange={setTarget} options={inRoomNames} testID="group-block-who" flush /> : null}
            <Text variant="body.secondary" tone="secondary">{w.t('group.blockNote')}</Text>
            {notSent ? <Banner tone="error" icon="failed" message={notSent} testID="safety-not-sent" /> : null}
            <Button fullWidth variant="destructive" icon="block" label={w.t('group.blockSend')} needs={[needChoice(w, target, { label: w.t('group.reportWho'), field: 'group-report-who' })]} loading={sending} onPress={() => void block()} testID="group-block-send" />
          </View>
        </AppSheet>

        <ReactSheet open={sheet === 'react'} onClose={() => setSheet(null)} onPick={reactions.send} flags={pairFlags(myself?.country, view.people.map((p) => p.country))} />
        <LensSheet lens={lens} open={sheet === 'lens'} onClose={() => setSheet(null)} />
        <AppSheet open={sheet === 'more'} title={w.t('video.rail.more')} onClose={() => setSheet(null)} testID="group-more-sheet">
          {/* A to Z (rule 42). */}
          <View>
            <Row icon="split" title={w.t('group.layout')} detail={w.t('group.layoutLabel', { layout: w.t(layout === 'grid' ? 'group.overlay' : 'group.grid') })} onPress={() => { setSheet(null); setLayout((l) => (l === 'grid' ? 'overlay' : 'grid')); }} testID="group-layout" />
            <LensRow lens={lens} onPress={() => setSheet('lens')} />
            <Row icon="link" title={w.t('store.call.title')} detail={w.t('store.call.private')} onPress={() => setSheet('apps')} testID="group-apps" />
            {canMove ? <Row icon="synced" title={w.t('call.move')} detail={w.t('call.moveLabel')} onPress={() => { setSheet(null); void move(); }} testID="call-move" /> : null}
            {alone ? null : <Row icon="rail-react" title={w.t('call.react')} detail={w.t('call.react.label')} onPress={() => setSheet('react')} testID="call-react" />}
            {/* Record sorts before Small player, Stop recording after it. */}
            {canRecord && !rec.on ? <Row icon="live" title={w.t(rec.on ? 'drops.stop' : 'drops.record')} detail={w.t(rec.on ? 'drops.stop' : 'drops.recordLabel')} onPress={() => { setSheet(null); void rec.toggle(!rec.on); }} testID="call-record" /> : null}
            {/* Show screen sorts before Small player (rule 42). */}
            {screen.can ? <Row icon="share" title={w.t(screen.sharing ? 'call.screen.stop' : 'call.screen.show')} detail={w.t(screen.sharing ? 'call.screen.stopLabel' : 'call.screen.showLabel')} onPress={() => { if (screen.sharing) { setSheet(null); screen.stop(); } else setSheet('screen'); }} testID="call-screen" /> : null}
            <Row icon="picture-in-picture" title={w.t('float.small')} detail={w.t('float.smallCall')} onPress={() => { setSheet(null); setFloated(true); }} testID="group-small" />
            {canRecord && rec.on ? <Row icon="live" title={w.t(rec.on ? 'drops.stop' : 'drops.record')} detail={w.t(rec.on ? 'drops.stop' : 'drops.recordLabel')} onPress={() => { setSheet(null); void rec.toggle(!rec.on); }} testID="call-record" /> : null}
          </View>
        </AppSheet>
        <ScreenSheet open={sheet === 'screen'} who={w.t('call.screen.everyone')} onClose={() => setSheet(null)} onGo={() => void screen.start().then((ok) => { setScreenNote(!ok); if (!ok) setTimeout(() => setScreenNote(false), promptMs); })} />
        {/* YuhStore's mini apps, over the call, for this person or shown to everyone (session M3's part). */}
        <CallAppsSheet
          open={sheet === 'apps'}
          onClose={() => setSheet(null)}
          together={apps}
          nameOf={appShower}
          // Looking for a new one leaves the stage, never the call: it goes on in the small player.
          {...(nav ? { onFind: () => { setSheet(null); setFloated(true); openStoreKind(nav, 'calls'); } } : {})}
        />
        <AppSheet open={sheet === 'host'} title={w.t('group.passTitle')} onClose={() => setSheet(null)} testID="group-host-sheet">
          <View style={{ gap: space.md }}>
            <Choice layout="list" label={w.t('group.passWho')} value={target} onChange={setTarget} options={inRoomNames} testID="group-host-who" flush />
            <Button fullWidth icon="friends" label={w.t('group.passSend')} needs={[needChoice(w, target, { label: w.t('group.reportWho'), field: 'group-report-who' })]} loading={sending} onPress={() => void passHost(true)} testID="group-host-send" />
          </View>
        </AppSheet>
        <OverCall />
      </KeyboardRoom>
    </Modal>
  );
}

/** The list of people the host can ring, with a tick each; at most maxPeople − 1. */
export const GROUP_MAX_CHOSEN = CALLS.gyuhgo.maxPeople - 1;

/** The line a group call leaves in ＋ afterwards. */
export function roomEndWords(how: RoomEnd): WordKey | null {
  return how === 'no-answer' ? 'group.noAnswer' : how === 'ended' ? 'group.ended' : how === 'report' ? reportedKey() : how === 'block' ? 'now.blocked' : null;
}

/** End for everyone, counted down for all; the host takes it back with one tap until then. */
function EndingNote({ until, host, onUndo, onOver }: { until: string; host: boolean; onUndo: () => void; onOver: () => void }) {
  const { w } = useApp();
  const all = CALLS.gyuhgo.endForAll.undoSeconds;
  // This phone's own clock counts, never more than the register's time, whatever the server's clock says.
  const [left, setLeft] = useState(() => Math.max(1, Math.min(all, Math.ceil((Date.parse(until) - Date.now()) / 1000))));
  const over = useRef(onOver);
  over.current = onOver;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility?.(w.t('group.endingLabel'));
    const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(t);
  }, [w]);
  useEffect(() => {
    if (left <= 0) over.current();
  }, [left]);
  return (
    <PassThroughPill
      icon={host ? 'undo' : 'timer'}
      label={left > 0 ? w.t(host ? 'group.undoIn' : 'group.endingIn', { n: left }) : w.t('group.ending')}
      {...(host && left > 0 ? { onPress: onUndo, accessibilityLabel: w.t('group.endUndo') } : { accessibilityLabel: w.t('group.endingLabel') })}
      testID="group-ending"
    />
  );
}
