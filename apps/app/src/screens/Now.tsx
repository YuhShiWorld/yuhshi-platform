/**
 * YuhHop (owner, 2026-12-09; registers/now.v1.json): instant 1:1 video with someone in another country who also
 * tapped it. Setup (who you'd like to meet), Finding someone, the call and Report. The call goes only through YuhShi's
 * relay, so nobody sees the other's internet address; both pictures stay softened until both tap Ready; Next, Report
 * and Block are always one tap away; nothing is recorded, except the last seconds of the other picture when you Report.
 * Free on every plan with no time limit: Free at 360p with one short ad between matches (never during a call), HD on
 * Wi-Fi in Plus and above. Gender-based matching is a Plus choice that both sides must agree to (women-only is free for
 * women), off in every country until counsel clears it there.
 */
import { holdHop, useHeldHop } from '../calls/held';
import { CallWindow } from '../calls/CallWindow';
import { useMove } from '../calls/move';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Modal, Platform, Pressable, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { now as NOW, type Gender, type GenderPreference } from '@yuhshi/registers/now';
import { cinemaFor, iconSize, parts, promptMs, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Flag, Icon, type IconName, OnVideo, PassThroughBar, PassThroughPill, PassThroughScrims, PassThroughTile, PassThroughTools, RailButton, Row, Skeleton, NewSpark, Text, useReducedMotion, useSpacing, useTheme, KeyboardScroll, KeyboardRoom, MenuGroup, moveCss } from '@yuhshi/ui';
import { AdSlot } from '../components/AdSlot';
import { useApp } from '../context';
import { onSoundAllowed } from '../sound-first';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { PREVIEW } from '../settings';
import { channelLink, useLiveCaptions } from '../calls/live-captions';
import { screenAllowed, useScreenShare } from '../calls/screen-share';
import { ScreenLine, ScreenSheet, ScreenTile } from '../calls/ScreenShare';
import { CallCaptions } from '../calls/CallCaptions';
import { CallReactions, pairFlags, ReactSheet, useCallReactions } from '../calls/reactions';
import { canOpenSettings, openSettings } from '../create/camera/device';
import { useCallLens } from '../calls/call-lens';
import { LensSheet, LensTile } from '../calls/CallLenses';
import { answerLines, offerLines, receivedMedia, sendMedia } from '../calls/peer-media';
import { useCallMedia } from '../calls/use-media';
import { MediaDot } from '../components/PermissionsHost';
import { KeepUpPill } from '../components/KeepUp';
import { hopCountries, useHopCountry } from '../calls/meet-now';
import type { Later } from '@yuhshi/registers/calls';
import { OverCall, useOnCall } from '../calls/over';
import { HopChoices, languageName, useHopChoices, wantsChoices, type HopCallView, type HopStatus } from '../components/HopChoices';
import { CallCheck, sendWhenBack, useCallSeconds } from '../calls/CallCheck';
import { useDropRecording } from '../calls/drop-record';
import { loadChecker, useNudityGuard } from '../calls/nudity-check';
import { useWeakConnection } from '../calls/connection';
import { useCallTip } from '../calls/call-tips';
import { useAssistTips } from '../assist';
import { isolate } from '../text-breaks';
import { calls as CALLS, readWrapAt, type CheckChoice } from '@yuhshi/registers/calls';
import type { Navigate } from './Shell';
import { reportedKey, sendBlock, sendReport as sendCallReport } from '../calls/keep-safety';
import { needChoice } from '../needs';

export type CallView = HopCallView;
type Status = HopStatus;
type Signal = { kind: 'offer' | 'answer' | 'candidate'; body: unknown };
type Stage = 'setup' | 'confirm' | 'finding' | 'ad' | 'call' | 'ended';
type ReasonId = (typeof safety.reasons)[number]['id'];

const POLL = NOW.calls.signalPollMs;
const AD_SECONDS = NOW.ads.maxSeconds;
/** How long an ad may take to come before the search for someone goes on without it. */
const AD_WAIT = 1500;
const EVIDENCE = NOW.safety.reportEvidenceSeconds;

export { wantsChoices };

/** The phrase list for a call: the other person's language when we have it, otherwise English. */
export function phrasesFor(languages: readonly string[]): { lang: string; lines: readonly string[] } {
  const all = NOW.phrasebook.languages as Record<string, readonly string[]>;
  const lang = languages.find((l) => all[l.split('-')[0]!]) ?? 'en';
  return { lang: lang.split('-')[0]!, lines: all[lang.split('-')[0]!] ?? all.en! };
}

/**
 * How a YuhHop started from ＋ ended (owner, 2026-12-10): the call runs inside ＋, and only once it is over does the
 * person come to YuhHop in World, which says how it ended (reported, blocked, they left). Read once.
 */
let handedOver: HopEnd | null = null;
export type HopEnd = 'next' | 'end' | 'report' | 'block' | 'they-left' | 'no-answer' | 'wrote' | 'moved' | `later-${Later}`;
export function handOverHopEnd(how: HopEnd) {
  handedOver = how;
}

export function Now({ nav }: { nav: Navigate }) {
  // Whether this phone can run YuhHop's on-phone nudity check (about 21 MB once, then kept by the browser): loaded
  // quietly as YuhHop opens on Wi-Fi; on mobile data only once Start is tapped.
  const { platform: device } = useApp();
  const [checkable, setCheckable] = useState<boolean | null>(null);
  const [wantCheck, setWantCheck] = useState(() => !device.meteredData());
  useEffect(() => {
    if (!wantCheck) return;
    let live = true;
    void loadChecker().then((c) => live && setCheckable(c !== null));
    return () => {
      live = false;
    };
  }, [wantCheck]);
  const { w, session, snap, prefs, setPrefs } = useApp();
  const { colors } = useTheme();
  const { edge, cardPadding } = useSpacing();
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>('setup');
  const [call, setCall] = useState<CallView | null>(null);
  // The choices are asked before every YuhHop (owner, 2026-12-10), filled in from last time.
  const { wants, setWants, learning, setLearning, fit } = useHopChoices();
  const [country, setCountry] = useHopCountry(snap.me?.country);
  const [matches, setMatches] = useState(0);
  const [notice, setNotice] = useState<string | null>(() => {
    const how = handedOver;
    handedOver = null;
    return how === 'report' ? w.t(reportedKey()) : how === 'block' ? w.t('now.blocked') : how === 'they-left' ? w.t('now.theyLeft') : null;
  });
  const stageRef = useRef<Stage>('setup');
  stageRef.current = stage;

  const load = useCallback(async () => {
    const r = await session.api.get<Status>('/v1/now');
    if (!r.ok) return setFailed(r.kind === 'offline' ? w.t('now.offline') : r.message ?? w.t('now.failed'));
    setFailed(null);
    setStatus(r.data);
    fit(r.data);
    // A call already going (matched from the ＋ box, or the app reopened) shows at once.
    if (r.data.call && !r.data.call.ended) {
      setCall(r.data.call);
      setStage('call');
    }
  }, [session, w, fit]);
  useEffect(() => {
    void load();
  }, [load]);

  // Finding someone: ask again every second; the server matches whoever fits both ways, oldest first.
  useEffect(() => {
    if (stage !== 'finding') return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const r = await session.api.post<{ state: 'waiting' | 'matched'; call?: CallView }>('/v1/now/queue', { wants, learning, countries: hopCountries(country) });
      if (!live || stageRef.current !== 'finding') return;
      if (!r.ok) {
        setNotice(r.kind === 'offline' ? w.t('now.offline') : r.message ?? w.t('now.failed'));
        setStage('setup');
        return;
      }
      if (r.data.state === 'matched' && r.data.call) {
        setCall(r.data.call);
        setMatches((n) => n + 1);
        setStage('call');
        return;
      }
      timer = setTimeout(() => void tick(), POLL);
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [stage, session, wants, learning, country, w]);

  const find = useCallback(() => {
    setNotice(null);
    // One short ad between matches for Free (never before the first match, never in a call).
    setStage(status?.ads && matches > 0 ? 'ad' : 'finding');
  }, [status, matches]);
  const cancel = useCallback(() => {
    void session.api.del('/v1/now/queue');
    setStage('setup');
  }, [session]);
  const after = useCallback(
    (how: HopEnd) => {
      setCall(null);
      // Next asks the choices again before the next person (owner, 2026-12-10: "Next still ask for the preferences
      // and then go through same cycle").
      if (how === 'next') setStage('confirm');
      else {
        setNotice(how === 'report' ? w.t(reportedKey()) : how === 'block' ? w.t('now.blocked') : how === 'they-left' ? w.t('now.theyLeft') : null);
        setStage('setup');
      }
    },
    [w],
  );

  // The app holds the call, not this screen (rule "floating-player"): in the floating player it keeps going while
  // the person uses the rest of YuhShi. This screen only hears how it ended, while it is still open.
  const heldNow = useHeldHop();
  const afterRef = useRef(after);
  afterRef.current = after;
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const plusNow = status?.plus ?? false;
  useEffect(() => {
    if (call) holdHop({ call, plus: plusNow, onDone: (how) => { if (here.current) afterRef.current(how); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call?.id]);

  // A call that is on (in the small player, or one this screen was left and opened again during) is said here, so
  // a second one is never started over it.
  if (heldNow) {
    return (
      <Page testID="now">
        <Padded>
          <Banner tone="info" icon="picture-in-picture" message={w.t('float.callOn')} testID="now-call-on" />
        </Padded>
      </Page>
    );
  }
  if (failed) {
    return (
      <Page testID="now">
        <Padded>
          <Banner tone="warning" icon="weak-connection" message={failed} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="now-failed" />
        </Padded>
      </Page>
    );
  }
  if (!status) {
    return (
      <Page testID="now">
        <Padded>
          <Skeleton shape="text" rows={4} />
        </Padded>
      </Page>
    );
  }

  const choices = wantsChoices(status);
  const hero = { borderRadius: parts.hero.radius, padding: cardPadding ?? parts.hero.padding, gap: parts.hero.gap };

  return (
    <Page testID="now">
      <View style={{ paddingHorizontal: edge, gap: space.xxs }}>
        <Text variant="heading.screen" accessibilityRole="header">{w.t('now.title')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('now.intro')}</Text>
      </View>

      {status.preview ? <Padded><Banner tone="info" icon="lock" message={w.t('now.previewOnly')} testID="now-preview" /></Padded> : null}
      {notice ? <Padded><Banner tone="success" icon="check" message={notice} testID="now-notice" /></Padded> : null}

      {!status.ageChecked ? (
        <Padded>
          <Banner tone="warning" icon="safety" message={w.t('now.ageFirst')} action={{ label: w.t('now.checkAge'), onPress: () => nav.open('settings.age-check') }} testID="now-age" />
        </Padded>
      ) : !status.open ? (
        <Padded>
          <Banner tone="info" icon="time-capsule" message={w.t('now.notOpen')} testID="now-not-open" />
        </Padded>
      ) : (
        <>
          <View style={[{ marginHorizontal: edge, backgroundColor: colors.brand.fill, ...hero }]} {...({ dataSet: { part: 'card' } } as object)} testID="now-start-card">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Icon name="video" color={colors.brand.onFill} />
              <Text variant="heading.card" color={colors.brand.onFill} style={{ flexShrink: 1 }} testID="now-start-title">{country ? w.t('now.meetFrom', { country: w.country(country) }) : w.t('now.meetSomeone')}</Text>
            </View>
            <Text variant="body.secondary" color={colors.brand.onFill}>
              {w.t('now.freeLine', { height: String(status.quality.mobile) })}
              {` ${status.plus ? w.t('now.hdLine', { height: String(status.quality.wifi) }) : w.t('now.hdWithPlus', { height: String(NOW.quality.plusAndAbove.height) })}`}
            </Text>
            {stage === 'finding' ? (
              <View style={{ gap: space.sm }} testID="now-finding" accessibilityLiveRegion="polite">
                <Text variant="body.primary" color={colors.brand.onFill}>{w.t('now.finding')}</Text>
                <Button variant="connection" fullWidth icon="close" label={w.t('common.cancel')} onPress={cancel} testID="now-cancel" />
              </View>
            ) : stage === 'ad' ? (
              <BetweenAd nav={nav} onDone={() => setStage('finding')} />
            ) : stage === 'confirm' ? (
              <Text variant="body.primary" color={colors.brand.onFill} testID="now-confirm-lead">{w.t('now.confirmLead')}</Text>
            ) : checkable === false && !PREVIEW ? (
              // YuhHop needs its on-phone nudity check on every phone (registers/now.v1.json safety.onPhoneNudityCheck).
              <Text variant="body.primary" color={colors.brand.onFill} testID="now-no-check">{w.t('nudity.cantStart')}</Text>
            ) : (
              <Button
                variant="connection"
                fullWidth
                icon="video"
                label={w.t('now.start')}
                onPress={() => {
                  setWantCheck(true);
                  setStage('confirm');
                }}
                testID="now-start"
              />
            )}
            {status.callsLeftToday !== null ? <Text variant="meta.footnote" color={colors.brand.onFill} testID="now-cap">{w.tn('now.callsLeft', status.callsLeftToday)}</Text> : null}
          </View>

          {stage === 'confirm' ? (
            <Padded>
              <HopChoices
                status={status}
                wants={wants}
                onWants={setWants}
                learning={learning}
                onLearning={setLearning}
                country={country}
                onCountry={setCountry}
                onGender={(g) => {
                  setStatus({ ...status, gender: g });
                  void session.api.put('/v1/me/gender', { gender: g });
                }}
                onLocked={setNotice}
                testID="now-choices"
              />
              {/* Asked every time (owner, 2026-12-10): nothing connects until this button. */}
              <View style={{ gap: space.sm, marginTop: space.lg }} testID="now-confirm">
                <Button fullWidth icon="video" label={w.t('now.open')} onPress={find} testID="now-confirm-start" />
                <Button variant="secondary" fullWidth label={w.t('common.cancel')} onPress={() => setStage('setup')} testID="now-confirm-cancel" />
              </View>
            </Padded>
          ) : null}

          <Section title={w.t('now.safetyTitle')}>
            {(['ready', 'relay', 'report', 'never'] as const).map((k) => (
              <Row key={k} icon={k === 'ready' ? 'hide' : k === 'relay' ? 'lock' : k === 'report' ? 'report' : 'safety'} title={w.t(`now.safety.${k}` as WordKey)} testID={`now-safety-${k}`} />
            ))}
          </Section>
        </>
      )}

    </Page>
  );
}

/** One short YuhAds ad between matches for Free (owner, 2026-12-09), then finding someone carries on by itself. With no ad to show, or a slow answer, it carries on at once. */
export function BetweenAd({ nav, onDone }: { nav: Pick<Navigate, 'open'>; onDone: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [there, setThere] = useState(false);
  const [left, setLeft] = useState(AD_SECONDS);
  // Read through a ref, so a redraw around the ad never restarts its second.
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (there) return;
    const t = setTimeout(() => done.current(), AD_WAIT);
    return () => clearTimeout(t);
  }, [there]);
  useEffect(() => {
    if (!there) return;
    if (left <= 0) return done.current();
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [there, left]);
  return (
    <View style={there ? { padding: space.md, borderRadius: parts.card.radius, backgroundColor: colors.background.card } : undefined} testID="now-ad" accessibilityLiveRegion="polite">
      <AdSlot nav={nav as Navigate} place="hop" frame={false} onAd={(yes) => (yes ? setThere(true) : done.current())} footer={<Text variant="meta.footnote" tone="secondary" testID="now-ad-left">{w.tn('now.adLeft', left)}</Text>} />
    </View>
  );
}

/** A video element placed inside a View (the web build draws Views as elements). */
export function VideoTile({ stream, src, muted, mirror, soft, label, testID, whole }: { stream?: MediaStream | null; src?: string; muted: boolean; mirror?: boolean; soft: boolean; label: string; testID: string; /** A shown screen: whole, never cropped. */ whole?: boolean }) {
  const host = useRef<unknown>(null);
  const el = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const h = host.current as unknown as HTMLElement | null;
    if (!h || typeof document === 'undefined') return;
    const v = document.createElement('video');
    v.muted = muted;
    v.playsInline = true;
    v.autoplay = true;
    v.loop = Boolean(src);
    v.setAttribute('aria-hidden', 'true');
    v.dataset.nowTile = testID;
    Object.assign(v.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover', transition: `filter ${moveCss('small')}` });
    h.appendChild(v);
    el.current = v;
    return () => {
      v.srcObject = null;
      v.remove();
      el.current = null;
    };
  }, [src, testID]);  // eslint-disable-line react-hooks/exhaustive-deps
  // A shown screen is seen whole (nothing cut off its edges); a face fills the picture.
  useEffect(() => {
    if (el.current) el.current.style.objectFit = whole ? 'contain' : 'cover';
  }, [whole]);
  // Sound on or off for you (the call's Sound button): the same element, so the picture never blinks.
  const firstMute = useRef(true);
  useEffect(() => {
    if (firstMute.current) return void (firstMute.current = false);
    if (el.current) el.current.muted = muted;
  }, [muted]);
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    if (src) v.src = src;
    else v.srcObject = stream ?? null;
    // The other person is heard at once (owner, 2026-12-10, sound first). Where a browser refuses sound before a
    // first tap, the picture plays muted and the sound comes back at the first tap or key.
    let cancel = () => undefined as void;
    void Promise.resolve(v.play?.()).catch(() => {
      if (v.muted) return;
      v.muted = true;
      void Promise.resolve(v.play?.()).catch(() => undefined);
      cancel = onSoundAllowed(() => {
        v.muted = false;
      });
    });
    return () => cancel();
  }, [stream, src]);
  useEffect(() => {
    if (!el.current) return;
    // Softened until both have tapped Ready: blurred enough that nothing can be made out.
    el.current.style.filter = soft ? 'blur(28px) saturate(0.6)' : 'none';
    el.current.style.transform = mirror ? 'scaleX(-1)' : 'none';
  }, [soft, mirror]);
  return <View ref={host as never} accessible accessibilityLabel={label} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, overflow: 'hidden' }} testID={testID} />;
}

/**
 * The call. When both people ring each other at the same moment the two become one, so what is on can become the other
 * person's call (`onMet`). `camera` false: answered with sound only, and the camera stays shut until it is turned on.
 */
export function CallStage({ call, ...rest }: { call: CallView; plus: boolean; onDone: (how: HopEnd) => void; camera?: boolean; mic?: boolean }) {
  const [met, setMet] = useState<CallView | null>(null);
  const on = met ?? call;
  return <Stage key={on.id} call={on} onMet={setMet} {...rest} />;
}

/** The other picture fills the screen, yours sits small in a corner; tools stay one tap away. */
function Stage({ call, plus, onDone, onMet, camera: withCamera = true, mic: withMic = true }: { call: CallView; plus: boolean; onDone: (how: HopEnd) => void; onMet: (c: CallView) => void; camera?: boolean; mic?: boolean }) {
  const { w, session, snap, prefs } = useApp();
  // The call is always on its picture (OnVideo below), so its own words use the dark viewing colours too.
  const cinema = cinemaFor('dark');
  const insets = useSafeAreaInsets();
  const { edge, compact } = useSpacing();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [view, setView] = useState(call);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [notSent, setNotSent] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'report' | 'phrases' | 'more' | 'lens' | 'screen' | 'react'>(null);
  // Wrap up chosen with no connection: kept and sent when it comes back, while the call is still on.
  const [wrapWaiting, setWrapWaiting] = useState(false);
  const onCall = useRef(true);
  useEffect(
    () => () => {
      onCall.current = false;
    },
    [],
  );
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [sending, setSending] = useState(false);
  const frames = useRef<string[]>([]);
  const pc = useRef<RTCPeerConnection | null>(null);
  // Live captions (registers/calls.v1.json liveCaptions): words only, straight between the two phones.
  const [captionChannel, setCaptionChannel] = useState<RTCDataChannel | null>(null);
  const [screenChannel, setScreenChannel] = useState<RTCDataChannel | null>(null);
  const [captionsOn, setCaptionsOn] = useState(prefs.captions);
  // The latest onDone, read through a ref: a redraw of the screen around the call (＋) never restarts the connection
  // or the waiting for an answer.
  const done = useRef(onDone);
  done.current = onDone;
  const both = view.youReady && view.theyReady;
  const other = view.other;
  // Kept in its own direction inside right-to-left words ("اتصال Kofi Boateng ضعيف").
  const name = isolate(other?.displayName ?? (other?.username ? `@${other.username}` : w.t('video.someone')));
  const [camOn, setCamOn] = useState(withCamera);
  // Turned on once, the camera is only paused after that, as in every call.
  const [wantsCamera, setWantsCamera] = useState(withCamera);
  const toggleCamera = () => {
    setWantsCamera(true);
    setCamOn((v) => !v);
  };
  // Your camera and microphone (rule "permissions"), at the plan's height: HD on Wi-Fi in Plus, 360p otherwise.
  const { local: camLocal, camera, settled, retry: retryCamera } = useCallMedia({ on: true, need: wantsCamera ? 'call' : 'talk', height: plus ? NOW.quality.plusAndAbove.height : NOW.quality.free.height, name });
  // What is sent, shown and recorded: the camera with the lens or background chosen (registers/lenses.v1.json).
  const lens = useCallLens(camLocal);
  const local = lens.local;

  // YuhGo (registers/calls.v1.json): rings until answered, no softened start, no Next; the same call otherwise.
  const go = (call.kind ?? 'hop') === 'go';
  const ringing = Boolean(view.ringing);
  // Showing your screen (YuhGo only, never a YuhHop): it takes the camera's place in what is sent; your sound stays.
  const screenLink = useMemo(() => channelLink(screenChannel, call.other?.userId ?? 'them'), [screenChannel, call.other?.userId]);
  const screen = useScreenShare({ local, link: screenLink, allowed: go && screenAllowed('yuhgo') && !ringing });
  const [screenNote, setScreenNote] = useState(false);
  const outgoing = screen.sending;
  const localNow = useRef(outgoing);
  localNow.current = outgoing;
  // Always one tap away (MVP2 10.3): your microphone, your camera and the call's sound, plus a short break.
  const [micOn, setMicOn] = useState(withMic);
  // In the floating player (owner, 2026-12-23): the call keeps going here while only its picture shows in the window.
  const [floated, setFloated] = useState(false);
  const floatSince = useRef(Date.now()).current;
  const [soundOn, setSoundOn] = useState(true);
  const [onBreak, setOnBreak] = useState(false);
  // A weak connection (registers/calls.v1.json weakConnection): both phones count down to sound only, then both
  // cameras pause and the sound goes on. Only the side whose connection was weak brings video back (Video again).
  const [clock, setClock] = useState(() => Date.now());
  const weakFrom = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : null);
  const mineWeak = weakFrom(view.youWeakFrom);
  const theirsWeak = weakFrom(view.theyWeakFrom);
  const weakSide: 'you' | 'them' | null = mineWeak !== null ? 'you' : theirsWeak !== null ? 'them' : null;
  const weakAt = mineWeak ?? theirsWeak;
  // Read against the time now (the clock only redraws the countdown), so a fresh countdown never starts on a stale second.
  const nowMs = Math.max(clock, Date.now());
  const weakSoon = weakAt !== null && nowMs < weakAt ? Math.max(1, Math.ceil((weakAt - nowMs) / 1000)) : null;
  const soundOnly = weakAt !== null && nowMs >= weakAt;
  useEffect(() => {
    if (weakSoon === null) return;
    const t = setTimeout(() => setClock(Date.now()), 250);
    return () => clearTimeout(t);
  }, [weakSoon, clock]);
  // Said once to screen readers when the countdown starts, and when video comes back.
  const said = useRef<number | null>(null);
  useEffect(() => {
    if (weakAt === null || said.current === weakAt) return;
    said.current = weakAt;
    setClock(Date.now());
    const seconds = Math.max(1, Math.ceil((weakAt - Date.now()) / 1000));
    AccessibilityInfo.announceForAccessibility(weakSide === 'you' ? w.t('call.weakSaid', { seconds }) : w.t('call.weakSaidThem', { name: isolate(view.other?.displayName ?? w.t('video.someone')), seconds }));
  }, [weakAt, weakSide, w, view.other]);
  // Keep video (either person, during the countdown): the call stays on video and is not switched again.
  const keepVideo = async () => {
    const r = await session.api.post<{ call: CallView }>(`/v1/now/calls/${call.id}/connection`, { keep: true });
    if (r.ok && r.data.call) setView(r.data.call);
    AccessibilityInfo.announceForAccessibility(w.t('call.videoKept'));
  };
  const tellWeak = async (weak: boolean) => {
    const r = await session.api.post<{ call: CallView }>(`/v1/now/calls/${call.id}/connection`, { weak });
    if (r.ok && r.data.call) setView(r.data.call);
    if (!weak) AccessibilityInfo.announceForAccessibility(w.t('call.videoBack'));
  };
  // Free's daily YuhGo video is used up: the call goes on with sound only (it never ends on a timer).
  const videoOut = (go && view.videoSecondsLeft === 0) || soundOnly;
  // YuhCheck counts from the moment the call is really on: both clear (YuhHop) or answered (YuhGo).
  const [since, setSince] = useState<number | null>(null);
  // Recording for YuhDrop (open build list B8, B9): in a YuhGo the caller records; in a YuhHop Record together shows
  // after 2 minutes and records only once both tap it. Each phone records only its own person.
  const callSeconds = useCallSeconds(since);
  const rec = useDropRecording({ api: session.api, kind: go ? 'yuhgo' : 'yuhhop', ref: call.id, stream: lens.forRecording, starter: go ? Boolean(view.youCalled) : true, active: since !== null });
  // A recording is made from the drawn picture, so a background chosen halfway is in it too.
  const { recording } = lens;
  useEffect(() => recording(rec.on), [recording, rec.on]);
  const recordTile = !rec.stopped && since !== null && (go ? Boolean(view.youCalled) : callSeconds >= 120);
  // YuhHop's on-phone nudity check: the other picture as it reaches this phone; two high scores in a row blur both
  // pictures, turn your camera off and open Report; the call ends when the sheet closes. Nothing is sent or kept.
  const [unsafe, setUnsafe] = useState(false);
  useNudityGuard({
    active: !go && !ringing && !unsafe,
    picture: () => (typeof document === 'undefined' ? null : document.querySelector<HTMLVideoElement>('video[data-now-tile="now-remote"]')),
    onFlag: () => {
      setUnsafe(true);
      setCamOn(false);
      setSoundOn(false);
      setReason('sexual');
      setSheet('report');
    },
  });
  // A YuhGo can go on on another device (registers/calls.v1.json incoming.move).
  const canMove = go && both && !ringing && !rec.on;
  const offer = useMove({ api: session.api, path: `/v1/now/calls/${call.id}`, can: canMove, camera: camOn, mic: micOn });
  const { moving } = offer;
  const move = () => {
    setSheet(null);
    return offer.toggle();
  };
  const foldTools = width < 600;
  const recordWords = rec.on ? 'drops.stop' : go ? 'drops.record' : rec.state?.youWant ? 'drops.waitingForThem' : 'drops.recordTogether';
  useEffect(() => {
    if (since === null && both && !ringing) setSince(Date.now());
  }, [both, ringing, since]);
  // Watching for a weak connection only while the call is on and nothing is already counting down.
  useWeakConnection(pc, !PREVIEW && both && !ringing && weakAt === null && !view.videoKept, () => void tellWeak(true));
  useEffect(() => {
    local?.getAudioTracks().forEach((t) => (t.enabled = micOn && !onBreak));
    local?.getVideoTracks().forEach((t) => (t.enabled = camOn && !onBreak && !videoOut));
  }, [local, micOn, camOn, onBreak, videoOut]);


  const line = view.line ?? 0;
  // The connection: through the relay only. The preview has nobody on the other end, so a sample picture stands in.
  useEffect(() => {
    if (PREVIEW || typeof RTCPeerConnection === 'undefined' || !settled || ringing) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waiting: RTCIceCandidateInit[] = [];
    void (async () => {
      const relay = await session.api.get<{ iceServers: RTCIceServer[]; iceTransportPolicy: RTCIceTransportPolicy }>('/v1/now/relay');
      if (!live || !relay.ok) return;
      const p = new RTCPeerConnection({ iceServers: relay.data.iceServers, iceTransportPolicy: 'relay' });
      pc.current = p;
      // Made on both phones before the offer, with the same number, so no second offer is needed.
      setCaptionChannel(p.createDataChannel('yuh-captions', { negotiated: true, id: 7 }));
      // Whether a screen is shown (calls/screen-share.ts), on its own line beside the captions.
      setScreenChannel(p.createDataChannel('yuh-screen', { negotiated: true, id: 8 }));
      // One line each way for sound and picture, so the camera can be turned on, or shut by Quick hide, in the call.
      if (call.makesOffer) {
        offerLines(p);
        await sendMedia(p, localNow.current);
      }
      p.ontrack = () => setRemote(receivedMedia(p));
      p.onicecandidate = (e) => e.candidate && void session.api.post(`/v1/now/calls/${call.id}/signal`, { kind: 'candidate', body: e.candidate.toJSON(), line });
      if (call.makesOffer) {
        await p.setLocalDescription(await p.createOffer());
        await session.api.post(`/v1/now/calls/${call.id}/signal`, { kind: 'offer', body: p.localDescription?.toJSON(), line });
      }
      const poll = async () => {
        const r = await session.api.get<{ call: CallView | null; signals?: Signal[] }>('/v1/now/call');
        if (!live) return;
        if (r.ok && (!r.data.call || r.data.call.id !== call.id)) return done.current('they-left');
        if (r.ok && r.data.call?.movedAway) return done.current('moved');
        if (r.ok && r.data.call) {
          setView(r.data.call);
          // The other person went on on another device: the connection is made again.
          if ((r.data.call.line ?? 0) !== line) return;
          for (const s of r.data.signals ?? []) {
            if (s.kind === 'offer') {
              await p.setRemoteDescription(s.body as RTCSessionDescriptionInit);
              answerLines(p);
              await sendMedia(p, localNow.current);
              await p.setLocalDescription(await p.createAnswer());
              await session.api.post(`/v1/now/calls/${call.id}/signal`, { kind: 'answer', body: p.localDescription?.toJSON(), line });
            } else if (s.kind === 'answer') await p.setRemoteDescription(s.body as RTCSessionDescriptionInit);
            else if (p.remoteDescription) await p.addIceCandidate(s.body as RTCIceCandidateInit).catch(() => undefined);
            else waiting.push(s.body as RTCIceCandidateInit);
          }
          if (p.remoteDescription) while (waiting.length) await p.addIceCandidate(waiting.shift()!).catch(() => undefined);
        }
        timer = setTimeout(() => void poll(), POLL);
      };
      void poll();
    })();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      pc.current?.close();
      pc.current = null;
      setCaptionChannel(null);
      setScreenChannel(null);
    };
  }, [call.id, call.makesOffer, settled, session, ringing, line]);
  useEffect(() => {
    if (pc.current) void sendMedia(pc.current, outgoing);
  }, [outgoing]);

  // Ringing (YuhGo): wait for the answer; a decline or no answer comes back as how the last call ended.
  useEffect(() => {
    if (!ringing) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pretend: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const r = await session.api.get<{ call: CallView | null; lastCall?: { id: string; reason: string | null } | null }>('/v1/now/call');
      if (!live) return;
      if (r.ok && r.data.call?.id === call.id) setView(r.data.call);
      // Both rang each other: the one that is on is theirs.
      else if (r.ok && r.data.call?.kind === 'go' && !r.data.call.ringing && r.data.call.other?.userId === call.other?.userId) return onMet(r.data.call);
      else if (r.ok) {
        const why = r.data.lastCall?.id === call.id ? r.data.lastCall.reason : null;
        return done.current(why === 'no-answer' || why === 'wrote' || why?.startsWith('later-') ? (why as HopEnd) : 'they-left');
      } else if (PREVIEW && !pretend) {
        // The preview has no one on the other end: they answer a moment after the ring.
        pretend = setTimeout(() => live && setView((v) => ({ ...v, ringing: false, answeredAt: new Date().toISOString() })), 2500);
      }
      timer = setTimeout(() => void poll(), POLL);
    };
    void poll();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      if (pretend) clearTimeout(pretend);
    };
  }, [ringing, call.id, session]);

  // In the preview the other person taps Ready a moment after you.
  useEffect(() => {
    if (!PREVIEW || !view.youReady || view.theyReady) return;
    const t = setTimeout(() => setView((v) => ({ ...v, theyReady: true })), 1200);
    return () => clearTimeout(t);
  }, [view.youReady, view.theyReady]);

  // Evidence for Report: the other picture, one small frame a second, kept only in memory for the last 10 seconds.
  useEffect(() => {
    if (!both || typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    const t = setInterval(() => {
      const v = document.querySelector<HTMLVideoElement>('video[data-now-tile="now-remote"]');
      if (!v || !v.videoWidth) return;
      canvas.width = 320;
      canvas.height = Math.round((320 * v.videoHeight) / v.videoWidth);
      canvas.getContext('2d')?.drawImage(v, 0, 0, canvas.width, canvas.height);
      try {
        frames.current = [...frames.current, canvas.toDataURL('image/jpeg', 0.6)].slice(-EVIDENCE);
      } catch {
        // A picture the browser won't let us read (never in a real call): nothing is kept.
      }
    }, 1000);
    return () => clearInterval(t);
  }, [both]);

  const ready = async () => {
    setView((v) => ({ ...v, youReady: true }));
    const r = await session.api.post<{ call: CallView }>(`/v1/now/calls/${call.id}/ready`);
    if (r.ok && !PREVIEW) setView(r.data.call);
  };
  const leave = async (how: 'next' | 'end' | 'block') => {
    if (how === 'block') await sendBlock(session, `/v1/now/calls/${call.id}/block`, other?.userId ?? null);
    else await session.api.post(`/v1/now/calls/${call.id}/${how}`);
    onDone(how);
  };
  const takeBreak = (on: boolean) => {
    setOnBreak(on);
    void session.api.post(`/v1/now/calls/${call.id}/break`, { on });
  };
  // What a YuhCheck choice does in this call (the pill handles Keep going, topics and games itself).
  const checkChoice = (c: CheckChoice) => {
    if (c === 'next') return void leave('next');
    if (c === 'take-break') return takeBreak(true);
    if (c === 'wrap-up') {
      // Both sides see the same countdown (the server keeps when it was chosen); nothing ends by itself. With no
      // connection it waits and goes when the connection comes back, saying so (YuhCheck improvements, 2026-12-23).
      setView((v) => ({ ...v, wrapUntil: new Date(Date.now() + CALLS.yuhcheck.wrapUp.minutes * 60_000).toISOString() }));
      void sendWhenBack(() => session.api.post<{ call: CallView }>(`/v1/now/calls/${call.id}/wrap`), { waiting: setWrapWaiting, alive: () => onCall.current, done: (d) => d.call && setView(d.call) });
      return;
    }
    // No always offers Block and Report where the person is looking; they do what their tiles do.
    if (c === 'block') return void leave('block');
    if (c === 'report') return setSheet('report');
    if (c === 'keep-up-end' && other) void session.queue('keep_up.started', snap.me?.userId ?? '', { creator: other.userId }, 'essential');
    if (c === 'keep-up-end' || c === 'end' || c === 'leave') return void leave('end');
  };
  const report = async () => {
    if (!reason) return;
    setSending(true);
    const r = await sendCallReport(session, `/v1/now/calls/${call.id}/report`, other?.userId ?? null, { reason, alsoBlock, frames: frames.current });
    setSending(false);
    if (r.ok) onDone('report');
    else setNotSent(r.message ?? w.t('common.somethingWrong'));
  };

  useOnCall(() => leave('end'), !floated);

  const corner = Math.round(Math.min(width, height) * 0.28);
  // On small screens your picture shares the middle; it steps aside while something there needs the room.
  const [checkShown, setCheckShown] = useState(false);
  // Never while the camera needs attention: "Camera blocked" and Try again always stay in view.
  const middleBusy = camera === 'on' && (!both || ringing || onBreak || Boolean(view.theyBreak) || videoOut || weakSoon !== null || Boolean(view.wrapUntil) || checkShown);
  // Your picture, small, mirrored like a mirror.
  const selfPicture = (
    <View style={{ width: corner, height: Math.round(corner * 1.33), borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder }} testID="now-self">
      {camera !== 'on' && camOn ? (
        <SelfCameraOff state={camera} roomy={corner >= SELF_ROOMY} onRetry={retryCamera} />
      ) : camOn && !onBreak && !videoOut ? (
        <VideoTile stream={outgoing} muted mirror={lens.mirror && !screen.sharing} whole={screen.sharing} soft={false} label={w.t(screen.sharing ? 'call.screen.yours' : 'now.yourPicture')} testID="now-local" />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityLabel={w.t('call.cameraOn')} testID="now-local-off">
          <Icon name="camera-off" color={cinema.inkSoft} />
        </View>
      )}
      {local ? <MediaDot /> : null}
    </View>
  );
  const phrases = phrasesFor(other?.languages ?? []);
  const captionLink = useMemo(() => channelLink(captionChannel, other?.userId ?? 'them'), [captionChannel, other?.userId]);
  const reactions = useCallReactions(captionLink, { me: 'you', nameOf: () => name });
  const reactFlags = pairFlags(snap.me?.country, [other?.country]);
  const captions = useLiveCaptions(captionLink, {
    on: captionsOn && both && !ringing && !onBreak,
    micOn,
    myLang: w.lang,
    // The preview has nobody on the other end: one of their phrasebook lines stands in for their words.
    preview: PREVIEW && phrases.lines[0] ? { text: phrases.lines[0], lang: phrases.lang } : null,
  });
  // Tips from YuhAssist (registers/calls.v1.json assistTips): only from the captions already on this phone, waiting in
  // the Phrases sheet with YuhShi's spark on its tile; off with tips or captions off, and on Lite.
  const assistTips = useAssistTips();
  const heard = useMemo(
    // The preview has nobody to talk to: YuhAssist's own food words stand in for a talk about food.
    () => [...captions.lines.map((l) => l.text), captions.mine, PREVIEW && captions.lines.length ? w.t('assist.tipWords.food') : ''].filter(Boolean),
    [captions.lines, captions.mine, w],
  );
  const callTip = useCallTip(heard, assistTips.on && captionsOn, (k) => w.t(k as WordKey));
  const sampleSrc = PREVIEW ? './demo-video.mp4' : undefined;

  if (floated) {
    return <CallWindow title={w.t('now.theirPicture', { name })} stream={remote} src={sampleSrc} soundOn={soundOn} micOn={micOn} onMic={() => setMicOn((v) => !v)} onLeave={() => void leave('end')} onOpen={() => setFloated(false)} since={floatSince} testID="now-window" />;
  }
  return (
    <Modal visible transparent={false} animationType={reduced ? 'none' : 'fade'} onRequestClose={() => void leave('end')} statusBarTranslucent>
      <KeyboardRoom style={{ backgroundColor: cinema.background }} testID="now-call" accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel={go ? w.t('go.callWith', { name }) : w.t('now.callWith', { name })}>
        {/* The clean pass-through standard (owner, 2026-12-11), the same as the ＋ camera: the picture fills the screen
            and the menus sit straight on it, white on dark glass in both themes, with soft scrims top and bottom. */}
        <OnVideo>
          {remote || sampleSrc ? (
            <VideoTile stream={remote} src={sampleSrc} muted={!soundOn} soft={!both || ringing || unsafe} whole={screen.theirs.size > 0} label={screen.theirs.size ? w.t('call.screen.theirs', { name }) : w.t('now.theirPicture', { name })} testID="now-remote" />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: edge }} testID="now-connecting">
              <Text variant="body.primary" color={cinema.ink}>{w.t('now.connecting')}</Text>
            </View>
          )}
          <PassThroughScrims />

          <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.sm, paddingHorizontal: edge, justifyContent: 'space-between' }} pointerEvents="box-none">
            {/* Top, as on the camera: End as the bare close at the start; who they are (name and country, never
                gender) and Keep up as the same pill as Add sound. Keep up shows once both pictures are clear (owner,
                2026-12-10), private; it moves under the name only when there is no room, so the name is never cut. */}
            <PassThroughBar
              start={<RailButton icon="close" size={iconSize.md + 4} accessibilityLabel={ringing ? w.t('go.cancel') : go ? w.t('call.leave') : w.t('now.end')} onPress={() => void leave('end')} testID="now-end" />}
              end={other && both && !go ? <KeepUpPill userId={other.userId} name={name} testID="now-keep-up" /> : undefined}
            >
              <PassThroughPill
                leading={other?.country ? <Flag code={other.country} size={iconSize.sm} /> : undefined}
                label={name}
                detail={other?.country ? w.country(other.country) : undefined}
                testID="now-who"
              />
            </PassThroughBar>

            {/* The middle: what is happening (softened start, ringing, a break) and YuhCheck, in its own scrolling space,
                so nothing in it can push Leave, Report, Block, Mic, Camera or Sound off the screen. With little room
                (small phones, 200% text) your small picture moves up here, beside it. */}
            <View style={{ flex: 1, minHeight: 0, flexDirection: 'row', alignItems: 'stretch', gap: space.sm, marginVertical: space.sm }} pointerEvents="box-none">
              <KeyboardScroll style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: space.sm }} showsVerticalScrollIndicator={false} testID="call-middle">
                {!both ? (
                  <View style={{ alignItems: 'center', gap: space.sm, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder, borderRadius: parts.card.radius, padding: space.lg, alignSelf: 'center', maxWidth: 420 }} testID="now-soft">
                    <Icon name="hide" color={cinema.ink} />
                    <Text variant="body.primary" color={cinema.ink} style={{ textAlign: 'center' }}>{view.youReady ? w.t('now.waitingForThem', { name }) : w.t('now.softStart')}</Text>
                    {!view.youReady ? <Button fullWidth icon="show" label={w.t('now.ready')} onPress={() => void ready()} testID="now-ready" /> : null}
                  </View>
                ) : ringing ? (
                  <CallCard icon="video" title={w.t('go.calling', { name })} line={w.t('go.callingLine')} testID="go-ringing" />
                ) : onBreak ? (
                  <CallCard icon="pause" title={w.t('call.breakTitle')} line={w.t('call.breakLine')} testID="call-break">
                    <PassThroughPill icon="play" label={w.t('call.back')} onPress={() => takeBreak(false)} testID="call-break-back" />
                  </CallCard>
                ) : (
                  // The middle of the screen: notes about the call, then YuhCheck, never over the tools above or below.
                  <View style={{ gap: space.sm, alignItems: 'center' }} pointerEvents="box-none">
                    <ScreenLine mine={screen.sharing} names={screen.theirs.size ? [name] : []} onStop={screen.stop} />
                    {screenNote ? <PassThroughPill icon="share" label={w.t('call.screen.none')} testID="call-screen-none" /> : null}
                    {view.theyBreak ? <PassThroughPill icon="pause" label={w.t('call.theyBreak', { name })} testID="call-they-break" /> : null}
                    {moving ? <PassThroughPill icon="synced" label={w.t('call.moveOpen')} onPress={() => void move()} accessibilityLabel={`${w.t('call.moveOpen')}. ${w.t('common.cancel')}`} testID="call-moving" /> : null}
                    {weakSoon !== null ? (
                      <PassThroughPill icon="weak-connection" label={weakSide === 'you' ? w.t('call.weakSoon', { seconds: weakSoon }) : w.t('call.weakSoonThem', { name, seconds: weakSoon })} testID="call-weak-soon" />
                    ) : null}
                    {weakSoon !== null ? (
                      <PassThroughPill icon="video" label={w.t('call.keepVideo')} accessibilityLabel={w.t('call.keepVideoLabel')} onPress={() => void keepVideo()} testID="call-keep-video" />
                    ) : null}
                    {soundOnly ? (
                      <PassThroughPill icon="weak-connection" label={weakSide === 'you' ? w.t('call.weakOn') : w.t('call.weakOnThem', { name })} testID="call-weak-on" />
                    ) : null}
                    {weakSide === 'you' && weakAt !== null ? (
                      <PassThroughPill icon="video" label={w.t('call.videoAgain')} accessibilityLabel={w.t('call.videoAgainLabel')} onPress={() => void tellWeak(false)} testID="call-video-again" />
                    ) : null}
                    {videoOut && !soundOnly ? <PassThroughPill icon="camera-off" label={w.t('go.videoUsed')} testID="go-video-used" /> : null}
                {rec.on ? <PassThroughPill icon="live" label={w.t('drops.recording')} accessibilityLabel={w.t(rec.can ? 'drops.recordingLabel' : 'drops.cantRecord')} detail={rec.can ? undefined : w.t('drops.cantRecord')} testID="call-recording" /> : null}
                {!go && !rec.on && !rec.stopped && rec.state?.otherWants && !rec.state.youWant ? (
                  <PassThroughPill icon="live" label={w.t('drops.theyWant', { name })} onPress={() => void rec.toggle(true)} testID="call-record-asked" />
                ) : null}
                {view.wrapUntil ? <WrapNote until={view.wrapUntil} waiting={wrapWaiting} /> : null}
                    <CallCheck kind={go ? 'go' : 'hop'} since={since} deferred={sheet !== null || !both || ringing || onBreak || camera === 'asking'} onChoice={checkChoice} onShown={setCheckShown} />
                  </View>
                )}
                {/* Live captions sit at the foot of the middle, in its scrolling space, so at any text size they never push
                    the tools off the screen. */}
                {captionsOn && both && !ringing && !onBreak ? (
                  <View style={{ flex: 1, justifyContent: 'flex-end' }} pointerEvents="box-none">
                    <CallCaptions state={captions.state} lines={captions.lines} nameOf={() => name} />
                  </View>
                ) : null}
              </KeyboardScroll>
              {compact && !middleBusy ? <View style={{ justifyContent: 'center' }}>{selfPicture}</View> : null}
              <CallReactions shown={reactions.shown} me="you" nameOf={() => name} flagsOf={(id) => (id === 'you' ? reactFlags : [...reactFlags].reverse())} />
            </View>

            <View style={{ gap: compact ? space.sm : space.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.sm }}>
                {/* Your microphone, your camera and the call's sound: always one tap away, beside your picture. */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, flexShrink: 1 }} testID="call-toggles">
                  <PassThroughTile icon={micOn ? 'audio' : 'mic-off'} label={w.t('call.mic')} accessibilityLabel={w.t(micOn ? 'call.micOff' : 'call.micOn')} onPress={() => setMicOn((v) => !v)} compactIcon testID="call-mic" />
                  <PassThroughTile icon={camOn ? 'video' : 'camera-off'} label={w.t('call.camera')} accessibilityLabel={w.t(camOn ? 'call.cameraOff' : 'call.cameraOn')} onPress={toggleCamera} compactIcon testID="call-camera" />
                  <PassThroughTile icon={soundOn ? 'sound' : 'sound-off'} label={w.t('call.sound')} accessibilityLabel={w.t(soundOn ? 'call.soundOff' : 'call.soundOn')} onPress={() => setSoundOn((v) => !v)} compactIcon testID="call-sound" />
                </View>
                {compact ? null : selfPicture}
              </View>
              {/* Bottom, as on the camera: glass tiles with the word under them, all the same plain glass; Next, the main one, has its word bold. */}
              <PassThroughTools testID="now-tools">
                <PassThroughTile icon="report" label={w.t('now.report')} accessibilityLabel={w.t('now.reportLabel', { name })} onPress={() => setSheet('report')} compactIcon testID="now-report" />
                <PassThroughTile icon="block" label={w.t('now.block')} accessibilityLabel={w.t('now.blockLabel', { name })} onPress={() => void leave('block')} compactIcon testID="now-block" />
                {/* On phones (under 600 CSS px, any text size) Lenses, Record together and Small player share one More tile, so
                    the call's tools never add a row and the check-ins keep their place (rule 63). */}
                {foldTools ? (
                  <PassThroughTile icon="more" label={w.t('video.rail.more')} accessibilityLabel={w.t(recordTile ? 'drops.moreLabel' : 'lens.call.more')} onPress={() => setSheet('more')} compactIcon testID="now-more" />
                ) : (
                  <PassThroughTile icon="picture-in-picture" label={w.t('float.small')} onPress={() => setFloated(true)} compactIcon testID="now-small" />
                )}
                {foldTools ? null : <PassThroughTile icon="rail-react" label={w.t('call.react')} accessibilityLabel={w.t('call.react.label')} onPress={() => setSheet('react')} compactIcon testID="call-react" />}
                {foldTools ? null : <LensTile lens={lens} onPress={() => setSheet('lens')} />}
                <View>
                  <PassThroughTile icon="phrasebook" label={w.t('now.phrases')} accessibilityLabel={callTip.unread ? w.t('now.phrasesNewTip') : undefined} onPress={() => { callTip.read(); setSheet('phrases'); }} compactIcon testID="now-phrases" />
                  {callTip.unread ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, end: 0 }}><NewSpark testID="now-tip-new" /></View> : null}
                </View>
                <PassThroughTile icon="captions" label={w.t('call.captions')} accessibilityLabel={w.t(captionsOn ? 'call.captionsOff' : 'call.captionsOn')} onPress={() => setCaptionsOn((v) => !v)} compactIcon testID="call-captions" />
                {canMove && !foldTools ? <PassThroughTile icon="synced" label={w.t('call.move')} accessibilityLabel={w.t('call.moveLabel')} onPress={() => void move()} compactIcon testID="call-move" /> : null}
                {screen.can && !foldTools ? <ScreenTile sharing={screen.sharing} onPress={() => (screen.sharing ? screen.stop() : setSheet('screen'))} /> : null}
                {recordTile && !foldTools ? (
                  <PassThroughTile
                    icon="live"
                    label={w.t(rec.on ? 'drops.stop' : go ? 'drops.record' : rec.state?.youWant ? 'drops.waitingForThem' : 'drops.recordTogether', { name })}
                    accessibilityLabel={w.t(rec.on ? 'drops.stop' : go ? 'drops.recordLabel' : rec.state?.youWant ? 'drops.waitingForThem' : 'drops.recordTogetherLabel', { name })}
                    onPress={() => void rec.toggle(!(rec.on || rec.state?.youWant))}
                    compactIcon
                    testID="call-record"
                  />
                ) : null}
                {go ? null : <PassThroughTile icon="skip-forward" main label={w.t('now.next')} onPress={() => void leave('next')} compactIcon testID="now-next" />}
              </PassThroughTools>
            </View>
          </View>
        </OnVideo>

        <AppSheet open={sheet === 'more'} title={w.t('video.rail.more')} onClose={() => setSheet(null)} testID="now-more-sheet">
          <MenuGroup>
            {canMove ? <Row icon="synced" title={w.t('call.move')} detail={w.t('call.moveLabel')} onPress={() => void move()} testID="call-move" /> : null}
            {lens.can ? <Row icon="fusion" title={w.t('lens.title')} detail={w.t('lens.call.label')} onPress={() => setSheet('lens')} testID="call-lens" /> : null}
            <Row icon="rail-react" title={w.t('call.react')} detail={w.t('call.react.label')} onPress={() => setSheet('react')} testID="call-react" />
            {recordTile ? <Row icon="live" title={w.t(recordWords, { name })} detail={w.t(rec.on ? 'drops.recordingLabel' : go ? 'drops.recordLabel' : rec.state?.youWant ? 'drops.waitingForThem' : 'drops.recordTogetherLabel', { name })} onPress={() => { setSheet(null); void rec.toggle(!(rec.on || rec.state?.youWant)); }} testID="call-record" /> : null}
            <Row icon="picture-in-picture" title={w.t('float.small')} detail={w.t('float.smallCall')} onPress={() => { setSheet(null); setFloated(true); }} testID="now-small" />
            {screen.can ? <Row icon="share" title={w.t(screen.sharing ? 'call.screen.stop' : 'call.screen.show')} detail={w.t(screen.sharing ? 'call.screen.stopLabel' : 'call.screen.showLabel')} onPress={() => { if (screen.sharing) { setSheet(null); screen.stop(); } else setSheet('screen'); }} testID="call-screen" /> : null}
          </MenuGroup>
        </AppSheet>
        <ReactSheet open={sheet === 'react'} onClose={() => setSheet(null)} onPick={reactions.send} flags={reactFlags} />
        <ScreenSheet
          open={sheet === 'screen'}
          who={name}
          onClose={() => setSheet(null)}
          onGo={() => void screen.start().then((ok) => {
            setScreenNote(!ok);
            if (!ok) setTimeout(() => setScreenNote(false), promptMs);
          })}
        />

        <LensSheet lens={lens} open={sheet === 'lens'} onClose={() => setSheet(null)} />
        <AppSheet
          open={sheet === 'report'}
          title={w.t('now.reportTitle', { name })}
          onClose={() => {
            setSheet(null);
            // After the nudity check stepped in, closing Report ends the call.
            if (unsafe) void leave('end');
          }}
          testID="now-report-sheet"
        >
          <View style={{ gap: space.md }}>
            {unsafe ? <Text variant="body.primary" accessibilityLiveRegion="polite" testID="now-nudity-note">{w.t('nudity.blurred')}</Text> : null}
            <Text variant="body.secondary" tone="secondary">{w.tn('now.evidenceNote', EVIDENCE)}</Text>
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
            <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'now-report-reason' })]} loading={sending} onPress={() => void report()} testID="now-report-send" />
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'phrases'} title={w.t('now.phrasesTitle', { language: languageName(phrases.lang, w.lang) })} onClose={() => setSheet(null)} testID="now-phrases-sheet">
          <KeyboardScroll contentContainerStyle={{ gap: space.xs }}>
            {callTip.tip ? (
              <View style={{ gap: space.xxs, paddingVertical: space.sm }} accessibilityLiveRegion="polite" testID="now-tip">
                <Text variant="meta.footnote" tone="secondary">{w.t('assist.tipsMade')}</Text>
                <Text variant="label.control">{w.t(callTip.tip as WordKey)}</Text>
                <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" label={w.t('assist.tipsOff')} onPress={() => assistTips.set(false)} testID="now-tip-off" /></View>
              </View>
            ) : null}
            {phrases.lines.map((line, i) => (
              <Phrase key={i} line={line} lang={phrases.lang} meaning={w.t(`now.phrase.${NOW.phrasebook.ids[i]}` as WordKey)} />
            ))}
            <Text variant="meta.footnote" tone="secondary">{w.t('now.phrasesHear')}</Text>
          </KeyboardScroll>
        </AppSheet>
        <OverCall />
      </KeyboardRoom>
    </Modal>
  );
}

/** One phrase: tap to hear it, in the other person's language, with what it means in yours. */
function Phrase({ line, lang, meaning }: { line: string; lang: string; meaning: string }): ReactNode {
  const { colors } = useTheme();
  // The phrase keeps its own direction inside an Arabic screen (and the other way round).
  const dir = { writingDirection: lang === 'ar' ? 'rtl' : 'ltr', textAlign: lang === 'ar' ? 'right' : 'left' } as const;
  const say = () => {
    if (Platform.OS !== 'web' || typeof speechSynthesis === 'undefined') return;
    const u = new SpeechSynthesisUtterance(line);
    u.lang = lang;
    speechSynthesis.speak(u);
  };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${line}. ${meaning}`} onPress={say} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}>
      <Icon name="pronounce" color={colors.brand.text} />
      <View style={{ flex: 1 }}>
        <Text variant="label.control" style={dir} {...({ lang } as object)}>{line}</Text>
        <Text variant="meta.footnote" tone="secondary">{meaning}</Text>
      </View>
    </Pressable>
  );
}

/** Below this width the small picture of you shows only the short words; the full line is still read out. */
export const SELF_ROOMY = 150;
/** Narrower than this a tile has no room for words at all. */
const SELF_WORDS = 80;

/**
 * Your small picture when the camera is not on (owner, 2026-12-11, "Ok" to: say the camera was blocked and offer Try
 * again, like the ＋ camera does). Blocked: says so and offers Try again (Open Settings on phones, where the app cannot
 * ask twice); no camera, or one busy in another app: says so and offers Try again. Roomy tiles (tablets, computers)
 * also show what to do; small ones read it out.
 */
export function SelfCameraOff({ state, roomy, onRetry }: { state: 'asking' | 'off' | 'none' | 'quiet'; roomy: boolean; onRetry: () => void }) {
  const { w } = useApp();
  const cinema = cinemaFor('dark');
  const title = state === 'asking' ? w.t('now.cameraAsking') : state === 'off' ? w.t('now.cameraBlocked') : state === 'quiet' ? w.t('perm.self.quiet') : w.t('now.noCamera');
  const line = state === 'off' ? w.t('now.cameraBlockedLine') : state === 'none' ? w.t('now.noCameraLine') : null;
  const settings = state === 'off' && canOpenSettings;
  const action = w.t(settings ? 'create.openSettings' : state === 'quiet' ? 'perm.self.turnOn' : 'create.tryAgain');
  const press = settings ? openSettings : onRetry;
  // On a small screen at very large text the tile has no room for words: the icon alone, the whole tile the button, everything read out.
  const { width, height } = useWindowDimensions();
  const [room, setRoom] = useState(Math.round(Math.min(width, height) * 0.28));
  const measure = (e: LayoutChangeEvent) => setRoom((was) => e.nativeEvent.layout.width || was);
  if (room > 0 && room < SELF_WORDS) {
    const said = line ? `${title}. ${line}` : title;
    return (
      <View style={{ flex: 1 }} onLayout={measure} testID={`now-camera-${state}`}>
        <Pressable accessible accessibilityRole={state === 'asking' ? 'image' : 'button'} accessibilityLabel={state === 'asking' ? said : `${said}. ${action}`} disabled={state === 'asking'} onPress={press} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} testID={state === 'asking' ? undefined : 'now-camera-retry'}>
          <Icon name="camera-off" color={cinema.ink} />
        </Pressable>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xxs, padding: space.xs }} onLayout={measure} testID={`now-camera-${state}`}>
      <View accessible accessibilityLabel={line ? `${title}. ${line}` : title} style={{ alignItems: 'center', gap: space.xxs }}>
        <Icon name="camera-off" color={cinema.inkSoft} />
        <Text variant="meta.footnote" color={cinema.ink} style={{ textAlign: 'center', fontWeight: '600' }}>{title}</Text>
        {line && roomy ? <Text variant="meta.footnote" color={cinema.inkSoft} style={{ textAlign: 'center' }}>{line}</Text> : null}
      </View>
      {state === 'asking' ? null : (
        <PassThroughPill label={action} onPress={press} testID="now-camera-retry" />
      )}
    </View>
  );
}

/** A glass card in the middle of a call (ringing, your break): never over the tools above or below it. */
export function CallCard({ icon, title, line, children, testID }: { icon: IconName; title: string; line?: string; children?: ReactNode; testID: string }) {
  const cinema = cinemaFor('dark');
  return (
    <View style={{ alignItems: 'center', gap: space.sm, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder, borderRadius: parts.card.radius, padding: space.lg, alignSelf: 'center', maxWidth: parts.yuhCheck.maxWidth }} accessibilityLiveRegion="polite" testID={testID}>
      <Icon name={icon} color={cinema.ink} />
      <Text variant="body.primary" color={cinema.ink} style={{ textAlign: 'center', fontWeight: '600' }}>{title}</Text>
      {line ? <Text variant="meta.footnote" color={cinema.inkSoft} style={{ textAlign: 'center' }}>{line}</Text> : null}
      {children}
    </View>
  );
}

/**
 * Wrap Up in 5 Minutes: a quiet countdown both people see; when it reaches the end it goes, and the call goes on.
 * Screen readers hear it only at 1 minute left and at the end, never every second (YuhCheck improvements,
 * 2026-12-23). `waiting`: chosen with no connection, it says so until it reaches the other side.
 */
export function WrapNote({ until, waiting = false }: { until: string; waiting?: boolean }) {
  const { w } = useApp();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // Never more than the choice's 5 minutes, whatever the clocks on the two sides say.
  const left = Math.min(CALLS.yuhcheck.wrapUp.minutes, Math.ceil((Date.parse(until) - now) / 60_000));
  const said = useRef<number | null>(null);
  useEffect(() => {
    const at = Math.max(0, left);
    if (said.current === at || !readWrapAt(at)) return;
    said.current = at;
    AccessibilityInfo.announceForAccessibility?.(w.t(at === 0 ? 'yuhcheck.wrapEnded' : 'yuhcheck.wrapRead'));
  }, [left, w]);
  if (left <= 0) return null;
  return <PassThroughPill icon="timer" label={w.t('call.wrapping', { minutes: left })} detail={waiting ? w.t('yuhcheck.waiting') : undefined} accessibilityLabel={w.t('call.wrapLabel', { minutes: left })} testID="call-wrap" />;
}
