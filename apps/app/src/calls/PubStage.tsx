/**
 * YuhPub, Public Live (registers/pub.v1.json; rule 48). The host's picture fills the screen, with up to 3 people they
 * brought on screen beside it; everyone else watches, and their camera and microphone are never opened. Live chat sits
 * over the foot of the picture and is written in the one writing bar (rule 24). Only the host sees numbers: how many are
 * watching and the minutes left (rule 31). The clean pass-through standard (rule 28): Leave at the top, glass tiles at
 * the bottom, Report and Block always one tap away. Built now (rule 47): it works the moment YuhShi's room server is on,
 * and says so honestly until then.
 */
import { CallWindow } from './CallWindow';
import { LinkPreviewFor, linkWhileWriting } from '../components/LinkPreview';
import { Fragment, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Modal, Pressable, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { calls as CALLS_REG, type CheckChoice } from '@yuhshi/registers/calls';
import { now as NOW } from '@yuhshi/registers/now';
import { pub as P } from '@yuhshi/registers/pub';
import { brand, cinemaFor, iconSize, parts, promptMs, space } from '@yuhshi/tokens';
import { Bridge, Button, Check, Choice, Composer, Flag, Icon, KeyboardRoom, KeyboardScroll, OnVideo, PassThroughBar, PassThroughScrims, PassThroughPill, PassThroughTile, PassThroughTools, RailButton, Row, Text, IconButton, useInputKind, useReducedMotion, useSpacing, Banner, SpeakProvider } from '@yuhshi/ui';
import { useApp } from '../context';
import { useCallLens } from './call-lens';
import { LensSheet, LensTile } from './CallLenses';
import { shareInvite } from '../invite';
import { AppSheet } from '../components/AppSheet';
import { AskButton, AskCard, MomentSheets, useLiveMoments } from '../components/LiveMoments';
import { OutsideButton, OutsideLine, OutsideRow, OutsideSheet, useOutside } from '../components/LiveElsewhere';
import { Picker } from '../components/Picker';
import { signWords } from '../chat-signs';
import { PREVIEW } from '../settings';
import { CallCaptions } from './CallCaptions';
import { CallReactions, pairFlags, reactionMessage, ReactSheet, useCallReactions, type CallReaction } from './reactions';
import { roomLink, useLiveCaptions, type CaptionLink } from './live-captions';
import { useLiveStill } from './live-still';
import { onPubRequest, type PubLine, type PubPerson, type PubView } from './pub';
import { sendBlock, sendReport as sendCallReport } from './keep-safety';
import { SelfCameraOff, VideoTile, WrapNote } from '../screens/Now';
import { roomSender } from './peer-media';
import { useCallMedia } from './use-media';
import { MediaDot } from '../components/PermissionsHost';
import { CallCheck } from './CallCheck';
import { useDropRecording } from './drop-record';
import { DropHost } from './DropHost';
import { need, needChoice } from '../needs';

const CAPTIONS = CALLS_REG.liveCaptions;
const POLL = NOW.calls.signalPollMs;
const EVIDENCE = NOW.safety.reportEvidenceSeconds;
type ReasonId = (typeof safety.reasons)[number]['id'];
type How = 'left' | 'ended' | 'report' | 'block' | 'removed';

/** Mounted once in the shell: opens a YuhPub when any screen asks (`watchPub`). */
export function PubHost() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => onPubRequest(setId), []);
  return (
    <>
      {id ? <PubStage key={id} pubId={id} onDone={() => setId(null)} /> : null}
      {/* YuhDrop after a recorded call: the starter's offer and everyone else's ask (open build list B8). */}
      <DropHost />
    </>
  );
}

export function PubStage({ pubId, onDone }: { pubId: string; onDone: (how: How) => void }) {
  const { w, session, prefs, snap } = useApp();
  const myId = snap.me?.userId ?? '';
  const cinema = cinemaFor('dark');
  const insets = useSafeAreaInsets();
  const { edge, compact } = useSpacing();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const at = `/v1/pub/${pubId}`;
  const [pub, setPub] = useState<PubView | null>(null);
  const [gone, setGone] = useState<'ended' | 'missing' | null>(null);
  const [lines, setLines] = useState<PubLine[]>([]);
  const [words, setWords] = useState('');
  const [emoji, setEmoji] = useState(false);
  const touch = !useInputKind().buttons;
  const [chatNote, setChatNote] = useState<string | null>(null);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [speaking, setSpeaking] = useState<ReadonlySet<string>>(() => new Set());
  // Your camera and microphone (rule "permissions") open only when you send: the host, or someone who said yes to coming on screen.
  const { local: camLocal, camera, settled, retry: retryCamera } = useCallMedia({ on: Boolean(pub?.live && (pub.youAreHost || pub.youOnScreen)), need: 'stage', height: 720 });
  const lens = useCallLens(camLocal);
  const local = lens.local;
  const localNow = useRef(local);
  localNow.current = local;
  const sender = useRef<ReturnType<typeof roomSender> | null>(null);
  const [micOn, setMicOn] = useState(true);
  // In the floating player (owner, 2026-12-23): the call keeps going here while only its picture shows in the window.
  const [floated, setFloated] = useState(false);
  const floatSince = useRef(Date.now()).current;
  const [camOn, setCamOn] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [copied, setCopied] = useState(false);
  // "Live on YuhShi now": the words and the address, through the phone's own share sheet, or copied where there is none.
  const share = async () => {
    if (!pub?.link) return;
    const how = await shareInvite(pub.link, pub.title ? w.t('pub.shareWordsTitle', { title: pub.title }) : w.t('pub.shareWords'));
    if (how !== 'copied') return;
    setCopied(true);
    AccessibilityInfo.announceForAccessibility(w.t('pub.linkCopied'));
    setTimeout(() => setCopied(false), promptMs * 2);
  };
  const [captionsOn, setCaptionsOn] = useState(prefs.captions);
  const [captionLink, setCaptionLink] = useState<CaptionLink | null>(null);
  const [serverOff, setServerOff] = useState(false);
  // The host's own check-ins (YuhCheck improvements, owner 2026-12-23): Take a break and Wrap up are the host's alone.
  const [onBreak, setOnBreak] = useState(false);
  const [hostWrap, setHostWrap] = useState<string | null>(null);
  const [checkShown, setCheckShown] = useState(false);
  // Recording for YuhDrop (open build list B8): the host turns it on and off; the people on screen see it and their own
  // phones record only them. Viewers are never in a drop.
  const rec = useDropRecording({ api: session.api, kind: 'yuhpub', ref: pubId, stream: lens.forRecording, starter: Boolean(pub?.youAreHost), active: Boolean(pub?.live && (pub.youAreHost || pub.youOnScreen) && !gone) });
  // A recording is made from the drawn picture, so a background chosen halfway is in it too.
  const { recording } = lens;
  useEffect(() => recording(rec.on), [recording, rec.on]);
  // The live picture for YuhLive cards: the host's camera, every few seconds while live (owner, 2026-12-19).
  useLiveStill(local, `${at}/picture`, Boolean(pub?.youAreHost && pub.live && camOn && !serverOff));
  const [notSent, setNotSent] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'people' | 'person' | 'report' | 'block' | 'lens' | 'react'>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [line, setLine] = useState<PubLine | null>(null);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const frames = useRef<Record<string, string[]>>({});
  const foot = useRef<ComponentRef<typeof KeyboardScroll>>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const finished = useRef(false);
  const finish = (how: How) => {
    if (finished.current) return;
    finished.current = true;
    done.current(how);
  };
  const nameOf = (p: Pick<PubPerson, 'displayName' | 'username'> | undefined | null) => p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone'));
  const sends = Boolean(pub?.youAreHost || pub?.youOnScreen);
  const live = Boolean(pub?.live);
  // Asking the room (registers/live-moments.v1.json): a poll, questions or Teach me a word, one at a time.
  const moments = useLiveMoments('pub', pubId, live && !gone);
  // Also live on (registers/live-elsewhere.v1.json): the host's other places, and a guest's own yes to being shown there.
  const outside = useOutside(pubId, live && !gone, Boolean(pub?.youAreHost || pub?.youOnScreen || pub?.youInvited));

  // The YuhPub, every couple of seconds (it also says you are here); its end keeps the screen with a short note.
  useEffect(() => {
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const r = await session.api.get<{ pub: PubView }>(at);
      if (!on) return;
      if (r.ok && r.data.pub) {
        setPub(r.data.pub);
        if (!r.data.pub.live) return setGone('ended');
      } else if (!r.ok && r.status === 404) return setGone('missing');
      timer = setTimeout(() => void poll(), POLL);
    };
    void poll();
    return () => {
      on = false;
      if (timer) clearTimeout(timer);
    };
  }, [at, session]);

  // Reactions come with the chat, from YuhShi's server: people who only watch send nothing through the room itself.
  const heardReact = useRef(new Set<(raw: string, from: string) => void>());
  const reactedBy = useRef(new Map<string, { at: string; name: string | null; country: string | null }>());
  const reactLink = useMemo<CaptionLink>(() => ({
    send: (raw) => void session.api.post(`${at}/react`, { react: (JSON.parse(raw) as { react: string }).react }),
    listen: (fn) => {
      heardReact.current.add(fn);
      return () => void heardReact.current.delete(fn);
    },
  }), [session, at]);
  const myCountry = snap.me?.country ?? null;
  const reactions = useCallReactions(reactLink, { me: 'you', quiet: true, nameOf: (id) => reactedBy.current.get(id)?.name ?? w.t('video.someone') });
  const canReact = live && !gone && pub?.reactions !== false;

  // Live chat: newest lines since the last look.
  useEffect(() => {
    if (!live) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let after = '';
    const poll = async () => {
      const r = await session.api.get<{ lines: PubLine[]; reactions?: Array<{ userId: string; name: string | null; country: string | null; id: CallReaction; at: string }> }>(`${at}/chat${after ? `?after=${encodeURIComponent(after)}` : ''}`);
      if (!on) return;
      if (r.ok && r.data.lines.length) {
        after = r.data.lines[r.data.lines.length - 1]!.at;
        setLines((old) => [...old, ...r.data.lines.filter((l) => !old.some((o) => o.id === l.id))].slice(-P.chat.keep));
      }
      if (r.ok) for (const x of [...(r.data.reactions ?? [])].reverse()) {
        if (reactedBy.current.get(x.userId)?.at === x.at) continue;
        reactedBy.current.set(x.userId, x);
        heardReact.current.forEach((f) => f(reactionMessage(x.id), x.userId));
      }
      timer = setTimeout(() => void poll(), POLL);
    };
    void poll();
    return () => {
      on = false;
      if (timer) clearTimeout(timer);
    };
  }, [at, session, live]);

  useEffect(() => {
    local?.getAudioTracks().forEach((t) => (t.enabled = micOn));
    local?.getVideoTracks().forEach((t) => (t.enabled = camOn));
  }, [local, micOn, camOn]);

  // YuhShi's room server: the host and guests send (720p and 360p); everyone receives at the size this screen shows.
  useEffect(() => {
    if (PREVIEW || !live || typeof RTCPeerConnection === 'undefined' || (sends && !settled)) return;
    let on = true;
    let leave = () => undefined as void;
    void (async () => {
      const pass = await session.api.get<{ url: string; token: string }>(`${at}/pass`);
      if (!on) return;
      if (!pass.ok) return setServerOff(pass.status === 503 || pass.code === 'unavailable');
      setServerOff(false);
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
      if (!on) return void r.disconnect();
      sender.current = roomSender(r);
      sender.current(localNow.current);
      setCaptionLink(roomLink(r as unknown as Parameters<typeof roomLink>[0], lk.RoomEvent.DataReceived));
      refresh();
    })().catch(() => undefined);
    return () => {
      on = false;
      setCaptionLink(null);
      sender.current = null;
      leave();
    };
  }, [at, sends, settled, session, live]);
  useEffect(() => sender.current?.(local), [local]);

  const captions = useLiveCaptions(captionLink, {
    on: captionsOn && live,
    micOn,
    speak: sends,
    myLang: w.lang,
    lines: CAPTIONS.groupLines,
    preview: PREVIEW && pub && !pub.youAreHost ? { text: 'Welcome, everyone. Tell me where you are watching from.', lang: 'en', from: pub.host.userId } : null,
  });

  // Evidence for Report: each picture on screen, one small frame a second, only in memory, the last 10 seconds.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    const t = setInterval(() => {
      for (const v of document.querySelectorAll<HTMLVideoElement>('video[data-now-tile^="pub-"]')) {
        const id = v.dataset.nowTile!.slice('pub-'.length);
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

  const post = (what: string, body?: Record<string, unknown>) => session.api.post<{ pub?: PubView }>(`${at}/${what}`, body);
  const apply = (r: { ok: boolean; data?: { pub?: PubView } }) => r.ok && r.data?.pub && setPub(r.data.pub);
  const takeBreak = (on: boolean) => {
    setOnBreak(on);
    setMicOn(!on);
    setCamOn(!on);
  };
  const hostCheck = (c: CheckChoice) => {
    if (c === 'take-break') return takeBreak(true);
    if (c === 'wrap-up') return setHostWrap(new Date(Date.now() + CALLS_REG.yuhcheck.wrapUp.minutes * 60_000).toISOString());
    if (c === 'end-live') return void leave();
  };
  const leave = async () => {
    if (!gone) await post('leave');
    finish(pub?.youAreHost ? 'ended' : 'left');
  };
  const openSheet = (s: typeof sheet, who: string | null, l: PubLine | null = null) => {
    setTarget(who);
    setLine(l);
    setReason(null);
    setAlsoBlock(false);
    setNotSent(null);
    setSheet(s);
  };
  // Your line shows at once with its sign: Waiting, then Sent, or Not sent (a tap tries again). A line the rules refuse
  // goes back to the bar with the reason.
  const sendLine = async (key: string, text: string) => {
    const mine = (id: string, sign: PubLine['sign']): PubLine => ({ id, userId: 'me', name: w.t('group.you'), isHost: Boolean(pub?.youAreHost), words: text, at: new Date().toISOString(), sign });
    setLines((old) => [...old.filter((l) => l.id !== key), mine(key, 'waiting')].slice(-P.chat.keep));
    const r = (await post('chat', { words: text })) as { ok: boolean; data?: { id?: string }; kind?: string; message?: string };
    if (r.ok) {
      const id = r.data?.id ?? key;
      setLines((old) => (old.some((l) => l.id === id && l.id !== key) ? old.filter((l) => l.id !== key).map((l) => (l.id === id ? { ...l, sign: 'sent' } : l)) : old.map((l) => (l.id === key ? mine(id, 'sent') : l))));
      return;
    }
    if (r.kind === 'offline') return setLines((old) => old.map((l) => (l.id === key ? { ...l, sign: 'failed' } : l)));
    setLines((old) => old.filter((l) => l.id !== key));
    setWords((now) => now || text);
    setChatNote(r.message ?? w.t('pub.chatFailed'));
  };
  const send = async () => {
    const text = words.trim();
    if (!text) return;
    setWords('');
    setChatNote(null);
    await sendLine(`mine-${Date.now()}`, text);
  };
  const myNewest = [...lines].reverse().find((l) => l.sign)?.id;
  const removeLine = async (l: PubLine) => {
    setSheet(null);
    const r = await session.api.del(`${at}/chat/${l.id}`);
    if (r.ok) setLines((old) => old.filter((o) => o.id !== l.id));
  };
  const report = async () => {
    if (!reason) return;
    setBusy(true);
    const r = await sendCallReport(session, `${at}/report`, target, { target, reason, alsoBlock, line: line?.id ?? null, frames: (target && frames.current[target]) ?? [] });
    setBusy(false);
    if (!r.ok) setNotSent(r.message ?? w.t('common.somethingWrong'));
    else {
      setSheet(null);
      if (alsoBlock || target === pub?.host.userId) finish('report');
    }
  };
  const block = async () => {
    setBusy(true);
    const r = await sendBlock(session, `${at}/block`, target, { target });
    setBusy(false);
    if (!r.ok) setNotSent(r.message ?? w.t('common.somethingWrong'));
    else {
      setSheet(null);
      if (!pub?.youAreHost) finish('block');
    }
  };

  const tiles = pub ? [pub.host, ...pub.onScreen.filter((p) => p.userId !== pub.host.userId)] : [];
  const others = tiles.filter((p) => p.userId !== myId);
  const sampleSrc = PREVIEW ? './demo-video.mp4' : undefined;
  const targetPerson = tiles.find((p) => p.userId === target) ?? pub?.watchers?.find((p) => p.userId === target) ?? (line ? { userId: line.userId, username: null, displayName: line.name, country: null } : null);

  // The main picture fills the stage: the host's (yours when you host); up to 3 people on screen sit as small pictures
  // at the top end, like a live video's guests, so captions and chat at the foot never cover a name.
  const main = pub?.host ?? null;
  const guests = tiles.filter((p) => p.userId !== main?.userId);
  const pipW = Math.round(Math.min(140, (area.w || width) * 0.26));
  const picture = (p: PubPerson, small: boolean) => {
    const you = p.userId === myId;
    const talking = speaking.has(p.userId);
    const label = you ? w.t('now.yourPicture') : w.t('now.theirPicture', { name: nameOf(p) });
    const showVideo = you ? camera === 'on' && camOn : Boolean(streams[p.userId] || sampleSrc);
    return (
      <Pressable
        key={p.userId}
        accessibilityRole={you ? undefined : 'button'}
        accessibilityLabel={you ? label : w.t('group.personLabel', { name: nameOf(p) })}
        disabled={you}
        onPress={() => openSheet('person', p.userId)}
        style={small ? { width: pipW, height: Math.round((pipW * 4) / 3), borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: cinema.glassStrong, borderWidth: talking ? 3 : 1, borderColor: talking ? brand.human : cinema.glassBorder } : { flex: 1, backgroundColor: cinema.background }}
        testID={`pub-tile-${p.userId}`}
      >
        {you && camera !== 'on' ? (
          <SelfCameraOff state={camera} roomy={!small} onRetry={retryCamera} />
        ) : showVideo ? (
          <VideoTile stream={you ? local : (streams[p.userId] ?? null)} src={you ? undefined : sampleSrc} muted={you || !soundOn} mirror={you && lens.mirror} soft={false} label={label} testID={`pub-${p.userId}`} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="camera-off" color={cinema.inkSoft} />
          </View>
        )}
        {you && local ? <MediaDot /> : null}
        {small ? (
          <View style={{ position: 'absolute', bottom: space.xxs, start: space.xxs, end: space.xxs, flexDirection: 'row', alignItems: 'center', gap: space.xxs }} pointerEvents="none">
            {p.country ? <Flag code={p.country} size={iconSize.sm} /> : null}
            <Text variant="meta.footnote" color={cinema.ink} numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }}>{you ? w.t('group.you') : nameOf(p)}</Text>
          </View>
        ) : null}
      </Pressable>
    );
  };

  const pill = pub?.youAreHost && pub.counts
    ? [w.tn('pub.watching', pub.counts.watching), pub.counts.minutesLeft !== null ? w.tn('pub.minutesLeft', pub.counts.minutesLeft) : null].filter(Boolean).join(' · ')
    : pub ? `${nameOf(pub.host)}${pub.title ? ` · ${pub.title}` : ''}` : undefined;
  const shownLines = lines.slice(compact ? -2 : -4);
  const captionsTile = <PassThroughTile icon="captions" label={w.t('call.captions')} accessibilityLabel={w.t(captionsOn ? 'call.captionsOff' : 'call.captionsOn')} onPress={() => setCaptionsOn((v) => !v)} compactIcon testID="call-captions" />;

  if (floated) {
    // The Live keeps playing: the host's picture, or whoever on screen is speaking.
    const shownP = tiles.find((p) => p.userId !== myId && speaking.has(p.userId)) ?? tiles.find((p) => p.userId !== myId) ?? tiles[0] ?? null;
    const mineShown = shownP?.userId === myId;
    const nameP = shownP ? (shownP.displayName ?? (shownP.username ? `@${shownP.username}` : w.t('video.someone'))) : 'YuhPub';
    return <CallWindow title={pub?.title ?? w.t('float.callWith', { name: nameP })} stream={shownP ? (mineShown ? local : (streams[shownP.userId] ?? null)) : null} src={mineShown ? undefined : sampleSrc} mirror={mineShown && lens.mirror} soundOn={soundOn} {...(sends ? { micOn, onMic: () => setMicOn((v) => !v) } : {})} onLeave={() => void leave()} onOpen={() => setFloated(false)} since={floatSince} speaking={tiles.length > 1 && shownP && speaking.has(shownP.userId) ? nameP : null} testID="pub-window" />;
  }
  return (
    <Modal visible transparent={false} animationType={reduced ? 'none' : 'fade'} onRequestClose={() => void leave()} statusBarTranslucent>
      <KeyboardRoom style={{ backgroundColor: cinema.background }} testID="pub-room" accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel={pub?.title ?? 'YuhPub'}>
        <OnVideo>
          <View style={{ flex: 1 }} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} testID="pub-stage">
            {/* The picture under everything, edge to edge (rule 37). */}
            <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }}>
              {gone || !main ? null : picture(main, false)}
            </View>
            <PassThroughScrims />
            <View style={{ flex: 1, paddingTop: insets.top + space.sm, paddingBottom: space.sm, paddingHorizontal: edge, gap: space.sm }} pointerEvents="box-none">
              <PassThroughBar start={<View style={{ flexDirection: 'row' }}><RailButton icon="close" size={iconSize.md + 4} accessibilityLabel={w.t(pub?.youAreHost && !gone ? 'pub.end' : 'call.leave')} onPress={() => void leave()} testID="pub-leave" />{pub?.youAreHost && live && !gone ? <AskButton m={moments} /> : null}{pub?.link && !gone ? <RailButton icon={copied ? 'check' : 'share'} size={iconSize.md + 4} accessibilityLabel={w.t(copied ? 'pub.linkCopied' : 'pub.shareLabel')} onPress={() => void share()} testID="pub-share" /> : null}{live && !gone ? <OutsideButton m={outside} host={Boolean(pub?.youAreHost)} /> : null}</View>}>
                <PassThroughPill {...(compact && pub?.link && !gone ? {} : { icon: 'live' as const })} label={gone ? w.t('pub.ended') : 'YuhPub'} detail={gone ? undefined : pill} testID="pub-who" />
              </PassThroughBar>

              <View style={{ flex: 1, minHeight: 0, overflow: 'hidden', gap: space.sm }} pointerEvents="box-none">
                {pub?.youInvited && !gone ? (
                  // Its own scrolling space, so at large text every answer can be reached.
                  <KeyboardScroll style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ alignItems: 'center', gap: space.xs }} showsVerticalScrollIndicator={false}>
                  <View style={{ alignItems: 'center', gap: space.xs }} accessibilityLiveRegion="polite" testID="pub-invited">
                    <PassThroughPill icon="friends" label={w.t('pub.invited', { name: nameOf(pub.host) })} testID="pub-invited-title" />
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center' }}>
                      <PassThroughPill icon="check" label={w.t('pub.comeOn')} onPress={() => void post('invite/answer', { yes: true }).then(apply)} testID="pub-invited-yes" />
                      <PassThroughPill icon="close" label={w.t('events.notNow')} onPress={() => void post('invite/answer', { yes: false }).then(apply)} testID="pub-invited-no" />
                    </View>
                    {/* Before they answer, they know where else it goes; nobody is shown there without their own yes. */}
                    <OutsideLine m={outside} />
                  </View>
                  </KeyboardScroll>
                ) : null}
                {compact && pub?.youOnScreen && !pub.youAreHost && !gone ? <View style={{ alignItems: 'center' }}><OutsideLine m={outside} /></View> : null}
                {gone ? null : <AskCard m={moments} host={nameOf(pub?.host)} />}
                {pub?.counts?.warn && !gone ? <View style={{ alignItems: 'center' }}><PassThroughPill icon="time-capsule" label={w.t('pub.fewMinutes')} testID="pub-few-minutes" /></View> : null}
                {rec.on && !gone ? <View style={{ alignItems: 'center' }}><PassThroughPill icon="live" label={w.t('drops.recording')} accessibilityLabel={w.t(rec.can ? 'drops.recordingLabel' : 'drops.cantRecord')} detail={rec.can ? undefined : w.t('drops.cantRecord')} testID="call-recording" /></View> : null}
                {pub?.youAreHost && pub.live && !gone ? (
                  // Its own scrolling space: on the smallest screens at 200% text every choice can still be reached and
                  // nothing spills over the tools (YuhCheck improvements, 2026-12-23).
                  <KeyboardScroll style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: space.sm }} showsVerticalScrollIndicator={false} testID="pub-host-check">
                    {hostWrap ? <View style={{ alignItems: 'center' }}><WrapNote until={hostWrap} /></View> : null}
                    {onBreak ? <View style={{ alignItems: 'center' }}><PassThroughPill icon="play" label={w.t('call.back')} detail={w.t('call.breakTitle')} onPress={() => takeBreak(false)} testID="pub-break-back" /></View> : null}
                    {/* Host only; never two notices at once: it waits while the 5-minute warning, a break or Wrap up shows. */}
                    <CallCheck kind="pub-host" since={Date.parse(pub.startedAt)} deferred={sheet !== null || moments.open || camera === 'asking' || Boolean(pub.counts?.warn) || serverOff || onBreak || hostWrap !== null} onChoice={hostCheck} onShown={setCheckShown} />
                  </KeyboardScroll>
                ) : null}
                {serverOff && !gone ? <View style={{ alignItems: 'center' }}><PassThroughPill icon="time-capsule" label={w.t('pub.serverOff')} testID="pub-server-off" /></View> : null}
                {/* The guests' small pictures step aside while the host's check-in needs the room (about 10 seconds). */}
                {guests.length && !gone && !checkShown ? (
                  <View style={{ alignSelf: 'flex-end', gap: space.xs }} testID="pub-guests">{guests.map((p) => picture(p, true))}</View>
                ) : null}
                {gone ? (
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md }} testID="pub-gone">
                    <Icon name="live" color={cinema.inkSoft} size={iconSize.lg} />
                    <Text variant="body.primary" color={cinema.ink} style={{ textAlign: 'center' }}>{w.t(gone === 'missing' ? 'pub.missing' : 'pub.endedLine')}</Text>
                    <Button label={w.t('pub.close')} onPress={() => finish('ended')} testID="pub-gone-close" />
                  </View>
                ) : (
                  // Captions, then the newest chat lines, at the foot of the picture, newest last.
                  // Scrolls (kept at its newest) rather than cutting words when large text leaves little room.
                  <KeyboardScroll ref={foot} style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', gap: space.xs }} showsVerticalScrollIndicator={false} onContentSizeChange={() => foot.current?.scrollToEnd({ animated: false })} testID="pub-foot">
                    {captionsOn && pub ? (
                      <View pointerEvents="none" style={{ alignItems: 'center' }} testID="pub-captions">
                        <CallCaptions state={captions.state} lines={captions.lines} nameOf={(id) => nameOf(tiles.find((p) => p.userId === id))} compact />
                      </View>
                    ) : null}
                    {shownLines.length ? (
                      <View style={{ gap: space.xxs }} accessibilityLiveRegion="polite" accessibilityLabel={w.t('pub.chat')} testID="pub-chat">
                        {shownLines.map((l) => (
                          <Fragment key={l.id}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={[`${l.name ?? w.t('video.someone')}: ${l.words}`, l.sign && l.id === myNewest ? (l.sign === 'failed' ? w.t('spaces.chat.tryAgain') : signWords(w, l.sign)) : null].filter(Boolean).join('. ')}
                            disabled={l.sign !== 'failed' && (l.userId === 'me' || l.userId === myId)}
                            onPress={() => (l.sign === 'failed' ? void sendLine(l.id, l.words) : openSheet('person', l.userId, l))}
                            style={{ alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm, paddingVertical: space.xxs, borderRadius: parts.chip.radius, backgroundColor: cinema.glass }}
                            testID={`pub-line-${l.id}`}
                          >
                            <Text variant="meta.footnote" color={cinema.ink} style={{ flexShrink: 1 }}>
                              <Text variant="meta.footnote" color={l.isHost ? brand.human : cinema.ink} style={{ fontWeight: '700' }}>{`${l.name ?? w.t('video.someone')}  `}</Text>
                              {l.words}
                            </Text>
                            {l.sign && l.id === myNewest ? <Bridge state={l.sign} onDark testID={`pub-sign-${l.sign}`} /> : null}
                          </Pressable>
                          {/* A pasted link: the compact card, so the live picture stays clear (owner, 2026-12-18). */}
                          <LinkPreviewFor words={l.words} compact testID={`pub-line-link-${l.id}`} />
                          </Fragment>
                        ))}
                      </View>
                    ) : null}
                  </KeyboardScroll>
                )}
                {canReact ? <CallReactions quiet shown={compact ? reactions.shown.slice(-1) : reactions.shown} me="you" nameOf={(id) => reactedBy.current.get(id)?.name ?? w.t('video.someone')} flagsOf={(id) => pairFlags(id === 'you' ? myCountry : reactedBy.current.get(id)?.country, [pub?.host.country, myCountry])} /> : null}
              </View>

              {!gone ? (
                <View style={{ gap: compact ? space.sm : space.md }}>
                  {sends ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="call-toggles">
                      <PassThroughTile icon={micOn ? 'audio' : 'mic-off'} label={w.t('call.mic')} accessibilityLabel={w.t(micOn ? 'call.micOff' : 'call.micOn')} onPress={() => setMicOn((v) => !v)} compactIcon testID="call-mic" />
                      <PassThroughTile icon={camOn ? 'video' : 'camera-off'} label={w.t('call.camera')} accessibilityLabel={w.t(camOn ? 'call.cameraOff' : 'call.cameraOn')} onPress={() => setCamOn((v) => !v)} compactIcon testID="call-camera" />
                      <LensTile lens={lens} onPress={() => openSheet('lens', null)} />
                      {compact ? null : captionsTile}
                    </View>
                  ) : null}
                  <PassThroughTools testID="now-tools">
                    {sends ? null : <PassThroughTile icon={soundOn ? 'sound' : 'sound-off'} label={w.t('call.sound')} accessibilityLabel={w.t(soundOn ? 'call.soundOff' : 'call.soundOn')} onPress={() => setSoundOn((v) => !v)} compactIcon testID="call-sound" />}
                    {sends && !compact ? null : captionsTile}
                    {pub?.youAreHost ? <PassThroughTile icon="friends" label={w.t('pub.people')} accessibilityLabel={w.t('pub.peopleLabel')} onPress={() => openSheet('people', null)} compactIcon testID="pub-people" /> : null}
                    {pub?.youOnScreen && !pub.youAreHost ? <PassThroughTile icon="hide" label={w.t('pub.offScreen')} accessibilityLabel={w.t('pub.offScreenLabel')} onPress={() => void post('off').then(() => setPub((v) => (v ? { ...v, youOnScreen: false } : v)))} compactIcon testID="pub-off" /> : null}
                    {pub?.youAreHost && pub.live && !gone && !rec.stopped ? <PassThroughTile icon="live" label={w.t(rec.on ? 'drops.stop' : 'drops.record')} accessibilityLabel={w.t(rec.on ? 'drops.stop' : 'drops.recordLabel')} onPress={() => void rec.toggle(!rec.on)} compactIcon testID="call-record" /> : null}
                    <PassThroughTile icon="picture-in-picture" label={w.t('float.small')} onPress={() => setFloated(true)} compactIcon testID="pub-small" />
                <PassThroughTile icon="report" label={w.t('now.report')} accessibilityLabel={w.t('pub.reportLabel')} onPress={() => openSheet('report', pub?.youAreHost ? (others.length === 1 ? others[0]!.userId : null) : (pub?.host.userId ?? null))} compactIcon testID="now-report" />
                    <PassThroughTile icon="block" label={w.t('now.block')} accessibilityLabel={w.t('pub.blockLabel')} onPress={() => openSheet('block', pub?.youAreHost ? (others.length === 1 ? others[0]!.userId : null) : (pub?.host.userId ?? null))} compactIcon testID="now-block" />
                  </PassThroughTools>
                </View>
              ) : null}
            </View>
          </View>
          {!gone && pub ? (
            <View style={{ paddingHorizontal: edge, paddingBottom: insets.bottom + space.xs }}>
              {/* The live has the sound here: no microphone in this bar. */}
              <SpeakProvider ways={null}>
              <Composer
                draftLabel={w.t('composer.draft')}
                foldedLabel={w.t('composer.folded')}
                label={w.t('pub.chatAs', { name: pub.youAreHost ? nameOf(pub.host) : (snap.me?.displayName ?? w.t('group.you')) })}
                value={words}
                onChangeText={setWords}
                link={linkWhileWriting(words, 'pub-chat-link-writing')}
                onSend={() => void send()}
                sendLabel={w.t('pub.send')}
                maxLength={P.chat.maxChars}
                note={chatNote}
                tools={<>{canReact ? <IconButton icon="rail-react" accessibilityLabel={w.t('call.react.label')} onPress={() => { setEmoji(false); setSheet('react'); }} testID="pub-react" /> : null}<IconButton icon={emoji && touch ? 'keyboard' : 'add'} accessibilityLabel={emoji && touch ? w.t('composer.backToTyping') : w.t('comments.emoji')} selected={emoji && !touch} onPress={() => setEmoji((x) => !x)} testID="pub-emoji" /></>}
                panel={emoji ? <Picker onEmoji={(e) => setWords((x) => x + e)} testID="pub-emojis" /> : null}
                onPanelClose={() => setEmoji(false)}
                panelCloseLabel={w.t('composer.backToTyping')}
                testID="pub-composer"
                sendTestID="pub-send"
              />
              </SpeakProvider>
            </View>
          ) : null}
        </OnVideo>

        {pub && !gone ? <MomentSheets m={moments} room="pub" host={nameOf(pub.host)} /> : null}
        {/* The host's people: who is on screen (take off) and who is watching (ask on screen, take out). */}
        <LensSheet lens={lens} open={sheet === 'lens'} onClose={() => setSheet(null)} />
        <ReactSheet open={sheet === 'react'} onClose={() => setSheet(null)} onPick={reactions.send} flags={pairFlags(myCountry, [pub?.host.country])} />
        <OutsideSheet m={outside} host={Boolean(pub?.youAreHost)} isPublic={pub?.audience === 'public'} />
        <AppSheet open={sheet === 'people'} title={w.t('pub.people')} onClose={() => setSheet(null)} testID="pub-people-sheet">
          <View>
            {compact && live ? <OutsideRow m={outside} /> : null}
            {pub?.onScreen.filter((p) => p.userId !== pub.host.userId).map((p) => (
              <Row key={p.userId} icon="video" title={nameOf(p)} detail={w.t('pub.onScreen')} trailing={<Button size="sm" variant="secondary" label={w.t('pub.takeOff')} onPress={() => void post('off', { userId: p.userId })} testID={`pub-take-off-${p.userId}`} />} testID={`pub-on-${p.userId}`} />
            ))}
            {pub?.watchers?.length ? (
              pub.watchers.map((p) => (
                <Row
                  key={p.userId}
                  icon="friends"
                  title={nameOf(p)}
                  detail={p.invited ? w.t('pub.asked') : p.country ? w.country(p.country) : undefined}
                  trailing={p.invited ? undefined : <Button size="sm" label={w.t('pub.ask')} accessibilityLabel={w.t('pub.askLabel', { name: nameOf(p) })} needs={[need(!((pub.onScreen.length - 1) >= P.guests.max), w.t('need.full', { n: w.number(P.guests.max) }))]} onPress={() => void post('invite', { userId: p.userId })} testID={`pub-ask-${p.userId}`} />}
                  testID={`pub-watcher-${p.userId}`}
                />
              ))
            ) : (
              <Text variant="body.secondary" tone="secondary" testID="pub-people-none">{w.t('pub.nobodyYet')}</Text>
            )}
            {pub ? <Check label={w.t('pub.reactions')} hint={w.t('pub.reactionsHint')} checked={pub.reactions !== false} onChange={(on) => { setPub((v) => (v ? { ...v, reactions: on } : v)); void post('reactions', { on }).then(apply); }} testID="pub-reactions" /> : null}
            <Text variant="meta.footnote" tone="secondary">{w.t('pub.guestsNote', { n: String(P.guests.max) })}</Text>
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'person'} title={nameOf(targetPerson)} onClose={() => setSheet(null)} testID="pub-person-sheet">
          <View style={{ gap: space.md }}>
            {line ? <Text variant="body.primary" testID="pub-person-line">{line.words}</Text> : null}
            {pub?.youAreHost && line ? <Button fullWidth variant="secondary" icon="delete" label={w.t('pub.removeLine')} onPress={() => void removeLine(line)} testID="pub-remove-line" /> : null}
            {pub?.youAreHost && targetPerson && targetPerson.userId !== pub.host.userId ? <Button fullWidth variant="secondary" icon="close" label={w.t('pub.takeOut')} onPress={() => { setSheet(null); void post('remove', { userId: targetPerson.userId }); }} testID="pub-take-out" /> : null}
            <Button fullWidth variant="secondary" icon="report" label={w.t('now.report')} onPress={() => openSheet('report', target, line)} testID="pub-person-report" />
            {notSent ? <Banner tone="error" icon="failed" message={notSent} testID="safety-not-sent" /> : null}
            <Button fullWidth variant="destructive" icon="block" label={w.t('group.blockSend')} loading={busy} onPress={() => void block()} testID="pub-person-block" />
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'report'} title={targetPerson ? w.t('now.reportTitle', { name: nameOf(targetPerson) }) : w.t('group.reportTitle')} onClose={() => setSheet(null)} testID="now-report-sheet">
          <View style={{ gap: space.md }}>
            {!target && others.length > 1 ? <Choice layout="list" label={w.t('group.reportWho')} value={target} onChange={setTarget} options={others.map((p) => ({ value: p.userId, label: nameOf(p) }))} testID="pub-report-who" flush /> : null}
            <Text variant="body.secondary" tone="secondary">{w.tn('group.evidenceNote', EVIDENCE)}</Text>
            <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="now-report-reason" flush />
            <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="now-report-block" flush />
            {notSent ? <Banner tone="error" icon="failed" message={notSent} testID="safety-not-sent" /> : null}
            <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'now-report-reason' }), needChoice(w, target, { label: w.t('group.reportWho'), field: 'pub-report-who' })]} loading={busy} onPress={() => void report()} testID="now-report-send" />
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'block'} title={w.t('group.blockTitle')} onClose={() => setSheet(null)} testID="group-block-sheet">
          <View style={{ gap: space.md }}>
            {!target && others.length > 1 ? <Choice layout="list" label={w.t('group.blockWho')} value={target} onChange={setTarget} options={others.map((p) => ({ value: p.userId, label: nameOf(p) }))} testID="pub-block-who" flush /> : null}
            <Text variant="body.secondary" tone="secondary">{w.t('pub.blockNote')}</Text>
            {notSent ? <Banner tone="error" icon="failed" message={notSent} testID="safety-not-sent" /> : null}
            <Button fullWidth variant="destructive" icon="block" label={w.t('group.blockSend')} needs={[needChoice(w, target, { label: w.t('group.reportWho'), field: 'pub-report-who' })]} loading={busy} onPress={() => void block()} testID="group-block-send" />
          </View>
        </AppSheet>
      </KeyboardRoom>
    </Modal>
  );
}
