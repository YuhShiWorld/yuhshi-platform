import { PrivateNote } from '../components/PrivateNote';
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { DropsSide } from '../components/Drops';
import { PaidLabel } from '../components/PaidLabel';
import { openDrop } from '../drops';
import { holdZone, startHoldSeek } from '../hold-seek';
import { useWritingBar } from '../typing';
import { ActivityIndicator, Animated, Image, Linking, PanResponder, type GestureResponderEvent, PixelRatio, Platform, Pressable, ScrollView, Share, Switch, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import { follower, setListening, useFeed, useFollowed, useListening, type Stream } from '../video-follow';
import { useEvenVolume, type Level } from '../even-volume';
import { allowSound, onSoundAllowed, onSoundRefused, soundAllowed } from '../sound-first';
import { newId } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { isolate } from '../text-breaks';
import type { YarnReplyWho } from '@yuhshi/registers/chat';
import { countries } from '@yuhshi/registers';
import { formatsFor, lengthProblem, video, videoFormat, type Captions, type VideoFormatId } from '@yuhshi/registers/video';
import { wordStrength, type Levels } from '@yuhshi/registers/engagement';
import { borderWidth, brand, cinemaDark, control, gradients, iconSize, motion, neutral, parts, promptMs, radius, space, toCssGradient, touchTarget, typeScale } from '@yuhshi/tokens';
import { announcePlayback, ProgressSpark, useScreenReader, useOnVideoShadow, BrightPicture, IconButton, Avatar, threadHue, EngagementWord, engagementTint, Mineral, gestureEnd, useInputKind, Banner, Button, Card, Check, Choice, Flag, GlassButton, handleText, Icon, OnVideo, PersonName, PlayPill, PassThroughPill, PlayPrompt, PlayPulse, PlayResting, PlayWaiting, type PromptCue, RailButton, ReactionSeal, type SealCue, Row, Skeleton, Text, TextField, useCinema, useSpacing, useTheme, Waiting, type CinemaColors, type IconName, type PlayCue, type PlayPillValue, type SearchChip, SearchChips, KeyboardScroll, keyboardHeight, move, moveCss, MenuGroup } from '@yuhshi/ui';
import { useStage } from '../stage';
import { NextUp as NextIn, StillWatching, useAutoNext } from '../components/AutoNext';
import { stillHere } from '../auto-next';
import { AmbientGlow, applyVolume, ControlsCircle, fixedVolume, levelOf, Locked, Timed, usePlayerState, type CircleAim, type Handle } from './watch-tools';
import { useReducedMotion } from '../reduced-motion';
import { pieceCount, sendInPieces, sendsInPieces } from '../upload-pieces';
import { ThumbnailPicker, thumbnailPayload, type ThumbnailChoice } from '../components/Thumbnail';
import { aspectOf } from '../video-length';
import { TranslatedLine, TranslationSheet, openLanguageSettings } from '../components/Translation';
import { CaptionEditor, CaptionLanguageChoice, CaptionLines, captionCount, useFileSource } from './captions';
import { SaveVideoButton, useAuthHeaders } from '../components/TurnMedia';
import { GiftSendBar, GiftsSheetBody } from '../components/GiftsSheet';
import type { Gift } from '@yuhshi/registers/gifts';
import { canSaveVideo, saveVideo } from '../save/save-video';
import type { EndKind } from '../create/video/paint';
import { DuetNote, DuetRows, DuetSwitch, DuetWith, mayAllowDuets } from '../components/DuetParts';
import type { DuetWithView } from '../duet-bus';
import { useSaveRing } from '../save/use-save-ring';
import { savePhoto } from '../save/save';
import { CardFill, TextCard, TextCardWords, type TextCardValue } from '../components/TextCard';
import { useMentionProblem } from '../components/Mentions';
import { canShareOut, makeShareFiles, shareOut } from '../save/share-out';
import { connectAccount, disconnectAccount, finished, postDirect, useDirectPosts, useShareLinks, type DirectPost, type ShareLink, type TikTokCreator } from '../share-direct';
import { accountName, directFor, partsFor, platformsFor, type AccountId } from '@yuhshi/registers/platforms';
import { useApp } from '../context';
import { copyText } from '../copy-text';
import { openOutside } from '../outside';
import { FromYuhShi } from '../components/FromYuhShi';
import { AdGlint, useBreak } from '../components/AdGlint';
import { AdSlot } from '../components/AdSlot';
import { bringToPeople } from '../bring';
import { EarnFromAds, InstreamBreak } from '../components/AdKinds';
import { ads as ADS, adSpots } from '@yuhshi/registers/ads';
import { currentMini, setMini, type MiniItem } from '../mini-player';
import { hasFloatWindow, openFloatWindow } from '../float-window';
import { ringStep } from './VolumeRing';
import { KeepUpPill, KeepUpUndo, useKeepUpToggle } from '../components/KeepUp';
import { TitleLine, VideoDetails } from '../components/VideoDetails';
import { AppSheet } from '../components/AppSheet';
import { RaisedControls } from '../components/RaisedControls';
import { AskSheet, WhoSheet, type YarnAsk } from '../components/YarnReplies';
import { ReportForm } from '../components/Report';
import { BarPlain, BarVideo, Bell, Padded, Page, Section, useBarOverVideo } from '../components/Chrome';
import { useUnread } from '../dots';
import { editVideo, videoEditorAvailable } from '../create/video/host';
import { mbPerMinute, playPlan, type Copies, type Quality } from '../video-data';
import { secondsOf } from '../video-length';
import { addDownload, bytesUsed, downloadsSupported, listDownloads, readDownload, removeDownload, tidyDownloads, type Download } from '../downloads';
import { canMeet } from './Yuhshi';
import { TabHome } from './TabHome';
import type { Navigate } from './Shell';
import { StillImage } from '../components/Still';
import { requestCreate, requestWatch, peekPreparedPost, releasePreparedPost, setViewer, takeSaverTip, useWatchRequests, type WatchRequest } from '../viewer-bus';
import { addTags, HashtagNotice, HashtagsField, withTopic, type Tag } from '../components/Hashtags';
import { TopicPicker } from '../components/Topics';
import { UndoBar, useUndo } from '../components/Undo';
import { BulkEdit, MineWords } from './MineEdit';
import { ExceptButton } from '../components/Except';
import { SaveToSheet } from '../components/Lists';
import { nudgeLaterOffline } from '../later-offline';
import { KeptSafely } from '../components/KeptSafely';
import { Comments, CommentsSheet, type CommentsVideo } from '../components/Comments';
import { edits } from '@yuhshi/registers/edits';
import { forgetClips } from '../create/camera/clips';
import { hashtagsIn, topicName } from '@yuhshi/registers/topics';
import { blocking, type SoundSection } from '@yuhshi/registers/rights';
import { keepPosition, readPositions, RESUME, resumeAt } from '../resume';
import { ScrubPreview, timeOf } from '../video-ahead';
import { Playing } from '../playing';
import { DeckSeat, useDeck, VideoDeck } from '../video-deck';
import { buzz } from '../haptics';
import { openYarns } from '../yarns';
import { watchPub } from '../calls/pub';
import { yarnRingColors, type YarnRingState } from '@yuhshi/ui';
import { YARNS_NOW, yarnPeople } from '../home';
import { need, needChoice, needOnline } from '../needs';

/**
 * YuhGlints and YuhYarns in Discover (Master Blueprint L28; registers/video.v1.json). Videos come in sets. Since
 * 2026-12-23 (owner, rule "auto-next") the next video and the next set start by themselves, and "Still watching?"
 * pauses a video nobody is touching; before that nothing played next by itself. Data Saver is the default: on mobile
 * data a video waits for a tap with its size said. Reactions and Keep up with are private and go through the outbox,
 * so they work offline; watching and posting need a connection and say so.
 */
// Moving to another video takes the old one off the page; the browser then refuses a play() it had not finished. That
// is expected, not a fault, so it is not left as an unhandled error (web only, play() interruptions only).
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { name?: string; message?: string } | undefined;
    if (r?.name === 'AbortError' && /play\(\)/.test(r.message ?? '')) e.preventDefault();
  });
}

type Format = 'glints' | 'yarns' | 'sagas' | 'lessons';
type Creator = { userId: string; username: string | null; displayName: string | null; country: string | null; nameScript?: string | null; changedName?: boolean; previousUsername?: string | null; pronunciation?: boolean };
export type Item = {
  id: string;
  format: Format;
  seconds: number;
  aspect: number;
  title: string | null;
  description: string | null;
  country: string | null;
  creator: Creator | null;
  copies: Copies;
  /** It can follow the connection, and be listened to alone (video-follow.ts). */
  stream?: Stream | null;
  /** A text YuhYarn (MVP2 decision 5): its words and colour card, drawn here; there is no file to play. */
  card?: TextCardValue | null;
  comments: 'everyone' | 'connected' | 'off';
  /** What everyone sees in place of numbers: the YuhLike, YuhComment and YuhDate words and the YuhViews mineral (owner, 2026-12-11). */
  engagement?: Levels | null;
  mine?: { reaction: string | null; keepingUp: boolean; listed?: boolean };
  /** Even volume: how loud it is and the turn-down every player applies. */
  loudness?: Level | null;
  /** Captions in up to two languages (registers/video.v1.json captions). */
  captions?: Captions | null;
  /** Save to phone: whether the creator lets people save it (off by default). */
  saveable?: boolean;
  /** A small still from the video, shown under Data Saver before it plays. */
  still?: { bytes: number } | null;
  /** A thumbnail chosen in YuhStudio, or made from its best frame (shown on cards). */
  thumb?: boolean;
  /** Your own videos only: private totals, each from 5 (owner, 2026-12-08). Others never receive them. */
  totals?: { reactions: number | null; comments: number | null; commentPeople?: number | null; shares: number | null; saves: number | null; views?: number | null };
  /** When it was posted (YuhDate) and the language it is in. */
  postedAt?: string | null;
  language?: string | null;
  /** @mentions in the title and description that open someone for this viewer (owner, 2026-12-09). */
  links?: Record<string, string>;
  /** The business that paid for it (YuhCampaign): said wherever the video is. */
  paidBy?: string;
  /** Its public address on yuhshi.com. */
  code?: string;
  link?: string;
  /** Everyone can open that address, and it stays. */
  linkOpen?: boolean;
  /** YuhTopic and hashtags (owner, 2026-12-09). */
  topic?: string | null;
  hashtags?: string[];
  /** The creator's own translations of the title and description, per language. */
  translations?: Record<string, { title: string | null; description: string | null; by: 'creator' }>;
  /** YuhBits (owner, 2026-12-08): the parts of a longer YuhGlint or YuhYarn, as times in its one video; null for one part. */
  bits?: { start: number; end: number }[] | null;
  /** Where it was cut from (YuhCut): the call kind, the countries in it and the drop's code while it is visible. */
  source?: { kind: 'yuhhop' | 'yuhpub' | 'yuhgo' | 'g-yuhgo' | 'yuhduet'; countries: string[]; dropCode: string | null } | null;
  /** Its creator lets people make YuhDuets with it; on a YuhDuet, whose video came first (registers/duets.v1.json). */
  duets?: boolean;
  duet?: DuetWithView | null;
};
type SetView = { format: Format; kind: string; size: number; items: Item[]; countries: number; complete: boolean; links?: Record<string, string> };
type SetKind = 'fresh' | 'country' | 'different' | 'keep-up' | 'from' | 'topic' | 'spotlight' | 'one';
const FORMATS: Format[] = ['glints', 'yarns', 'sagas', 'lessons'];
/** The longest a chosen video can be in any open category (YuhSagas: 60 minutes). */
const LONGEST_SECONDS = Math.max(...FORMATS.map((f) => videoFormat(f).maxSeconds));
const REACTIONS = video.reactions.kinds as readonly string[];

/** "YuhGlints (Short Videos)": the name never translated, the plain word in the person's language (L1). */
export function formatName(w: ReturnType<typeof useApp>['w'], f: Format, plain = true): string {
  const name = videoFormat(f).name;
  return plain ? `${name} (${w.t(`video.plain.${f}` as WordKey)})` : name;
}

function nameOf(c: Creator | null | undefined, fallback: string): string {
  return c?.displayName ?? c?.username ?? fallback;
}

// Reactions (owner, 2026-12-09): 18 from the register, each with its own icon; quick picks first, More reactions grouped.
export const REACTION_ICONS: Record<string, IconName> = Object.fromEntries(video.reactions.list.map((r) => [r.id, r.icon as IconName]));
type Sheet = 'react' | 'talk' | 'gift' | 'share' | 'save' | 'more' | 'report' | 'details' | 'captions' | 'guide' | null;

/** Discover's sides (NEW UPDATE, owner 2026-12-18): Drops, Glints (upright and square videos) and Watch (wide ones). */
type Side = 'drops' | 'glints' | 'watch';
const SIDES: Side[] = ['drops', 'glints', 'watch'];
type Place = { set: SetView | null; at: number; busy: boolean; problem: string | null };
const EMPTY_PLACE: Place = { set: null, at: 0, busy: false, problem: null };
type StripPerson = { userId: string; displayName: string | null; username: string | null; seen?: boolean; live?: string | null };

/**
 * Discover (owner, 2026-12-08, YuhShi 2.0): the first button of the bottom bar. At the top, the title with YuhMarket and
 * the search circle, the Drops · Glints switch (opens on Glints until drops exist in the country, then on Drops and the
 * last choice) and the YuhYarns strip
 * (Your YuhYarn first, then the people you keep up with). Below them the set plays in a rounded card; on short screens or
 * with very large text the top lies over the video instead, so the video keeps its room. Double tap hides everything,
 * the top included. The set still ends and nothing plays on by itself; while it plays, Discover in the bar becomes
 * End Set.
 */
export function DiscoverHome({ nav, active, onBack }: { nav: Navigate; active: boolean; onBack?: () => void }) {
  const cinema = useCinema();
  const { w, session, snap, country, prefs, setPrefs } = useApp();
  const { edge } = useSpacing();
  const { height } = useWindowDimensions();
  // Discover opens on Drops only once drops exist in this country (owner, 2026-12-10); until then on Glints, playing at
  // once. A side chosen during this visit is kept; the remembered side applies once drops exist.
  const [dropsHere, setDropsHere] = useState(false);
  const [picked, setPicked] = useState<Side | null>(null);
  useEffect(() => {
    let live = true;
    void session.api.get<{ available: boolean }>(`/v1/drops/available?country=${country ?? ''}`).then((r) => {
      if (live) setDropsHere(r.ok && r.data.available === true);
    });
    return () => {
      live = false;
    };
  }, [session, country]);
  // A new person's first Discover alternates between Glints and Watch (NEW UPDATE: equal exposure), the same each time
  // for that person until they choose; the remembered side applies after that.
  const firstSide: Side = (snap.me?.userId ?? '').split('').reduce((n, c) => n + c.charCodeAt(0), 0) % 2 === 0 ? 'glints' : 'watch';
  const remembered = prefs.discoverSide === 'drops' && !dropsHere ? null : (prefs.discoverSide ?? null);
  const side: Side = picked ?? remembered ?? (dropsHere ? 'drops' : firstSide);
  const sideRef = useRef<Side>(side);
  sideRef.current = side;
  const chooseSide = useCallback(
    (s: Side) => {
      // Moving between Glints and Watch starts that side afresh: the two never share a set.
      if (s !== sideRef.current) setPlace(EMPTY_PLACE);
      sideRef.current = s;
      setPicked(s);
      void setPrefs({ discoverSide: s });
    },
    [setPrefs],
  );
  const [place, setPlace] = useState<Place>(EMPTY_PLACE);
  const [pick, setPick] = useState<string | null>(null);
  const [shown, setShown] = useState(true);
  const [strip, setStrip] = useState<StripPerson[] | null>(null);
  const offline = snap.connection === 'offline';
  // Short screens (small phones in landscape, browser zoom) and very large text: the top lies over the video.
  const overlay = height < 700 || PixelRatio.getFontScale() > 1.6;
  const update = useCallback((p: Partial<Place>) => setPlace((old) => ({ ...old, ...p })), []);

  // The newest request wins: a set that arrives after you asked for another (your own videos, a country, Keep Ups,
  // someone's YuhYarns) is dropped instead of replacing it.
  const latest = useRef(0);
  const load = useCallback(
    async (kind: SetKind, opts: { where?: string; creator?: string; format?: Format; topics?: string[]; video?: string; source?: string; shape?: Shape } = {}) => {
      const mine = ++latest.current;
      update({ busy: true, problem: null });
      const format = opts.format ?? 'glints';
      // Glints never reaches a wide video, and Watch never an upright one (NEW UPDATE, owner 2026-12-18).
      if (!opts.shape && format === 'glints') opts = { ...opts, shape: sideRef.current === 'watch' ? 'wide' : 'vertical' };
      const r = await session.api.get<{ set: SetView }>(`/v1/videos/sets?format=${format}&kind=${kind}${opts.where ? `&country=${opts.where}` : ''}${opts.creator ? `&creator=${opts.creator}` : ''}${opts.topics ? `&topics=${encodeURIComponent(opts.topics.join(','))}` : ''}${opts.video ? `&video=${opts.video}` : ''}${opts.source ? `&source=${opts.source}` : ''}${opts.shape ? `&shape=${opts.shape}` : ''}`);
      if (latest.current !== mine) return;
      if (!r.ok) return update({ busy: false, problem: r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')) });
      update({ busy: false, set: { ...r.data.set, items: r.data.set.items.map((i) => ({ ...i, links: r.data.set.links ?? {} })) }, at: 0 });
    },
    [session, update, w],
  );

  // Similar videos from the line under a video (owner, 2026-12-18: "Tapping does nothing"): the current video keeps
  // playing until a set comes back with videos; an empty or failed answer is said in the line itself, never an empty set.
  const loadSimilar = useCallback(
    async (topics: string[], format: Format): Promise<SimilarOutcome> => {
      const mine = ++latest.current;
      const r = await session.api.get<{ set: SetView }>(`/v1/videos/sets?format=${format}&kind=topic&topics=${encodeURIComponent(topics.join(','))}${format === 'glints' ? `&shape=${sideRef.current === 'watch' ? 'wide' : 'vertical'}` : ''}`);
      if (latest.current !== mine) return 'none';
      if (!r.ok) return r.kind === 'offline' ? 'offline' : 'problem';
      if (!r.data.set.items.length) return 'none';
      update({ busy: false, problem: null, set: { ...r.data.set, items: r.data.set.items.map((i) => ({ ...i, links: r.data.set.links ?? {} })) }, at: 0 });
      return 'played';
    },
    [session, update],
  );

  // Your own posted videos, starting at the one you chose, with your private totals under the icons.
  const loadMine = useCallback(
    async (id: string) => {
      const mine = ++latest.current;
      update({ busy: true, problem: null });
      const r = await session.api.get<{ items: Array<Item & { status: string }> }>('/v1/me/videos');
      if (latest.current !== mine) return;
      if (!r.ok) return update({ busy: false, problem: r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')) });
      const items = r.data.items.filter((x) => x.status === 'posted');
      const set: SetView = { format: 'glints', kind: 'fresh', size: items.length, items, countries: 1, complete: true };
      update({ busy: false, set, at: Math.max(0, items.findIndex((x) => x.id === id)) });
    },
    [session, update, w],
  );

  // A saved list played as a set (owner, 2026-12-17): the videos in it you may see, in the order they were saved.
  const loadList = useCallback(
    async (userId: string, list: string) => {
      const mine = ++latest.current;
      update({ busy: true, problem: null });
      const r = await session.api.get<{ items: Item[] }>(`/v1/people/${userId}/lists/${list}`);
      if (latest.current !== mine) return;
      if (!r.ok) return update({ busy: false, problem: r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')) });
      const items = r.data.items;
      const set: SetView = { format: 'glints', kind: 'fresh', size: items.length, items, countries: new Set(items.map((x) => x.country)).size || 1, complete: true };
      update({ busy: false, set, at: 0 });
    },
    [session, update, w],
  );

  // Each set that starts by itself is a new round, so its first video starts afresh even if it is the same video.
  const [round, setRound] = useState(0);
  // A sponsored YuhGlint may come between two sets, never inside one and never before the first (registers/ads.v1.json).
  const between = useBreak();
  const askBreak = between.ask;
  const busyThen = useCallback(() => {
    update({ busy: true });
    return askBreak();
  }, [update, askBreak]);
  const here = side !== 'drops' ? (place.set?.items[place.at] ?? null) : null;
  // A YuhYarn never plays here, whatever set it arrived in (a list, a notice, a search, one video): it opens in the
  // YuhYarn player and this set moves past it (rule "yarn-player").
  const yarnHere = here?.format === 'yarns' ? here.id : null;
  useEffect(() => {
    if (!yarnHere || !active) return;
    openYarns({ one: yarnHere });
    setPlace((p) => (p.set ? { ...p, at: Math.min(p.at + 1, p.set.items.length) } : p));
  }, [yarnHere, active]);
  const item = yarnHere ? null : here;
  const ended = side !== 'drops' && place.set !== null && place.set.items.length > 0 && place.at >= place.set.items.length;

  // Glints open playing: the first set loads as soon as you get there.
  useEffect(() => {
    if (!active || side !== 'glints' || !canMeet(country) || offline || place.set || place.busy || place.problem) return;
    void load('fresh');
  }, [active, side, country, offline, place.set, place.busy, place.problem, load]);

  // The YuhYarns strip: the people you keep up with who have a YuhYarn up now, newest first, the same as YuhHome's row
  // (owner, 2026-12-19), so a tap never opens an empty set.
  useEffect(() => {
    if (!active || strip || offline) return;
    void session.api.get<{ set: { items: Array<{ creator: StripPerson | null; postedAt?: string | null }> } }>(YARNS_NOW).then(async (r) => {
      const live = await session.api.get<{ live: Array<{ id: string; host: { userId: string } }> }>('/v1/pub/live');
      const on = new Map(live.ok ? live.data.live.map((p) => [p.host.userId, p.id]) : []);
      setStrip(r.ok ? yarnPeople(r.data.set.items).map((y) => ({ ...y.creator!, seen: y.seen, live: on.get(y.creator!.userId) ?? null })) : []);
    });
  }, [active, strip, offline, session]);

  useWatchRequests(
    useCallback(
      (r: WatchRequest) => {
        // From YuhHome (HOME, owner 2026-12-19): All YuhDrops, All YuhGlints or All YuhVista opens that side; a card plays
        // its row from that video, and nothing already on its way replaces it.
        if (r.kind === 'side') {
          ++latest.current;
          chooseSide(r.side);
          setPlace(EMPTY_PLACE);
          return;
        }
        if (r.kind === 'play') {
          ++latest.current;
          chooseSide(r.side);
          const items = r.items as unknown as Item[];
          update({ busy: false, problem: null, set: { format: 'glints', kind: 'fresh', size: items.length, items, countries: new Set(items.map((x) => x.country)).size || 1, complete: true }, at: Math.max(0, Math.min(r.at, items.length - 1)) });
          return;
        }
        chooseSide('glints');
        if (r.kind === 'mine') void loadMine(r.id);
        else if (r.kind === 'list') void loadList(r.userId, r.list);
        else if (r.kind === 'keep-up') void load('keep-up');
        // YuhYarns never play here: they open in their own story player (rule "yarn-player").
        else if (r.kind === 'yarns') openYarns({ user: r.userId });
        else if (r.kind === 'topic') void load('topic', { topics: r.topics, where: r.country });
        else if (r.kind === 'spotlight') void load('spotlight');
        // One video, from a notification (someone mentioned you in its words).
        else if (r.kind === 'video') void load('one', { video: r.id });
        else if (r.kind === 'from') {
          chooseSide(r.shape === 'wide' ? 'watch' : 'glints');
          void load('from', { creator: r.userId, shape: r.shape });
        }
        else {
          setPick(r.country);
          void load('country', { where: r.country });
        }
      },
      [chooseSide, load, loadMine, loadList, update],
    ),
  );

  const endSet = useCallback(() => {
    if (!place.set) return;
    buzz();
    update({ at: place.set.items.length });
  }, [place.set, update]);
  useEffect(() => {
    setViewer(active && item !== null && !ended, endSet);
    return () => setViewer(false, null);
  }, [active, item, ended, endSet]);
  // Everything comes back when the video changes or the set ends.
  useEffect(() => setShown(true), [item?.id, ended, side]);

  if (!canMeet(country)) return <TabHome tab="discover" />;

  const next = () => {
    if (item) void session.api.post(`/v1/videos/${item.id}/seen`);
    const set = place.set!;
    if (place.at + 1 >= set.items.length) buzz();
    update({ at: Math.min(place.at + 1, set.items.length) });
  };
  const previous = () => update({ at: Math.max(0, place.at - 1) });
  // Moving on by itself (owner, 2026-12-23; rule "auto-next"): the next video of the set, and after the last one the
  // next set, which starts by itself. The video stays on screen until the new set has videos; with no connection or
  // nothing new, the set ends on its end screen as before.
  const autoNext = () => {
    const set = place.set;
    if (!set || !item) return;
    if (place.at + 1 < set.items.length) return next();
    void session.api.post(`/v1/videos/${item.id}/seen`);
    const mine = ++latest.current;
    const format = set.format === 'yarns' ? 'glints' : set.format;
    void session.api.get<{ set: SetView }>(`/v1/videos/sets?format=${format}&kind=fresh${format === 'glints' ? `&shape=${sideRef.current === 'watch' ? 'wide' : 'vertical'}` : ''}`).then(async (r) => {
      if (latest.current !== mine) return;
      if (!r.ok || !r.data.set.items.length) return update({ at: set.items.length });
      await between.ask();
      if (latest.current !== mine) return;
      update({ busy: false, problem: null, set: { ...r.data.set, items: r.data.set.items.map((i) => ({ ...i, links: r.data.set.links ?? {} })) }, at: 0 });
      setRound((n) => n + 1);
    });
  };
  const others = Object.keys((countries as { countries: Record<string, unknown> }).countries).filter((c) => c !== country);
  const postYarn = () => requestCreate('yarns');
  const topFor = (lead?: ReactNode) => (
    <DiscoverTop
      lead={lead}
      onBack={onBack}
      side={side}
      onSide={chooseSide}
      onMarket={() => nav.open('discover.market')}
      onSection={(id) => nav.open(id)}
      onSearch={nav.search}
      onBell={() => nav.open('notifications')}
      people={strip}
      onYourYarn={postYarn}
      onPerson={(p) => {
        // A live person's picture opens their Live (the coral ring); everyone else's opens the YuhYarn player.
        if (p.live) watchPub(p.live);
        else openYarns({ from: p.userId });
      }}
      compact={overlay && item !== null && !ended}
      playing={item !== null && !ended}
      me={snap.me?.displayName ?? snap.me?.username ?? null}
    />
  );
  const top = topFor();

  if (item && !ended && place.set && between.ad) return <AdGlint key={between.ad.show} ad={between.ad} nav={nav} active={active} onDone={between.done} />;
  if (item && !ended && place.set) {
    const player = (
      <Watch key={`${item.id}-${place.at}-${round}`} item={item} at={place.at} total={place.set.items.length} nav={nav} active={active} onNext={next} onPrevious={previous} onMoreFrom={(userId, format, topics) => void load('from', { creator: userId, format: format ?? (item.format as Format), ...(topics ? { topics } : {}) })} onKind={(it) => void load('fresh', { format: it.format as Format, ...(it.source ? { source: it.source.kind } : {}), shape: shapeOf(it) })} onSimilar={(topics) => loadSimilar(topics, item.format as Format)} onEndSet={endSet} onAuto={autoNext} alone={place.set.items.length === 1} before={place.set.items[place.at - 1] ?? null} upNext={place.set.items.slice(place.at + 1)} onPlay={(it) => {
          // A video chosen from a wide video's list plays next in this set, and the set carries on after it.
          const set = place.set!;
          const rest = set.items.filter((x, k) => k > place.at && x.id !== it.id);
          update({ set: { ...set, items: [...set.items.slice(0, place.at + 1), it, ...rest] }, at: place.at + 1 });
        }} top={topFor} onChrome={setShown} />
    );
    // The video fills the whole screen, edge to edge, like Shorts and Reels (owner, 2026-12-17: "video across the entire
    // YuhShi ecosystem should fill screen like this"): no card, no margins; Market, the bell and search float on it as
    // see-through glass, and the kind of video (YuhGlint, From a YuhGo) sits at the top start like YouTube's badge.
    return (
      <View style={{ flex: 1, backgroundColor: cinemaDark.background }} testID="discover">
        <VideoDeck now={item} next={active ? place.set.items.slice(place.at + 1, place.at + 3) : []} before={place.set.items[place.at - 1] ?? null}>
          {player}
        </VideoDeck>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: cinema.background }} testID="discover">
      {top}
      {side === 'watch' ? (
        // Watch (NEW UPDATE, owner 2026-12-18): wide videos as a list like YouTube's Home; a tap plays the list from there
        // on the wide page, and a row of Glints every few videos opens the swipe feed at that one.
        <WatchFeed
          nav={nav}
          onPlay={(items, at) => update({ busy: false, problem: null, set: { format: 'glints', kind: 'fresh', size: items.length, items, countries: new Set(items.map((x) => x.country)).size || 1, complete: true }, at })}
          onGlints={(items, at) => {
            chooseSide('glints');
            update({ busy: false, problem: null, set: { format: 'glints', kind: 'fresh', size: items.length, items, countries: new Set(items.map((x) => x.country)).size || 1, complete: true }, at });
          }}
        />
      ) : ended && place.set ? (
        <SetEnd
          nav={nav}
          set={place.set}
          busy={place.busy}
          offline={offline}
          others={others}
          place={pick}
          onAgain={() => void busyThen().then(() => load('fresh'))}
          onCountry={(c) => {
            setPick(c);
            void busyThen().then(() => load('country', { where: c }));
          }}
          onDifferent={() => void busyThen().then(() => load('different'))}
          onYuhshi={() => nav.open('world.yuhshi')}
          onDone={() => nav.switchTo('world')}
          onWatch={(items, at) => {
            chooseSide('watch');
            update({ busy: false, problem: null, set: { format: 'glints', kind: 'fresh', size: items.length, items, countries: new Set(items.map((x) => x.country)).size || 1, complete: true }, at });
          }}
        />
      ) : (
        // Scrolls when the words need more room than the screen has (very large text, small phones).
        side === 'drops' ? (
          // The Drops side (YuhDrop, open build list B8): the newest drops as cards; empty says so as before.
          <DropsSide
            empty={
              <KeyboardScroll style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
                <ViewerEmpty side={side} place={place} offline={offline} onRetry={() => update({ problem: null })} onPost={() => nav.open('discover.post')} onGlints={() => chooseSide('glints')} />
              </KeyboardScroll>
            }
          />
        ) : (
          <KeyboardScroll style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
            <ViewerEmpty side={side} place={place} offline={offline} onRetry={() => update({ problem: null })} onPost={() => nav.open('discover.post')} onGlints={() => chooseSide('glints')} />
          </KeyboardScroll>
        )
      )}
    </View>
  );
}

/**
 * A row of the other section's videos (NEW UPDATE, owner 2026-12-18: equal exposure): a few upright pictures in Watch
 * (YouTube's Shorts row), or wide ones at the end of a Glints set. A tap plays the row from that video in its section.
 */
function ShelfRow({ shape, title, onPlay, testID }: { shape: Shape; title: string; onPlay: (items: Item[], at: number) => void; testID: string }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    let live = true;
    void session.api.get<{ set: SetView }>(`/v1/videos/sets?format=glints&kind=fresh&shape=${shape}`).then((r) => {
      if (live) setItems(r.ok ? r.data.set.items.slice(0, (video as unknown as { sections: { shelves: { rowSize: number } } }).sections.shelves.rowSize) : []);
    });
    return () => {
      live = false;
    };
  }, [session, shape]);
  if (items !== null && items.length === 0) return null;
  const cardW = shape === 'vertical' ? parts.watchPage.shelfTall : parts.watchPage.shelfWide;
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <Text variant="heading.card" style={{ paddingHorizontal: edge }} accessibilityRole="header">{title}</Text>
      {items === null ? (
        <View style={{ paddingHorizontal: edge }}><Skeleton shape="list" rows={1} /></View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: edge, gap: space.sm }} {...({ dataSet: { part: 'scroll-row' } } as object)}>
          {items.map((it, k) => {
            const label = it.translations?.[w.lang]?.title ?? it.title ?? it.description ?? w.t(`video.kind.${it.format}` as WordKey);
            return (
              <Pressable key={it.id} accessibilityRole="button" accessibilityLabel={`${label}, ${nameOf(it.creator, w.t('video.someone'))}`} onPress={() => onPlay(items, k)} style={({ pressed }) => ({ width: cardW, gap: space.xs, opacity: pressed ? 0.85 : 1 })} testID={`${testID}-${it.id}`}>
                <View style={{ width: cardW, aspectRatio: shape === 'vertical' ? 9 / 16 : 16 / 9, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
                  {it.still || it.thumb ? <StillImage id={it.id} cover thumb={!!it.thumb} /> : null}
                </View>
                <Text variant="meta.footnote" numberOfLines={2} style={{ fontWeight: '600' }}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

/**
 * Watch (NEW UPDATE, owner 2026-12-18): wide videos without end, as a list like YouTube's Home, each a full-width
 * picture with the creator's picture, the kind, the title and the quiet line. A tap opens the wide page and plays the
 * list on from there; every few videos a row of Glints. More arrive as you near the end.
 */
function WatchFeed({ nav, onPlay, onGlints }: { nav: Navigate; onPlay: (items: Item[], at: number) => void; onGlints: (items: Item[], at: number) => void }) {
  const { w, session, me } = { ...useApp(), me: useApp().snap.me?.userId ?? '' };
  const { edge } = useSpacing();
  const [items, setItems] = useState<Item[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [more, setMore] = useState(true);
  const loading = useRef(false);
  const fetchMore = useCallback(async () => {
    if (loading.current || !more) return;
    loading.current = true;
    const r = await session.api.get<{ set: SetView }>('/v1/videos/sets?format=glints&kind=fresh&shape=wide');
    loading.current = false;
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    setItems((old) => {
      const have = new Set((old ?? []).map((x) => x.id));
      const fresh = r.data.set.items.filter((x) => !have.has(x.id));
      if (!fresh.length) setMore(false);
      return [...(old ?? []), ...fresh];
    });
  }, [session, w, more]);
  useEffect(() => {
    void fetchMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const every = (video as unknown as { sections: { shelves: { glintsInWatchEvery: number } } }).sections.shelves.glintsInWatchEvery;
  const [menu, setMenu] = useState<Item | null>(null);
  if (problem && !items?.length) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: edge, gap: space.md }} testID="watch-problem">
        <Text variant="body.primary" align="center">{problem}</Text>
        <Button size="sm" label={w.t('common.tryAgain')} onPress={() => { setProblem(null); void fetchMore(); }} testID="watch-retry" />
      </View>
    );
  }
  return (
    <KeyboardScroll
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingTop: space.sm, paddingBottom: space.xxl, gap: space.lg }}
      onScroll={(e) => {
        const n = e.nativeEvent;
        if (n.contentOffset.y + n.layoutMeasurement.height > n.contentSize.height - parts.watchPage.moreWithin) void fetchMore();
      }}
      scrollEventThrottle={200}
      testID="watch-feed"
    >
      {items === null ? (
        <View style={{ paddingHorizontal: edge }}><Skeleton shape="list" rows={3} /></View>
      ) : items.length === 0 ? (
        <Text variant="body.secondary" tone="secondary" align="center" style={{ paddingHorizontal: edge }} testID="watch-empty">{w.t('watchPage.none')}</Text>
      ) : (
        items.map((it, k) => (
          <View key={it.id} style={{ gap: space.lg }}>
            {k > 0 && k % every === 0 ? <ShelfRow shape="vertical" title={w.t('discover.glints')} onPlay={onGlints} testID={`watch-shelf-${k}`} /> : null}
            {/* A promoted wide video after the 3rd, then after every 12 (registers/ads.v1.json places.watch). */}
            {adSpots('watch', items.length).includes(k) ? <View style={{ paddingHorizontal: edge }}><AdSlot nav={nav} place="watch" /></View> : null}
            <View style={{ gap: space.xs }}>
              <View style={{ paddingHorizontal: edge }}><KindLabel item={it} onVideo={false} /></View>
              <PageCard it={it} onPress={() => onPlay(items, k)} onLater={() => {
                void session.queue('list.saved', me, { list: 'later', video: it.id }, 'essential');
              }} onMore={() => setMenu(it)} />
            </View>
          </View>
        ))
      )}
      {menu ? (
        <BottomSheet title={menu.title ?? w.t(`video.kind.${menu.format}` as WordKey)} onClose={() => setMenu(null)} testID="sheet-feed-more">
          <Row icon="timer" title={w.t('watchPage.saveLater')} onPress={() => { const it = menu; setMenu(null); void session.queue('list.saved', me, { list: 'later', video: it.id }, 'essential'); }} testID="feed-more-later" />
        </BottomSheet>
      ) : null}
    </KeyboardScroll>
  );
}

/**
 * Discover's top (owner, 2026-12-08): the title with YuhMarket and the search circle, the Drops · Glints switch and the
 * YuhYarns strip. On the smallest screens YuhMarket moves to the end of the strip so the title keeps its room. Compact
 * (over a playing video on short screens or with very large text): one row, the switch beside the title and no strip,
 * so the video keeps its room; the strip is back when the set ends, and the same people are in Keep Ups.
 */
function DiscoverTop({ lead = null, onBack, side, onSide, onMarket, onSection, onSearch, onBell, people, onYourYarn, onPerson, compact = false, playing = false, me = null }: { side: Side; onSide: (s: Side) => void; onMarket: () => void; onSection?: (id: string) => void; onSearch: () => void; onBell?: () => void; people: StripPerson[] | null; onYourYarn: () => void; onPerson: (p: StripPerson) => void; compact?: boolean; playing?: boolean; me?: string | null; lead?: ReactNode; onBack?: () => void }) {
  const cinema = useCinema();
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { edge } = useSpacing();
  const smallest = width < 360;
  // Short screens and large text: smaller bubbles without names under them (the names stay for screen readers).
  const named = !(height < 760 || PixelRatio.getFontScale() > 1.3);
  const face: 40 | 56 = named ? 56 : 40;
  const bubble = face + RING * 2;
  const unread = useUnread();
  // Over a playing video Market, the bell and search are plain bold white with no background (NEW UPDATE, 2026-12-18).
  const market = playing ? <RailButton icon="market" size={iconSize.md} accessibilityLabel={w.t('discover.market')} onPress={onMarket} testID="discover-market" /> : <GlassButton icon="market" size={touchTarget.min} accessibilityLabel={w.t('discover.market')} onPress={onMarket} testID="discover-market" />;
  const switcher = (
    <View accessibilityRole="tablist" accessibilityLabel={w.t('discover.show')} style={{ flexDirection: 'row', padding: space.xxs, gap: space.xxs, borderRadius: radius.full, backgroundColor: cinema.glass, borderWidth: 1, borderColor: cinema.glassBorder, flexShrink: 1 }} testID="discover-switch">
      {SIDES.map((s, k) => {
        const on = s === side;
        return (
          <Pressable
            key={s}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            accessibilityLabel={w.t('discover.sideOf', { name: w.t(`discover.${s}`), n: k + 1, of: SIDES.length })}
            onPress={() => onSide(s)}
            testID={`side-${s}`}
            style={({ pressed }) => ({ minHeight: touchTarget.min, paddingHorizontal: space.md, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? brand.spirit : 'transparent', opacity: pressed ? 0.8 : 1, flexShrink: 1 })}
          >
            <Text variant="label.control" color={on ? neutral.white : cinema.ink} align="center">{w.t(`discover.${s}`)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  return (
    // Only its buttons take a touch: the gaps between them pass through to what lies under (the wide page's own tools).
    <View pointerEvents="box-none" style={{ paddingTop: insets.top + space.sm, gap: space.sm }} testID="viewer-top">
      <View pointerEvents="box-none" style={{ paddingHorizontal: edge, flexDirection: 'row', flexWrap: playing ? 'nowrap' : 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: space.xs }}>
        {/* YuhVids opens from YuhHome (HOME, owner 2026-12-19): Back to YuhHome first. While a video plays the bar's
            YuhHome tile, the wide page's own down arrow and the system's Back take you there, so the video keeps its top. */}
        {onBack && !playing ? <GlassButton icon="back" size={touchTarget.min} accessibilityLabel={w.t('common.backTo', { screen: w.t('tabs.discover') })} onPress={onBack} testID="viewer-back" /> : null}
        {/* Over a playing video the title is only for screen readers; the video's kind takes its place at the start. */}
        {playing ? (
          <View accessible accessibilityRole="header" accessibilityLabel={w.t('home.vids')} style={hiddenBox} testID="viewer-title" />
        ) : (
          <Text variant="heading.section" color={cinema.ink} accessibilityRole="header" style={{ flexGrow: 1, flexShrink: 1 }} testID="viewer-title">
            {w.t('home.vids')}
          </Text>
        )}
        {/* The kind sits centred on the same line as Market, the bell and search (NEW UPDATE, 2026-12-22). */}
        {playing && lead ? <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0 }} testID="viewer-lead">{lead}</View> : null}
        {compact && !playing ? switcher : null}
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginStart: 'auto' }}>
          {/* The smallest screens (very large text, zoom) keep the kind's chip whole while a video plays: Market sits at the end of the strip, as when no set plays. */}
          {smallest && (playing || !compact) ? null : market}
          {onBell ? <Bell glass={!playing} onVideo={playing} unread={unread > 0} onPress={onBell} /> : null}
          {playing ? <RailButton icon="search" size={iconSize.md} accessibilityLabel={w.t('search.label')} onPress={onSearch} testID="viewer-search" /> : <GlassButton icon="search" size={touchTarget.min} accessibilityLabel={w.t('search.label')} onPress={onSearch} testID="viewer-search" />}
        </View>
      </View>
      {/* While a set plays only the title row stays (approved YuhGlint layout); the switch and strip are back when it ends. */}
      {/* Discover's sections (MVP2, owner 2026-12-16) sit beside the switch on the same row, so the video keeps its room. */}
      {compact || playing ? null : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: edge, gap: space.sm, alignItems: 'center' }} {...({ dataSet: { part: 'scroll-row' } } as object)} testID="discover-sections">
          {switcher}
          {onSection ? (
            <View accessibilityRole="list" accessibilityLabel={w.t('discover.sections')} style={{ flexDirection: 'row', gap: space.xs }}>
              {DISCOVER_SECTIONS.map((sec) => (
                <Pressable
                  key={sec}
                  accessibilityRole="button"
                  onPress={() => onSection(`discover.${sec}`)}
                  testID={`section-${sec}`}
                  style={({ pressed }) => ({ minHeight: touchTarget.min, paddingHorizontal: space.md, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: cinema.glass, borderWidth: 1, borderColor: cinema.glassBorder, opacity: pressed ? 0.8 : 1 })}
                >
                  <Text variant="label.control" color={cinema.ink}>{w.t(`discover.section.${sec}`)}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
      {/* From YuhShi (YuhBlog): before a set plays, never between its videos, at most once a week. */}
      {compact || playing ? null : <FromYuhShi />}
      {compact || playing ? null : <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={w.t('discover.yarns')} contentContainerStyle={{ paddingHorizontal: edge, gap: space.md, alignItems: 'flex-start' }} testID="yarns-strip">
        <StoryBubble face={face} named={named} name={w.t('discover.yourYarn')} initialsOf={me ?? undefined} label={w.t('discover.yourYarnLong')} add onPress={onYourYarn} testID="yarn-you" />
        {(people ?? []).map((p) => {
          const name = p.displayName ?? (p.username ? `@${p.username}` : w.t('video.someone'));
          // Under the bubble, the first name only (a long name never cuts off); the whole name is read aloud.
          const short = p.displayName?.trim().split(/\s+/)[0] ?? name;
          return <StoryBubble key={p.userId} face={face} named={named} name={short} ring={p.live ? 'live' : p.seen ? 'watched' : 'new'} label={p.live ? w.t('yarn.openLive', { name }) : w.t('discover.yarnOf', { name })} onPress={() => onPerson(p)} testID={`yarn-${p.userId}`} />;
        })}
        {smallest ? <View style={{ paddingTop: (bubble - touchTarget.min) / 2 }}>{market}</View> : null}
      </ScrollView>}
    </View>
  );
}

/** A name kept for screen readers only (no text drawn). */
const hiddenBox = { position: 'absolute' as const, width: 1, height: 1, overflow: 'hidden' as const, opacity: 0 };

/** Discover's sections, in the MVP2 order (4.1 to 4.8). */
const DISCOVER_SECTIONS = ['meet', 'exchanges', 'invites', 'interests', 'missions', 'connect', 'spotlight'] as const;

/** The ring around a YuhYarns bubble: its gap and line, each side. */
const RING = space.xxs + 2;

/** One bubble in the YuhYarns strip: the person's initials (their picture when it arrives), a ring, and their name. */
function StoryBubble({ face, named, name, label, add = false, ring = 'new', initialsOf, onPress, testID }: { face: 40 | 56; named: boolean; name: string; label: string; add?: boolean; /** Fusion for a new YuhYarn, grey once watched, coral for Live. */ ring?: YarnRingState; initialsOf?: string; onPress: () => void; testID: string }) {
  const cinema = useCinema();
  const size = face + RING * 2;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={testID} style={({ pressed }) => ({ width: size + space.md, alignItems: 'center', gap: space.xxs, opacity: pressed ? 0.75 : 1 })}>
      {/* The button's label says it all, so the picture and the name under it are not read twice. */}
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ width: size, height: size, borderRadius: radius.full, padding: space.xxs, borderWidth: 2 }, add ? { borderColor: cinema.glassBorder } : { borderTopColor: yarnRingColors(ring).top, borderStartColor: yarnRingColors(ring).top, borderBottomColor: yarnRingColors(ring).bottom, borderEndColor: yarnRingColors(ring).bottom }]} {...({ dataSet: { ring: add ? 'add' : ring } } as object)}>
        <Avatar name={initialsOf ?? name} size={face} />
        {add ? (
          <View aria-hidden style={{ position: 'absolute', end: -space.xxs, bottom: -space.xxs, width: iconSize.sm + space.xxs, height: iconSize.sm + space.xxs, borderRadius: radius.full, backgroundColor: brand.spirit, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: cinema.background }}>
            <Icon name="add" size={iconSize.sm - space.xxs} color={neutral.white} />
          </View>
        ) : null}
      </View>
      {named ? (
        <Text aria-hidden variant="meta.footnote" color={cinema.ink} align="center" style={{ maxWidth: size + space.md }}>
          {name}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Nothing to play: Drops before there are any, loading, a problem, or an empty set. */
function ViewerEmpty({ side, place, offline, onRetry, onPost, onGlints }: { side: Side; place: Place; offline: boolean; onRetry: () => void; onPost: () => void; onGlints: () => void }) {
  const cinema = useCinema();
  const { w } = useApp();
  const { edge } = useSpacing();
  const box = { flex: 1, justifyContent: 'center' as const, alignItems: 'center' as const, padding: edge, gap: space.md };
  if (side === 'drops') {
    return (
      <View style={box} testID="drops-empty">
        <View style={{ width: space.huge, height: space.huge, borderRadius: radius.full, borderWidth: 3, borderColor: brand.pulse, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="live" color={cinema.ink} />
        </View>
        <Text variant="heading.card" color={cinema.ink} align="center">{w.t('discover.dropsEmptyTitle')}</Text>
        <Text variant="body.primary" color={cinema.inkSoft} align="center" style={{ maxWidth: parts.page.readingWidth }}>{w.t('discover.dropsEmptyBody')}</Text>
        <View style={{ alignSelf: 'center' }}>
          <Button size="sm" label={w.t('discover.watchGlints')} onPress={onGlints} testID="drops-watch-glints" />
        </View>
      </View>
    );
  }
  if (offline && !place.set) {
    return (
      <View style={box} testID="video-offline">
        <Icon name="offline" color={cinema.ink} />
        <Text variant="body.primary" color={cinema.ink} align="center">{w.t('video.offline')}</Text>
      </View>
    );
  }
  if (place.problem) {
    return (
      <View style={box} testID="video-problem">
        <Text variant="body.primary" color={cinema.ink} align="center">{place.problem}</Text>
        <Button size="sm" label={w.t('common.tryAgain')} onPress={onRetry} testID="video-retry" />
      </View>
    );
  }
  if (place.set && place.set.items.length === 0) {
    return (
      <View style={box} testID="video-empty">
        <Text variant="body.primary" color={cinema.ink} align="center" style={{ maxWidth: parts.page.readingWidth }}>{w.t('video.empty')}</Text>
        <Button size="sm" variant="secondary" label={w.t('video.post')} onPress={onPost} testID="video-empty-post" />
      </View>
    );
  }
  return (
    <View style={box} testID="video-loading">
      <Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} />
    </View>
  );
}

/** The set's place, upright above React (owner, 2026-12-03): dots top to bottom and "3 / 20" under them. */
function SetPill({ at, total, tight }: { at: number; total: number; tight: boolean }) {
  const cinema = useCinema();
  const { w } = useApp();
  const shown = Math.min(total, 7);
  const first = Math.max(0, Math.min(at - 3, total - shown));
  return (
    <View
      accessible
      accessibilityLabel={w.t('video.position', { n: Math.min(at + 1, total), of: total })}
      style={{ alignItems: 'center', gap: space.xs, paddingVertical: space.sm, paddingHorizontal: space.xs, minWidth: parts.rail.button, borderRadius: radius.full, borderWidth: 1, borderColor: cinema.glassBorder, backgroundColor: cinema.glassStrong }}
      testID="video-set-pill"
    >
      {tight ? null : Array.from({ length: shown }, (_, k) => {
        const n = first + k;
        return <View key={n} style={{ width: space.sm - 2, height: n === at ? space.lg : space.sm - 2, borderRadius: radius.full, backgroundColor: n === at ? brandTeal : n < at ? cinema.ink : cinema.glassBorder }} />;
      })}
      <Text variant="label.control" color={cinema.ink} align="center">{w.t('video.count', { n: Math.min(at + 1, total), of: total })}</Text>
    </View>
  );
}
const brandTeal = gradients.signature.stops[gradients.signature.stops.length - 1]!;

/** Hold and double-tap timings; swipe distances and speeds come from the one gesture setting (`parts.gesture`). */
const HOLD_MS = 450;
/** A gesture surface on the web: no long-press menu, callout or text selection, and the page never scrolls under it. */
const holdSurface = { touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' };
const DOUBLE_MS = 260;

/**
 * One video in a set, filling the viewer. Plays at once with sound (owner, 2026-12-03). Gestures: swipe left or
 * right for next or previous (mirrored in right-to-left), up or down for volume, hold right or left to fast-forward
 * or rewind, hold the middle for the controls circle, tap to pause or play, double tap to hide or show everything.
 * Every gesture is also a button; when everything is hidden, More (with Report) and Show stay one tap away.
 */
/** A video that can show at the edge of a swipe: not a text card or a YuhYarn, which have their own places. */
const canPeek = (it?: Item | null): boolean => Boolean(it && !it.card && it.format !== 'yarns');
/** The stage of an upright video as it was last drawn. */
let lastStage = { width: 0, height: 0 };

function Watch({ item, at, total, nav, active, onNext, onPrevious, onMoreFrom, onKind, onSimilar, onEndSet, onAuto, alone = false, before = null, upNext = [], onPlay, top, onChrome }: { item: Item; at: number; total: number; nav: Navigate; active: boolean; onNext: () => void; onPrevious: () => void; onMoreFrom: (userId: string, format?: Format, topics?: string[]) => void; onKind?: (it: Item) => void; onSimilar: (topics: string[]) => Promise<SimilarOutcome>; onEndSet?: () => void; onAuto?: () => void; alone?: boolean; before?: Item | null; upNext?: Item[]; onPlay?: (it: Item) => void; top: ((lead: ReactNode) => ReactNode) | null; onChrome?: (shown: boolean) => void }) {
  const { edge } = useSpacing();
  // Over the video, everything is white on dark scrims in both themes (OnVideo); the page around it keeps the theme.
  const themed = useCinema();
  const cinema = cinemaDark;
  // The sheets follow the person's theme (only the stage is always dark).
  const themedColors = useTheme().colors;
  const { w, session, snap, prefs, setPrefs, platform, lite } = useApp();
  const reduced = useReducedMotion();
  const [reaction, setReaction] = useState(item.mine?.reaction ?? null);
  const [keeping, setKeeping] = useState(item.mine?.keepingUp ?? false);
  const [sheet, setSheet] = useState<Sheet>(null);
  // A sheet over the video covers the whole app (rule 17): the bottom bar lying over the video gives way while it shows.
  useWritingBar(sheet !== null);
  const [gift, setGift] = useState<Gift | null>(null);
  const [hiddenNote, setHiddenNote] = useState<'video' | 'creator' | 'offline' | null>(null);
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const [seal, setSeal] = useState<SealCue | null>(null);
  const [handle, setHandle] = useState<Handle | null>(null);
  const [tools, setTools] = useState<'controls' | 'locked' | null>(null);
  const [chrome, setChrome] = useState(true);
  // Discover's top hides and shows with everything else (double tap).
  useEffect(() => onChrome?.(chrome), [chrome, onChrome]);
  // Notices over the video (owner, 2026-12-11): one short line for the one prompt timing, the full sentence read out.
  const [prompt, setPrompt] = useState<PromptCue | null>(null);
  // Playback feedback is symbols only (owner, 2026-12-10): a tap pulse, a pill for edges, speed and volume.
  const [cue, setCue] = useState<PlayCue | null>(null);
  const [pill, setPill] = useState<PlayPillValue>(null);
  const pillTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showPill = (v: PlayPillValue, ms: number | null = promptMs) => {
    if (pillTimer.current) clearTimeout(pillTimer.current);
    setPill(v);
    if (ms) pillTimer.current = setTimeout(() => setPill(null), ms);
  };
  const aimRef = useRef<CircleAim | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [tip, setTip] = useState(() => prefs.videoQuality !== 'data-saver' && takeSaverTip());
  // The next video starts at the size of the one before it, so nothing jumps after a swipe.
  const [size, setSize] = useState(() => (item.aspect < 1 ? lastStage : { width: 0, height: 0 }));
  // The swipe itself (owner, 2026-12-30): the video goes with the finger and the next one comes with it.
  const deck = useDeck();
  const [drag] = useState(() => new Animated.Value(0));
  const pulled = useRef(0);
  const sliding = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  // A gentle bounce when there is no other YuhBit that way (owner, 2026-12-08, item 17); none with reduced motion.
  const [shift] = useState(() => new Animated.Value(0));
  const bounce = (dir: 1 | -1) => {
    if (reduced) return;
    Animated.sequence([
      Animated.timing(shift, { toValue: dir * space.lg, ...move('small'), useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(shift, { toValue: 0, ...move('in'), useNativeDriver: Platform.OS !== 'web' }),
    ]).start();
  };
  const playing = usePlayerState(handle, { time: false });
  // In-stream breaks: asked once for a long video; at each break the video waits for the ad, which may be none.
  const [adBreak, setAdBreak] = useState(false);
  useEffect(() => {
    if (!handle || !active || item.card || !(item.seconds >= ADS.places.instream.minSeconds) || lite) return;
    let breaks: number[] = [];
    const done = new Set<number>();
    let live = true;
    void session.api.get<{ breaks: number[] }>(`/v1/videos/${item.id}/ad-breaks`).then((r) => live && r.ok && (breaks = r.data.breaks ?? []));
    const look = () => {
      const t = handle.player.currentTime;
      const due = breaks.find((b) => !done.has(b) && t >= b && t < b + 3);
      if (due === undefined) return;
      done.add(due);
      handle.player.pause();
      setAdBreak(true);
    };
    const sub = handle.player.addListener?.('timeUpdate', look);
    return () => {
      live = false;
      sub?.remove();
    };
  }, [handle, active, item.id, item.seconds, item.card, lite, session]);
  // Carry on where you stopped in videos over a minute long (owner, 2026-12-17), with "Resumed at 3:12".
  const resumed = useRef(false);
  useEffect(() => {
    if (!handle || resumed.current || item.card) return;
    resumed.current = true;
    const from = resumeAt(readPositions(platform.prefs.get('yuh_resume'), Date.now()), item.id, item.seconds);
    if (from === null) return;
    handle.player.currentTime = from;
    say(w.t('video.resumedAt', { time: timeOf(from) }), { icon: 'play' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle]);
  useEffect(() => {
    if (!handle || item.card || item.seconds < RESUME.minSeconds) return;
    let last = 0;
    const keep = () => {
      const now = Date.now();
      const t = handle.player.currentTime;
      if (now - last < 4000 && t < item.seconds - RESUME.endGap) return;
      last = now;
      platform.prefs.set('yuh_resume', JSON.stringify(keepPosition(readPositions(platform.prefs.get('yuh_resume'), now), item.id, t, item.seconds, now)));
    };
    const sub = handle.player.addListener?.('timeUpdate', keep);
    return () => {
      sub?.remove();
      keep();
    };
  }, [handle, item.id, item.seconds, item.card, platform]);
  // Left and right: the next or previous YuhBit of this video, or a bounce when there is none that way.
  const moveBit = (forward: boolean) => {
    const list = item.bits ?? [];
    const now = handle?.player.currentTime ?? 0;
    const here = Math.max(0, list.findIndex((b, k) => now < b.end || k === list.length - 1));
    const to = here + (forward ? 1 : -1);
    if (handle && list.length > 1 && to >= 0 && to < list.length) {
      handle.player.currentTime = list[to]!.start;
      // "YuhBit 2 of 3" already shows under the video; screen readers hear it (owner, 2026-12-11: no needless words).
      announcePlayback(w.t('video.bitOf', { n: to + 1, of: list.length }));
    } else bounce(forward ? -1 : 1);
  };
  const plan = playPlan(item.copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite, reduced: platform.reducedData() });
  const who = nameOf(item.creator, w.t('video.someone'));
  const me = snap.me?.userId ?? '';
  const reader = useScreenReader();
  // Replay and play next (owner, 2026-12-23; rule "auto-next"): a video in a set plays once and moves on, a video on
  // its own replays by its length first, and "Still watching?" pauses a video nobody is touching.
  const moveOn = useRef<() => void>(() => onAuto?.());
  const auto = useAutoNext({
    handle,
    id: item.id,
    seconds: item.seconds,
    inSet: !alone,
    bits: (item.bits?.length ?? 0) > 1,
    active,
    busy: sheet !== null || tools !== null || gift !== null,
    // (A web page can't tell whether a screen reader is on, so only the phone apps hold back for one.)
    off: !onAuto || prefs.autoNext === false || (reader && Platform.OS !== 'web') || lite || plan.tapFirst || Boolean(item.card) || item.format === 'yarns',
    metered: platform.meteredData() || prefs.videoQuality === 'data-saver',
    onNext: () => moveOn.current(),
  });
  // Solid glass (owner, 2026-12-08): on Lite and low-end phones, and with Data Saver on, controls are tinted solid
  // instead of blurred, which costs less and reads the same.
  const solid = lite || prefs.videoQuality === 'data-saver';
  const authHeaders = useAuthHeaders();
  const { rtl } = useTheme();
  const { height } = useWindowDimensions();
  const tight = height < 680 || PixelRatio.getFontScale() > 1.3 || (size.width > 0 && size.width < 300);
  // Very little room (small phones, browser zoom, very large text): the rail lies in a row under the details and the
  // Data Saver tip shrinks to one button.
  const cramped = size.height > 0 && (size.height < 480 || size.width < 300);
  // Sideways (full screen turned on its side, a phone held sideways, any short and wide stage; NEW UPDATE, 2026-12-22):
  // the line across the foot, and under it one row: the name, Keep up and title at the start, More like this in the
  // middle, the reactions in a row at the end. Not on tall screens (computers keep the column with its rail), nor where
  // the row has no room (under `sidewaysSimilarFrom` wide: 200% text, the smallest phones), which keep the short-screen layout.
  const sideways = size.height > 0 && size.height < parts.videoZones.sidewaysBelow && size.width >= size.height * parts.videoZones.sidewaysFrom && size.width >= parts.videoZones.sidewaysSimilarFrom;
  // Wide screens: the details, rail and line gather around the video in the middle instead of the far edges.
  const column = size.width >= 768 ? Math.min(size.width, Math.max(560, Math.round(size.height * item.aspect) + 200)) : undefined;
  const railFirst = (prefs.playerHand === 'left' && !rtl) || (prefs.playerHand === 'right' && rtl);
  // The rail's side, the side of the holding hand; volume slides along this edge.
  const railOnRight = railFirst === (w.dir === 'rtl');
  const listenOn = useListening(item.id);
  const captionMode = item.captions?.tracks.length ? 'one' : 'none';

  // Leaving the tab pauses; coming back plays again. A wide video that was playing carries on in the mini player above
  // the bottom bar (YouTube's), and coming back continues where the mini player got to.
  const wideVideo = !item.card && item.aspect >= parts.watchPage.wideFrom;
  // The floating player (owner, 2026-12-23): a wide video that was playing floats by itself when the person goes to
  // another tab or screen; any video floats when asked (the small player button, Small player in More, the key I).
  const upNextRef = useRef(upNext);
  upNextRef.current = upNext;
  const toMini = useCallback((asked = false) => {
    if (!handle || item.card) return false;
    if (!asked && (!wideVideo || !handle.player.playing)) return false;
    const one = (it: Item): MiniItem => {
      const plan = playPlan(it.copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite });
      return { id: it.id, copy: plan.copy, small: Boolean(it.copies.small), title: it.title ?? '', by: it.creator?.displayName ?? (it.creator?.username ? `@${it.creator.username}` : ''), aspect: it.aspect, seconds: it.seconds, captions: it.captions ?? null };
    };
    // The rest of the set plays on in the window (never text YuhYarns or YuhYarns, which have their own player).
    const items = [item, ...upNextRef.current.filter((x) => !x.card && x.format !== 'yarns')].map(one);
    setMini({ ...items[0]!, at: handle.player.currentTime, playing: asked ? true : handle.player.playing, items, index: 0, kind: 'video' });
    return true;
  }, [handle, wideVideo, item, prefs.videoQuality, platform, lite]);
  // Asked for: the video goes on in the window and this screen steps back, so the person can browse.
  const floatInput = useInputKind();
  const floatNow = useCallback(() => {
    if (!toMini(true)) return;
    handle?.player.pause();
    announcePlayback(w.t('float.opened'));
    // On computers, Chrome and Edge give the video its own window above other windows, with YuhShi's buttons; where
    // that is missing or refused, the in-app window is used.
    const m = currentMini();
    if (m && Platform.OS === 'web' && floatInput.buttons && hasFloatWindow()) {
      void openFloatWindow(m, {
        apiBase: platform.apiBase,
        rtl: w.dir === 'rtl',
        words: { back: w.t('float.back'), close: w.t('mini.close'), previous: w.t('video.previous'), next: w.t('video.next'), play: w.t('mini.play'), pause: w.t('mini.pause'), back10: w.t('video.controls.back10Long'), fwd10: w.t('video.controls.fwd10Long'), captions: w.t('captions.short') },
        captions: prefs.captions ? { lang: prefs.captionLanguage ?? w.lang, original: prefs.originalCaptions === true } : null,
        onBack: () => window.focus(),
        onClosed: () => undefined,
      }).then((opened) => opened && setMini(null));
    }
    onEndSet?.();
    nav.back();
  }, [toMini, handle, onEndSet, w, nav, floatInput.buttons, platform]);
  useEffect(() => {
    if (!handle) return;
    if (active) {
      const m = currentMini();
      if (m) setMini(null);
      if (m && m.id === item.id) {
        handle.player.currentTime = m.at;
        if (!m.playing) return handle.player.pause();
      }
      handle.player.play();
    } else {
      toMini();
      handle.player.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, handle]);
  // Opening another screen over Discover takes the watch page away: a playing wide video goes on in the mini player.
  // Leaving YuhShi while it plays (decision B; Settings › Videos › Float when I leave YuhShi): the video floats over
  // other apps where the browser allows it: its own picture-in-picture, asked for through the media session's
  // automatic action and, where that is missing, when the page goes out of sight. Sound carries on (decision C).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || !active || !handle || item.card || prefs.floatOnLeave === false) return;
    const video = () => document.querySelector(`[data-testid="video-player-${item.id}"] video, video[data-testid="video-player-${item.id}"]`) as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
    const ask = () => {
      const v = video();
      if (v && !v.paused && document.pictureInPictureEnabled && !document.pictureInPictureElement) void v.requestPictureInPicture?.().catch(() => undefined);
    };
    const hidden = () => document.visibilityState === 'hidden' && ask();
    document.addEventListener('visibilitychange', hidden);
    try { navigator.mediaSession?.setActionHandler('enterpictureinpicture' as MediaSessionAction, ask); } catch { /* not in this browser */ }
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      try { navigator.mediaSession?.setActionHandler('enterpictureinpicture' as MediaSessionAction, null); } catch { /* not in this browser */ }
    };
  }, [active, handle, item.id, item.card, prefs.floatOnLeave]);
  const toMiniRef = useRef(toMini);
  toMiniRef.current = toMini;
  useEffect(() => () => void toMiniRef.current(), []);

  // Notices (owner, 2026-12-11: "shown in a minimal way that does not crowd the screen and last at most same time like
  // the reaction stamp"): one short line on a small chip for the one prompt timing (parts.prompt); a longer reason
  // goes to screen readers in full instead of staying on screen. A notice takes the reaction seal's place.
  const say = useCallback((text: string, more: { said?: string; icon?: IconName } = {}) => {
    setSeal(null);
    setPrompt({ key: Date.now(), text, ...more });
  }, []);
  useEffect(() => {
    if (!tip) return;
    const t = setTimeout(() => setTip(false), promptMs * 3);
    return () => clearTimeout(t);
  }, [tip]);

  const react = (k: string) => {
    const kind = k === reaction ? null : k;
    setReaction(kind);
    void session.queue('video.reacted', me, { video: item.id, kind }, 'essential');
    setSheet(null);
    if (kind) {
      // The reaction seal (owner, 2026-12-10, option A): private, in the lower third, about 1.4 s; the rail's react
      // button stays filled to show it was kept. Screen readers hear it.
      const word = w.t(`video.reaction.${kind}` as WordKey);
      setPrompt(null);
      setSeal({ key: Date.now(), icon: REACTION_ICONS[kind] ?? 'stamp', word });
      announcePlayback(w.t('video.reactedSaid', { reaction: word }));
    }
  };
  // A tap shows the glyph of what just happened, never a word; screen readers hear it (owner, 2026-12-10).
  const togglePlay = () => {
    if (!handle) return;
    const pausing = playing.playing;
    if (pausing) handle.player.pause();
    else handle.player.play();
    setCue({ key: Date.now(), glyph: pausing ? 'pause' : 'play' });
    buzz(8);
    announcePlayback(w.t(pausing ? 'video.announce.paused' : 'video.announce.playing'));
  };
  // The volume from + and − (owner, 2026-12-11): the symbol and the percent at the top, read out once it settles. The
  // ring in the controls circle shows its level in its own middle instead.
  const volumePill = (level: number) =>
    showPill(fixedVolume ? { icon: level === 0 ? 'sound-off' : 'sound' } : { icon: level === 0 ? 'sound-off' : 'sound', text: `${Math.round(level * 100)}%` });
  const setVolume = (v: number) => {
    if (!handle) return;
    const level = applyVolume(handle.player, v);
    volumePill(level);
    volumeSaid(level);
  };
  const volumeSaid = (level: number) => announcePlayback(level === 0 ? w.t('video.controls.soundOff') : fixedVolume ? w.t('video.controls.soundOn') : w.t('video.announce.volume', { n: Math.round(level * 100) }));
  const unmute = () => {
    allowSound();
    setBlocked(false);
    if (handle) {
      handle.player.muted = false;
      handle.player.play();
    }
  };

  // A wide video on an upright screen opens as a page, YouTube's structure in YuhShi's own style (owner, 2026-12-17):
  // the video across the top, then its details, YuhComments and more videos; Full screen turns it on its side.
  const win = useWindowDimensions();
  const [full, setFull] = useState(false);
  const [pageWidth, setPageWidth] = useState(0);
  const wide = !item.card && item.aspect >= parts.watchPage.wideFrom;
  const page = wide && !full && win.height > win.width;
  const input = useInputKind();
  // Teaching the gestures never covers a video (owner, 2026-12-23: "Why is this occupying full screen and stay while
  // video is playing?"): on the first three upright videos, one short line each for the one prompt timing, then never
  // again. A wide video's page is not swiped, so it teaches nothing. The whole list is in More, How to watch.
  const teach = !prefs.gestureGuideSeen && !wide && !item.card && playing.playing && !input.buttons && (Platform.OS === 'web' || !reader) && sheet === null && tools === null && !tip;
  useEffect(() => {
    if (!teach) return;
    const timer = setTimeout(() => {
      if (taughtOn === item.id) return;
      const line = GUIDE_LINES[taught];
      if (!line) return;
      taughtOn = item.id;
      taught += 1;
      say(w.t(line.short), { said: w.t(line.full) });
      if (taught >= GUIDE_LINES.length) setPrefs({ gestureGuideSeen: true });
    }, promptMs);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teach, item.id]);
  // The strip: the down arrow, captions, Market, the bell and search at the top; the YuhBit's name, Full screen and End
  // set above the full-width line at the foot; the kind above the title, never on the picture. Previous and Next sit
  // under the details.
  const stripHeight = stripHeightFor(item.aspect, pageWidth || win.width);
  // Over a wide video's page only the line stays while it plays, like YouTube's watch page: the kind and the buttons
  // show at the start, after a tap and while paused, then fade after parts.watchPage.toolsMs. With a mouse, keyboard or
  // TV, or a screen reader, they stay.
  // A next video's "…" on the wide page: save it to Watch later or share its address.
  const [cardMenu, setCardMenu] = useState<Item | null>(null);
  // How bright the picture is: plain white icons and words over it get a stronger shadow (NEW UPDATE, 2026-12-18).
  const [bright, setBright] = useState(false);
  const vshadow = bright ? { text: parts.rail.textShadowStrong } : { text: parts.rail.textShadow };
  const dark = useTheme().scheme === 'dark';
  const [toolsPoke, setToolsPoke] = useState(0);
  const [toolsShown, setToolsShown] = useState(true);
  useEffect(() => {
    setToolsShown(true);
    if ((!page && !sideways) || !playing.playing) return;
    // Sideways the words and reactions fade after a few seconds of play and come back with a tap (YouTube's full screen).
    const t = setTimeout(() => setToolsShown(false), page ? parts.watchPage.toolsMs : parts.videoZones.sidewaysFadeMs);
    return () => clearTimeout(t);
  }, [page, sideways, playing.playing, toolsPoke]);
  // Everyone sees them fade, a mouse or keyboard too (YouTube's): a move of the mouse or a key brings them back. Screen
  // readers keep them. parts.watchPage.toolsMs after the start or a tap while it plays.
  // (A web page can't tell whether a screen reader is on; there a focused control brings them back instead.)
  const pageTools = !page || toolsShown || (reader && Platform.OS !== 'web');
  const sideTools = !sideways || toolsShown || (reader && Platform.OS !== 'web');
  // A tap while the details are away only brings them back; the video keeps playing (YouTube's).
  const toolsAway = useRef(false);
  toolsAway.current = (page || sideways) && !toolsShown && playing.playing;
  const pokeTools = useCallback(() => setToolsPoke((n) => n + 1), []);
  // Full screen (NEW UPDATE, owner 2026-12-18: "The full screen button does not work"): the browser's own where it
  // allows it; inside another app's window (the Claude app) it is refused, so YuhShi fills the screen itself and turns
  // the video sideways on an upright phone. Esc, Back and the button leave it.
  const [own, setOwn] = useState(false);
  const turned = own && win.height > win.width;
  const ownRef = useRef(own);
  ownRef.current = own;
  const enterFull = async () => {
    if (Platform.OS !== 'web') return handle?.view?.enterFullscreen?.();
    const el = (frameRef.current ?? watchRef.current) as unknown as HTMLElement | null;
    // Inside another app's window (an iframe, like the Claude app) the browser's own full screen is refused or ends at
    // once, so YuhShi's own is used straight away there.
    const framed = typeof window !== 'undefined' && window.self !== window.top;
    try {
      if (framed || !el?.requestFullscreen || !document.fullscreenEnabled) throw new Error('refused');
      await el.requestFullscreen();
      setFull(true);
      try {
        await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape');
      } catch {
        // Turning the phone by hand still works where a browser can't lock the turn.
      }
    } catch {
      setOwn(true);
      setFull(true);
    }
    announcePlayback(w.t('video.fullScreen'));
  };
  const leaveFull = () => {
    if (own) {
      setOwn(false);
      setFull(false);
      return;
    }
    if (Platform.OS === 'web' && typeof document !== 'undefined' && document.fullscreenElement) void document.exitFullscreen();
  };
  useEffect(() => {
    if (!own || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') leaveFullRef.current();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [own]);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onChange = () => {
      if (document.fullscreenElement || ownRef.current) return;
      setFull(false);
      try {
        (screen.orientation as unknown as { unlock?: () => void }).unlock?.();
      } catch {
        // nothing to undo
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const leaveFullRef = useRef(leaveFull);
  leaveFullRef.current = leaveFull;
  const fullButton = wide ? (
    <RailButton icon={full ? 'full-screen-leave' : 'full-screen'} size={iconSize.md} accessibilityLabel={w.t(full ? 'video.fullScreenLeave' : 'video.fullScreen')} onPress={() => (full ? leaveFull() : void enterFull())} testID="video-full-screen" />
  ) : null;
  // End set at the end of the progress line (owner, 2026-12-18: "Move the End set to the end of the progress line ...
  // The Discover should stay on its own"), on every size and the side rail alike; the bar's Discover stays Discover.
  const endButton = onEndSet ? (
    <RailButton icon="end-set" size={iconSize.md} accessibilityLabel={w.t('tabs.endSetLong')} onPress={onEndSet} testID="video-end-set" />
  ) : null;
  // No sound button on screen (NEW UPDATE, owner 2026-12-18): sound is on and off only in the controls circle (and M).
  const lineEnd = fullButton || endButton ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      {fullButton}
      {endButton}
    </View>
  ) : null;

  // The creator's own videos as search chips (owner, 2026-12-17: Facebook's row at the top of a Reel's comments, "That is
  // for the creator"): this topic from them first, then their YuhGlints and their YuhYarns. Not on your own videos.
  // One small row (NEW UPDATE, owner 2026-12-18): a chip for the creator, then the YuhTopic. Hashtags are not repeated
  // here: they have their one place, the small line above the title (owner, 2026-12-22). At the top of YuhComments
  // everywhere; the wide page uses the same row above its next videos.
  const topicChips = useMemo(() => (item.topic ? [item.topic] : []), [item.topic]);
  const searches = useMemo<SearchChip[]>(() => {
    const c = item.creator;
    const out: SearchChip[] = [];
    // A chip is a search, so it carries the name people would type: the display name, or the @username when that is long.
    if (c && c.userId !== me) {
      const name = c.displayName && c.displayName.length <= parts.searchChips.nameMax ? c.displayName : c.username ? handleText(c.username) : who;
      const words = w.t('watchPage.from', { name });
      out.push({ id: 'from', label: words, spoken: w.t('video.creatorSearchSpoken', { words }), onPress: () => { setSheet(null); onMoreFrom(c.userId, item.format as Format); } });
    }
    for (const t of topicChips) {
      const words = t === item.topic ? topicName(t) : `#${t}`;
      out.push({ id: `topic:${t}`, label: words, spoken: w.t('video.creatorSearchSpoken', { words }), onPress: () => { setSheet(null); void onSimilar([t]); } });
    }
    return out;
  }, [item.creator, item.topic, item.format, me, who, w, onMoreFrom, onSimilar, topicChips]);

  const similar = useMemo(() => {
    const tags = (item.hashtags ?? []).map((t) => t.replace(/^#/, '')).filter(Boolean);
    const topics = [...(item.topic ? [item.topic] : []), ...tags];
    if (!topics.length) return null;
    // The YuhTopic if there is one, otherwise the first hashtag (owner, 2026-12-18: "More like this: #tag").
    return { topics, words: item.topic ?? `#${tags[0]}`, spoken: item.topic ?? tags[0]! };
  }, [item.topic, item.hashtags]);

  // The video's kind at the top start (owner, 2026-12-17; NEW UPDATE 2026-12-18): YuhGlint, YuhYarn, YuhLesson, or the
  // call it was cut from with its flags. "Watch the drop" is a row in More, never on the video.
  const kindBadge = <KindLabel item={item} onVideo paid={!cramped || sideways} onKind={onKind ? () => onKind(item) : undefined} onFlags={(names) => say(names)} />;

  // Moving to the next or previous video (owner, 2026-12-30, rule "instant-video"): it slides in from where the finger left it,
  // already playing. At once with reduced motion, on a wide video's page, sideways, over a sheet, and where nothing can peek.
  const slides = !page && !own && size.height > 0 && sheet !== 'talk' && !item.card;
  const slide = (dir: 1 | -1, then: () => void = dir === 1 ? onNext : onPrevious) => {
    if (sliding.current) return;
    const to = dir === 1 ? upNext[0] : before;
    if (!slides || reduced || !active || !canPeek(to)) {
      drag.setValue(0);
      return then();
    }
    sliding.current = true;
    handle?.player.pause();
    if (!to!.card) deck?.begin(to!.id);
    const left = Math.max(0, 1 - Math.abs(pulled.current) / size.height);
    const pace = move('in');
    Animated.timing(drag, { toValue: -dir * size.height, ...pace, duration: Math.max(motion.fast, Math.round(pace.duration * left)), useNativeDriver: Platform.OS !== 'web' }).start(() => here.current && then());
  };
  const slideBack = () => {
    if (!pulled.current || sliding.current) return;
    pulled.current = 0;
    if (reduced) drag.setValue(0);
    else Animated.timing(drag, { toValue: 0, ...move('out'), useNativeDriver: Platform.OS !== 'web' }).start();
  };
  /** The finger moves the video; where there is none that way it gives only a little. */
  const pull = (dy: number) => {
    if (!slides || sliding.current) return;
    const free = canPeek(dy < 0 ? upNext[0] : before);
    pulled.current = Math.max(-size.height, Math.min(size.height, free ? dy : dy * parts.gesture.give));
    drag.setValue(pulled.current);
  };
  moveOn.current = () => onAuto && slide(1, onAuto);
  const feed = useRef({ slide, slideBack, pull });
  feed.current = { slide, slideBack, pull };
  // The gesture surface: one responder under the controls, which keep their own taps.
  const g = useRef({ x0: 0, y0: 0, ly0: 0, t0: 0, moved: false, hold: null as null | 'ff' | 'rw' | 'circle', timer: null as ReturnType<typeof setTimeout> | null, endSeek: null as null | (() => void), lastTap: 0, tapTimer: null as ReturnType<typeof setTimeout> | null, viaMove: false, axis: null as null | 'x' | 'y', tapPaused: false, tapUnmuted: false, turnedShare: 0.5 });
  const endHold = () => {
    const s = g.current;
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
    s.endSeek?.();
    s.endSeek = null;
    if (s.hold === 'ff' || s.hold === 'rw') setPill(null);
  };
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const toolsRef = useRef(tools);
  toolsRef.current = tools;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // A swipe that starts anywhere on the video moves the feed, as on YouTube (owner, 2026-12-17: "swipe to move to
        // next YuhBit instead pausing"): on the name, the title, the rail or the line under it, a finger that moves takes
        // the touch from the button it started on. Taps stay with the buttons; the progress line keeps its own drag, and
        // words that really scroll keep their scroll.
        onMoveShouldSetPanResponderCapture: (e, gs) => {
          if (sheetRef.current || toolsRef.current) return false;
          const vertical = Math.abs(gs.dy) > parts.gesture.start && Math.abs(gs.dy) >= Math.abs(gs.dx);
          if (page && vertical) return false;
          const sideways = Math.abs(gs.dx) > parts.gesture.start && Math.abs(gs.dx) > Math.abs(gs.dy);
          if (!vertical && !sideways) return false;
          if (keepsOwnDrag(e.target as unknown, vertical)) return false;
          g.current.viaMove = true;
          return true;
        },
        // A hold keeps the surface (owner, 2026-12-11: "left and right press hold ... is not working"): a phone's own
        // long press (its menu, text selection) must not take the touch away halfway through fast-forward or rewind.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const s = g.current;
          s.x0 = e.nativeEvent.locationX;
          s.y0 = e.nativeEvent.pageY;
          // Turned sideways: the picture's left to right runs down the screen.
          s.turnedShare = typeof window !== 'undefined' && window.innerHeight ? e.nativeEvent.pageY / window.innerHeight : 0.5;
          s.ly0 = e.nativeEvent.locationY;
          s.t0 = Date.now();
          s.moved = s.viaMove;
          s.hold = null;
          s.axis = null;
          if (s.viaMove) {
            // Taken over mid-swipe from a button: already moving, so no hold and no tap.
            s.viaMove = false;
            s.timer = null;
            return;
          }
          s.timer = setTimeout(() => {
            if (!handle || s.moved) return;
            // A hold answers at once: the Data Saver tip makes way for the symbol it shows.
            setTip(false);
            const share = turned ? s.turnedShare : size.width ? s.x0 / size.width : 0.5;
            // The one hold rule of every player (`hold-seek.ts`).
            const zone = holdZone(share);
            if (zone === 'ff') {
              s.hold = 'ff';
              s.endSeek = startHoldSeek(handle.player, 'ff');
              showPill({ icon: 'speed', text: `${parts.scrub.holdRate}×` }, null);
              buzz(8);
              announcePlayback(w.t('video.announce.ff'));
            } else if (zone === 'rw') {
              s.hold = 'rw';
              s.endSeek = startHoldSeek(handle.player, 'rw');
              showPill({ icon: 'skip-back' }, null);
              buzz(8);
              announcePlayback(w.t('video.announce.rw'));
            } else {
              s.hold = 'circle';
              buzz();
              setChrome(true);
              setTools('controls');
            }
          }, HOLD_MS);
        },
        onPanResponderMove: (_e, gs) => {
          const s = g.current;
          // Still holding after the circle opened: slide to a control (it grows) and let go to use it.
          if (s.hold === 'circle') {
            if (Math.hypot(gs.dx, gs.dy) > parts.controlsCircle.aimFrom) aimRef.current?.aim(s.x0 + gs.dx, s.ly0 + gs.dy);
            return;
          }
          if (Math.abs(gs.dx) > parts.gesture.start || Math.abs(gs.dy) > parts.gesture.start) {
            if (!s.moved && s.timer && !s.hold) clearTimeout(s.timer);
            s.moved = true;
            s.axis ??= Math.abs(gs.dy) >= Math.abs(gs.dx) ? 'y' : 'x';
          }
          if (s.axis === 'y' && !s.hold && !turned) feed.current.pull(gs.dy);
        },
        onPanResponderRelease: (tapEvent, gsIn) => {
          let gs = gsIn;
          const s = g.current;
          const held = s.hold;
          endHold();
          s.hold = null;
          // Letting go of the circle: on a control uses it; without moving, the circle stays open and nothing is touched.
          if (held === 'circle' && Math.hypot(gs.dx, gs.dy) > parts.controlsCircle.aimFrom) aimRef.current?.fire(s.x0 + gs.dx, s.ly0 + gs.dy);
          if (held) return;
          if (s.moved) {
            // Owner, 2026-12-08 (items 13 and 17): up and down move between glints; left and right between the YuhBits of
            // this video (mirrored in Arabic); a video in one part gives a gentle bounce.
            // As easy as YouTube (owner, 2026-12-10): a flick or a short drag, from the one gesture setting.
            // Turned sideways by YuhShi itself (full screen inside another app's window): the picture's directions.
            if (turned) gs = { ...gs, dx: gs.dy, dy: -gs.dx, vx: gs.vy, vy: -gs.vx };
            if (!turned && s.axis ? s.axis === 'y' : Math.abs(gs.dy) >= Math.abs(gs.dx)) {
              // A wide video's page scrolls instead: the next videos are below it (NEW UPDATE, owner 2026-12-18).
              if (page) return;
              if (gestureEnd({ delta: Math.abs(gs.dy), velocity: Math.sign(gs.dy) * gs.vy, size: size.height }) === 'complete') {
                if (gs.dy < 0) return feed.current.slide(1);
                if (at > 0) return feed.current.slide(-1);
              }
              feed.current.slideBack();
            } else if (gestureEnd({ delta: Math.abs(gs.dx), velocity: Math.sign(gs.dx) * gs.vx, size: size.width }) === 'complete') moveBit(rtl ? gs.dx > 0 : gs.dx < 0);
            return;
          }
          // A tap: once pauses or plays at once, as on YouTube (owner, 2026-12-17: "slow"; it used to wait 260 ms to see
          // whether a second tap came); twice puts playback back as it was and hides or shows everything.
          const now = Date.now();
          if (s.tapTimer && now - s.lastTap < DOUBLE_MS) {
            clearTimeout(s.tapTimer);
            s.tapTimer = null;
            if (!s.tapUnmuted && handle) {
              if (s.tapPaused) handle.player.play();
              else handle.player.pause();
              setCue(null);
            }
            setChrome((c) => !c);
            return;
          }
          s.lastTap = now;
          setToolsPoke((n) => n + 1);
          if (toolsAway.current) {
            // The browser's own click that follows a touch must not land on a button that has just come back under the finger.
            (tapEvent as unknown as { preventDefault?: () => void }).preventDefault?.();
            return;
          }
          s.tapUnmuted = blocked;
          s.tapPaused = !blocked && playing.playing;
          if (blocked) unmute();
          else togglePlay();
          s.tapTimer = setTimeout(() => {
            s.tapTimer = null;
          }, DOUBLE_MS);
        },
        onPanResponderTerminate: () => {
          endHold();
          g.current.hold = null;
          feed.current.slideBack();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [handle, size, rtl, at, playing.playing, blocked, w, page, turned],
  );

  // Phone browsers open their own long-press menu at about the time a hold starts and end the touch with it; the
  // surface turns that menu off, so holding right fast-forwards and holding left rewinds until the finger lets go.
  const surfaceRef = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = surfaceRef.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const off = (e: Event) => e.preventDefault();
    el.addEventListener('contextmenu', off);
    return () => el.removeEventListener('contextmenu', off);
  }, []);

  // Keyboards (web): Space pauses or plays; Down and Up move to the next or previous glint, Right and Left between
  // YuhBits (mirrored in Arabic), + and − change the volume, M turns the sound off or on, H hides or shows.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || !active || sheet || tools) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        slide(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (at > 0) slide(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') moveBit((e.key === 'ArrowRight') !== rtl);
      else if (e.key === 'h' || e.key === 'H') setChrome((c) => !c);
      // I: the small player (owner, 2026-12-23). It was free: Space, arrows, H, M, + and − keep their meanings.
      else if (e.key === 'i' || e.key === 'I') floatNow();
      else if (e.key === '+' || e.key === '=' || e.key === '-') setVolume(ringStep(handle ? levelOf(handle.player) : 1, e.key !== '-'));
      else if ((e.key === 'm' || e.key === 'M') && handle) {
        allowSound();
        handle.player.muted = !handle.player.muted;
        // Remembered until sound is turned back on (rule "autoplay-sound").
        void setPrefs({ videoMuted: handle.player.muted });
        showPill({ icon: handle.player.muted ? 'sound-off' : 'sound' });
        announcePlayback(w.t(handle.player.muted ? 'video.controls.soundOff' : 'video.controls.soundOn'));
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // YuhBits: the parts of this one video; a video without parts is one part.
  // A sheet or the controls cover the viewer: the details and buttons under them step aside so nothing shows through.
  const covered = sheet !== null || tools !== null;
  // YuhComments push the video up and it keeps playing (owner, 2026-12-17, YouTube): on upright phones and tablets the
  // video shrinks into the top of the screen (30%, 22% while typing, 14% with the emoji and sticker panel), the sheet
  // fills the rest, and a tap on the video closes the comments. Wide screens keep the side panel and the full video.
  const pushUp = sheet === 'talk' && size.width > 0 && size.width < parts.commentsStage.wideFrom && size.height > size.width;
  const [talkState, setTalkState] = useState<'reading' | 'typing' | 'panel'>('reading');
  const pushShare = talkState === 'panel' ? parts.commentsStage.panel : talkState === 'typing' ? parts.commentsStage.typing : parts.commentsStage.share;
  const screenH = useWindowDimensions().height;
  const [stageH] = useState(() => new Animated.Value(size.height));
  const watchRef = useRef<ComponentRef<typeof View>>(null);
  const [watchTop, setWatchTop] = useState(0);
  const [watchLeft, setWatchLeft] = useState(0);
  // The share is of the room under the app's own top bar, so a small video still shows under it.
  // While typing, the room is what the keyboard leaves, so the video, the list and the bar all fit above it.
  const roomH = talkState === 'typing' ? Math.max(watchTop + 1, screenH - keyboardHeight()) : screenH;
  // Never smaller than the smallest share of the whole screen (14%): with the video full screen there is no top bar
  // above it, and a 22% share of the room above the keyboard alone left the video too small to follow.
  const pushTo = pushUp ? Math.max(Math.round(screenH * parts.commentsStage.panel), Math.round(watchTop + (roomH - watchTop) * pushShare)) : size.height;
  useEffect(() => {
    if (!size.height) return;
    // The video fits the top room: scaled so its full height sits in it, moved up to the top of the screen.
    const target = pushUp ? Math.max(1, Math.min(size.height, pushTo - watchTop)) : size.height;
    if (reduced) stageH.setValue(target);
    else Animated.timing(stageH, { toValue: target, ...move(pushUp ? 'in' : 'out'), useNativeDriver: Platform.OS !== 'web' }).start();
    if (!pushUp) setTalkState('reading');
  }, [pushUp, pushTo, size.height, watchTop, reduced, stageH]);
  // Where the stage starts on the screen, read from the frame round it, which is never moved or scaled, and read again
  // each time YuhComments open: read once at the start, a screen still settling (sliding in, a notice above) gave a top
  // a third of the way down, and the video shrank to a strip with a gap under it.
  const frameRef = useRef<ComponentRef<typeof View>>(null);
  const measureTop = useCallback(() => {
    (frameRef.current as unknown as { measureInWindow?: (cb: (x: number, y: number) => void) => void } | null)?.measureInWindow?.((x, y) => {
      if (Number.isFinite(x)) setWatchLeft(Math.round(x));
      if (Number.isFinite(y)) setWatchTop(Math.max(0, Math.min(Math.round(y), Math.round(screenH / 3))));
    });
  }, [screenH]);
  useEffect(() => {
    if (size.height) measureTop();
  }, [pushUp, size.height, size.width, measureTop]);
  useEffect(() => {
    if (size.height) stageH.setValue(size.height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.height > 0]);
  const H = Math.max(1, size.height);
  const pushScale = stageH.interpolate({ inputRange: [0, H], outputRange: [0, 1], extrapolate: 'clamp' });
  const pushY = stageH.interpolate({ inputRange: [0, H], outputRange: [-H / 2, 0], extrapolate: 'clamp' });
  const mineVideo = item.creator !== null && item.creator.userId === me;
  // Save to phone, straight from the rail: the copy is made on the phone with the YuhShi mark, its progress said over the video.
  // Save to phone: the YuhShi Orbit ring round the Save icon shows the progress, with no words on screen (owner,
  // 2026-12-10, LOCKED); screen readers hear it. A refusal or a failure still says why in a short message.
  // Tap to save, tap again while the ring fills to stop it; nothing is kept (owner, 2026-12-11, `useSaveRing`).
  const saver = useSaveRing(w.t('save.stopped'));
  // Lit when this video is in one of your lists (learnt when Save to opens; never shown to anyone else).
  const [inList, setInList] = useState(item.mine?.listed === true);
  useEffect(() => setInList(item.mine?.listed === true), [item.id, item.mine?.listed]);
  // One tap saves to Watch later, like YouTube; holding opens Save Video for every list (owner, 2026-12-17). With a
  // mouse, keyboard or TV there is no hold, so a click opens Save Video (rule 19); so does a video already in a list.
  const quickSave = () => {
    if (saver.saving) return void save();
    if (input.buttons || inList) return setSheet('save');
    setInList(true);
    void session.queue('list.saved', me, { list: 'later', video: item.id }, 'essential');
    nudgeLaterOffline();
    say(w.t('lists.savedLater'), { said: w.t('lists.savedLaterSaid'), icon: 'timer' });
  };
  const saveRing = saver.ring;
  const save = async () => {
    if (saver.saving) return saver.stop();
    if (!item.saveable && !mineVideo) return say(w.t('video.saveOffShort'), { said: w.t('video.saveOff', { name: who }), icon: 'rail-save' });
    if (item.card) {
      // A text YuhYarn is saved as a picture of its card with the still YuhShi mark (registers/video.v1.json yarns.text).
      const card = item.card;
      const r = await saver.run(async (_signal, onProgress) => {
        const ok = await session.api.get(`/v1/videos/${item.id}/save`);
        if (!ok.ok) return 'failed';
        onProgress(0.5);
        const done = await savePhoto({ uri: '', card, username: item.creator?.username ?? null, mark: true, rtl: w.dir === 'rtl' });
        return done === 'saved' ? 'saved' : 'failed';
      });
      if (r === null || r === 'saved') return;
      return say(w.t('save.cardFailedShort'), { said: w.t('save.cardFailed'), icon: 'rail-save' });
    }
    if (!canSaveVideo()) return say(w.t('save.videoCantShort'), { said: w.t('save.videoCant'), icon: 'rail-save' });
    const r = await saver.run((signal, onProgress) => saveVideo({ uri: `${platform.apiBase}/v1/videos/${item.id}/save`, ...(authHeaders ? { headers: authHeaders } : {}), username: item.creator?.username ?? null, codes: item.source?.countries ?? [], kind: item.source?.kind ?? (item.format as EndKind), ...(item.paidBy ? { paid: w.t('camp.paidLabel', { brand: isolate(item.paidBy) }) } : {}), ...scanOf(item, w), rtl: w.dir === 'rtl', lite, onProgress, signal }));
    if (r === null || r === 'saved') return;
    say(w.t(r === 'unsupported' ? 'save.videoCantShort' : 'save.videoFailedShort'), { said: w.t(r === 'unsupported' ? 'save.videoCant' : 'save.videoFailed'), icon: 'rail-save' });
  };
  // YuhShare on a text YuhYarn shares its yuhshi.com address (there is no video to make): copied on the web, the
  // phone's share sheet on phones.
  const shareTextLink = async () => {
    if (!item.link) return say(w.t('links.cantCopy'));
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(item.link);
        say(w.t('video.more.copied'), { icon: 'rail-share' });
      } else await Share.share({ message: item.link });
    } catch {
      say(w.t('links.cantCopy'));
    }
  };
  const ringWords = useMemo(() => ({ progress: (percent: number) => w.t(item.card ? 'save.cardMaking' : 'save.making', { percent }), saved: w.t(item.card ? 'save.cardSaved' : 'save.videoSaved') }), [w, item.card]);
  // Your own video: your private totals under the icons, each from 5 (owner, 2026-12-08); nobody else gets them.
  const totals = mineVideo ? item.totals : undefined;
  const count = (n: number | null | undefined) => (n ? w.number(n, { notation: 'compact', maximumFractionDigits: 1 }) : null);
  // The rail, top to bottom (owner, 2026-12-03 and 2026-12-08; the set pill removed everywhere, decision 18): React, Comments, YuhGifts (other people's
  // videos), Share out, Save to phone, More.
  // Solid white icons with no words on them; each is named for screen readers and as a tooltip on the web.
  // Short screens: the rail stays a column beside the details, just smaller (approved YuhGlint layout).
  const railIcon = cramped && !sideways ? iconSize.md : undefined;
  // The bottom bar lies over Discover's videos (owner, 2026-12-18): what sits at the foot stays clear of it; a wide
  // video's page has the plain bar under it instead.
  const overBar = useBarOverVideo();
  const barInset = page ? 0 : overBar;
  const setPlainBar = useContext(BarPlain);
  // NEW UPDATE (owner, 2026-12-18): no bottom bar on the playing wide video's page, so its list scrolls on without end
  // like YouTube's; the down arrow at the top folds it into the mini player and the bar comes back.
  useEffect(() => {
    // YuhShi's own full screen covers the bar too.
    if ((!page && !own) || !active) return;
    setPlainBar(true);
    return () => setPlainBar(false);
  }, [page, own, active, setPlainBar]);
  // Only a video on the stage lets the bar pass through (never the end of a set, loading or an empty screen).
  const setVideoOn = useContext(BarVideo);
  useEffect(() => {
    if (page || !active) return;
    setVideoOn(true);
    return () => setVideoOn(false);
  }, [page, active, setVideoOn]);
  const rail = (
    <View style={{ flexDirection: sideways ? 'row' : 'column', alignItems: 'center', gap: parts.videoZones.railGap }} testID="video-rail">
      <RailButton size={railIcon} icon="rail-react" selected={reaction !== null} count={count(totals?.reactions)} accessibilityLabel={w.t('video.react')} onPress={() => setSheet('react')} testID="video-react" />
      {item.comments === 'off' ? null : <RailButton size={railIcon} icon="rail-comments" count={count(totals?.comments)} accessibilityLabel={w.t('video.comments')} onPress={() => setSheet('talk')} testID="video-comments" />}
      <RailButton size={railIcon} icon="rail-share" count={count(totals?.shares)} accessibilityLabel={w.t('video.rail.share')} onPress={() => (item.card ? void shareTextLink() : item.saveable || mineVideo ? setSheet('share') : say(w.t('video.shareOffShort'), { said: w.t('video.shareOff', { name: who }), icon: 'rail-share' }))} testID="video-share" />
      <RailButton size={railIcon} icon="rail-save" count={count(totals?.saves)} accessibilityLabel={saver.saving ? w.t('save.stop') : w.t('video.rail.save')} disabled={saveRing.phase === 'saved' || saveRing.phase === 'failed'} selected={inList} onPress={quickSave} onLongPress={() => setSheet('save')} longPressLabel={w.t('lists.saveToList')} ring={{ phase: saveRing.phase, progress: saveRing.progress, rtl: w.dir === 'rtl', lite, words: ringWords, onSettled: saver.settle, testID: 'video-save-ring' }} testID="video-save" />
      {/* YuhGifts (L25): only on other people's videos; never in exchanges, chats, messages or games. Last before More
          (owner, 2026-12-17): YuhLike, YuhComments, YuhShare, YuhSave, YuhGifts, More (registers/video.v1.json playback.rail). */}
      {item.creator && !mineVideo ? <RailButton size={railIcon} icon="rail-gift" accessibilityLabel={w.t('video.rail.gift')} onPress={() => setSheet('gift')} testID="video-gift" /> : null}
      <RailButton size={railIcon} icon="rail-more" accessibilityLabel={w.t('video.more')} onPress={() => setSheet('more')} testID="video-more" />
    </View>
  );
  // Very little room: the rail lies in rows under the details, with the smallest comfortable buttons.
  // On short screens the column keeps its order and scrolls within the space it has, never over the top row.
  // The seal is centred across the whole video: half the rail and its gap to the side away from the rail.
  const [railWidth, setRailWidth] = useState(0);
  const [zoneTall, setZoneTall] = useState(0);
  const railBox = cramped ? (
    <KeyboardScroll style={{ flexGrow: 0, maxHeight: size.height * 0.4 }} showsVerticalScrollIndicator={false} testID="video-rail-scroll">{rail}</KeyboardScroll>
  ) : rail;
  return (
    <BrightPicture bright={bright}>
    <View ref={frameRef} style={[{ flex: 1, backgroundColor: page ? themed.background : cinemaDark.background }, own ? ownFull(turned, win) : null]} onTouchStart={stillHere} {...(page ? ({ onMouseMove: pokeTools, onKeyDown: pokeTools, onFocus: pokeTools } as object) : sideways ? ({ onMouseMove: pokeTools, onKeyDown: pokeTools } as object) : {})} onLayout={(e) => {
      setPageWidth(e.nativeEvent.layout.width);
      measureTop();
    }} testID={page ? `watch-page-${item.id}` : undefined}>
    {/* The page's own light: the video's colours glow softly behind it and its title in dark theme (YouTube's ambient
        mode, kept within YuhShi's colours, worked out on the device). */}
    {page && dark ? (
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, start: 0, end: 0, height: stripHeight + parts.watchPage.glowBelow }}>
        <AmbientGlow id={item.id} on={!lite} />
      </View>
    ) : null}
    {slides ? (
      <View pointerEvents="none" style={[fill, { overflow: 'hidden' }]} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="video-edges">
        {canPeek(before) ? <Animated.View style={[fill, { transform: [{ translateY: Animated.subtract(drag, size.height) }] }]}><Peek item={before!} stage={size} /></Animated.View> : null}
        {canPeek(upNext[0]) ? <Animated.View style={[fill, { transform: [{ translateY: Animated.add(drag, size.height) }] }]}><Peek item={upNext[0]!} stage={size} /></Animated.View> : null}
      </View>
    ) : null}
    <Animated.View
      ref={watchRef}
      style={[{ flex: 1, backgroundColor: page ? cinemaDark.background : themed.background, overflow: 'hidden', transform: [{ translateX: shift }, { translateY: pushY }, { translateY: drag }, { scale: pushScale }] }, page ? { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', width: '100%', height: stripHeight } : null, own ? { flexGrow: 0, flexShrink: 0, width: turned ? win.height : win.width, height: turned ? win.width : win.height, backgroundColor: cinemaDark.background } : null]}
      testID={`watch-${item.id}`}
      onLayout={(e) => {
        const now = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height };
        if (item.aspect < 1 && !own) lastStage = now;
        setSize((was) => (was.width === now.width && was.height === now.height ? was : now));
      }}
      {...({ dataSet: { pushed: pushUp ? talkState : 'no' } } as object)}
    >
      <AmbientGlow id={item.id} on={!lite} onBright={setBright} />
      {item.card ? (
        // A text YuhYarn: its colour card here, under the scrims; its words go above them (after the surface).
        <View pointerEvents="none" style={fill}>
          <CardFill card={item.card.card} />
        </View>
      ) : (
        <StagePlayer item={item} plan={plan} label={item.title ?? w.t('video.untitled', { name: who })} onBlocked={() => {
          setBlocked(true);
          showPill({ icon: 'sound-off' });
          announcePlayback(w.t('viewer.tapForSound'));
        }} onSound={() => setBlocked(false)} onHandle={setHandle} stage={size} />
      )}
      {/* In-stream: an ad at a natural break of a long video its creator switched ads on for (registers/ads.v1.json). */}
      {adBreak ? <View style={[fill, { zIndex: 50, elevation: 50 }]}><InstreamBreak nav={nav} video={item.id} onDone={() => { setAdBreak(false); handle?.player.play(); }} /></View> : null}
      {chrome ? <View pointerEvents="none" style={[fill, scrim(cinema, 'top')]} /> : null}
      {/* The bottom shade only as tall as the words over it (NEW UPDATE, 2026-12-22); the full shade until they are measured. */}
      {chrome ? <View pointerEvents="none" style={!page && zoneTall > 0 ? zoneScrim(cinema, zoneTall + barInset + parts.videoZones.scrimPad) : [fill, scrim(cinema, 'bottom')]} testID="video-scrim-bottom" /> : null}
      <View pointerEvents="box-none" style={fill} {...responder.panHandlers} testID="video-gestures">
      <View ref={surfaceRef} style={[fill, Platform.OS === 'web' ? (holdSurface as object) : null]} accessible={false} testID="video-surface" />
      {item.card ? (
        // The words, clear of the top bar and of the name, rail and line at the foot. They only take touches when they
        // must scroll (the longest text at 200% text on a small phone); swipes and taps around them still work.
        <TextCardWords
          value={item.card}
          room={{ top: cramped ? 0.22 : 0.16, bottom: cramped ? 0.45 : 0.34 }}
          // Without touch, Previous and Next sit at the start edge: the words keep clear of them on both sides.
          side={input.buttons && chrome && !covered ? 0.2 : 0.08}
          scroll
          testID="text-yarn-card"
        />
      ) : null}

      <OnVideo>
      {covered ? null : chrome ? (
        <View pointerEvents="box-none" style={[fill, { justifyContent: 'space-between', paddingBottom: barInset }]}>
          <View pointerEvents="box-none" style={{ gap: space.sm, flexShrink: 0 }}>
            {/* Over a wide video's page only its kind shows, like YouTube's watch page; Market, the bell and search come back
                with the full screen. */}
            {top && !page ? (
              <View pointerEvents={sideTools ? 'box-none' : 'none'} style={[fadeStyle(sideTools), own ? { paddingTop: space.sm } : null]} testID="video-zone-top">{top(kindBadge)}</View>
            ) : page && top ? (
              // The wide video's page (NEW UPDATE, owner 2026-12-18): the down arrow into the mini player and captions at
              // the start, Market, the bell and search at the end, all fading with the rest; the kind is above the title.
              <View pointerEvents={pageTools ? 'box-none' : 'none'} style={fadeStyle(pageTools)} testID="watch-page-top">
                {top(
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs }}>
                    <RailButton size={iconSize.md} icon="expand" accessibilityLabel={w.t('watchPage.minimise')} onPress={floatNow} testID="watch-page-minimise" />
                    {item.captions?.tracks.length ? <RailButton size={iconSize.md} icon="captions" selected={prefs.captions} accessibilityLabel={w.t('watchPage.captions')} onPress={() => setSheet('captions')} testID="watch-page-captions" /> : null}
                  </View>,
                )}
              </View>
            ) : null}
            {tip && !listenOn && !cramped && !sideways && !page ? (
              // One line that leaves by itself, like every notice over a video (owner, 2026-12-23: "very minimal").
              <View style={{ alignItems: 'center', marginHorizontal: edge }} testID="viewer-saver-tip">
                <PassThroughPill icon="storage" label={w.t('viewer.saverTurnOnLong')} accessibilityLabel={w.t('viewer.saverTip')} onPress={() => { setPrefs({ videoQuality: 'data-saver' }); setTip(false); say(w.t('viewer.saverOn')); }} testID="viewer-saver-on" />
              </View>
            ) : null}
            {listenOn ? (
              // On very small screens it keeps clear of the rail.
              <View style={{ alignItems: !cramped ? 'center' : railFirst ? 'flex-end' : 'flex-start', marginHorizontal: edge }}>
                <PassThroughPill icon="video" label={w.t('video.listenBack')} onPress={() => setListening(null)} testID="video-listening" />
              </View>
            ) : null}
            {/* A browser that starts a video muted (NEW UPDATE, owner 2026-12-18): no button on the screen. The sound-off
                symbol shows for a moment and the first tap anywhere brings the sound; screen readers hear "Tap for sound". */}
          </View>
          {page ? (
            <View pointerEvents="box-none" style={{ gap: space.xxs }}>
              {/* Captions over the foot of the picture, in the reader's language, as on upright videos. On a very small video they
                  make room for the buttons and the line while those show, so none of them is pushed off its foot (2026-12-30). */}
              {prefs.captions && !(pageTools && isShortStrip(stripHeight, PixelRatio.getFontScale())) ? <View pointerEvents="none" style={{ paddingHorizontal: edge }}><Timed handle={handle}>{(t) => <CaptionLines captions={item.captions} time={t.time} />}</Timed></View> : null}
              {(
                <View pointerEvents={pageTools ? 'box-none' : 'none'} style={[{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: edge }, fadeStyle(pageTools), pageTools ? null : away]} testID="watch-page-line-tools">
                  {(item.bits?.length ?? 0) > 1 ? <Timed handle={handle}>{(t) => <BitName bits={item.bits!} time={t.time} onNext={() => moveBit(true)} />}</Timed> : null}
                  <View style={{ flex: 1 }} />
                  {lineEnd}
                </View>
              )}
              {/* The line across the whole foot, like YouTube's: a tap anywhere on it jumps there. On a very small video it lies
                  over the empty foot of the buttons above it, whole, rather than under the picture's edge. */}
              <View pointerEvents="box-none" style={{ marginTop: pageTools ? Math.min(0, stripHeight - STRIP_NEEDS) : 0 }}>
              <Timed handle={handle}>{(t) => <Progress bare handle={handle} time={t.time} length={t.length} share={t.length > 0 ? Math.min(1, t.time / t.length) : 0} bits={item.bits?.length ? item.bits : [{ start: 0, end: t.length || item.seconds }]} preview={{ id: item.id, copy: plan.copy, aspect: item.aspect }} />}</Timed>
              </View>
            </View>
          ) : sideways ? (
          <View pointerEvents="box-none" onLayout={(e) => setZoneTall(Math.round(e.nativeEvent.layout.height))} style={{ gap: parts.videoZones.gap, paddingBottom: own ? space.md : space.xs }} testID="video-zone-sideways">
            <View pointerEvents="box-none">
              <ReactionSeal cue={seal} above compact />
              <PlayPrompt cue={prompt} above />
              {prefs.captions ? <View pointerEvents="none" style={{ paddingHorizontal: edge }}><Timed handle={handle}>{(t) => <CaptionLines captions={item.captions} time={t.time} />}</Timed></View> : null}
            </View>
            {/* The line across the foot, with the YuhBit's name and leaving full screen at its end. */}
            <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingEnd: lineEnd ? edge : 0 }}>
              {(item.bits?.length ?? 0) > 1 ? <View style={{ paddingStart: edge }}><Timed handle={handle}>{(t) => <BitName bits={item.bits!} time={t.time} onNext={() => moveBit(true)} />}</Timed></View> : null}
              <View style={{ flex: 1 }}>
                <Timed handle={handle}>{(t) => <Progress handle={handle} time={t.time} length={t.length} share={t.length > 0 ? Math.min(1, t.time / t.length) : 0} bits={item.bits?.length ? item.bits : [{ start: 0, end: t.length || item.seconds }]} preview={item.card ? null : { id: item.id, copy: plan.copy, aspect: item.aspect }} />}</Timed>
              </View>
              {lineEnd}
            </View>
            {/* One row, mirrored in right to left: who and the title, More like this, the reactions. */}
            <View pointerEvents={sideTools ? 'box-none' : 'none'} style={[{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: parts.videoZones.rowGap, paddingHorizontal: edge }, fadeStyle(sideTools), sideTools ? null : away]} testID="video-sideways-row">
              {/* In very little room (200% text, small phones) the reactions move under the words rather than squeeze them. */}
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: parts.videoZones.sidewaysWordsMin, minWidth: 0, gap: space.xxs }} testID="video-sideways-who">
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: space.xxs }} testID="video-who">
                  {item.country ? <Flag code={item.country} size={20} ring={cinema.ink} /> : null}
                  <PersonDoor person={item.creator} name={item.country ? `${who}, ${w.country(item.country)}` : who} style={{ flexShrink: 1 }} testID="video-who-door"><Text variant="body.secondary" color={cinema.ink} style={[{ fontWeight: '700', flexShrink: 1 }, vshadow.text]} accessibilityLabel={item.country ? `${who}, ${w.country(item.country)}` : who} testID="video-name">{who}</Text></PersonDoor>
                  {item.creator && !mineVideo ? <KeepUpPill userId={item.creator.userId} name={who} value={keeping} onChange={setKeeping} /> : null}
                </View>
                {item.duet ? <DuetWith first={item.duet} /> : null}
                {item.title || item.description ? (
                  <TitleLine key={item.id} text={item.title ?? item.description ?? ''} color={cinema.ink} style={vshadow.text} onPress={() => setSheet('details')} testID={item.title ? 'video-title' : 'video-description'} />
                ) : null}
              </View>
              {/* More like this in the middle: its tag only where the row has room for it, so nothing overlaps. */}
              {similar ? <SimilarLine key={item.id} inline short={size.width < parts.videoZones.sidewaysTagFrom} words={similar.words} spoken={similar.spoken} onPress={() => onSimilar(similar.topics)} /> : null}
              <View style={{ flexShrink: 0, marginStart: 'auto' }} onLayout={(e) => setRailWidth(e.nativeEvent.layout.width)}>{rail}</View>
            </View>
          </View>
          ) : (
          <View pointerEvents="box-none" onLayout={(e) => setZoneTall(Math.round(e.nativeEvent.layout.height))} style={{ gap: parts.videoZones.gap, paddingBottom: space.xs, width: column ?? '100%', alignSelf: 'center', flexShrink: 1, minHeight: 0 }} testID="video-zone-bottom">
            {/* The rail on the side of the holding hand; captions and the details share the other side, low down. */}
            <View pointerEvents="box-none" style={{ flexDirection: railFirst ? 'row-reverse' : 'row', alignItems: 'flex-end', gap: cramped ? space.xs : parts.videoZones.rowGap, paddingHorizontal: edge, flexShrink: 1, minHeight: 0 }}>
              {/* The reaction seal sits just above the captions and the name, so it never covers them (owner, 2026-12-10). */}
              <View pointerEvents="box-none" style={{ flex: 1, minHeight: 0 }}>
              <ReactionSeal cue={seal} above compact={cramped} shift={railOnRight ? (railWidth + (cramped ? space.xs : parts.videoZones.rowGap)) / 2 : -(railWidth + (cramped ? space.xs : parts.videoZones.rowGap)) / 2} />
              <PlayPrompt cue={prompt} above shift={railOnRight ? (railWidth + (cramped ? space.xs : parts.videoZones.rowGap)) / 2 : -(railWidth + (cramped ? space.xs : parts.videoZones.rowGap)) / 2} />
              {/* Only as tall as its words (owner, 2026-12-17: "swipe ... instead pausing"): a scroll area grows to fill its
                  room on the web, and an empty one over the lower half of the video took the swipe from the surface. It
                  scrolls only when the words don't fit (200% text on a small phone). */}
              <KeyboardScroll style={[{ flexGrow: 0, minHeight: 0, maxHeight: size.height * (cramped ? parts.videoZones.infoShareShort : parts.videoZones.infoShare) }]} contentContainerStyle={{ gap: parts.videoZones.gap }} testID="video-info">
              {/* In very little room (200% text on a small phone) it stands over the name, first in what scrolls, so it never
                  meets the captions or the icons. */}
              {cramped && item.paidBy ? <PaidLabel brand={item.paidBy} color={cinema.ink} style={vshadow.text} /> : null}
              {prefs.captions ? <Timed handle={handle}>{(t) => <CaptionLines captions={item.captions} time={t.time} />}</Timed> : null}
              <View style={{ gap: space.xxs }}>
                {/* Approved YuhGlint layout: a small flag, the name and a small Keep up beside it; the caption under. */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs, rowGap: space.xxs }} testID="video-who">
                  {item.country ? <Flag code={item.country} size={20} ring={cinema.ink} /> : null}
                  <PersonDoor person={item.creator} name={item.country ? `${who}, ${w.country(item.country)}` : who} style={{ flexShrink: 1 }} testID="video-who-door"><Text variant="body.secondary" color={cinema.ink} style={[{ fontWeight: '700', flexShrink: 1 }, vshadow.text]} accessibilityLabel={item.country ? `${who}, ${w.country(item.country)}` : who} testID="video-name">{who}</Text></PersonDoor>
                  {item.creator && !mineVideo ? (
                    // A small glass Keep up pill beside the name (approved YuhGlint layout); the same part as in calls.
                    <KeepUpPill userId={item.creator.userId} name={who} value={keeping} onChange={setKeeping} />
                  ) : null}
                </View>
                {item.duet ? <DuetWith first={item.duet} /> : null}
                {/* Under the name: one minimal line, the title or the description's start, whole words with …; a tap opens
                    the details with the hashtags, YuhLike, YuhViews, YuhDate and the full description (owner, 2026-12-11). */}
                {item.title || item.description ? (
                  <TitleLine key={item.id} text={item.title ?? item.description ?? ''} color={cinema.ink} style={vshadow.text} lines={parts.videoZones.captionLines} expands tight onPress={() => setSheet('details')} testID={item.title ? 'video-title' : 'video-description'} />
                ) : item.hashtags?.length ? (
                  <TitleLine key={item.id} text={item.hashtags.map((t) => `#${t}`).join(' ')} color={cinema.ink} style={vshadow.text} onPress={() => setSheet('details')} testID="video-title" />
                ) : null}
              </View>
              </KeyboardScroll>
              </View>
              <View onLayout={(e) => setRailWidth(e.nativeEvent.layout.width)}>{railBox}</View>
            </View>
            <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingEnd: lineEnd ? edge : 0 }}>
              <View style={{ flex: 1 }}>
                <Timed handle={handle}>{(t) => <Progress handle={handle} time={t.time} length={t.length} share={t.length > 0 ? Math.min(1, t.time / t.length) : 0} bits={item.bits?.length ? item.bits : [{ start: 0, end: t.length || item.seconds }]} preview={item.card ? null : { id: item.id, copy: plan.copy, aspect: item.aspect }} />}</Timed>
              </View>
              {lineEnd}
            </View>
            {/* Similar videos, like Facebook's line under a Reel (owner, 2026-12-17), in place of "Swipe up for the next
                glint" (the gesture guide teaches the swipe once): the video's YuhTopic or hashtags as a search; a tap
                plays a set of similar videos to swipe through. */}
            {/* On the very shortest stages (a phone on its side at 200% text) the line gives its room to the name and the rail. */}
            {similar && size.height >= parts.videoZones.similarFromTall ? <SimilarLine key={item.id} words={similar.words} spoken={similar.spoken} onPress={() => onSimilar(similar.topics)} /> : null}
          </View>
          )}
        </View>
      ) : (
        <>
          {/* Details hidden: the captions stay, low and centred over the video like YouTube's (owner, 2026-12-11). */}
          {prefs.captions ? (
            <View pointerEvents="none" style={[fill, { justifyContent: 'flex-end', paddingHorizontal: edge, paddingBottom: barInset + size.height * parts.caption.fromBottom }]}>
              <Timed handle={handle}>{(t) => <CaptionLines captions={item.captions} time={t.time} testID="video-captions-hidden" />}</Timed>
            </View>
          ) : null}
          {/* Everything hidden (double tap): Show and More (with Report) stay one tap away. */}
          <View pointerEvents="box-none" style={{ position: 'absolute', top: space.md, end: space.md, flexDirection: 'row', gap: space.sm }}>
            <RailButton size={iconSize.md} icon="show" accessibilityLabel={w.t('viewer.show')} onPress={() => setChrome(true)} testID="viewer-show" />
            <RailButton size={iconSize.md} icon="more" accessibilityLabel={w.t('video.more')} onPress={() => setSheet('more')} testID="video-more-hidden" />
          </View>
        </>
      )}

      {/* No touch (a mouse or trackpad, a TV, the keyboard): Previous and Next as buttons at the start edge, since there is
          no swipe (owner, 2026-12-10). Touch devices swipe and never see them. */}
      {input.buttons && chrome && !covered && !page ? (
        <View pointerEvents="box-none" style={[fill, { justifyContent: 'center', alignItems: 'flex-start', paddingHorizontal: edge }]}>
          <View style={{ gap: space.sm }} testID="video-arrows">
            {at > 0 ? <RailButton size={iconSize.md} icon="collapse" accessibilityLabel={w.t('video.previous')} onPress={() => slide(-1)} testID="video-arrow-previous" /> : null}
            <RailButton size={iconSize.md} icon="expand" accessibilityLabel={w.t('video.next')} onPress={() => slide(1)} testID="video-arrow-next" />
            {/* Sound without touch (owner, 2026-12-11): on or off. The volume itself is the ring round Play and Pause
                in the controls circle, and + and − on the keyboard. */}
          </View>
        </View>
      ) : null}

      {chrome && tip && !listenOn && cramped && !covered && !page ? (
        // Very little room: the Data Saver tip floats over the video for its few seconds instead of pushing the details away.
        <View pointerEvents="box-none" style={[fill, { alignItems: 'center', justifyContent: 'center' }]}>
          <View style={{ alignItems: 'center', marginHorizontal: edge }} testID="viewer-saver-tip">
            <PassThroughPill icon="storage" label={w.t('viewer.saverTurnOnLong')} accessibilityLabel={w.t('viewer.saverTip')} onPress={() => { setPrefs({ videoQuality: 'data-saver' }); setTip(false); say(w.t('viewer.saverOn')); }} testID="viewer-saver-on" />
          </View>
        </View>
      ) : null}

      {/* With the details hidden or covered, a notice sits low on the video on its own, never over faces in the middle. */}
      {chrome && !covered ? null : <PlayPrompt cue={prompt} />}
      </OnVideo>
      </View>

      {/* Replay and play next: "Next in 5" low on the video, and "Still watching?" with the video paused. */}
      {auto.nextIn !== null ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', start: 0, end: 0, bottom: '24%', alignItems: 'center', paddingHorizontal: edge, zIndex: 4 }}>
          <NextIn seconds={auto.nextIn} onCancel={auto.cancelNext} onNow={auto.playNow} />
        </View>
      ) : null}
      <StillWatching open={auto.asking} onKeep={auto.keep} onStop={auto.stop} />

      {/* Playback feedback, symbols only (owner, 2026-12-10): never words over the video. */}
      <PlayWaiting on={active && playing.waiting && !tools && !blocked} />
      <PlayResting on={Boolean(handle) && active && !playing.playing && !playing.waiting && !tools && !blocked && sheet === null} />
      <PlayPulse cue={cue} />
      <PlayPill value={pill} />

      {tools === 'controls' && handle ? (
        <ControlsCircle
          handle={handle}
          solid={solid}
          onClose={() => setTools(null)}
          onLock={() => {
            setTools('locked');
            announcePlayback(w.t('video.announce.locked'));
          }}
          captions={captionMode}
          onSmall={() => { setTools(null); floatNow(); }}
          aimRef={aimRef}
          firstTime={!prefs.circleHintSeen}
          onHintSeen={() => setPrefs({ circleHintSeen: true })}
          onAct={(what, rate) => {
            buzz(8);
            if (what === 'back10' || what === 'fwd10') announcePlayback(w.t(what === 'back10' ? 'video.controls.back10Long' : 'video.controls.fwd10Long'));
            else if (what === 'play' || what === 'pause') announcePlayback(w.t(what === 'pause' ? 'video.announce.paused' : 'video.announce.playing'));
            else if (what === 'speed') announcePlayback(w.t('video.announce.speed', { n: String(rate ?? 1) }));
            // The ring shows its own level in the middle while it turns; screen readers hear it once it settles.
            else if (what === 'volume') volumeSaid((rate ?? 0) / 100);
            else {
              if (what === 'mute' || what === 'sound') void setPrefs({ videoMuted: what === 'mute' });
              announcePlayback(w.t(what === 'mute' ? 'video.controls.soundOff' : 'video.controls.soundOn'));
            }
          }}
        />
      ) : null}
      {tools === 'controls' && handle ? (
        // While the circle is open the progress line stays usable (owner, 2026-12-10).
        <View pointerEvents="box-none" style={[fill, { justifyContent: 'flex-end', paddingBottom: space.xs }]}>
          <View style={{ width: column ?? '100%', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingEnd: lineEnd ? edge : 0 }}>
            <View style={{ flex: 1 }}>
            <Timed handle={handle}>{(t) => <Progress handle={handle} time={t.time} length={t.length} share={t.length > 0 ? Math.min(1, t.time / t.length) : 0} bits={item.bits?.length ? item.bits : [{ start: 0, end: t.length || item.seconds }]} />}</Timed>
            </View>
            {lineEnd}
          </View>
        </View>
      ) : null}
      {tools === 'locked' ? (
        <Locked
          onUnlock={() => {
            setTools(null);
            announcePlayback(w.t('video.announce.unlocked'));
          }}
        />
      ) : null}
      {sheet === 'react' ? (
        <BottomSheet title={w.t('video.reactTitle')} onClose={() => setSheet(null)} testID="sheet-react">
          {item.engagement?.like ? <LikeLevel id={item.engagement.like} /> : null}
          <ReactionPicker chosen={reaction} onPick={react} />
          <Text variant="meta.footnote" tone="secondary">{w.t('video.reactPrivate', { name: who })}</Text>
        </BottomSheet>
      ) : null}
      {sheet === 'details' ? (
        <BottomSheet title={w.t('details.title')} onClose={() => setSheet(null)} testID="sheet-details">
          <VideoDetails
            videoId={item.id}
            music={item.loudness?.music === true}
            title={item.title}
            description={item.description}
            {...(item.links ? { links: item.links } : {})}
            hashtags={item.hashtags ?? []}
            topic={item.topic ?? null}
            creator={item.creator ? { userId: item.creator.userId, name: who, username: item.creator.username, country: item.creator.country ?? item.country } : null}
            own={mineVideo}
            keeping={keeping}
            onKeeping={setKeeping}
            country={item.country}
            language={item.language ?? null}
            captions={item.captions ?? null}
            format={formatName(w, item.format)}
            seconds={item.seconds}
            source={item.source ? { label: w.t(`video.from.${item.source.kind}` as WordKey), countries: item.source.countries } : null}
            postedAt={item.postedAt ?? null}
            reaction={reaction ? w.t(`video.reaction.${reaction}` as WordKey) : null}
            onReact={() => setSheet('react')}
            totals={mineVideo ? (item.totals ?? null) : null}
            engagement={item.engagement ?? null}
            searches={searches}
          />
        </BottomSheet>
      ) : null}
      {sheet === 'talk' ? (
        <TalkSheet
          videoId={item.id}
          searches={searches}
          mine={mineVideo}
          level={item.engagement?.comment ?? null}
          people={mineVideo ? (item.totals?.commentPeople ?? null) : null}
          topLine={pushUp ? pushTo : undefined}
          above={pushUp && handle && !item.card ? <RaisedControls handle={handle} centre={watchLeft + size.width / 2} half={(size.width * Math.min(1, (pushTo - watchTop) / H)) / 2} foot={pushTo} width={win.width} /> : undefined}
          onWriting={setTalkState}
          country={item.country}
          at={handle && !item.card ? { seconds: item.seconds, onSeek: (s) => {
            handle.player.currentTime = s;
            handle.player.play();
          }, now: () => handle.player.currentTime } : null}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'gift' ? (
        <BottomSheet title={w.t('gifts.title')} onClose={() => { setSheet(null); setGift(null); }} footer={<GiftSendBar picked={gift} target={item.creator ? { place: 'post', placeId: item.id, name: who } : null} />} testID="sheet-gift">
          <GiftsSheetBody creator={who} picked={gift} onPick={setGift} />
        </BottomSheet>
      ) : null}
      <ShareOutSheet scan={item} id={item.id} kind={item.source?.kind ?? (item.format as EndKind)} seconds={item.seconds} captions={item.captions ?? null} credit={item.creator?.username ?? null} own={mineVideo} open={sheet === 'share'} onClose={() => setSheet(null)} title={item.title ?? null} paidBy={item.paidBy ?? null} />
      {/* YuhSave opens Save to (owner, 2026-12-17): Save to phone, then Watch later, Favourites and your own lists. */}
      <SaveToSheet videoId={item.id} open={sheet === 'save'} onClose={() => setSheet(null)} onPhone={() => void save()} phoneOff={!item.saveable && !mineVideo} onHolding={setInList} testID="save-to" />
      {cardMenu ? (
        <BottomSheet title={cardMenu.title ?? w.t(`video.kind.${cardMenu.format}` as WordKey)} onClose={() => setCardMenu(null)} testID="sheet-card-more">
          <Row icon="timer" title={w.t('watchPage.saveLater')} onPress={() => { const it = cardMenu; setCardMenu(null); void session.queue('list.saved', me, { list: 'later', video: it.id }, 'essential'); say(w.t('lists.savedLater'), { said: w.t('lists.savedLaterSaid'), icon: 'timer' }); }} testID="card-more-later" />
          {cardMenu.link ? <Row icon="rail-share" title={w.t('video.rail.share')} onPress={() => { const link = cardMenu.link!; setCardMenu(null); void (async () => {
            try {
              if (Platform.OS === 'web') {
                if (navigator.share) await navigator.share({ url: link });
                else {
                  await navigator.clipboard.writeText(link);
                  say(w.t('video.more.copied'));
                }
              } else await Share.share({ message: link });
            } catch {
              say(w.t('links.cantCopy'));
            }
          })(); }} testID="card-more-share" /> : null}
        </BottomSheet>
      ) : null}
      {sheet === 'captions' ? (
        // Captions from the icon on the wide video (NEW UPDATE, owner 2026-12-18): on or off, and any language.
        <BottomSheet title={w.t('captions.title')} onClose={() => setSheet(null)} testID="sheet-captions">
          <Check label={w.t('captions.short')} checked={prefs.captions} onChange={(on) => void setPrefs({ captions: on })} testID="captions-on" />
          {prefs.captions ? <CaptionLanguageChoice captions={item.captions} testID="captions-language-page" /> : null}
        </BottomSheet>
      ) : null}
      {sheet === 'guide' ? (
        <BottomSheet title={w.t('viewer.hint.title')} onClose={() => setSheet(null)} testID="sheet-guide">
          <HowToWatch wide={wide} />
        </BottomSheet>
      ) : null}
      {sheet === 'more' ? (
        // More (owner, 2026-12-10): the shared swipe sheet, minimal: four round shortcuts, then two calm groups; every
        // answer shows in its own row, never a pop-up.
        <BottomSheet title={w.t('video.more')} onClose={() => setSheet(null)} testID="sheet-more">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', rowGap: parts.group.gap, columnGap: parts.group.shortcutGap }} testID="video-more-shortcuts">
            <Shortcut icon="back" label={w.t('video.previous')} disabled={at === 0} onPress={() => { setSheet(null); slide(-1); }} testID="video-previous" />
            <Shortcut icon="forward" label={w.t('video.next')} disabled={at >= total - 1} onPress={() => { setSheet(null); slide(1); }} testID="video-next" />
            <Shortcut icon="speed" label={w.t('video.controls.short')} name={w.t('viewer.circle')} disabled={Boolean(item.card)} onPress={() => { setSheet(null); setChrome(true); setTools('controls'); }} testID="video-open-controls" />
            <Shortcut icon="picture-in-picture" label={w.t('float.small')} disabled={Boolean(item.card)} onPress={() => { setSheet(null); floatNow(); }} testID="video-small-player" />
            <Shortcut icon="captions" label={w.t('captions.short')} name={prefs.captions ? w.t('captions.turnOff') : w.t('captions.turnOn')} selected={captionMode !== 'none' && prefs.captions} disabled={captionMode === 'none'} onPress={() => setPrefs({ captions: !prefs.captions })} testID="video-captions-more" />
          </View>
          {/* Caption language while watching (owner, 2026-12-11): any of the 122, the ones this video has first. */}
          {captionMode !== 'none' && prefs.captions ? <CaptionLanguageChoice captions={item.captions} testID="video-caption-language" /> : null}
          <RowGroup testID="video-more-keep">
            {item.card ? null : <DownloadButton item={item} who={who} />}
            {item.stream?.listenBytes && follower() ? <Row icon="sound" title={w.t(listenOn ? 'video.listenBack' : 'video.listen')} detail={listenOn ? undefined : w.t('video.listenHint', { size: w.size(item.stream.listenBytes) })} onPress={() => { setSheet(null); setListening(listenOn ? null : item.id); }} action testID="video-listen" /> : null}
            <DuetRows id={item.id} open={item.duets === true && !mineVideo} first={item.duet ?? null} onClose={() => setSheet(null)} />
            {item.link ? (
              // Its yuhshi.com address (never app.yuhshi.com): copied on every device; Share is on the rail.
              <Row
                icon="copy"
                title={w.t('links.copy')}
                // Shown left to right and wrappable only after a full stop or a slash, so the code is never split (L20).
                detail={`⁦${item.link.replace(/^https:\/\//, '').replace(/([./])/g, '$1​')}⁩`}
                trailing={linkNote ? <Text variant="label.control" color={themedColors.brand.text} accessibilityLiveRegion="polite" testID="video-copied">{linkNote}</Text> : undefined}
                onPress={async () => {
                  const ok = await copyText(item.link!);
                  setLinkNote(w.t(ok ? 'video.more.copied' : 'links.cantCopy'));
                  if (ok) setTimeout(() => setLinkNote(null), promptMs);
                }}
                action
                testID="video-copy-link"
              />
            ) : null}
            {input.buttons ? null : <Row icon="idea" title={w.t('viewer.hint.title')} onPress={() => setSheet('guide')} testID="video-how-to-watch" />}
            {item.creator && !mineVideo ? (
              // More › More from @username (approved YuhGlint layout): a set of this person's videos that you may see.
              <Row icon="profile" title={w.t('video.moreFrom', { name: item.creator.username ? handleText(item.creator.username) : who })} onPress={() => { setSheet(null); onMoreFrom(item.creator!.userId); }} testID="video-more-from" />
            ) : null}
            {item.source?.dropCode ? (
              <Row
                icon="forward"
                title={w.t('video.watchDrop')}
                onPress={() => {
                  setSheet(null);
                  // The drop this was cut from (open build list B8); a withdrawn or hidden one says only that.
                  const code = item.source!.dropCode!;
                  void session.api.get<{ id: string }>(`/v1/drops/code/${encodeURIComponent(code)}`).then((r) => {
                    if (r.ok) openDrop(r.data.id);
                    else say(w.t(r.status === 410 ? 'drops.card.withdrawn' : r.kind === 'offline' ? 'drops.card.offline' : 'drops.card.unavailable'));
                  });
                }}
                testID="video-watch-drop"
              />
            ) : null}
          </RowGroup>
          <RowGroup testID="video-more-less">
            <Row
              icon="hide"
              title={hiddenNote === 'video' ? w.t('video.more.fewer') : w.t('video.notThis')}
              trailing={hiddenNote === 'video' ? <Text variant="label.control" color={themedColors.brand.text} testID="video-undo">{w.t('common.undo')}</Text> : hiddenNote === 'offline' ? <Text variant="meta.footnote" tone="secondary">{w.t('video.needsConnection')}</Text> : undefined}
              onPress={async () => {
                const undo = hiddenNote === 'video';
                const r = await session.api.post(undo ? '/v1/videos/unhide' : '/v1/videos/hide', { target: item.id });
                setHiddenNote(r.ok ? (undo ? null : 'video') : 'offline');
              }}
              action
                testID="video-not-this"
            />
            {item.creator && !mineVideo ? (
              <Row
                icon="block"
                title={hiddenNote === 'creator' ? w.t('video.hiddenCreator', { name: who }) : w.t('video.notCreator', { name: who })}
                trailing={hiddenNote === 'creator' ? <Text variant="label.control" color={themedColors.brand.text}>{w.t('common.undo')}</Text> : undefined}
                onPress={async () => {
                  const undo = hiddenNote === 'creator';
                  const r = await session.api.post(undo ? '/v1/videos/unhide' : '/v1/videos/hide', { target: item.creator!.userId });
                  setHiddenNote(r.ok ? (undo ? null : 'creator') : 'offline');
                }}
                action
                testID="video-not-creator"
              />
            ) : null}
            <Row icon="mutual-yes" title={w.t('yuhFeedback.title')} detail={w.t('yuhFeedback.settingsDetail')} onPress={() => { setSheet(null); nav.feedback(); }} testID="video-feedback" />
            <Row icon="report" danger title={w.t('video.report')} onPress={() => setSheet('report')} testID="video-report" />
          </RowGroup>
        </BottomSheet>
      ) : null}
      {sheet === 'report' ? (
        // Report (owner, 2026-12-11): asks at once whether it's the creator or somebody else taking part in this video.
        <BottomSheet title={w.t('video.report')} onClose={() => setSheet(null)} testID="sheet-report">
          <ReportForm
            nav={nav}
            about={{ from: { kind: 'post', id: item.id }, creator: item.creator && !mineVideo ? { userId: item.creator.userId, username: item.creator.username, name: who } : null }}
            onDone={() => setSheet(null)}
            onCancel={() => setSheet(null)}
            testID="video-report-form"
          />
        </BottomSheet>
      ) : null}
    </Animated.View>
    {page ? (
      <WatchPageBelow
        item={item}
        who={who}
        mine={mineVideo}
        keeping={keeping}
        onKeeping={setKeeping}
        reaction={reaction}
        inList={inList}
        upNext={upNext}
        onSheet={(x) => setSheet(x)}
        onSave={quickSave}
        onShare={() => (item.saveable || mineVideo ? setSheet('share') : say(w.t('video.shareOffShort'), { said: w.t('video.shareOff', { name: who }), icon: 'rail-share' }))}
        onPlay={(it) => onPlay?.(it)}
        onKind={onKind ? () => onKind(item) : undefined}
        onFlags={(names) => say(names)}
        onLater={(it) => {
          // Hold a next video's picture: saved to Watch later without opening it (NEW UPDATE, owner 2026-12-18).
          void session.queue('list.saved', me, { list: 'later', video: it.id }, 'essential');
          say(w.t('lists.savedLater'), { said: w.t('lists.savedLaterSaid'), icon: 'timer' });
        }}
        onCardMore={setCardMenu}
      />
    ) : null}
    </View>
    </BrightPicture>
  );
}

/**
 * The video's line (owner, 2026-12-03): just above the bottom bar, like TikTok's; it stays while playing or paused
 * and hides only with everything else. Drag or tap along it to move; screen readers adjust it 10 s at a time.
 */
function Progress({ handle, time, length, share, bits, preview = null, bare = false }: { handle: Handle | null; time: number; length: number; share: number; bits: { start: number; end: number }[]; preview?: { id: string; copy: 'main' | 'small'; aspect: number } | null; bare?: boolean }) {
  const { edge } = useSpacing();
  const cinema = useCinema();
  const { w } = useApp();
  const [width, setWidth] = useState(0);
  // While the finger is on the line: where it points (0 to 1). The line grows, a picture of that moment rides above it,
  // and the video moves there when the finger lets go (owner, 2026-12-17: "Scrub preview").
  const [drag, setDrag] = useState<number | null>(null);
  const dragRef = useRef<number | null>(null);
  const lineRef = useRef<ComponentRef<typeof View>>(null);
  // The newest values for a drag in progress: the line redraws with the clock, and the drag must not start again with it.
  const live = useRef({ handle, width, length, bits });
  live.current = { handle, width, length, bits };
  const x0 = useRef(0);
  // Where the finger is along the line, 0 to 1. On the web from the line's own place on the screen, so it is right
  // when YuhShi has turned the video on its side (full screen inside another app's window) and for a finger that
  // started on the knob.
  const along = (e: GestureResponderEvent, dx: number): number => {
    const el = lineRef.current as unknown as HTMLElement | null;
    if (Platform.OS === 'web' && el?.getBoundingClientRect) {
      const r = el.getBoundingClientRect();
      const n = e.nativeEvent;
      const x = n.pageX - window.scrollX;
      const y = n.pageY - window.scrollY;
      return scrubShare(r, x, y);
    }
    const wd = live.current.width;
    return wd ? (x0.current + dx) / wd : 0;
  };
  const point = (v: number) => {
    const c = Math.max(0, Math.min(1, v));
    dragRef.current = c;
    setDrag(c);
  };
  const letGo = () => {
    const v = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    const { handle: h, length: len, bits: bs } = live.current;
    // Before the player knows its length (still loading), the video's own length from its parts still aims the tap.
    const L = len || bs[bs.length - 1]?.end || 0;
    if (v !== null && h && L) h.player.currentTime = v * L;
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          x0.current = e.nativeEvent.locationX;
          point(along(e, 0));
        },
        onPanResponderMove: (e, gs) => point(along(e, gs.dx)),
        onPanResponderRelease: letGo,
        onPanResponderTerminate: letGo,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const shown = drag !== null ? drag * Math.max(length, 0) : time;
  const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
  const total = Math.max(length, bits[bits.length - 1]?.end ?? 0, 1);
  const at = Math.max(0, bits.findIndex((b, k) => time < b.end || k === bits.length - 1));
  // Approved YuhGlint layout: one thin line, in segments when the video has YuhBits, with "YuhBit 1 of 2" beside it.
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, direction: 'ltr' }}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={bits.length > 1 ? `${w.t('viewer.progress')}, ${w.t('video.bitOf', { n: at + 1, of: bits.length })}` : w.t('viewer.progress')}
        accessibilityValue={{ text: `${clock(time)} / ${clock(length)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => handle?.player.seekBy(e.nativeEvent.actionName === 'increment' ? 10 : -10)}
        ref={lineRef}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={[{ flex: 1, height: space.xl, justifyContent: 'center' }, Platform.OS === 'web' ? ({ touchAction: 'none', cursor: 'pointer' } as object) : null]}
        testID="video-progress"
        {...responder.panHandlers}
      >
        {drag !== null && preview ? <ScrubPreview {...preview} at={shown} left={drag * width} width={width} /> : null}
        <View pointerEvents="none" style={{ flexDirection: 'row', gap: space.xs }}>
          {bits.map((b, k) => {
            const now = drag !== null ? shown : time;
            const here = Math.max(0, bits.findIndex((x, j) => now < x.end || j === bits.length - 1));
            const part = Math.max(0, Math.min(1, (now - b.start) / Math.max(0.1, b.end - b.start)));
            const line = drag !== null ? parts.scrub.lineDragging : parts.scrub.line;
            return (
              <View key={k} style={{ flex: (b.end - b.start) / total, height: line, borderRadius: radius.full, backgroundColor: cinema.glassBorder, overflow: 'hidden' }} testID={`video-bit-${k + 1}`}>
                <View style={{ width: `${(k < here ? 1 : k > here ? 0 : bits.length > 1 ? part : drag !== null ? drag : share) * 100}%`, height: line, backgroundColor: cinema.ink }} />
              </View>
            );
          })}
        </View>
        {/* The knob where the video is now (owner, 2026-12-18: "The circle nob is supposed to be there"; 2026-12-23: the
            same on every player, the YuhYarn player's Orbit spark): always on the line, larger while the finger holds it. */}
        {width > 0 ? (() => {
          const now = drag !== null ? shown : time;
          const gap = space.xs;
          const room = Math.max(0, width - gap * (bits.length - 1));
          let x = 0;
          for (let k = 0; k < bits.length; k++) {
            const b = bits[k]!;
            const seg = (room * (b.end - b.start)) / total;
            const last = k === bits.length - 1;
            if (now < b.end || last) {
              const part = bits.length > 1 ? Math.max(0, Math.min(1, (now - b.start) / Math.max(0.1, b.end - b.start))) : drag !== null ? drag : share;
              x += part * seg;
              break;
            }
            x += seg + gap;
          }
          // The one playhead of every player: YuhShi's Orbit spark (`ProgressSpark`), larger under the finger.
          return <ProgressSpark dragging={drag !== null} moving={Boolean(handle?.player.playing)} style={{ left: Math.max(0, Math.min(width, x)) }} testID="video-progress-knob" />;
        })() : null}
      </View>
      {bits.length > 1 && !bare ? <Text variant="meta.footnote" color={cinema.ink} style={[{ fontWeight: '700' }, parts.rail.textShadow]} testID="video-bit-label">{w.t('video.bitOf', { n: at + 1, of: bits.length })}</Text> : null}
    </View>
  );
}

/**
 * A wide video's page under the video (owner, 2026-12-17; NEW UPDATE 2026-12-18): YouTube's watch page in YuhShi's
 * details and style. The kind line above the title, the title in full, one quiet line (@username, the YuhLike word,
 * the YuhViews mineral, the YuhDate, more), one row of the creator's picture, Keep up and the actions as icons, the
 * YuhComments card (the top few YuhComments in turn, with dots; a tap opens them all on Top), one small row of chips
 * (the creator, then similar topics), and the next videos without end as full-width pictures.
 */
function WatchPageBelow({ item, who, mine, keeping, onKeeping, reaction, inList, upNext, onSheet, onSave, onShare, onPlay, onKind, onFlags, onLater, onCardMore }: { item: Item; who: string; mine: boolean; keeping: boolean; onKeeping: (on: boolean) => void; reaction: string | null; inList: boolean; upNext: Item[]; onSheet: (s: Sheet) => void; onSave: () => void; onShare: () => void; onPlay: (it: Item) => void; onKind?: () => void; onFlags: (names: string) => void; onLater: (it: Item) => void; onCardMore: (it: Item) => void }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const reduced = useReducedMotion();
  const [chip, setChip] = useState<string | null>(null);
  const [lists, setLists] = useState<Record<string, Item[] | null>>({});
  const topics = useMemo(() => [...new Set([...(item.topic ? [item.topic] : []), ...(item.hashtags ?? []).map((t) => t.replace(/^#/, ''))].filter(Boolean))].slice(0, parts.searchChips.topicsMax), [item.topic, item.hashtags]);
  const fetchSet = useCallback(
    async (key: string) => {
      if (lists[key] !== undefined) return;
      setLists((l) => ({ ...l, [key]: null }));
      const q = key === 'from' ? `kind=from&creator=${item.creator?.userId ?? ''}` : `kind=topic&topics=${encodeURIComponent(key.slice('topic:'.length))}`;
      const r = await session.api.get<{ set: SetView }>(`/v1/videos/sets?format=${item.format}&${q}&shape=wide`);
      setLists((l) => ({ ...l, [key]: r.ok ? r.data.set.items.filter((x) => x.id !== item.id).slice(0, parts.watchPage.listSize) : [] }));
    },
    [lists, session, item.creator?.userId, item.format, item.id],
  );
  useEffect(() => {
    if (topics.length) void fetchSet(`topic:${topics.join(',')}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The list goes on as you scroll, like YouTube's (NEW UPDATE, 2026-12-22): no Previous or Next buttons. The rest of
  // the set first, then videos on the same YuhTopics, then more wide videos, `listSize` at a time, until there are none.
  const [count, setCount] = useState<number>(parts.watchPage.listSize);
  const [extra, setExtra] = useState<Item[]>([]);
  const [extraDone, setExtraDone] = useState(false);
  const fetching = useRef(false);
  const [fetchingMore, setFetchingMore] = useState(false);
  const all = useMemo(() => {
    const seen = new Set<string>([item.id]);
    return [...upNext, ...(lists[`topic:${topics.join(',')}`] ?? []), ...extra].filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
  }, [upNext, lists, topics, extra, item.id]);
  const growList = useCallback(async () => {
    if (count < all.length) return setCount((c) => c + parts.watchPage.listSize);
    if (extraDone || fetching.current || chip !== null) return;
    fetching.current = true;
    setFetchingMore(true);
    const r = await session.api.get<{ set: SetView }>(`/v1/videos/sets?format=${item.format}&kind=fresh&shape=wide`);
    fetching.current = false;
    setFetchingMore(false);
    if (!r.ok) return;
    const fresh = r.data.set.items.filter((x) => x.id !== item.id && !all.some((a) => a.id === x.id));
    if (!fresh.length) return setExtraDone(true);
    setExtra((e) => [...e, ...fresh]);
    setCount((c) => c + parts.watchPage.listSize);
  }, [count, all, extraDone, chip, session, item.format, item.id]);
  const shown: Item[] | null = chip === null ? all.slice(0, count) : (lists[chip] ?? null);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [farDown, setFarDown] = useState(false);
  const { width: screenWide, height: screenTall } = useWindowDimensions();
  // Words under the action icons where they fit (Facebook's action bar); icons alone on the smallest screens and large text.
  const actionWords = screenWide >= parts.watchPage.actionWordsFrom && PixelRatio.getFontScale() <= 1.3;
  const chips: { id: string; label: string }[] = [
    ...(item.creator && !mine ? [{ id: 'from', label: w.t('watchPage.from', { name: who }) }] : []),
    // Hashtags have their one place above the title (owner, 2026-12-22): only the YuhTopic is a chip here, and a hashtag
    // someone tapped shows as a chip while its videos are listed, so they can go back to All.
    ...(item.topic ? [{ id: `topic:${item.topic}`, label: topicName(item.topic) }] : []),
    ...(chip && chip.startsWith('topic:') && chip !== `topic:${item.topic}` ? [{ id: chip, label: `#${chip.slice('topic:'.length)}` }] : []),
  ];
  const e = item.engagement ?? null;
  const posted = item.postedAt ? w.ago(item.postedAt).short : null;
  // The creator's own words in the reader's language, where they wrote them (the same as on upright videos).
  const own = item.translations?.[w.lang];
  const title = own?.title ?? item.title ?? item.description ?? w.t(`video.kind.${item.format}` as WordKey);
  // The YuhComments card: the top few, one at a time, with dots like YouTube's; a tap opens them all.
  const [firsts, setFirsts] = useState<{ id: string; words: string; original: string; name: string; userId: string | null; translatedFrom: string | null }[] | undefined>(undefined);
  // Translated YuhComments on the card use the one shared line and sheet (rule 40): See original, Rate.
  const [originalShown, setOriginalShown] = useState<Record<string, boolean>>({});
  const [rating, setRating] = useState<string | null>(null);
  const [both, setBoth] = useState(false);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (item.comments === 'off') return;
    void session.api.get<{ translates?: boolean; comments: Array<{ id: string; words: string; status: string; lang?: string; parentId?: string | null; person: { userId: string; displayName: string | null; username: string | null } | null }> }>(`/v1/videos/${item.id}/comments?order=top&lang=${encodeURIComponent(w.lang)}`).then(async (r) => {
      const tops = r.ok ? r.data.comments.filter((x) => x.status === 'shown' && !x.parentId && x.words).slice(0, parts.watchPage.commentsShown) : [];
      const out = [];
      for (const c of tops) {
        let words = c.words;
        let from: string | null = null;
        // Shown in the reader's language, saying so ("Translated from …"), as in the YuhComments themselves.
        if (c.lang && r.ok && r.data.translates) {
          const t = await session.api.post<{ words?: string }>(`/v1/videos/${item.id}/comments/${c.id}/translate`, { to: w.lang });
          if (t.ok && t.data.words) {
            words = t.data.words;
            from = c.lang;
          }
        }
        out.push({ id: c.id, words, original: c.words, name: c.person?.displayName ?? c.person?.username ?? '', userId: c.person?.userId ?? null, translatedFrom: from });
      }
      setFirsts(out);
    });
  }, [item.id, item.comments, session, w.lang]);
  useEffect(() => {
    if (!firsts || firsts.length < 2 || reduced) return;
    const t = setInterval(() => setAt((n) => (n + 1) % firsts.length), parts.watchPage.commentsEveryMs);
    return () => clearInterval(t);
  }, [firsts, reduced]);
  const first = firsts?.[at % Math.max(1, firsts.length)];
  const icon = (name: IconName, label: string, onPress: () => void, testID: string, selected = false) => (
    <IconButton key={testID} icon={name} accessibilityLabel={label} selected={selected} onPress={onPress} testID={testID} />
  );
  return (
    <View style={{ flex: 1 }}>
    <KeyboardScroll
      ref={scroller}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingTop: space.md, paddingBottom: space.xl, gap: space.md }}
      onScroll={(ev) => {
        const n = ev.nativeEvent;
        setFarDown(n.contentOffset.y > screenTall);
        if (n.contentOffset.y + n.layoutMeasurement.height > n.contentSize.height - parts.watchPage.moreWithin) void growList();
      }}
      scrollEventThrottle={200}
      testID="watch-page"
    >
      <View style={{ paddingHorizontal: edge, marginBottom: -space.sm }} testID="watch-page-kind">
        <KindLabel item={item} onVideo={false} onKind={onKind} onFlags={onFlags} />
      </View>
      {/* Hashtags in their one place, a small coloured line just above the title, like YouTube's (owner, 2026-12-22). */}
      {item.hashtags?.length ? (
        <View style={{ paddingHorizontal: edge, flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm, marginTop: -space.sm, marginBottom: -space.sm }} testID="watch-page-hashtags">
          {item.hashtags.slice(0, parts.watchPage.hashtagsShown).map((h) => {
            const tag = h.replace(/^#/, '');
            return (
              <Pressable
                key={tag}
                accessibilityRole="button"
                accessibilityHint={w.t('watchPage.tagHint')}
                onPress={() => {
                  setChip(`topic:${tag}`);
                  void fetchSet(`topic:${tag}`);
                  scroller.current?.scrollTo({ y: 0, animated: false });
                }}
                hitSlop={space.sm}
                style={({ pressed }) => ({ minHeight: touchTarget.min, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
                testID={`watch-page-tag-${tag}`}
              >
                <Text variant="meta.footnote" color={colors.brand.text} style={{ fontWeight: '600' }}>#{tag}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={w.t('watchPage.moreHint')} onPress={() => onSheet('details')} style={{ paddingHorizontal: edge, gap: space.xs, marginTop: -space.xs }} testID="watch-page-title">
        {/* Two lines, then a tap opens the details with the whole title (YouTube's; owner, 2026-12-22): a read-more clamp, on purpose. */}
        <View {...({ dataSet: { part: 'read-more' } } as object)}>
          <Text variant="heading.card" numberOfLines={2} testID="watch-page-title-words">{title}</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs, rowGap: space.xxs }} testID="watch-page-line">
          {item.creator ? <Text variant="meta.footnote" style={{ fontWeight: '600' }} testID="watch-page-handle">{item.creator.username ? handleText(item.creator.username) : who}</Text> : null}
          {e?.like ? <EngagementWord word={w.t(`engagement.YuhLike.${e.like}` as WordKey)} level={wordStrength('YuhLike', e.like)} tint={engagementTint(colors, 'pulse')} testID="watch-page-yuhlike" /> : null}
          {e?.mineral ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs }} testID="watch-page-yuhviews">
              <Mineral id={e.mineral} size={16} />
              <Text variant="meta.footnote" tone="secondary">{w.t(`engagement.mineral.${e.mineral}` as WordKey)}</Text>
            </View>
          ) : null}
          {posted ? <Text variant="meta.footnote" tone="secondary" testID="watch-page-date">{posted}</Text> : null}
          <Text variant="meta.footnote" style={{ fontWeight: '700' }}>{w.t('watchPage.moreShort')}</Text>
        </View>
      </Pressable>
      {/* The creator's picture and Keep up on one line, then the actions as one even bar across the width, so nothing
          ever goes off the screen at any width or text size (NEW UPDATE, 2026-12-22). */}
      {item.creator ? (
        <View style={{ paddingHorizontal: edge, flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID="watch-page-who">
          <View accessible accessibilityLabel={item.country ? `${who}, ${w.country(item.country)}` : who}>
            <PersonDoor person={item.creator} name={who}><Avatar name={who} size={36} hue={threadHue(item.creator.userId)} /></PersonDoor>
          </View>
          <PersonDoor person={item.creator} name={who} inside style={{ flex: 1, minWidth: 0 }}><Text variant="body.secondary" style={{ fontWeight: '600' }} aria-hidden testID="watch-page-who-name">{who}</Text></PersonDoor>
          {!mine ? <View style={{ flexShrink: 0 }}><KeepUpButton userId={item.creator.userId} name={who} value={keeping} onChange={onKeeping} /></View> : null}
        </View>
      ) : null}
      <View accessibilityRole="toolbar" style={{ paddingHorizontal: edge, flexDirection: 'row', alignItems: 'stretch' }} testID="watch-page-actions">
        <PageAction icon="rail-react" label={w.t('video.react')} words={actionWords} selected={reaction !== null} onPress={() => onSheet('react')} testID="page-react" />
        <PageAction icon="rail-share" label={w.t('video.rail.share')} words={actionWords} onPress={onShare} testID="page-share" />
        <PageAction icon="rail-save" label={w.t('video.rail.save')} words={actionWords} selected={inList} onPress={onSave} testID="page-save" />
        {item.creator && !mine ? <PageAction icon="rail-gift" label={w.t('video.rail.gift')} words={actionWords} onPress={() => onSheet('gift')} testID="page-gift" /> : null}
        <PageAction icon="rail-more" label={w.t('watchPage.moreActions')} words={actionWords} onPress={() => onSheet('more')} testID="page-more" />
      </View>
      {item.comments === 'off' ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel={first ? `${w.t('video.commentsTitle')}. ${first.name}: ${first.words}` : w.t('video.commentsTitle')} accessibilityHint={w.t('watchPage.commentsOpen')} onPress={() => onSheet('talk')} style={({ pressed }) => ({ marginHorizontal: edge, padding: parts.card.padding, gap: space.sm, borderRadius: parts.card.radius, backgroundColor: colors.background.secondary, opacity: pressed ? 0.8 : 1 })} testID="page-comments">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t('video.commentsTitle')}</Text>
            {e?.comment ? <EngagementWord word={w.t(`engagement.YuhComment.${e.comment}` as WordKey)} level={wordStrength('YuhComment', e.comment)} tint={engagementTint(colors, 'human')} testID="page-comments-level" /> : null}
            <View style={{ flexGrow: 1 }} />
            {firsts && firsts.length > 1 ? (
              <View aria-hidden style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs }} testID="page-comments-dots">
                {firsts.map((_, k) => <View key={k} style={{ width: k === at % firsts.length ? space.md : space.xs, height: space.xs, borderRadius: radius.full, backgroundColor: k === at % firsts.length ? colors.text.primary : colors.text.secondary, opacity: k === at % firsts.length ? 1 : 0.5 }} />)}
              </View>
            ) : null}
          </View>
          {firsts === undefined ? (
            <Skeleton shape="list" rows={1} />
          ) : first ? (
            <View style={{ gap: space.xxs }} testID="page-comments-first">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Avatar name={first.name} size={24 as never} hue={threadHue(first.userId ?? undefined)} />
                {/* Two lines at most: the whole YuhComment is a tap away (a read-more clamp, on purpose). */}
                <View style={{ flex: 1 }} {...({ dataSet: { part: 'read-more' } } as object)}>
                  <Text variant="body.secondary" numberOfLines={2}>{first.translatedFrom && originalShown[first.id] ? first.original : first.words}</Text>
                </View>
              </View>
              {first.translatedFrom ? <TranslatedLine from={first.translatedFrom} showingOriginal={!!originalShown[first.id]} onToggle={() => setOriginalShown((o) => ({ ...o, [first.id]: !o[first.id] }))} onRate={() => setRating(first.id)} testID="page-comments-translated" /> : null}
            </View>
          ) : (
            <Text variant="body.secondary" tone="secondary" testID="page-comments-none">{w.t('watchPage.commentsFirst')}</Text>
          )}
        </Pressable>
      )}
      <View style={{ gap: space.md }}>
        {chips.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={{ paddingHorizontal: edge, gap: space.sm }} {...({ dataSet: { part: 'scroll-row' } } as object)} testID="watch-page-chips">
            {chips.map((c) => (
              <Pressable
                key={c.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: chip === c.id }}
                aria-selected={chip === c.id}
                onPress={() => {
                  const next = chip === c.id ? null : c.id;
                  setChip(next);
                  if (next) void fetchSet(next);
                }}
                style={({ pressed }) => ({ minHeight: control.heightSmall, paddingHorizontal: space.md, borderRadius: radius.md, justifyContent: 'center', backgroundColor: chip === c.id ? colors.text.primary : colors.background.secondary, opacity: pressed ? 0.8 : 1 })}
                testID={`watch-chip-${c.id}`}
              >
                <Text variant="label.control" color={chip === c.id ? colors.background.main : colors.text.primary}>{c.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        {shown === null ? (
          <View style={{ paddingHorizontal: edge }}>
            <Skeleton shape="list" rows={3} />
          </View>
        ) : shown.length === 0 ? (
          <Text variant="body.secondary" tone="secondary" style={{ paddingHorizontal: edge }} testID="watch-page-empty">{w.t('watchPage.none')}</Text>
        ) : (
          <View accessibilityRole="list" style={{ gap: space.lg }} testID="watch-page-list">
            {shown.map((it) => <PageCard key={it.id} it={it} onPress={() => onPlay(it)} onLater={() => onLater(it)} onMore={() => onCardMore(it)} />)}
          </View>
        )}
      </View>
        {chip === null && shown !== null && shown.length > 0 && fetchingMore ? (
          <View style={{ paddingHorizontal: edge }} testID="watch-page-loading-more"><Skeleton shape="list" rows={2} /></View>
        ) : null}
      {rating && firsts?.find((f) => f.id === rating) ? (() => {
        const r = firsts.find((f) => f.id === rating)!;
        return (
          <TranslationSheet
            open
            onClose={() => setRating(null)}
            textKind="comments"
            textId={r.id}
            original={r.original}
            from={r.translatedFrom ?? 'und'}
            to={w.lang}
            showingOriginal={!!originalShown[r.id]}
            onToggle={() => setOriginalShown((o) => ({ ...o, [r.id]: !o[r.id] }))}
            both={both}
            onBoth={setBoth}
            onNever={() => undefined}
            onSettings={() => {
              setRating(null);
              openLanguageSettings();
            }}
            onOffensive={() => setOriginalShown((o) => ({ ...o, [r.id]: true }))}
          />
        );
      })() : null}
    </KeyboardScroll>
      {/* Back to top, once the list is a screen down (NEW UPDATE improvements, 2026-12-22). */}
      {farDown ? <BackToTop onPress={() => { scroller.current?.scrollTo({ y: 0, animated: !reduced }); setFarDown(false); }} /> : null}
    </View>
  );
}

/**
 * One action on a wide video's page: an icon with its Yuh name under it, the actions sharing the width evenly like
 * Facebook's action bar, so the row never runs off the screen; icons alone where words would not fit (the name is
 * still read out and shown on hover). 44 points to touch.
 */
function PageAction({ icon, label, words, selected = false, onPress, testID }: { icon: IconName; label: string; words: boolean; selected?: boolean; onPress: () => void; testID: string }) {
  const { colors } = useTheme();
  const ink = selected ? colors.brand.text : colors.text.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      {...(Platform.OS === 'web' ? ({ title: label } as object) : {})}
      style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: touchTarget.min, alignItems: 'center', justifyContent: 'center', gap: space.xxs, paddingVertical: space.xxs, borderRadius: radius.md, opacity: pressed ? 0.7 : 1 })}
      testID={testID}
    >
      <Icon name={icon} size={iconSize.md} color={ink} />
      {words ? <Text aria-hidden variant="meta.footnote" color={ink} align="center" style={selected ? { fontWeight: '700' } : undefined}>{label}</Text> : null}
    </Pressable>
  );
}

/** Back to top: a small pill floating at the top of a long list once it is a screen down. */
function BackToTop({ onPress }: { onPress: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: space.sm, start: 0, end: 0, alignItems: 'center' }}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => ({ minHeight: touchTarget.min, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', gap: space.xs, borderRadius: radius.full, backgroundColor: colors.text.primary, opacity: pressed ? 0.85 : 1 })}
        testID="back-to-top"
      >
        <Icon name="collapse" size={iconSize.sm} color={colors.background.main} />
        <Text variant="label.control" color={colors.background.main}>{w.t('watchPage.backToTop')}</Text>
      </Pressable>
    </View>
  );
}

/**
 * One next video, YouTube's structure: the picture across the width (at most the reading width), then the creator's
 * picture beside the title and one quiet line of the name, the YuhViews mineral and the YuhDate, and "…". Holding the
 * picture saves it to Watch later without opening it.
 */
function PageCard({ it, onPress, onLater, onMore }: { it: Item; onPress: () => void; onLater: () => void; onMore: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge, compact } = useSpacing();
  const who = nameOf(it.creator, w.t('video.someone'));
  const title = it.translations?.[w.lang]?.title ?? it.title ?? it.description ?? w.t(`video.kind.${it.format}` as WordKey);
  const mineral = it.engagement?.mineral ?? null;
  const posted = it.postedAt ? w.ago(it.postedAt).short : null;
  const line = [who, mineral ? w.t(`engagement.mineral.${mineral}` as WordKey) : null, posted].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: space.sm, paddingHorizontal: edge, width: '100%', maxWidth: parts.page.readingWidth + edge * 2, alignSelf: 'center' }} testID={`watch-card-${it.id}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${line}, ${timeOf(it.seconds)}`}
        accessibilityActions={[{ name: 'activate' }, { name: 'longpress', label: w.t('watchPage.saveLater') }]}
        onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'longpress' ? onLater() : onPress())}
        onPress={onPress}
        onLongPress={onLater}
        style={({ pressed }) => ({ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.background.secondary, opacity: pressed ? 0.85 : 1 })}
        testID={`watch-card-picture-${it.id}`}
      >
        {it.still || it.thumb ? <StillImage id={it.id} cover thumb={!!it.thumb} /> : null}
        <View style={{ position: 'absolute', bottom: space.xs, end: space.xs, paddingHorizontal: space.xs, borderRadius: radius.sm, backgroundColor: cinemaDark.glassStrong }}>
          <Text variant="meta.footnote" color={cinemaDark.ink}>{timeOf(it.seconds)}</Text>
        </View>
      </Pressable>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
        {/* Little room (small phones, zoom, very large text): the words keep the width; the name is in the line. */}
        {compact ? null : <PersonDoor person={it.creator} inside><Avatar name={who} size={36} hue={threadHue(it.creator?.userId)} /></PersonDoor>}
        <Pressable accessible={false} onPress={onPress} style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
          <Text variant="body.primary" style={{ fontWeight: '600' }}>{title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs }}>
            {mineral ? <Mineral id={mineral} size={14} /> : null}
            <Text variant="meta.footnote" tone="secondary" style={{ flexShrink: 1 }}>{line}</Text>
          </View>
        </Pressable>
        <IconButton icon="more" accessibilityLabel={w.t('watchPage.cardMore', { title })} onPress={onMore} testID={`watch-card-more-${it.id}`} />
      </View>
    </View>
  );
}

/** The wide video's Keep up: a small YouTube-size button that turns quiet grey when on (rule 33). */
function KeepUpButton({ userId, name, value, onChange }: { userId: string; name: string; value: boolean; onChange: (on: boolean) => void }) {
  const { w } = useApp();
  const keeper = useKeepUpToggle();
  return (
    <>
      <Button size="sm" variant="primary" selected={value} bold label={w.t(value ? 'video.keepingUp' : 'video.keepUp')} onPress={() => keeper.toggle(userId, name, !value, onChange)} testID="watch-page-keep-up" />
      <KeepUpUndo state={keeper} testID="watch-page-keep-up-undo" />
    </>
  );
}

/** Where a YuhGlint or YuhYarn was cut from (YuhCut): "From a YuhGo" with the countries' flags, and the drop while visible. */
/** Similar videos: one glass line with a search glass and the video's own words; a tap plays a similar set. */
export type SimilarOutcome = 'played' | 'none' | 'offline' | 'problem';

/**
 * More like this (owner, 2026-12-18: "Tapping does nothing. Why?"): a light glass chip at the start, YuhShi's own
 * stacked-videos icon, never a search box. A tap answers at once in the line: waiting, then the similar set plays, or
 * the line says there are none yet (or that it needs a connection) for a moment while the video keeps playing.
 */
function SimilarLine({ words, spoken, onPress, inline = false, short = false }: { words: string; spoken: string; onPress: () => Promise<SimilarOutcome>; inline?: boolean; short?: boolean }) {
  const cinema = useCinema();
  // Plain bold white, no chip (NEW UPDATE, owner 2026-12-18): only Keep up keeps a background over a video.
  const shadow = useOnVideoShadow();
  const { w } = useApp();
  // Below the compact width (small phones, zoom, very large text) a long hashtag can't fit unbroken: the chip says only
  // "More like this", and screen readers still hear which tag.
  const { edge, compact } = useSpacing();
  const [state, setState] = useState<'idle' | 'busy' | 'none' | 'offline' | 'problem'>('idle');
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  useEffect(() => {
    if (state === 'idle' || state === 'busy') return;
    const said = w.t(state === 'none' ? 'video.similarNone' : state === 'offline' ? 'video.similarOffline' : 'common.somethingWrong');
    announcePlayback(said);
    // A passing note: the one prompt timing (rule 25); the video keeps playing under it.
    const t = setTimeout(() => alive.current && setState('idle'), promptMs);
    return () => clearTimeout(t);
  }, [state, w]);
  const tap = () => {
    if (state === 'busy') return;
    setState('busy');
    void onPress().then((r) => {
      if (alive.current) setState(r === 'played' ? 'idle' : r);
    });
  };
  const text =
    state === 'none' ? w.t('video.similarNone') : state === 'offline' ? w.t('video.similarOffline') : state === 'problem' ? w.t('common.somethingWrong') : compact || short ? w.t('video.similarShort') : w.t('video.similar', { words });
  return (
    <View pointerEvents="box-none" style={{ flexDirection: 'row', paddingHorizontal: inline ? 0 : edge, flexShrink: inline ? 0 : 1, minWidth: 0 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={state === 'idle' || state === 'busy' ? w.t('video.similarSaid', { words: spoken }) : text}
        accessibilityState={{ busy: state === 'busy' }}
        onPress={tap}
        testID="video-similar"
        hitSlop={space.xs}
        style={({ pressed }) => ({ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: touchTarget.min, opacity: pressed ? 0.7 : 1 })}
      >
        {state === 'busy' ? <ActivityIndicator size="small" color={cinema.ink} testID="video-similar-busy" /> : <View style={shadow.icon}><Icon name="similar" size={iconSize.sm} color={cinema.ink} bold /></View>}
        <Text variant="label.control" color={cinema.ink} style={[{ flexShrink: 1, fontWeight: '700' }, shadow.text]} testID="video-similar-words">{text}</Text>
      </Pressable>
    </View>
  );
}

/** The kind of video, at the top start of the stage (YuhGlint, YuhYarn, YuhLesson). */
/** "Mexico and Kenya", in the reader's language. */
function listOf(words: string[], lang: string): string {
  try {
    return new Intl.ListFormat(lang, { type: 'conjunction' }).format(words);
  } catch {
    return words.join(', ');
  }
}

/** The names of the calls a video can be cut from: YuhShi's own names, the same in every language. */
const CALL_NAMES: Record<NonNullable<Item['source']>['kind'], string> = { yuhhop: 'YuhHop', yuhpub: 'YuhPub', yuhgo: 'YuhGo', 'g-yuhgo': 'G-YuhGo', yuhduet: 'YuhDuet' };

/**
 * The video's kind (NEW UPDATE, owner 2026-12-18: "Make it bigger like that of Reels ... all other categories of
 * videos should follow exact same size"): one large bold word, no pill. A cut from a call says the call's name with the
 * countries' flags right after it, the height of the letters. Over a video it is plain white with the picture's
 * shadow; on the wide video's page it takes the page's colours. A tap on the word plays more of that kind; a tap on the
 * flags shows the countries' names for a moment (screen readers hear them with the word).
 */
export function KindLabel({ item, onVideo, paid = true, onKind, onFlags }: { item: Item; onVideo: boolean; /** Off where the screen says "Paid partnership" itself, in very little room. */ paid?: boolean; onKind?: () => void; onFlags?: (names: string) => void }) {
  const { w } = useApp();
  const cinema = useCinema();
  const { colors } = useTheme();
  const shadow = useOnVideoShadow();
  // The same size for every kind, a step under a section title so it sits on one line with Market, the bell and search
  // (NEW UPDATE, 2026-12-22); one step smaller again where there is little room (small phones, zoom, very large text).
  const { compact } = useSpacing();
  const variant = compact ? 'body.primary' : 'heading.card';
  const word = item.source ? CALL_NAMES[item.source.kind] : w.t(`video.kind.${item.format}` as WordKey);
  const countries = item.source?.countries.slice(0, 3) ?? [];
  const names = listOf(countries.map((c) => w.country(c)), w.lang);
  const ink = onVideo ? cinema.ink : colors.text.primary;
  const flagSize = Math.round((compact ? typeScale.h3.fontSize * 0.8 : typeScale.h3.fontSize) * 0.9);
  return (
    <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
      {/* The kind is one word and never breaks; in very little room the flags go under it. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignSelf: 'flex-start', gap: space.xs, maxWidth: '100%' }} testID="video-kind">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={names ? `${word}, ${names}` : word}
          accessibilityHint={onKind ? w.t('video.kindMore', { kind: word }) : undefined}
          disabled={!onKind}
          onPress={onKind}
          hitSlop={space.xs}
          // A full touch area however small the word is drawn (44 points).
          style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, flexShrink: 0, minHeight: touchTarget.min, justifyContent: 'center' })}
          testID="video-kind-word"
        >
          {onVideo ? (
            <Text variant={variant} color={ink} style={[{ fontWeight: '800' }, shadow.text]}>{word}</Text>
          ) : (
            // On a page the kind is a small badge in Spirit, so it never reads as the title under it (owner, 2026-12-23).
            <View style={{ paddingHorizontal: parts.kindBadge.padX, paddingVertical: parts.kindBadge.padY, borderRadius: radius.full, borderWidth: 1, borderColor: colors.text.link, alignSelf: 'flex-start' }} testID="video-kind-badge">
              <Text variant="label.control" color={colors.text.link} style={{ fontWeight: '800', letterSpacing: parts.kindBadge.spacing }}>{word}</Text>
            </View>
          )}
        </Pressable>
        {countries.length ? (
          <Pressable
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onPress={() => onFlags?.(names)}
            hitSlop={space.xs}
            style={{ flexDirection: 'row' }}
            testID="video-kind-flags"
          >
            {countries.map((c, k) => (
              <View key={c} style={{ marginStart: k ? -Math.round(flagSize / 3) : 0 }}><Flag code={c} size={flagSize} ring={onVideo ? cinema.ink : colors.background.main} /></View>
            ))}
          </Pressable>
        ) : null}
      </View>
      {paid && item.paidBy ? <PaidLabel brand={item.paidBy} {...(onVideo ? { color: ink, style: shadow.text } : {})} /> : null}
    </View>
  );
}

/** The three gestures taught while watching, one short line on each of the first three upright videos. */
const GUIDE_LINES: readonly { short: WordKey; full: WordKey }[] = [
  { short: 'viewer.hint.short.next', full: 'viewer.hint.swipeUp' },
  { short: 'viewer.hint.short.hold', full: 'viewer.hint.hold' },
  { short: 'viewer.hint.short.hide', full: 'viewer.hint.tap' },
];
let taught = 0;
let taughtOn: string | null = null;

/** How to watch, in a sheet from More: only the gestures that work on this video. */
function HowToWatch({ wide }: { wide: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const lines: [IconName, WordKey][] = [
    ...(wide ? [] : ([['expand', 'viewer.hint.swipeUp'], ['forward', 'viewer.hint.swipeSide']] as [IconName, WordKey][])),
    ['speed', 'viewer.hint.hold'],
    ['play', 'viewer.hint.tap'],
    ['sound', 'viewer.hint.volume'],
  ];
  return (
    <View style={{ gap: space.lg }}>
      {lines.map(([icon, key]) => (
        <View key={key} style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
          <Icon name={icon} color={colors.text.secondary} />
          <Text variant="body.primary" style={{ flex: 1 }}>{w.t(key)}</Text>
        </View>
      ))}
    </View>
  );
}

/** The side panel's width on wide screens. */
const SIDE_PANEL = 420;
const fill = { position: 'absolute' as const, top: 0, bottom: 0, start: 0, end: 0 };

/** Whether a drag that starts on this element belongs to it, not to the feed: the progress line (it seeks), and on the
 *  web words that really scroll in the direction of the drag. Elsewhere (phones) only the progress line, by its id. */
function keepsOwnDrag(target: unknown, vertical: boolean): boolean {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return false;
  let el = target as HTMLElement | null;
  while (el && el instanceof HTMLElement) {
    const id = el.dataset?.testid;
    if (id === 'video-progress' || id === 'video-gestures') return id === 'video-progress';
    const cs = getComputedStyle(el);
    if (vertical ? /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1 : /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) return true;
    el = el.parentElement;
  }
  return false;
}
/** Scrims keep words and controls readable over any picture (contrast guard). */
/** The bottom shade sized to the words: `height` from the foot of the video. */
function zoneScrim(cinema: CinemaColors, height: number): object {
  // Fixed to the foot only: never `fill` with its top cleared, which left the shade hanging from the top of the video
  // with a hard edge across the middle (owner's screenshots, 2026-12-22).
  const foot = { position: 'absolute' as const, start: 0, end: 0, bottom: 0, height };
  return Platform.OS === 'web' ? { ...foot, backgroundImage: cinema.scrimZoneImage } : { ...foot, backgroundColor: cinema.scrimBottomTint };
}
function scrim(cinema: CinemaColors, where: 'top' | 'bottom'): object {
  if (Platform.OS === 'web') return { backgroundImage: where === 'top' ? cinema.scrimTopImage : cinema.scrimBottomImage };
  return where === 'top' ? { bottom: undefined, height: 120, backgroundColor: cinema.scrimTopTint } : { top: undefined, height: 320, backgroundColor: cinema.scrimBottomTint };
}
function glassPill(cinema: CinemaColors, solid: boolean): object {
  return [{ borderRadius: radius.full, borderWidth: 1, borderColor: cinema.glassBorder, backgroundColor: solid ? cinema.glassSolid : cinema.glass }, solid ? null : { backdropFilter: `blur(${parts.glass.blur}px)` }];
}
function Chip({ text, tint = false }: { text: string; tint?: boolean }) {
  const cinema = useCinema();
  return (
    <View style={{ borderRadius: parts.chip.radius, paddingHorizontal: space.sm + 2, paddingVertical: space.xxs + 1, backgroundColor: tint ? cinema.tealGlass : cinema.glass, borderWidth: 1, borderColor: tint ? cinema.tealGlassBorder : cinema.glassBorder }}>
      <Text variant="label.control" color={cinema.ink}>{text}</Text>
    </View>
  );
}

/**
 * The video in the viewer: fills it in its own shape, with its still underneath while it loads. Plays at once with
 * sound (owner, 2026-12-03 and 2026-12-10); where the browser refuses sound before a first tap, it plays muted and
 * says so, and gets its sound back at the first tap or key anywhere.
 */
export function StagePlayer({ item, plan, label, onBlocked, onSound, onHandle, stage, localUri }: { item: Item; plan: ReturnType<typeof playPlan>; label: string; onBlocked: () => void; onSound: () => void; onHandle: (h: Handle | null) => void; stage: { width: number; height: number }; /** A copy kept on this phone (a YuhYarn ready offline): played instead of the one on YuhShi. */ localUri?: string }) {
  const fit = fillFor(item.aspect, stage);
  const deck = useDeck(localUri ? null : item.id);
  // Listen only ends with this video.
  useEffect(() => () => setListening(null), [item.id]);
  return (
    <>
      <Backdrops item={item} fit={fit} />
      {deck ? (
        <DeckSeat deck={deck} id={item.id} stage fit={fit} label={label} onBlocked={onBlocked} onSound={onSound} onHandle={onHandle} />
      ) : (
        <Playing id={item.id} copy={plan.copy} label={label} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }} autoPlay onBlocked={onBlocked} onSound={onSound} loudness={item.loudness ?? null} fit={fit} onHandle={onHandle} localUri={localUri} stream={item.stream} limit={plan.limit} />
      )}
    </>
  );
}

/** What shows until the video's own first picture: its still, or the picture its creator chose, never a dark screen. */
function Backdrops({ item, fit }: { item: Item; fit: 'cover' | 'contain' }) {
  if (!item.still && !item.thumb) return null;
  const thumb = !item.still;
  return (
    <>
      {/* Shown whole: a soft glow of its own picture fills the rest (YuhShi's own, instead of black bars). */}
      {fit === 'contain' ? <View pointerEvents="none" style={[fill, { opacity: parts.videoFill.glowOpacity }]} testID={`glow-${item.id}`}><StillImage id={item.id} cover thumb={thumb} blur={parts.videoFill.glowBlur} /></View> : null}
      <View pointerEvents="none" style={fill} testID={`still-${item.id}`}><StillImage id={item.id} cover={fit === 'cover'} thumb={thumb} full /></View>
    </>
  );
}

/**
 * The video above or below, at the edge of a swipe: it comes with the finger, already showing its own first picture (owner,
 * 2026-12-30, rule "instant-video").
 */
function Peek({ item, stage }: { item: Item; stage: { width: number; height: number } }) {
  const deck = useDeck(item.id);
  const fit = fillFor(item.aspect, stage);
  return (
    <View style={[fill, { backgroundColor: cinemaDark.background, overflow: 'hidden' }]} testID={`peek-of-${item.id}`}>
      <Backdrops item={item} fit={fit} />
      {deck ? <DeckSeat deck={deck} id={item.id} stage={false} fit={fit} label="" /> : null}
    </View>
  );
}

/** Cover the stage edge to edge when that crops little (an upright video on a phone); otherwise show it whole. */
/** Fading on the wide video's page (parts.watchPage.toolsMs): out at the panel-closing pace, never removed. */
/** Faded details take no room, so captions and the line sit at the lowest place (owner, 2026-12-23). */
const away = { height: 0, minHeight: 0, overflow: 'hidden' } as const;

function fadeStyle(shown: boolean): object {
  // Faded details can't be touched either: on the web a hidden part's buttons would still take taps (rows inside pass
  // touches through to their buttons), so it is hidden outright once the fade ends.
  return { opacity: shown ? 1 : 0, ...(Platform.OS === 'web' ? { visibility: shown ? 'visible' : 'hidden', transition: `opacity ${moveCss('out')}, visibility 0s linear ${shown ? 0 : motion.panelOut}ms` } : {}) };
}

/**
 * The YuhBit playing now, named in the line like YouTube's chapters (NEW UPDATE, owner 2026-12-18): its name when the
 * creator gave one in YuhStudio, else "YuhBit 2 of 3"; a tap goes on to the next part.
 */
function BitName({ bits, time, onNext }: { bits: { start: number; end: number; name?: string | null }[]; time: number; onNext: () => void }) {
  const { w } = useApp();
  const cinema = useCinema();
  const shadow = useOnVideoShadow();
  const here = Math.max(0, bits.findIndex((b, k) => time < b.end || k === bits.length - 1));
  const name = bits[here]?.name || w.t('video.bitOf', { n: here + 1, of: bits.length });
  const last = here >= bits.length - 1;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityHint={last ? undefined : w.t('watchPage.nextBit')} disabled={last} onPress={onNext} hitSlop={space.xs} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.xxs, minHeight: touchTarget.min, opacity: pressed ? 0.7 : 1, flexShrink: 1 })} testID="watch-page-bit">
      <Text variant="meta.footnote" color={cinema.ink} numberOfLines={1} style={[{ fontWeight: '700', flexShrink: 1 }, shadow.text]}>{name}</Text>
      {last ? null : <View style={shadow.icon}><Icon name="forward" size={iconSize.sm} color={cinema.ink} bold /></View>}
    </Pressable>
  );
}

/**
 * YuhShi's own full screen where the browser refuses its own (inside another app's window): the video fills the
 * window above everything, turned a quarter to the right on an upright screen so it plays sideways.
 */
function ownFull(turned: boolean, win: { width: number; height: number }): object {
  const base = { position: Platform.OS === 'web' ? 'fixed' : 'absolute', top: 0, left: 0, zIndex: 1000, backgroundColor: cinemaDark.background };
  return turned
    ? { ...base, width: win.height, height: win.width, transformOrigin: 'top left', transform: [{ translateX: win.width }, { rotate: '90deg' }] }
    : { ...base, width: win.width, height: win.height };
}

/** A wide video's page: how tall its video strip is across `width`. */
export const stripHeightFor = (aspect: number, width: number) => Math.round(width / Math.min(aspect, parts.watchPage.maxAspect));
/** What the two rows of buttons and the line over a wide video take together. */
const STRIP_NEEDS = touchTarget.min * 2 + space.lg + space.md + space.xxs;
/** Too short for the kind and the line's buttons over the picture (parts.watchPage.overlayMin, times the text size). */
export const isShortStrip = (height: number, fontScale: number) => height < parts.watchPage.overlayMin * fontScale;

/** Discover's two sections (NEW UPDATE, owner 2026-12-18): Glints for upright and square videos, Watch for wide ones. */
export type Shape = 'vertical' | 'wide';
/** A video's section by its shape alone: from parts.watchPage.wideFrom wide for every 1 high it is a Watch video. */
export const shapeOf = (it: { aspect: number; card?: unknown }): Shape => (!it.card && it.aspect >= parts.watchPage.wideFrom ? 'wide' : 'vertical');

/** A finger's place along the line, 0 to 1: across it as drawn, or down it where the video is turned on its side. */
export function scrubShare(line: { left: number; top: number; width: number; height: number }, x: number, y: number): number {
  const v = line.width >= line.height ? (line.width ? (x - line.left) / line.width : 0) : (y - line.top) / line.height;
  return Math.max(0, Math.min(1, v));
}

export function fillFor(aspect: number, stage: { width: number; height: number }): 'cover' | 'contain' {
  if (!(aspect > 0) || aspect >= 1 || !stage.width || !stage.height) return 'contain';
  const screen = stage.width / stage.height;
  const loss = aspect < screen ? 1 - aspect / screen : 1 - screen / aspect;
  return loss <= parts.videoFill.coverLoss ? 'cover' : 'contain';
}

/**
 * The video's still under Data Saver (owner 2026-12-03: a picture of the video, not a dark screen, before choosing to
 * spend the data). A few KB; decorative, since the Play button says what it is and how big.
 */

/**
 * "How did this land?" (owner, 2026-12-09): the five quick picks, then More reactions opens the four groups. Every
 * reaction sits in an equal-width cell with its icon at the same size and place; one column at large text.
 */
/** The video's YuhLike word at the top of How did this land? (owner, 2026-12-11): what everyone sees, never a number. */
function LikeLevel({ id }: { id: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const word = w.t(`engagement.YuhLike.${id}` as WordKey);
  return (
    <View style={{ alignItems: 'flex-start' }} accessible accessibilityLabel={w.t('engagement.spoken', { name: 'YuhLike', word })} testID="react-level">
      <EngagementWord word={word} level={wordStrength('YuhLike', id)} tint={engagementTint(colors, 'pulse')} />
    </View>
  );
}

export function ReactionPicker({ chosen, onPick }: { chosen: string | null; onPick: (k: string) => void }) {
  const { w } = useApp();
  const quick = video.reactions.list.filter((r) => r.quick);
  const [more, setMore] = useState(() => Boolean(chosen && !quick.some((r) => r.id === chosen)));
  return (
    <View style={{ gap: space.md }}>
      <ReactionGrid ids={quick.map((r) => r.id)} chosen={chosen} onPick={onPick} label={w.t('video.reactTitle')} />
      <Button
        size="sm"
        variant="ghost"
        icon={more ? 'collapse' : 'expand'}
        label={w.t(more ? 'video.fewerReactions' : 'video.moreReactions')}
        selected={more}
        onPress={() => setMore((m) => !m)}
        testID="react-more"
      />
      {more
        ? video.reactions.groups.map((g) => (
            <View key={g} style={{ gap: space.xs }} testID={`react-group-${g}`}>
              <Text variant="label.control" accessibilityRole="header">{w.t(`video.reactionGroup.${g}` as WordKey)}</Text>
              <ReactionGrid ids={video.reactions.list.filter((r) => r.group === g && !r.quick).map((r) => r.id)} chosen={chosen} onPick={onPick} label={w.t(`video.reactionGroup.${g}` as WordKey)} />
            </View>
          ))
        : null}
    </View>
  );
}

function ReactionGrid({ ids, chosen, onPick, label }: { ids: string[]; chosen: string | null; onPick: (k: string) => void; label: string }) {
  const { width } = useWindowDimensions();
  const one = PixelRatio.getFontScale() > 1.3 || width < 360;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {ids.map((k) => (
        <View key={k} style={{ flexBasis: one ? '100%' : '47%', flexGrow: 1 }}>
          <ReactionTile kind={k} on={chosen === k} onPress={() => onPick(k)} />
        </View>
      ))}
    </View>
  );
}

/** One reaction: icon at a fixed size and place, the words beside it; the chosen one is filled, tapping again takes it back. */
function ReactionTile({ kind, on, onPress }: { kind: string; on: boolean; onPress: () => void }) {
  const { w } = useApp();
  const cinema = useCinema();
  const label = w.t(`video.reaction.${kind}` as WordKey);
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      aria-checked={on}
      accessibilityLabel={label}
      onPress={onPress}
      testID={`react-${kind}`}
      style={({ pressed }) => ({
        minHeight: touchTarget.comfortable,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingHorizontal: space.md,
        paddingVertical: space.xs,
        borderRadius: radius.md,
        borderWidth: borderWidth.control,
        borderColor: on ? brand.spirit : cinema.glassBorder,
        backgroundColor: on ? brand.spirit : pressed ? cinema.glassStrong : cinema.glass,
      })}
    >
      <Icon name={REACTION_ICONS[kind] ?? 'stamp'} size={iconSize.md} color={on ? neutral.white : cinema.ink} />
      <Text variant="label.control" color={on ? neutral.white : cinema.ink} style={{ flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}

/**
 * A sheet over the stage: the shared Sheet inside the viewer, so the video stays in view; a panel at the side on wide
 * screens. It swipes on touch devices and shows Close only where swiping isn't possible (owner, 2026-12-10).
 */
/** A round shortcut with one word under it (More's top row); every gesture also has a button here (L24). */
function Shortcut({ icon, label, name, selected = false, disabled = false, onPress, testID }: { icon: IconName; label: string; name?: string; selected?: boolean; disabled?: boolean; onPress: () => void; testID?: string }) {
  const { colors } = useTheme();
  const G = parts.group;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name ?? label}
      accessibilityState={{ selected, disabled }}
      aria-selected={selected}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      // No shrinking below its word: at large text the four wrap to two rows instead of breaking a word.
      style={({ pressed }) => ({ flexGrow: 1, flexBasis: parts.group.shortcut, alignItems: 'center', gap: space.xs, opacity: disabled ? 0.38 : 1, transform: [{ scale: pressed ? parts.press.scale : 1 }] })}
    >
      <View style={{ width: G.shortcut, height: G.shortcut, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? colors.brand.fill : colors.background.secondary }}>
        <Icon name={icon} size={iconSize.md} color={selected ? colors.brand.onFill : colors.brand.text} />
      </View>
      <Text variant="meta.footnote" align="center" style={{ fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** A calm group of rows: rounded, hairline separators, a small gap between groups. */
export function RowGroup({ children, testID }: { children: ReactNode; testID?: string }) {
  const { colors } = useTheme();
  // Its rows are A–Z for the reader, risky ones last (rule "menu-order").
  return <View style={{ borderRadius: parts.group.radius, overflow: 'hidden', backgroundColor: colors.background.secondary, marginTop: parts.group.gap }} testID={testID}><MenuGroup>{children}</MenuGroup></View>;
}

/** Comments in the player: the count as the title, the list scrolling, the docked bar on the keyboard. */
export function TalkSheet({ videoId, mine, level, people, onClose, topLine, above, onWriting, country, at, searches }: { above?: ReactNode; searches: readonly SearchChip[]; videoId: string; mine: boolean; level: string | null; people: number | null; onClose: () => void; topLine?: number; onWriting: (s: 'reading' | 'typing' | 'panel') => void; country: string | null; at: CommentsVideo }) {
  const { width } = useWindowDimensions();
  return <CommentsSheet videoId={videoId} owner={false} mine={mine} level={level} people={people} onClose={onClose} overlay={{ side: width >= parts.commentsStage.wideFrom, sideWidth: parts.commentsStage.sideWidth }} topLine={topLine} above={above} onWriting={onWriting} country={country} at={at} searches={searches} testID="sheet-talk" />;
}

export function BottomSheet({ title, onClose, children, footer, testID }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; testID?: string }) {
  const { width } = useWindowDimensions();
  return (
    <AppSheet open layer="overlay" side={width >= 1024} sideWidth={SIDE_PANEL} title={title} onClose={onClose} footer={footer} testID={testID}>
      {children}
    </AppSheet>
  );
}

/** The end of a set: calm, all dots filled, the choices, and a gentle word late at night. */
function SetEnd({ nav, set, busy, offline, others, place, onAgain, onCountry, onDifferent, onYuhshi, onDone, onWatch }: { nav: Navigate; set: SetView; busy: boolean; offline: boolean; others: string[]; place: string | null; onAgain: () => void; onCountry: (c: string) => void; onDifferent: () => void; onYuhshi: () => void; onDone: () => void; onWatch?: (items: Item[], at: number) => void }) {
  const cinema = useCinema();
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  const { edge } = useSpacing();
  const hour = new Date().getHours();
  const late = hour >= 22 || hour < 5;
  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: cinema.background }} contentContainerStyle={{ paddingTop: space.xl, paddingBottom: space.xxl, paddingHorizontal: edge, gap: space.lg, maxWidth: parts.page.readingWidth, width: '100%', alignSelf: 'center' }} testID="video-end">
      {/* The end of a Glints set shows a row of Watch videos (NEW UPDATE, owner 2026-12-18: equal exposure). */}
      {onWatch && !offline ? <View style={{ marginHorizontal: -edge }}><ShelfRow shape="wide" title={w.t('discover.watch')} onPlay={onWatch} testID="set-end-watch" /></View> : null}
      <View style={{ alignItems: 'center', gap: space.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs, maxWidth: 240 }} accessible accessibilityLabel={w.t('video.position', { n: set.items.length, of: set.items.length })}>
          {set.items.map((v) => <View key={v.id} style={{ width: space.sm, height: space.sm, borderRadius: radius.full, backgroundColor: brandTeal }} />)}
        </View>
        <Text variant="heading.screen" color={cinema.ink} align="center" accessibilityRole="header">{w.t('video.end')}</Text>
        {set.items.length < set.size ? <Text variant="body.primary" color={cinema.inkSoft} align="center">{w.t('video.endShort')}</Text> : null}
        {late ? <Text variant="body.primary" color={cinema.inkSoft} align="center" testID="video-late">{w.t('video.lateNight')}</Text> : null}
      </View>
      {/* People have stopped watching: one ad at the end of a set, never inside it (registers/ads.v1.json places.end). */}
      {offline ? null : <AdSlot nav={nav} place="end" />}
      <View style={{ gap: space.md }}>
        <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth label={w.t('video.again')} loading={busy} onPress={onAgain} testID="video-again" />
        <Button fullWidth variant="secondary" label={w.t('video.different')} disabled={busy} needs={[needOnline(w, offline ? 'offline' : 'online')]} onPress={onDifferent} testID="video-different" />
        <Button fullWidth variant="secondary" label={w.t('video.startYuhshi')} onPress={onYuhshi} testID="video-start-yuhshi" />
      </View>
      <View style={{ borderRadius: parts.card.radius, backgroundColor: cinema.glassSolid, padding: space.lg, gap: space.sm }}>
        <Text variant={control.label} color={cinema.ink}>{w.t('video.anotherCountry')}</Text>
        <ThemedChoice others={others} place={place} onCountry={onCountry} />
      </View>
      <Button fullWidth variant="secondary" label={w.t('video.done')} onPress={onDone} testID="video-done" />
    </KeyboardScroll>
  );
}
function ThemedChoice({ others, place, onCountry }: { others: string[]; place: string | null; onCountry: (c: string) => void }) {
  const { w } = useApp();
  return <Choice<string> label={w.t('video.anotherCountry')} flush value={place} onChange={onCountry} testID="video-country" options={others.map((c) => ({ value: c, label: w.country(c) }))} />;
}

/**
 * The video itself, in its own shape. Starts with sound (owner, 2026-12-10) and never plays the next one; under Data
 * Saver on mobile data it waits for a tap, with the size said first.
 */
export function Player({ id, copy, bytes, tapFirst, aspect, seconds, label, loudness = null, compact = false }: { id: string; copy: 'main' | 'small'; bytes: number; tapFirst: boolean; aspect: number; seconds: number; label: string; loudness?: Level | null; compact?: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [go, setGo] = useState(!tapFirst);
  const { height } = useWindowDimensions();
  const box = { width: '100%' as const, maxWidth: Math.round(Math.min(480, height * 0.6) * aspect), aspectRatio: aspect, alignSelf: 'flex-start' as const, borderRadius: radius.md, backgroundColor: colors.background.secondary, overflow: 'hidden' as const };
  if (!go && compact) {
    return <Button size="sm" variant="secondary" icon="video" label={w.t('video.watchOwn', { seconds, size: w.size(bytes) })} onPress={() => setGo(true)} testID={`play-${id}`} />;
  }
  if (!go) {
    return (
      <View style={[box, { justifyContent: 'center', alignItems: 'center', padding: space.md, gap: space.sm, minHeight: 160 }]} testID={`still-${id}`}>
        <Text variant="body.secondary" tone="secondary" style={{ textAlign: 'center' }}>{w.t('video.length', { seconds })}</Text>
        <View style={{ alignSelf: 'center' }}>
          <Button size="sm" icon="video" label={w.t('video.play', { size: w.size(bytes) })} onPress={() => setGo(true)} testID={`play-${id}`} />
        </View>
      </View>
    );
  }
  return <Playing id={id} copy={copy} label={label} style={box} autoPlay loudness={loudness} />;
}

export { Playing } from '../playing';

/** A chosen video; `parts` are camera clips that YuhShi's server joins in order before posting (＋ Create). */
type Chosen = { blob: Blob; type: string; seconds: number; uri: string | null; parts?: Blob[] };

/** Post a Glint or a Yarn: choose and edit on the phone, pick who sees it (no default), then send and post. */
export function PostVideo({ nav }: { nav: Navigate }) {
  const { w, session, snap, lite, prefs, setPrefs } = useApp();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const themeColors = useTheme().colors;
  // Which section the video goes to, by its shape alone (NEW UPDATE, owner 2026-12-18); cropping in the editor changes it.
  const [shape, setShape] = useState<Shape | null>(null);
  useEffect(() => {
    setShape(null);
    if (!chosen) return;
    let live = true;
    void aspectOf(chosen.blob).then((a) => {
      if (live && a !== null) setShape(shapeOf({ aspect: a }));
    });
    return () => {
      live = false;
    };
  }, [chosen]);
  const [format, setFormat] = useState<Format | null>(null);
  // The thumbnail (YuhStudio): automatic until the creator picks a moment or their own photo; a new video starts again.
  const [thumb, setThumb] = useState<ThumbnailChoice>({ kind: 'auto' });
  useEffect(() => setThumb({ kind: 'auto' }), [chosen]);
  // From ＋ Create: the recorded clips or chosen videos, with the caption, YuhTopic and hashtags already written.
  const [prepared] = useState(() => peekPreparedPost());
  // Let go of the handed-over post only once this screen is really on screen (never in a render that was thrown away).
  useEffect(() => releasePreparedPost(prepared), [prepared]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState(prepared?.caption ?? '');
  // @mentions in the title and description follow the YuhComments rule; one that can't be used is said under its box.
  const titleMention = useMentionProblem(title);
  const descriptionMention = useMentionProblem(description);
  const [topic, setTopic] = useState<string | null>(prepared?.topic ?? null);
  const [tags, setTags] = useState<Tag[]>(prepared?.hashtags ?? []);
  // Keep ups only by default, always said on the post screen (owner, 2026-12-08); Public is one tap away.
  const [visibility, setVisibility] = useState<'everyone' | 'connected' | 'only-me' | null>(prefs.postAudience ?? 'connected');
  const [except, setExcept] = useState<string[]>([]);
  const [comments, setComments] = useState<'everyone' | 'connected' | 'off'>('everyone');
  const [hold, setHold] = useState(false);
  const [music, setMusic] = useState(prepared?.music === true);
  // A music partner's track from the editor (registers/music.v1.json): sent with the post so its name stays with it.
  const [musicTrack, setMusicTrack] = useState<string | null>(prepared?.musicTrack ?? null);
  const [captions, setCaptions] = useState<Captions | null>(null);
  const [saveable, setSaveable] = useState(video.saveToPhone.saveableByDefault);
  // YuhDuet: this one waits for the other creator's yes; any other YuhGlint can be opened to YuhDuets (off by default).
  const duetOf = prepared?.duetOf ?? null;
  const [duets, setDuets] = useState(false);
  // A YuhYarn's own choices (owner, 2026-12-23): the place it shows as "From …", and whether people may answer with a YuhYarn.
  const [yarnPlace, setYarnPlace] = useState('');
  const [yarnReply, setYarnReply] = useState(false);
  const [yarnWho, setYarnWho] = useState<{ who: YarnReplyWho; chosen: string[] }>({ who: 'keepups', chosen: [] });
  const [yarnAsk, setYarnAsk] = useState<YarnAsk | null>(null);
  const [yarnSheet, setYarnSheet] = useState<'who' | 'ask' | null>(null);
  // The one sheet open from the post screen's rows (minimal controls, step 2).
  const [sheet, setSheet] = useState<null | 'thumbnail' | 'topic' | 'who' | 'comments' | 'captions' | 'yarn' | 'saving'>(null);
  const yarnExtra = () => ({ replies: yarnWho, ...(yarnAsk ? { ask: yarnAsk } : {}), ...(yarnPlace.trim() ? { place: yarnPlace.trim() } : {}), ...(yarnReply ? { replyYarn: true } : {}), ...(prepared?.replyTo ? { replyTo: prepared.replyTo } : {}) });
  // Sign language (the agreed YuhHome design): cards say so, so people who sign can find it.
  const [signed, setSigned] = useState(false);
  const [writing, setWriting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The copyright check (registers/rights.v1.json): sections of the sent video's sound that match a registered song.
  const [soundMarks, setSoundMarks] = useState<SoundSection[]>([]);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  // The light copy for Data Saver viewers, made on this phone while the person fills in the rest (owner, 2026-12-08).
  const smallCopy = useRef<Promise<{ blob: Blob; width: number; height: number } | null> | null>(null);
  const [makingLight, setMakingLight] = useState(false);
  // How far a long video's pieces have gone, said under Post while they are sent.
  const [sending, setSending] = useState<{ done: number; total: number } | null>(null);
  const [posted, setPosted] = useState(false);
  const offline = snap.connection === 'offline';
  // A text YuhYarn from ＋'s Text tool: words on a colour card, always a YuhYarn, with no file, captions or music.
  const card = prepared?.card ?? null;
  useEffect(() => {
    if (!prepared || card) return;
    const one = prepared.parts.length === 1 ? prepared.parts[0]! : null;
    setChosen({ blob: one ?? prepared.parts[0]!, type: prepared.type, seconds: prepared.seconds, uri: null, ...(one ? {} : { parts: prepared.parts }) });
    const can = formatsFor(prepared.seconds).filter((f) => FORMATS.includes(f as Format)) as Format[];
    setFormat(can.includes(prepared.format) ? prepared.format : (can[0] ?? null));
    if (one && one.type === 'video/mp4' && videoEditorAvailable()) smallCopy.current = import('../create/video/encode').then((m) => m.makeSmallCopy(one)).catch(() => null);
  }, [prepared]);
  const fileSource = useFileSource(chosen && !chosen.parts ? chosen.blob : null, chosen?.uri ?? null);
  const fits = chosen ? (formatsFor(chosen.seconds).filter((f) => FORMATS.includes(f as Format) && (!duetOf || f === 'glints')) as Format[]) : [];

  async function choose() {
    setProblem(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      videoMaxDuration: LONGEST_SECONDS,
      videoExportPreset: lite ? ImagePicker.VideoExportPreset.H264_1280x720 : ImagePicker.VideoExportPreset.H264_1920x1080,
      videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const a = picked.assets[0];
    const original = await (await fetch(a.uri)).blob();
    const edited = await editVideo(original);
    if (!edited) return;
    const blob = edited === 'as-chosen' ? original : edited.blob;
    const seconds = edited === 'as-chosen' ? (Platform.OS === 'web' || !a.duration ? await secondsOf(blob) : a.duration / 1000) : edited.seconds;
    const type = edited === 'as-chosen' ? ([a.mimeType, blob.type].find((t) => t === 'video/mp4' || t === 'video/webm') ?? 'application/octet-stream') : 'video/mp4';
    const can = formatsFor(seconds).filter((f) => FORMATS.includes(f as Format)) as Format[];
    setChosen({ blob, type, seconds, uri: edited === 'as-chosen' ? a.uri : null });
    setSoundMarks([]);
    smallCopy.current = type === 'video/mp4' && videoEditorAvailable() ? import('../create/video/encode').then((m) => m.makeSmallCopy(blob)).catch(() => null) : null;
    setCaptions(null);
    setFormat(prepared && can.includes(prepared.format) ? prepared.format : (can[0] ?? null));
    if (!can.length) setProblem(seconds < videoFormat('glints').minSeconds ? w.t('video.tooShortAll', { seconds: videoFormat('glints').minSeconds }) : w.t('video.tooLongAll', { seconds: LONGEST_SECONDS }));
  }

  // YuhEdit again on the chosen video (every video passes through YuhStudio and its editor before posting).
  async function editAgain() {
    if (!chosen || chosen.parts) return;
    setProblem(null);
    const edited = await editVideo(chosen.blob);
    if (!edited || edited === 'as-chosen') return;
    const can = formatsFor(edited.seconds).filter((f) => FORMATS.includes(f as Format)) as Format[];
    setChosen({ blob: edited.blob, type: 'video/mp4', seconds: edited.seconds, uri: null });
    setSoundMarks([]);
    setCaptions(null);
    smallCopy.current = videoEditorAvailable() ? import('../create/video/encode').then((m) => m.makeSmallCopy(edited.blob)).catch(() => null) : null;
    setFormat((f) => (f && can.includes(f) ? f : (can[0] ?? null)));
  }

  // Opens the editor on the video as it was sent, with the matching sections marked to mute, replace or cut.
  async function fixSound() {
    if (!chosen) return;
    const whole = chosen.parts ? await import('../create/video/join').then((m) => m.joinOnDevice(chosen.parts!)).then((j) => j?.blob ?? null) : chosen.blob;
    if (!whole) return setProblem(w.t('common.somethingWrong'));
    const edited = await editVideo(whole, { marks: soundMarks });
    if (!edited || edited === 'as-chosen') return;
    setChosen({ blob: edited.blob, type: 'video/mp4', seconds: edited.seconds, uri: null });
    if (edited.music) setMusic(true);
    setMusicTrack(edited.musicTrack ?? null);
    setSoundMarks([]);
    setProblem(null);
    smallCopy.current = videoEditorAvailable() ? import('../create/video/encode').then((m) => m.makeSmallCopy(edited.blob)).catch(() => null) : null;
  }

  async function postText() {
    if (!card) return;
    if (!visibility) {
      setMissing(true);
      return setSheet('who');
    }
    if (hashtagsIn(description).tags.length) return setProblem(w.t('hashtags.moveNotice'));
    setBusy(true);
    setProblem(null);
    // Nothing to send first: it goes out with the next sync, or as soon as the phone is back online.
    const ok = await session.queue(
      'video.submitted',
      newId('video'),
      { format: 'yarns', card, ...yarnExtra(), visibility, ...(except.length && visibility !== 'only-me' ? { except } : {}), comments, holdComments: hold, ...(saveable ? { saveable: true } : {}), ...(topic ? { topic } : {}), ...(tags.length ? { hashtags: tags.map((t) => t.tag) } : {}), language: w.lang },
      'essential',
    );
    setBusy(false);
    if (!ok) return setProblem(w.t('yuhshi.full'));
    setPosted(true);
  }

  async function post() {
    if (card) return postText();
    if (!chosen || !format) return setProblem(w.t('video.chooseFirst'));
    if (!visibility) {
      setMissing(true);
      return setSheet('who');
    }
    const f = videoFormat(format as VideoFormatId);
    const bytes = chosen.parts ? chosen.parts.reduce((n, b) => n + b.size, 0) : chosen.blob.size;
    if (bytes > f.uploadMaxBytes) return setProblem(w.t('video.tooBig', { size: w.size(f.uploadMaxBytes) }));
    if (hashtagsIn(description).tags.length) return setProblem(w.t('hashtags.moveNotice'));
    setBusy(true);
    setProblem(null);
    // The light copy goes first: it is small, and Data Saver viewers can watch as soon as the video is up. If it
    // can't be made or sent, the video still posts without it, as before.
    let small: string | null = null;
    if (smallCopy.current) {
      setMakingLight(true);
      const copy = await smallCopy.current;
      if (copy) {
        const sent = await session.api.upload<{ id: string }>(`/v1/videos/uploads?format=${format}&copy=small`, copy.blob, 'video/mp4');
        if (sent.ok) small = sent.data.id;
      }
      setMakingLight(false);
    }
    // Several clips: each goes up as a part, then YuhShi's server joins them in order into one video.
    type Sent = { id: string; sound?: SoundSection[] };
    let up: Awaited<ReturnType<typeof session.api.upload<Sent>>>;
    if (chosen.parts) {
      const ids: string[] = [];
      for (const part of chosen.parts) {
        const sent = await session.api.upload<{ id: string }>(`/v1/videos/uploads?format=${format}&copy=part`, part, chosen.type);
        if (!sent.ok) {
          setBusy(false);
          return setProblem(sent.kind === 'offline' ? w.t('video.needsConnection') : sent.field === 'storage' ? w.t('kept.noRoom') : (sent.message ?? w.t('common.somethingWrong')));
        }
        ids.push(sent.data.id);
      }
      up = await session.api.post<Sent>('/v1/videos/uploads/join', { format, uploads: ids });
    } else if (sendsInPieces(chosen.blob.size)) {
      // A long video goes in pieces, each tried again on its own (YuhSagas up to 2 GB).
      setSending({ done: 0, total: pieceCount(chosen.blob.size) });
      up = await sendInPieces<Sent>(session.api, format, chosen.blob, (done, total) => setSending({ done, total }));
      setSending(null);
    } else {
      up = await session.api.upload<Sent>(`/v1/videos/uploads?format=${format}&copy=main`, chosen.blob, chosen.type);
    }
    if (!up.ok) {
      setBusy(false);
      return setProblem(up.kind === 'offline' ? w.t('video.needsConnection') : up.field === 'storage' ? w.t('kept.noRoom') : (up.message ?? w.t('common.somethingWrong')));
    }
    // Parts of the sound match a registered song: fixed in the editor first, then sent again and checked again.
    const marks = blocking(up.data.sound ?? []);
    if (marks.length) {
      setBusy(false);
      setSoundMarks(marks);
      return;
    }
    const ok = await session.queue(
      'video.submitted',
      newId('video'),
      { format, upload: up.data.id, ...(small ? { small } : {}), ...(format === 'yarns' ? yarnExtra() : {}), ...(duetOf ? { duetOf: duetOf.id } : format === 'glints' && duets && !prepared?.fromDrop ? { duets: true } : {}), visibility, ...(except.length && visibility !== 'only-me' ? { except } : {}), comments, holdComments: hold, ...(music ? { music: true, ...(musicTrack ? { musicTrack } : {}) } : {}), ...(captions ? { captions } : {}), ...(saveable ? { saveable: true } : {}), ...(signed ? { signed: true } : {}), ...(title.trim() ? { title: title.trim() } : {}), ...(description.trim() ? { description: description.trim() } : {}), ...(topic ? { topic } : {}), ...(tags.length ? { hashtags: tags.map((t) => t.tag) } : {}), language: w.lang, thumbnail: thumbnailPayload(thumb), ...(prepared?.fromDrop ? { fromDrop: prepared.fromDrop } : {}) },
      'essential',
    );
    setBusy(false);
    if (!ok) return setProblem(w.t('yuhshi.full'));
    // Posted: the camera's clips and draft leave the phone.
    if (prepared) {
      void forgetClips(prepared.clipIds);
      if (prepared.draftId) void session.removeDraft(prepared.draftId);
    }
    setPosted(true);
  }

  if (posted) {
    return (
      <Page testID="post-video">
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <Banner tone="success" icon="check" message={duetOf ? w.t('duet.postedNote', { name: duetOf.name }) : visibility === 'everyone' ? w.t('video.postedEveryone') : w.t('video.posted')} testID="video-posted" />
            <Button fullWidth label={w.t('video.mine')} onPress={() => nav.open('discover.mine')} testID="posted-mine" />
          </View>
        </Padded>
      </Page>
    );
  }
  return (
    <Page
      testID="post-video"
      footer={
        <>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="post-problem" /> : null}
          {soundMarks.length ? <Banner tone="warning" icon="music" message={w.tn('video.soundMatch', soundMarks.length)} action={{ label: w.t('video.soundFix'), onPress: () => void fixSound() }} testID="post-sound-match" /> : null}
          {offline ? <Text variant="meta.footnote" tone="secondary" testID="post-offline">{w.t('video.postOffline')}</Text> : null}
          {makingLight ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="post-making-light">{w.t('video.makingLight')}</Text> : null}
          {sending ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="post-sending-pieces">{w.t('video.sendingPieces', { done: Math.min(sending.total, sending.done + 1), total: sending.total })}</Text> : null}
          <Button fullWidth label={w.t('video.postButton')} loading={busy} needs={[need(!titleMention, titleMention ?? '', 'post-title'), need(!descriptionMention, descriptionMention ?? '', 'post-description'), need(!soundMarks.length, w.t('need.sound')), !card && needOnline(w, offline ? 'offline' : 'online'), !card && need(!!chosen, w.t('need.video')), !card && !!chosen && need(!!fits.length, w.t('need.fits'))]} onPress={() => void post()} testID="post-send" />
        </>
      }
    >
      {snap.me && !snap.me.ageChecked ? (
        <Padded>
          <Banner tone="info" icon="safety" message={w.t('video.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="post-age" />
        </Padded>
      ) : null}
      {card ? (
        <Section title={w.t('textYarn.yours')}>
          <Padded>
            <View style={{ paddingVertical: space.md, alignItems: 'center' }}>
              {/* The card as people will see it, at a third of a phone's height. */}
              <View style={{ width: '50%', maxWidth: 220, aspectRatio: 9 / 16 }}>
                <TextCard value={card} radius={parts.card.radius} preview testID="post-text-card" />
              </View>
            </View>
          </Padded>
        </Section>
      ) : null}
      {card ? null : (
      <Section title={w.t('video.chooseTitle')} {...(duetOf ? {} : { hint: w.t('video.chooseHint') })}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            {duetOf ? <DuetNote name={duetOf.name} /> : <Button fullWidth variant={chosen ? 'secondary' : 'primary'} icon="video" label={chosen ? w.t('video.chooseAnother') : w.t('video.choose')} onPress={() => void choose()} testID="post-choose" />}
            {chosen && !chosen.parts && videoEditorAvailable() ? <Button fullWidth variant="secondary" icon="crop" label={w.t('studio.editInYuhEdit')} onPress={() => void editAgain()} testID="post-edit-again" /> : null}
            {chosen ? <Text variant="body.secondary" tone="secondary" testID="post-chosen">{w.t('video.chosen', { seconds: Math.round(chosen.seconds), size: w.size(chosen.parts ? chosen.parts.reduce((n, b) => n + b.size, 0) : chosen.blob.size) })}</Text> : null}
          </View>
        </Padded>
      </Section>
      )}
      {card || (chosen && fits.length) ? (
        <>
          {/* A YuhDuet is always a YuhGlint: nothing to choose. */}
          {card || duetOf ? null : (
          <Section title={w.t('video.format')}>
            <Padded>
              <View style={{ gap: space.xs, paddingVertical: space.md }}>
                <Choice<Format>
                  label={w.t('video.format')}
                  flush
                  value={format}
                  onChange={setFormat}
                  testID="post-format"
                  // Every category is listed (NEW UPDATE, owner 2026-12-18); those the video's length doesn't fit are greyed out with the reason.
                  options={FORMATS.map((f) => {
                    const v = videoFormat(f);
                    const [a, b] = v.suggestedSeconds;
                    const why = lengthProblem(f as VideoFormatId, chosen?.seconds ?? 0);
                    const tip = a! >= 300 ? w.t('video.suggestedMinutes', { from: Math.round(a! / 60), to: Math.round(b! / 60) }) : w.t('video.suggested', { from: a!, to: b! });
                    // A limit under a minute, or not a whole minute, is said in seconds (M4, 2026-12-24: "Needs at least 0 minutes").
                    const inSeconds = !!why && (why.limit < 60 || why.limit % 60 !== 0);
                    const hint = !why ? tip : why.reason === 'too-long' ? (inSeconds ? w.t('video.categoryTooLongSeconds', { seconds: Math.round(why.limit) }) : w.t('video.categoryTooLong', { minutes: why.limit / 60 })) : inSeconds ? w.t('video.categoryTooShortSeconds', { seconds: Math.round(why.limit) }) : w.t('video.categoryTooShort', { minutes: why.limit / 60 });
                    return { value: f, label: formatName(w, f), disabled: !!why, hint };
                  })}
                />
                <Text variant="meta.footnote" tone="secondary">{w.t('video.suggestedNote')}</Text>
                {shape && format === 'glints' ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }} accessibilityLiveRegion="polite" testID="post-section">
                    <Icon name={shape === 'wide' ? 'full-screen' : 'video'} size={iconSize.sm} color={themeColors.brand.text} />
                    <Text variant="body.secondary" style={{ fontWeight: '600' }}>{w.t(shape === 'wide' ? 'video.goesToWatch' : 'video.goesToGlints')}</Text>
                  </View>
                ) : null}
              </View>
            </Padded>
          </Section>
          )}
          {/* Minimal controls, step 2 (owner, 2026-12-09: "the same features in a minimal format"): the words are typed here,
              and everything else is one row each that says what is chosen and opens its own sheet. */}
          <Section title={card ? w.t('textYarn.topicTitle') : w.t('video.words')}>
            <Padded>
              <View style={{ gap: space.lg, paddingVertical: space.md }}>
                {card ? null : <TextField label={w.t('video.titleField')} hint={w.t('video.titleHint')} error={titleMention ?? undefined} value={title} onChangeText={setTitle} maxLength={video.posting.titleMaxChars} counter testID="post-title" />}
                {card ? null : (
                <View style={{ gap: space.sm }}>
                  <TextField label={w.t('video.description')} hint={w.t('video.descriptionHint')} error={descriptionMention ?? undefined} value={description} onChangeText={setDescription} multiline maxLength={video.posting.descriptionMaxChars} counter testID="post-description" />
                  <HashtagNotice
                    text={description}
                    have={tags}
                    onMove={(rest, moved) => {
                      setDescription(rest);
                      setTags((t) => addTags(t, moved));
                    }}
                    testID="post-hashtag-notice"
                  />
                </View>
                )}
              </View>
            </Padded>
          </Section>
          <Section title={w.t('studio.details')}>
            <MenuGroup testID="post-rows">
              {card || !chosen ? null : (
                <Row icon="photo" title={w.t('thumbnail.title')} detail={w.t(`thumbnail.${thumb.kind}` as WordKey)} onPress={() => setSheet('thumbnail')} testID="post-row-thumbnail" />
              )}
              <Row icon="filter" title={w.t('studio.topicRow')} detail={[topic ?? w.t('studio.noTopic'), tags.length ? tags.map((t) => `#${t.tag}`).join(' ') : null].filter(Boolean).join(' · ')} onPress={() => setSheet('topic')} testID="post-row-topic" />
              <Row icon="lock" title={w.t('video.whoSees')} detail={visibility ? [w.t(`video.visibility.${visibility}` as WordKey), except.length && visibility !== 'only-me' ? w.tn('studio.keptOut', except.length) : null].filter(Boolean).join(' · ') : w.t('video.chooseWho')} onPress={() => setSheet('who')} testID="post-row-who" />
              <Row icon="rail-comments" title={w.t('video.commentsTitle')} detail={[w.t(`video.commentsSetting.${comments}` as WordKey), comments !== 'off' && hold ? w.t('studio.approveFirst') : null].filter(Boolean).join(' · ')} onPress={() => setSheet('comments')} testID="post-row-comments" />
              {card ? null : (
                <Row icon="captions" title={w.t('captions.title')} detail={captions ? w.tn('captions.lines', captionCount(captions)) : w.t('captions.noneYet')} onPress={() => setSheet('captions')} testID="post-row-captions" />
              )}
              {format === 'yarns' || card ? (
                <Row icon="video" title={w.t('video.kind.yarns')} detail={[yarnPlace.trim() || null, w.t(`yarnReply.who.${yarnWho.who}` as WordKey)].filter(Boolean).join(' · ')} onPress={() => setSheet('yarn')} testID="post-row-yarn" />
              ) : null}
              <Row icon="download" title={w.t(card ? 'video.saveTitle' : 'studio.savingSound')} detail={[w.t(saveable ? 'studio.saveOn' : 'studio.saveOff'), signed ? w.t('studio.signedShort') : null, music ? w.t('studio.musicShort') : null].filter(Boolean).join(' · ')} onPress={() => setSheet('saving')} testID="post-row-saving" />
            </MenuGroup>
            {/* Keep ups only by default, always said on the post screen, and Public one tap away (owner, 2026-12-08). */}
            {visibility === 'connected' && (prefs.postAudience ?? 'connected') === 'connected' ? (
              <Padded>
                <View style={{ gap: space.xs, paddingVertical: space.sm }} testID="post-default-note">
                  <Text variant="body.secondary" tone="secondary">{w.t('video.defaultNote')}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button size="sm" variant="secondary" icon="world" label={w.t('video.makePublic')} onPress={() => setVisibility('everyone')} testID="post-make-public" />
                    <Button size="sm" variant="ghost" icon="settings" label={w.t('video.publicDefault')} onPress={() => { setPrefs({ postAudience: 'everyone' }); setVisibility('everyone'); }} testID="post-public-default" />
                  </View>
                </View>
              </Padded>
            ) : null}
            {missing ? <Padded><Banner tone="error" icon="failed" message={w.t('video.chooseWho')} testID="post-visibility-missing" /></Padded> : null}
          </Section>
          <AppSheet open={sheet === 'thumbnail'} title={w.t('thumbnail.title')} onClose={() => setSheet(null)} testID="post-thumbnail-sheet">
            {chosen ? <ThumbnailPicker blob={chosen.parts ? null : chosen.blob} seconds={chosen.seconds} shape={shape ?? 'vertical'} value={thumb} onChange={setThumb} testID="post-thumbnail" /> : null}
          </AppSheet>
          <AppSheet open={sheet === 'topic'} title={w.t('studio.topicRow')} onClose={() => setSheet(null)} testID="post-topic-sheet">
            <View style={{ gap: space.lg }}>
                <TopicPicker
                  value={topic}
                  onChange={(t) => {
                    setTopic(t);
                    setTags((old) => withTopic(old, t));
                  }}
                  testID="post-topic"
                />
                <HashtagsField value={tags} onChange={setTags} maxLength={video.posting.descriptionMaxChars} testID="post-hashtags" />
            </View>
          </AppSheet>
          <AppSheet open={sheet === 'who'} title={w.t('video.whoSees')} onClose={() => setSheet(null)} testID="post-who-sheet">
            <View style={{ gap: space.xs }}>
                <Choice<'everyone' | 'connected' | 'only-me'> order={{ fixed: 'scale' }}
                  label={w.t('video.whoSees')}
                  flush
                  value={visibility}
                  onChange={(v) => {
                    setVisibility(v);
                    setMissing(false);
                  }}
                  testID="post-visibility"
                  options={(['everyone', 'connected', 'only-me'] as const).map((v) => ({ value: v, label: w.t(`video.visibility.${v}` as WordKey), hint: w.t(`video.visibility.${v}Hint` as WordKey) }))}
                />
                <PrivateNote everyone={visibility === 'everyone'} />
                {visibility && visibility !== 'only-me' ? <ExceptButton chosen={except} onChange={setExcept} testID="post-except" /> : null}
            </View>
          </AppSheet>
          <AppSheet open={sheet === 'comments'} title={w.t('video.commentsTitle')} onClose={() => setSheet(null)} testID="post-comments-sheet">
            <View style={{ gap: space.md }}>
                <Choice<'everyone' | 'connected' | 'off'> order={{ fixed: 'scale' }}
                  label={w.t('video.commentsTitle')}
                  flush
                  value={comments}
                  onChange={setComments}
                  testID="post-comments"
                  options={(['everyone', 'connected', 'off'] as const).map((v) => ({ value: v, label: w.t(`video.commentsSetting.${v}` as WordKey) }))}
                />
                {comments !== 'off' ? <Check flush label={w.t('video.hold')} hint={w.t('video.holdHint')} checked={hold} onChange={setHold} testID="post-hold" /> : null}
            </View>
          </AppSheet>
          {card ? null : (
            <AppSheet open={sheet === 'captions'} title={w.t('captions.title')} onClose={() => { setWriting(false); setSheet(null); }} testID="post-captions-sheet">
              <View style={{ gap: space.md }}>
                <Text variant="body.secondary" tone="secondary">{w.t('captions.hint')}</Text>
                {writing && fileSource ? (
                  <CaptionEditor
                    source={fileSource}
                    seconds={chosen?.seconds ?? 0}
                    lang={w.lang}
                    value={captions}
                    onSave={(c) => {
                      setCaptions(c);
                      setWriting(false);
                    }}
                    onCancel={() => setWriting(false)}
                  />
                ) : (
                  <>
                    <Text variant="body.secondary" tone="secondary" testID="post-captions-state">{captions ? w.tn('captions.lines', captionCount(captions)) : w.t('captions.noneYet')}</Text>
                    <Button variant="secondary" icon="captions" label={captions ? w.t('captions.change') : w.t('captions.write')} needs={[need(!!fileSource, w.t('need.video'))]} onPress={() => setWriting(true)} testID="post-captions" />
                  </>
                )}
              </View>
            </AppSheet>
          )}
          {format === 'yarns' || card ? (
            <AppSheet open={sheet === 'yarn'} title={w.t('video.kind.yarns')} onClose={() => setSheet(null)} testID="post-yarn-sheet">
              <Padded>
                <View style={{ paddingVertical: space.md, gap: space.sm }}>
                  <TextField label={w.t('yarn.place')} hint={w.t('yarn.placeHint')} value={yarnPlace} onChangeText={setYarnPlace} maxLength={(video as unknown as { yarns: { place: { maxChars: number } } }).yarns.place.maxChars} testID="post-yarn-place" />
                  <Check flush label={w.t('yarn.allowReply')} hint={w.t('yarn.allowReplyHint')} checked={yarnReply} onChange={setYarnReply} testID="post-yarn-reply" />
                </View>
              </Padded>
              <Row icon="lock" title={w.t('yarnReply.who')} detail={w.t(`yarnReply.who.${yarnWho.who}` as WordKey)} onPress={() => { setSheet(null); setYarnSheet('who'); }} testID="post-yarn-who" />
              <Row icon="text" title={w.t('yarnReply.ask')} detail={yarnAsk ? yarnAsk.question : w.t('yarnReply.askHint')} onPress={() => { setSheet(null); setYarnSheet('ask'); }} testID="post-yarn-ask" />
            </AppSheet>
          ) : null}
          <AppSheet open={yarnSheet === 'who'} title={w.t('yarnReply.whoTitle')} onClose={() => setYarnSheet(null)} testID="post-yarn-who-sheet">
            {yarnSheet === 'who' ? <WhoSheet videoId={null} setting={yarnWho} onSaved={(s) => { setYarnWho(s); setYarnSheet(null); }} /> : null}
          </AppSheet>
          <AppSheet open={yarnSheet === 'ask'} title={w.t('yarnReply.askTitle')} onClose={() => setYarnSheet(null)} testID="post-yarn-ask-sheet">
            {yarnSheet === 'ask' ? <AskSheet videoId={null} ask={yarnAsk} onSaved={(a) => { setYarnAsk(a); setYarnSheet(null); }} /> : null}
          </AppSheet>
          <AppSheet open={sheet === 'saving'} title={w.t(card ? 'video.saveTitle' : 'studio.savingSound')} onClose={() => setSheet(null)} testID="post-saving-sheet">
            <View>
                <Check flush label={w.t('video.letSave')} hint={w.t('video.letSaveHint')} checked={saveable} onChange={setSaveable} testID="post-saveable" />
                {card ? null : <Check flush label={w.t('video.signed')} hint={w.t('video.signedHint')} checked={signed} onChange={setSigned} testID="post-signed" />}
                {format === 'glints' && !card && !duetOf && !prepared?.fromDrop ? <Check flush label={w.t('duet.allow')} hint={w.t('duet.allowHint')} checked={duets} onChange={setDuets} testID="post-duets" /> : null}
              {card ? null : (
                <>
                <Check flush label={w.t('video.music')} hint={w.t('video.musicHint')} checked={music} onChange={setMusic} testID="post-music" />
                </>
              )}
            </View>
          </AppSheet>
        </>
      ) : null}
      <Padded>
        <View style={{ gap: space.md, paddingVertical: space.md }}>
          <Text variant="meta.footnote" tone="secondary">{w.t('video.checksNote')}</Text>
        </View>
      </Padded>
    </Page>
  );
}

type Mine = Item & { /** What they chose, while their private or hidden profile holds it back. */ chosen?: 'everyone' | 'connected' | 'only-me'; saveable?: boolean; signed?: boolean; visibility: 'everyone' | 'connected' | 'only-me'; status: 'submitted' | 'posted' | 'requires-attention'; stage: 'checking' | 'person' | 'removed' | 'stays' | null; mayAskAgain: boolean; commentsWaiting: number; spotlight?: 'asked' | 'yes' | 'no' | 'out' | null; reactions: { total: number; kinds: Record<string, number> } | null };

/**
 * In My videos, the creator's own numbers beside what everyone else sees (owner, 2026-12-11): the YuhViews mineral
 * with its name and the YuhLike, YuhComment and YuhDate words. Numbers only from 5, never who.
 */
function MineLevels({ v }: { v: Mine }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const e = v.engagement ?? null;
  const from = (n: number | null | undefined) => (n ? w.number(n, { notation: 'compact', maximumFractionDigits: 1 }) : w.t('details.underFive'));
  // Each level wears its YuhShi icon in its system's colour (owner, 2026-12-11: YuhViews' eye and YuhDate's tag "use for
  // YuhViews and YuhDate"), so the creator can tell the words apart at a glance. The icons are decorative.
  const { fontScale } = useWindowDimensions();
  const mark = (icon: IconName, role: 'pulse' | 'human' | 'horizon' | 'orbit') => <Icon name={icon} size={Math.round(iconSize.xs * fontScale)} color={engagementTint(colors, role).text} />;
  const icons = { YuhLike: 'rail-react', YuhComment: 'rail-comments', YuhDate: 'yuh-date' } as const;
  const word = (kind: 'YuhLike' | 'YuhComment' | 'YuhDate', role: 'pulse' | 'human' | 'horizon', id: string | null) =>
    id ? (
      <View style={{ maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: space.xxs }}>
        {mark(icons[kind], role)}
        <View style={{ flexShrink: 1 }}><EngagementWord word={w.t(`engagement.${kind}.${id}` as WordKey)} level={wordStrength(kind, id)} tint={engagementTint(colors, role)} /></View>
      </View>
    ) : null;
  const mineral = e?.mineral ? w.t(`engagement.mineral.${e.mineral}` as WordKey) : w.t('engagement.notYet');
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }} testID={`levels-${v.id}`}>
      <View accessible accessibilityLabel={`${w.t('engagement.spoken', { name: 'YuhViews', word: mineral })}. ${from(v.totals?.views)}`} style={{ maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        {mark('yuh-views', 'orbit')}
        {e?.mineral ? <Mineral id={e.mineral} size={20} testID={`levels-mineral-${v.id}`} /> : null}
        <Text variant="meta.footnote" style={{ fontWeight: '700', flexShrink: 1 }}>{`${mineral} · ${from(v.totals?.views)}`}</Text>
      </View>
      {word('YuhLike', 'pulse', e?.like ?? null)}
      {v.comments === 'off' ? null : word('YuhComment', 'human', e?.comment ?? null)}
      {word('YuhDate', 'horizon', e?.date ?? null)}
    </View>
  );
}

/** The creator's own videos: honest statuses, who sees each, comments to approve and private totals from 5. */
export function MyVideos({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [all, setList] = useState<Mine[] | null>(null);
  // Two tabs, like YouTube's Shorts and Videos (NEW UPDATE, owner 2026-12-18): Glints and Videos, by shape.
  const [tab, setTab] = useState<Shape>('vertical');
  const list = all === null ? null : all.filter((v) => (v.format === 'glints' ? shapeOf(v) : 'vertical') === tab);
  const [error, setError] = useState(false);
  // Several at once (owner, 2026-12-09, improvement 7): choose videos, then one YuhTopic or hashtags for all.
  const [choosing, setChoosing] = useState<string[] | null>(null);
  const [bulk, setBulk] = useState(false);
  const [keepUp, setKeepUp] = useState<number | null | undefined>(undefined);
  const load = useCallback(async () => {
    const [r, k] = await Promise.all([session.api.get<{ items: Mine[] }>('/v1/me/videos'), session.api.get<{ withYou: number | null }>('/v1/me/keep-up')]);
    if (r.ok) {
      setList(r.data.items);
      setError(false);
    } else setError(true);
    if (k.ok) setKeepUp(k.data.withYou);
  }, [session]);
  useEffect(() => {
    void load();
  }, [load, snap.outbox.waiting]);
  return (
    <Page testID="my-videos">
      <Padded>
        <View style={{ paddingVertical: space.md, gap: space.xs }}>
          <Text variant="body.primary" testID="keep-up-total">{keepUp === undefined ? '' : keepUp === null ? w.t('video.keepUpFew', { n: video.keepUp.privateTotalFrom }) : w.tn('video.keepUpTotal', keepUp)}</Text>
          <Text variant="meta.footnote" tone="secondary">{w.t('video.totalsPrivate')}</Text>
        </View>
      </Padded>
      <Row icon="split" title={w.t('duet.title')} detail={w.t('duet.mineDetail')} onPress={() => nav.open('discover.duets')} testID="mine-duets" />
      <Padded>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID="mine-tabs">
          {(['vertical', 'wide'] as const).map((t) => (
            <Button key={t} size="sm" variant={tab === t ? 'primary' : 'secondary'} selected={tab === t} label={t === 'vertical' ? w.t('discover.glints') : w.t('profile.wideVideos')} onPress={() => setTab(t)} testID={`mine-tab-${t}`} />
          ))}
        </View>
      </Padded>
      {list === null ? (
        error ? (
          <Padded>
            <Banner tone="warning" icon="offline" message={w.t('video.needsConnection')} action={{ label: w.t('storage.retry'), onPress: () => void load() }} />
          </Padded>
        ) : (
          <Skeleton shape="list" />
        )
      ) : list.length === 0 ? (
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <Text variant="body.secondary" tone="secondary">{w.t('video.mineNone')}</Text>
            <Button label={w.t('video.post')} onPress={() => nav.open('discover.post')} testID="mine-post" />
          </View>
        </Padded>
      ) : (
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            {list.length > 1 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
                {choosing ? (
                  <>
                    <Text variant="body.secondary" style={{ flexGrow: 1 }} accessibilityLiveRegion="polite" testID="mine-chosen">{w.tn('edits.chosen', choosing.length)}</Text>
                    <Button size="sm" label={w.t('edits.bulkEdit')} needs={[needChoice(w, choosing.length)]} onPress={() => setBulk(true)} testID="mine-bulk" />
                    <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => setChoosing(null)} testID="mine-choose-cancel" />
                  </>
                ) : (
                  <Button size="sm" variant="secondary" icon="check" label={w.t('edits.chooseSeveral')} onPress={() => setChoosing([])} testID="mine-choose" />
                )}
              </View>
            ) : null}
            {list.map((v) =>
              choosing ? (
                <Row
                  key={v.id}
                  icon="video"
                  title={v.title ?? w.t('video.untitledMine', { format: formatName(w, v.format, false) })}
                  detail={[v.topic, (v.hashtags ?? []).map((t) => `#${t}`).join(' ')].filter(Boolean).join(' · ') || undefined}
                  checked={choosing.includes(v.id)}
                  onPress={() => setChoosing((c) => (c ? (c.includes(v.id) ? c.filter((x) => x !== v.id) : [...c, v.id].slice(0, edits.videos.bulkMax)) : c))}
                  testID={`mine-pick-${v.id}`}
                />
              ) : (
                <MineCard key={v.id} v={v} reload={() => void load()} onWatch={() => { requestWatch({ kind: 'mine', id: v.id }); nav.switchTo('discover'); }} />
              ),
            )}
          </View>
        </Padded>
      )}
      {bulk && choosing ? (
        <BulkEdit
          ids={choosing}
          open
          onClose={() => setBulk(false)}
          onDone={() => {
            setBulk(false);
            setChoosing(null);
            void load();
          }}
        />
      ) : null}
    </Page>
  );
}

function MineCard({ v, reload, onWatch }: { v: Mine; reload: () => void; onWatch: () => void }) {
  const { w, session } = useApp();
  const [visibility, setVisibility] = useState(v.chosen ?? v.visibility);
  // Held back by a private or hidden profile until they change it here: only a video everyone can watch now can be brought to people.
  const heldBack = v.chosen !== undefined;
  const [comments, setComments] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // One sheet at a time (owner 2026-12-03): Manage holds the settings; captions and Share out open their own.
  const [sheet, setSheet] = useState<'manage' | 'captions' | 'share' | 'words' | 'thumbnail' | null>(null);
  const statusWord = w.t(`video.status.${v.status}` as WordKey);
  const live = v.status === 'posted' || v.status === 'submitted';
  const switchTo = (next: 'captions' | 'share' | 'words' | 'thumbnail') => {
    setSheet(null);
    setTimeout(() => setSheet(next), 0);
  };
  return (
    <Card testID={`mine-${v.id}`}>
      <View style={{ gap: parts.card.gap }}>
        <Text variant="heading.card">{v.card ? w.t('textYarn.title') : (v.title ?? w.t('video.untitledMine', { format: formatName(w, v.format, false) }))}</Text>
        <Text variant="body.secondary" tone="secondary">{[formatName(w, v.format, false), w.t('video.length', { seconds: v.seconds }), statusWord, !heldBack ? w.t(`video.visibility.${visibility}` as WordKey) : visibility === 'only-me' ? w.t('video.visibility.only-me') : v.visibility === 'only-me' ? w.t('video.chosenBack', { who: w.t(`video.visibility.${visibility}` as WordKey) }) : visibility === 'everyone' ? w.t('video.chosenEveryone') : w.t(`video.visibility.${visibility}` as WordKey)].join(' · ')}</Text>
        {v.stage ? <Text variant="body.secondary" tone="secondary" testID={`stage-${v.id}`}>{w.t(`video.note.${v.stage}` as WordKey)}</Text> : null}
        {v.status === 'posted' ? <Button size="sm" variant="secondary" icon="video" label={w.t('video.watchMine')} onPress={onWatch} testID={`mine-watch-${v.id}`} /> : null}
        {live && v.card ? (
          // A text YuhYarn: its card, small, as people see it.
          <View style={{ width: '40%', maxWidth: 180, aspectRatio: 9 / 16 }}>
            <TextCard value={v.card} radius={parts.card.radius} preview testID={`mine-card-${v.id}`} />
          </View>
        ) : live ? (
          <Player compact id={v.id} copy="main" bytes={v.copies.main.bytes} tapFirst aspect={v.aspect} seconds={v.seconds} label={v.title ?? statusWord} loudness={v.loudness ?? null} />
        ) : null}
        {v.mayAskAgain ? (
          <Button
            size="sm"
            label={w.t('video.lookAgain')}
            onPress={async () => {
              const r = await session.api.post(`/v1/me/videos/${v.id}/look-again`);
              if (r.ok) reload();
              else setNote(w.t('video.needsConnection'));
            }}
            testID={`look-again-${v.id}`}
          />
        ) : null}
        <Text variant="body.secondary" tone="secondary" testID={`reactions-${v.id}`}>
          {v.reactions
            ? [w.tn('video.reactionsTotal', v.reactions.total), ...Object.entries(v.reactions.kinds).map(([k, n]) => `${w.t(`video.reaction.${k}` as WordKey)}: ${w.number(n)}`)].join(' · ')
            : w.t('video.reactionsFew', { n: video.reactions.creatorTotalsFrom })}
        </Text>
        {v.status === 'posted' ? <MineLevels v={v} /> : null}
        {/* YuhSpotlight (MVP2): asked by YuhShi, shown only after the creator's yes, out again at any time. */}
        {v.spotlight === 'asked' || v.spotlight === 'yes' ? (
          <Banner
            tone="info"
            icon="play"
            message={v.spotlight === 'asked' ? w.t('video.spotlightAsk') : w.t('video.spotlightIn')}
            testID={`mine-spotlight-${v.id}`}
          />
        ) : null}
        {v.spotlight === 'asked' || v.spotlight === 'yes' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {(v.spotlight === 'asked' ? (['yes', 'no'] as const) : (['out'] as const)).map((answer) => (
              <Button
                key={answer}
                size="sm"
                variant={answer === 'yes' ? 'primary' : 'secondary'}
                label={w.t(answer === 'yes' ? 'video.spotlightYes' : answer === 'no' ? 'video.spotlightNo' : 'video.spotlightOut')}
                onPress={async () => {
                  const r = await session.api.post(`/v1/videos/${v.id}/spotlight`, { answer });
                  if (r.ok) reload();
                  else setNote(r.message ?? w.t('video.needsConnection'));
                }}
                testID={`mine-spotlight-${answer}-${v.id}`}
              />
            ))}
          </View>
        ) : null}
        {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {v.status === 'posted' ? (
            <Button size="sm" variant="secondary" label={v.commentsWaiting ? w.tn('video.commentsWaiting', v.commentsWaiting) : comments ? w.t('video.hideComments') : w.t('video.comments')} onPress={() => setComments((c) => !c)} testID={`mine-comments-${v.id}`} />
          ) : null}
          <Button size="sm" variant="secondary" icon="settings" label={w.t('video.manage')} onPress={() => setSheet('manage')} testID={`mine-manage-${v.id}`} />
        </View>
        {comments ? <Comments videoId={v.id} owner /> : null}
      </View>
      <AppSheet
        open={sheet === 'manage'}
        title={w.t('video.manageTitle')}
        onClose={() => {
          setSheet(null);
          setDeleting(false);
        }}
        testID={`mine-sheet-${v.id}`}
      >
        {v.status !== 'requires-attention' ? <Text variant={control.label}>{w.t('video.whoSees')}</Text> : null}
        {v.status !== 'requires-attention' ? (
          <>
          <Choice<'everyone' | 'connected' | 'only-me'> order={{ fixed: 'scale' }}
            label={w.t('video.whoSees')}
            flush
            value={visibility}
            onChange={(x) => {
              setVisibility(x);
              void session.queue('video.visibility_changed', v.id, { visibility: x }, 'essential');
            }}
            testID={`mine-visibility-${v.id}`}
            options={(['everyone', 'connected', 'only-me'] as const).map((x) => ({ value: x, label: w.t(`video.visibility.${x}` as WordKey) }))}
          />
          <PrivateNote everyone={visibility === 'everyone'} />
          </>
        ) : null}
        {live && !v.card ? <Row icon="edit" title={w.t('edits.editVideoWordsAction')} detail={w.t('edits.editVideoWordsDetail')} onPress={() => switchTo('words')} testID={`mine-edit-words-${v.id}`} /> : null}
        {live && !v.card ? <Row icon="captions" title={v.captions ? w.tn('captions.linesButton', captionCount(v.captions)) : w.t('captions.write')} onPress={() => switchTo('captions')} testID={`mine-captions-${v.id}`} /> : null}
        {live && !v.card ? <Row icon="photo" title={w.t('thumbnail.change')} onPress={() => switchTo('thumbnail')} testID={`mine-thumbnail-${v.id}`} /> : null}
        {live && !v.card && v.seconds >= ADS.places.instream.minSeconds ? <EarnFromAds id={v.id} /> : null}
        {v.status === 'posted' && canShareOut() && !v.card ? <Row icon="share" title={w.t('share.button')} onPress={() => switchTo('share')} testID={`mine-share-${v.id}`} /> : null}
        {live && !v.card && visibility === 'everyone' && !heldBack ? <Row action icon="yuh-ads" title={w.t('bring.button')} onPress={() => { setSheet(null); bringToPeople({ kind: 'video', id: v.id, title: v.title ?? '' }); }} testID={`mine-bring-${v.id}`} /> : null}
        {live && !v.card ? <MineSave v={v} /> : null}
        {deleting ? (
          <View style={{ gap: space.sm }}>
            <Text variant="body.primary">{w.t('video.deleteSure')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button
                size="sm"
                variant="destructive"
                label={w.t('video.delete')}
                onPress={async () => {
                  await session.queue('video.deleted', v.id, {}, 'essential');
                  setDeleting(false);
                  setSheet(null);
                  reload();
                }}
                testID={`delete-yes-${v.id}`}
              />
              <Button size="sm" variant="secondary" label={w.t('common.cancel')} onPress={() => setDeleting(false)} />
            </View>
          </View>
        ) : (
          <Button size="sm" variant="destructive" icon="delete" label={w.t('video.delete')} onPress={() => setDeleting(true)} testID={`delete-${v.id}`} />
        )}
      </AppSheet>
      {sheet === 'captions' ? <MineCaptions v={v} reload={reload} onClose={() => setSheet(null)} /> : null}
      <MineShare v={v} open={sheet === 'share'} onClose={() => setSheet(null)} />
      {sheet === 'thumbnail' ? <MineThumbnail v={v} onClose={() => setSheet(null)} onSaved={reload} /> : null}
      {sheet === 'words' ? <MineWords v={{ id: v.id, title: v.title, description: v.description, topic: v.topic ?? null, hashtags: v.hashtags ?? [], translations: v.translations }} open onClose={() => setSheet(null)} onSaved={reload} /> : null}
    </Card>
  );
}

/** Changing a posted video's thumbnail (YuhStudio): the frame is made and checked before it shows. */
function MineThumbnail({ v, onClose, onSaved }: { v: Mine; onClose: () => void; onSaved: () => void }) {
  const { w, session, snap } = useApp();
  const [value, setValue] = useState<ThumbnailChoice>({ kind: 'auto' });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <AppSheet open title={w.t('thumbnail.title')} onClose={onClose} testID={`mine-thumbnail-sheet-${v.id}`}>
      <ThumbnailPicker blob={null} seconds={v.seconds} shape={shapeOf(v)} value={value} onChange={setValue} testID={`mine-thumbnail-picker-${v.id}`} />
      <Button
        label={w.t('thumbnail.save')}
        disabled={busy} needs={[needOnline(w, snap.connection)]}
        onPress={async () => {
          setBusy(true);
          setNote(null);
          const r = await session.api.post<{ thumbnail: unknown }>(`/v1/me/videos/${v.id}/thumbnail`, { thumbnail: thumbnailPayload(value) });
          setBusy(false);
          if (!r.ok) return setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
          setNote(w.t('thumbnail.saved'));
          onSaved();
          onClose();
        }}
        testID={`mine-thumbnail-save-${v.id}`}
      />
      {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
    </AppSheet>
  );
}

/**
 * Share Out (L22) from Your videos: the creator's own posted video, made in the chosen platform's shape and length
 * with the YuhShi mark and the closing, then handed to the phone's share sheet. Nothing is posted by YuhShi.
 */
function MineShare({ v, open, onClose }: { v: Mine; open: boolean; onClose: () => void }) {
  const { snap } = useApp();
  return <ShareOutSheet id={v.id} kind={v.format as EndKind} seconds={v.seconds} captions={v.captions ?? null} credit={snap.me?.username ?? null} own open={open} onClose={onClose} title={v.title ?? null} scan={v} paidBy={v.paidBy ?? null} />;
}

/** The QR code of a saved or shared-out copy's end screen: only for an address everyone can open. */
const scanOf = (v: { link?: string; linkOpen?: boolean }, w: ReturnType<typeof useApp>['w']) => (v.link && v.linkOpen ? { scan: { link: v.link, words: w.t('save.scan') } } : {});

/**
 * Share Out (L22): a video made in the chosen platform's shape and length with the YuhShi mark and the closing, then
 * handed to the phone's share sheet. Your own videos, and other people's when they let people save them (owner,
 * 2026-12-03); then their @username always stays under the mark. Nothing is posted by YuhShi.
 */
export function ShareOutSheet({ id, kind, seconds, captions, credit, own, open, onClose, title, paidBy, scan }: { id: string; scan?: { link?: string; linkOpen?: boolean }; kind?: EndKind; seconds: number; captions: Captions | null; credit: string | null; own: boolean; open: boolean; onClose: () => void; title?: string | null; /** Rule 92: a video made for a business carries its label inside every file. */ paidBy?: string | null }) {
  const v = { id, seconds, captions };
  const { w, session, snap, platform, lite } = useApp();
  const list = platformsFor(snap.me?.country ?? null);
  const [chosen, setChosen] = useState<string>(list[0]?.id ?? 'anywhere');
  const [username, setUsername] = useState(true);
  const [burn, setBurn] = useState(true);
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  // Direct posting (owner, 2026-12-24): your own videos go straight to the place chosen on a connected account.
  const { links, reload } = useShareLinks(session.api, open && own);
  const { posts, reload: reloadPosts, again } = useDirectPosts(session.api, v.id, open && own);
  const [words, setWords] = useState(title ?? '');
  const [tiktok, setTiktok] = useState<TikTokCreator | null>(null);
  const [privacy, setPrivacy] = useState<string | null>(null);
  const [allow, setAllow] = useState({ comments: true, duet: true, stitch: true });
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  const name = (p: (typeof list)[number]) => (p.id === 'anywhere' ? w.t('share.anywhere') : p.id === 'whatsapp-chat' ? w.t('share.whatsappChats') : p.name);
  const p = list.find((x) => x.id === chosen) ?? list[0]!;
  const direct = own ? directFor(p) : null;
  const link: ShareLink | null = direct ? (links?.find((l) => l.account === direct.account) ?? null) : null;
  const linked = link?.state === 'connected';
  const acct = direct ? accountName(direct.account as AccountId) : '';
  const offline = snap.connection === 'offline';
  useEffect(() => {
    if (!linked || direct?.account !== 'tiktok') return setTiktok(null);
    void session.api.get<{ creator: TikTokCreator }>('/v1/share/links/tiktok/creator').then((r) => r.ok && setTiktok(r.data.creator));
  }, [linked, direct?.account, session]);
  const make = () =>
    makeShareFiles({
      uri: `${platform.apiBase}/v1/videos/${v.id}/save`,
      ...(kind ? { kind } : {}),
      ...(paidBy ? { paid: w.t('camp.paidLabel', { brand: isolate(paidBy) }) } : {}), ...(scan ? scanOf(scan, w) : {}),
      ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
      platform: p,
      username: username || !own ? credit : null,
      captions: v.captions ?? null,
      burnCaptions: burn,
      viewerLang: w.lang,
      rtl: w.dir === 'rtl',
      lite,
      onProgress: (k) => setBusy(Math.round(k * 100)),
    });
  const postNow = async () => {
    setBusy(0);
    setNote(null);
    const made = await make();
    if ('state' in made) {
      setBusy(null);
      return setNote({ tone: 'warning', text: made.state === 'unsupported' ? w.t('share.direct.notHere') : w.t('save.videoFailed') });
    }
    const sent = await postDirect(session.api, { video: v.id, destination: p.id, files: made.files, caption: words.trim(), tiktok: direct?.account === 'tiktok' && privacy ? { privacy, ...allow } : null });
    setBusy(null);
    const bad = sent.find((r) => !r.ok);
    if (bad && !bad.ok) setNote({ tone: 'warning', text: bad.kind === 'offline' ? w.t('share.direct.offline') : (bad.message ?? w.t('common.somethingWrong')) });
    void reloadPosts();
  };
  const go = linked ? (
    <Button
      fullWidth
      icon="send"
      label={direct?.account === 'tiktok' && !privacy ? w.t('share.direct.chooseWho') : w.t('share.direct.post', { platform: name(p) })}
      loading={busy !== null}
      needs={[needOnline(w, offline ? 'offline' : 'online'), direct?.account === 'tiktok' && need(!!privacy, w.t('share.direct.chooseWho'))]}
      onPress={() => void postNow()}
      testID={`share-post-${v.id}`}
    />
  ) : (
    <Button
      fullWidth
      icon="share"
      label={w.t('share.go', { platform: name(p) })}
      loading={busy !== null}
      onPress={async () => {
        setBusy(0);
        setNote(null);
        const r = await shareOut({
          uri: `${platform.apiBase}/v1/videos/${v.id}/save`,
          ...(kind ? { kind } : {}),
          ...(paidBy ? { paid: w.t('camp.paidLabel', { brand: isolate(paidBy) }) } : {}), ...(scan ? scanOf(scan, w) : {}),
          ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
          platform: p,
          username: username || !own ? credit : null,
          captions: v.captions ?? null,
          burnCaptions: burn,
          viewerLang: w.lang,
          rtl: w.dir === 'rtl',
          lite,
          onProgress: (k) => setBusy(Math.round(k * 100)),
        });
        setBusy(null);
        if (r.state === 'shared' || r.state === 'saved') {
          void session.queue('video.shared_out', v.id, { platform: p.id, parts: r.parts }, 'essential');
          setNote({ tone: 'success', text: r.state === 'shared' ? w.tn('share.shared', r.parts) : w.tn('share.saved', r.parts, { platform: name(p) }) });
        } else if (r.state === 'cancelled') setNote(null);
        else setNote({ tone: 'warning', text: r.state === 'unsupported' ? w.t('save.videoCant') : w.t('save.videoFailed') });
      }}
      testID={`share-go-${v.id}`}
    />
  );
  const connect = async () => {
    if (!direct) return;
    setConnecting(true);
    const r = await connectAccount(session.api, direct.account);
    setConnecting(false);
    if (!r.ok) setNote({ tone: 'warning', text: r.kind === 'offline' ? w.t('share.direct.offline') : (r.message ?? w.t('common.somethingWrong')) });
  };
  const nameOf = (dest: string) => {
    const x = list.find((y) => y.id === dest);
    return x ? name(x) : dest;
  };
  const recent = posts.slice(-6);
  // Its own sheet: the platforms scroll, the button stays at the bottom (owner 2026-12-03).
  return (
    <AppSheet open={open} title={w.t('share.button')} onClose={onClose} footer={go} testID={`share-sheet-${v.id}`}>
    <View style={{ gap: space.md }} testID={`share-panel-${v.id}`}>
      <Text variant="label.control">{w.t('share.where')}</Text>
      <Text variant="meta.footnote" tone="secondary">{w.t(own ? 'share.direct.whereHint' : 'share.whereHint')}</Text>
      <Choice<string>
        label={w.t('share.where')}
        flush
        value={chosen}
        onChange={(x) => {
          setChosen(x);
          setNote(null);
          setPrivacy(null);
        }}
        testID={`share-platform-${v.id}`}
        options={list.map((x) => {
          const n = partsFor(v.seconds, x.maxSeconds).length;
          const d = own ? directFor(x) : null;
          const on = d ? links?.find((l) => l.account === d.account)?.state === 'connected' : false;
          return { value: x.id, label: name(x), hint: [on ? w.t('share.direct.straight') : null, w.t(`share.shape.${x.shape}` as WordKey), n > 1 ? w.tn('share.parts', n) : null].filter(Boolean).join(' · ') };
        })}
      />
      {direct ? (
        <View style={{ gap: space.sm }} testID={`share-direct-${v.id}`}>
          {link?.state === 'connected' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: space.xs }}>
              <Text variant="body.secondary" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160 }} testID={`share-direct-via-${v.id}`}>{link.handle ? w.t('share.direct.via', { handle: handleText(link.handle), account: acct }) : w.t('share.direct.viaNoName', { account: acct })}</Text>
              <Button size="sm" variant="secondary" label={w.t('share.direct.disconnect')} accessibilityLabel={w.t('share.direct.disconnectLabel', { account: acct })} onPress={() => void disconnectAccount(session.api, direct.account).then(() => reload())} testID={`share-disconnect-${v.id}`} />
            </View>
          ) : link?.state === 'not-set-up' || !link ? (
            <Text variant="meta.footnote" tone="secondary" testID={`share-direct-not-set-up-${v.id}`}>{w.t('share.direct.notSetUp', { account: acct })}</Text>
          ) : (
            <View style={{ gap: space.xs }}>
              {link.state === 'again' ? <Banner tone="warning" icon="failed" message={w.t('share.direct.again', { account: acct })} testID={`share-direct-again-${v.id}`} /> : <Text variant="meta.footnote" tone="secondary">{w.t('share.direct.connectHint', { account: acct })}</Text>}
              <View style={{ alignItems: 'flex-start' }}>
                <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} size="sm" variant="secondary" icon="link" label={w.t('share.direct.connect', { account: acct })} loading={connecting} onPress={() => void connect()} testID={`share-connect-${v.id}`} />
              </View>
            </View>
          )}
          {link?.onlyFor && !linked ? <Text variant="meta.footnote" tone="secondary">{w.t('share.direct.onlyFor', { account: acct, who: link.onlyFor })}</Text> : null}
          {linked ? <TextField label={w.t('share.direct.words')} hint={w.t('share.direct.wordsHint', { account: acct })} value={words} onChangeText={setWords} maxLength={direct.account === 'x' ? 280 : direct.account === 'threads' ? 500 : 2200} counter multiline testID={`share-words-${v.id}`} /> : null}
          {linked && direct.account === 'tiktok' && tiktok ? (
            <View style={{ gap: space.sm }} testID={`share-tiktok-${v.id}`}>
              {tiktok.nickname ? <Text variant="meta.footnote" tone="secondary">{w.t('share.direct.tiktokAs', { name: `\u2068${tiktok.nickname}\u2069` })}</Text> : null}
              <Choice<string>
                label={w.t('share.direct.tiktokWho')}
                flush
                layout="list"
                value={privacy}
                onChange={setPrivacy}
                options={tiktok.privacy.map((o) => ({ value: o, label: w.t(`share.direct.privacy.${o}` as WordKey) }))}
                testID={`share-tiktok-who-${v.id}`}
              />
              {tiktok.commentOff ? null : <Check flush label={w.t('share.direct.comments')} checked={allow.comments} onChange={(on) => setAllow((a) => ({ ...a, comments: on }))} testID={`share-tiktok-comments-${v.id}`} />}
              {tiktok.duetOff ? null : <Check flush label={w.t('share.direct.duet')} checked={allow.duet} onChange={(on) => setAllow((a) => ({ ...a, duet: on }))} testID={`share-tiktok-duet-${v.id}`} />}
              {tiktok.stitchOff ? null : <Check flush label={w.t('share.direct.stitch')} checked={allow.stitch} onChange={(on) => setAllow((a) => ({ ...a, stitch: on }))} testID={`share-tiktok-stitch-${v.id}`} />}
              <Text variant="meta.footnote" tone="secondary">{w.t('share.direct.tiktokTerms')}</Text>
            </View>
          ) : null}
        </View>
      ) : own && p.id !== 'anywhere' ? (
        <Text variant="meta.footnote" tone="secondary" testID={`share-screen-hint-${v.id}`}>{w.t('share.direct.screenHint', { platform: name(p) })}{p.id === 'whatsapp-status' ? ` ${w.t('share.direct.statusHint')}` : ''}</Text>
      ) : null}
      {own ? <Check flush label={w.t('share.username')} hint={w.t('share.usernameHint')} checked={username} onChange={setUsername} testID={`share-username-${v.id}`} /> : <Text variant="meta.footnote" tone="secondary">{w.t('share.creditNote', { name: credit ? handleText(credit) : w.t('video.someone') })}</Text>}
      {v.captions ? <Check flush label={w.t('share.captions')} hint={w.t('share.captionsHint')} checked={burn} onChange={setBurn} testID={`share-captions-${v.id}`} /> : null}
      <Text variant="meta.footnote" tone="secondary">{w.t(linked ? 'share.direct.markNote' : 'share.markNote')}</Text>
      {note ? <Banner tone={note.tone} icon={note.tone === 'success' ? 'check' : 'failed'} message={note.text} testID={`share-note-${v.id}`} /> : null}
      {busy !== null ? <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID={`share-making-${v.id}`}>{w.t('share.making', { percent: busy })}</Text> : null}
      {recent.length ? (
        <View style={{ gap: space.xs }} testID={`share-posts-${v.id}`}>
          <Text variant="label.control">{w.t('share.direct.list')}</Text>
          {recent.map((x) => <DirectPostRow key={x.id} post={x} place={nameOf(x.destination)} onAgain={() => void again(x.id)} onConnect={() => void connect()} />)}
        </View>
      ) : null}
    </View>
    </AppSheet>
  );
}

/** A post's address opens in a new tab on the web (YuhShi stays where it was) and in the platform's app on phones. */

/** One post sent straight to a platform: where, its state in words, and what can be done next. */
function DirectPostRow({ post, place, onAgain, onConnect }: { post: DirectPost; place: string; onAgain: () => void; onConnect: () => void }) {
  const { w } = useApp();
  const where = post.parts > 1 ? `${place} · ${w.t('share.direct.part', { part: post.part, parts: post.parts })}` : place;
  const said = w.t(`share.direct.state.${post.state}` as WordKey);
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: space.xxs }} testID={`share-post-row-${post.id}`}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: space.xxs }}>
        <Text variant="body.secondary">{`${where} · ${said}`}</Text>
        {post.problem && finished(post) && post.state !== 'posted' ? <Text variant="meta.footnote" tone="secondary">{post.problem}</Text> : null}
      </View>
      {post.state === 'posted' && post.link ? <Button size="sm" variant="secondary" label={w.t('share.direct.open')} accessibilityLabel={w.t('share.direct.openLabel', { place })} onPress={() => openOutside(post.link!, 'page')} testID={`share-post-open-${post.id}`} /> : null}
      {post.state === 'failed' ? <Button size="sm" variant="secondary" label={w.t('common.tryAgain')} onPress={onAgain} testID={`share-post-again-${post.id}`} /> : null}
      {post.state === 'attention' ? <Button size="sm" variant="secondary" label={w.t('share.direct.signIn')} onPress={onConnect} testID={`share-post-connect-${post.id}`} /> : null}
    </View>
  );
}

/** Save to phone from Your videos: the creator's own copy with the YuhShi mark, and whether others may save it. */
function MineSave({ v }: { v: Mine }) {
  const { w, session, snap, platform } = useApp();
  const [saveable, setSaveable] = useState(v.saveable === true);
  const [signed, setSigned] = useState(v.signed === true);
  const [note, setNote] = useState<string | null>(null);
  return (
    <View style={{ gap: space.sm }}>
      {canSaveVideo() ? <SaveVideoButton uri={`${platform.apiBase}/v1/videos/${v.id}/save`} username={snap.me?.username ?? null} codes={[]} kind={v.format as EndKind} testID={`mine-save-${v.id}`} /> : null}
      <Check
        flush
        label={w.t('video.letSave')}
        hint={w.t('video.letSaveHint')}
        checked={saveable}
        onChange={async (on) => {
          setSaveable(on);
          setNote(null);
          const r = await session.api.post(`/v1/me/videos/${v.id}/settings`, { saveable: on });
          if (!r.ok) {
            setSaveable(!on);
            setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
          }
        }}
        testID={`mine-saveable-${v.id}`}
      />
      {mayAllowDuets(v) ? <DuetSwitch id={v.id} on={v.duets === true} /> : null}
      {v.card ? null : (
        <Check
          flush
          label={w.t('video.signed')}
          hint={w.t('video.signedHint')}
          checked={signed}
          onChange={async (on) => {
            setSigned(on);
            setNote(null);
            const r = await session.api.post(`/v1/me/videos/${v.id}/settings`, { signed: on });
            if (!r.ok) {
              setSigned(!on);
              setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
            }
          }}
          testID={`mine-signed-${v.id}`}
        />
      )}
      {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
    </View>
  );
}

/** The creator writes or changes captions on a posted video, timed against the posted copy. */
function MineCaptions({ v, reload, onClose }: { v: Mine; reload: () => void; onClose: () => void }) {
  const { w, session, platform } = useApp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  const source = useMemo(() => ({ uri: `${platform.apiBase}/v1/videos/${v.id}/file?copy=main`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }), [platform, v.id, token]);
  return (
    <CaptionEditor
      source={source}
      seconds={v.seconds}
      lang={v.captions?.tracks[0]?.lang ?? w.lang}
      value={v.captions ?? null}
      busy={busy}
      problem={problem}
      onCancel={onClose}
      onSave={async (c) => {
        setBusy(true);
        setProblem(null);
        const r = await session.api.post(`/v1/me/videos/${v.id}/captions`, { captions: c });
        setBusy(false);
        if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
        onClose();
        reload();
      }}
    />
  );
}

/** Video settings: Data Saver, Balanced or High; viewing history (see, pause, clear); people you keep up with. */
export function VideoSettings() {
  const { w, prefs, setPrefs, session, snap, lite } = useApp();
  const [used, setUsed] = useState(0);
  useEffect(() => {
    if (downloadsSupported() && snap.me) void bytesUsed(snap.me.userId).then(setUsed);
  }, [snap.me]);
  const { colors } = useTheme();
  const [paused, setPaused] = useState<boolean | null>(null);
  const [seen, setSeen] = useState<Item[] | null>(null);
  const [keeping, setKeeping] = useState<Creator[] | null>(null);
  const stopper = useKeepUpToggle();
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [h, k] = await Promise.all([session.api.get<{ paused: boolean; items: Item[] }>('/v1/me/video-history'), session.api.get<{ keepingUpWith: Creator[] }>('/v1/me/keep-up')]);
    if (h.ok) {
      setPaused(h.data.paused);
      setSeen(h.data.items);
    }
    if (k.ok) setKeeping(k.data.keepingUpWith);
  }, [session]);
  useEffect(() => {
    void load();
  }, [load]);
  const me = snap.me?.userId ?? '';
  return (
    <Page testID="video-settings">
      <Section title={w.t('video.quality')} hint={w.t('video.qualityHint')}>
        <Choice<Quality> order={{ fixed: 'amounts' }}
          label={w.t('video.quality')}
          value={prefs.videoQuality}
          onChange={(videoQuality) => setPrefs({ videoQuality })}
          testID="video-quality"
          options={video.quality.settings.map((s) => ({ value: s.id as Quality, label: w.t(`video.quality.${s.id}` as WordKey), hint: w.t(`video.quality.${s.id}.hint` as WordKey, { mb: mbPerMinute(s.id as Quality, true), wifi: mbPerMinute(s.id as Quality, false) }) }))}
        />
      </Section>
      <Section title={w.t('autoNext.title')} hint={w.t('autoNext.hint')}>
        <Padded>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md }}>
            <Text variant="body.primary" style={{ flex: 1 }}>{w.t('autoNext.switch')}</Text>
            <Switch
              value={prefs.autoNext !== false}
              onValueChange={(autoNext) => setPrefs({ autoNext })}
              accessibilityLabel={w.t('autoNext.switch')}
              accessibilityRole="switch"
              trackColor={{ false: colors.border.control, true: colors.brand.fill }}
              thumbColor={colors.background.card}
              testID="auto-next"
            />
          </View>
        </Padded>
      </Section>
      <Section title={w.t('float.title')} hint={w.t('float.hint')}>
        <Padded>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md }}>
            <Text variant="body.primary" style={{ flex: 1 }}>{w.t('float.switch')}</Text>
            <Switch
              value={prefs.floatOnLeave !== false}
              onValueChange={(floatOnLeave) => setPrefs({ floatOnLeave })}
              accessibilityLabel={w.t('float.switch')}
              accessibilityRole="switch"
              trackColor={{ false: colors.border.control, true: colors.brand.fill }}
              thumbColor={colors.background.card}
              testID="float-on-leave"
            />
          </View>
        </Padded>
      </Section>
      <Section title={w.t('video.evenVolume')} hint={w.t('video.evenVolumeHint')}>
        <Padded>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md }}>
            <Text variant="body.primary" style={{ flex: 1 }}>{w.t('video.evenVolumeSwitch')}</Text>
            <Switch
              value={prefs.evenVolume}
              onValueChange={(evenVolume) => setPrefs({ evenVolume })}
              accessibilityLabel={w.t('video.evenVolumeSwitch')}
              accessibilityRole="switch"
              trackColor={{ false: colors.border.control, true: colors.brand.fill }}
              thumbColor={colors.background.card}
              testID="even-volume"
            />
          </View>
        </Padded>
      </Section>
      <Section title={w.t('video.sound')} hint={w.t('video.soundHint')}>
        <Padded>
          <Check flush label={w.t('video.startMuted')} hint={w.t('video.startMutedHint')} checked={prefs.videoMuted === true} onChange={(videoMuted) => setPrefs({ videoMuted })} testID="video-start-muted" />
        </Padded>
      </Section>
      <Section title={w.t('captions.title')} hint={w.t('captions.settingsHint')}>
        <Padded>
          <View style={{ paddingVertical: space.md }}>
            <Check flush label={w.t('captions.show')} hint={w.t('captions.showHint')} checked={prefs.captions} onChange={(captions) => setPrefs({ captions })} testID="captions-on" />
            {prefs.captions ? <CaptionLanguageChoice testID="captions-language" /> : null}
          </View>
        </Padded>
      </Section>
      <Section title={w.t('video.hand')} hint={w.t('video.handHint')}>
        <Padded>
          <Choice<'auto' | 'left' | 'right'> first={['auto']}
            label={w.t('video.hand')}
            flush
            value={prefs.playerHand}
            onChange={(playerHand) => setPrefs({ playerHand })}
            options={[
              { value: 'auto', label: w.t('video.hand.auto') },
              { value: 'left', label: w.t('video.hand.left') },
              { value: 'right', label: w.t('video.hand.right') },
            ]}
            testID="player-hand"
          />
        </Padded>
      </Section>
      {downloadsSupported() ? (
        <Section title={w.t('video.downloads')} hint={w.t('video.downloadsHint', { days: video.downloads.expiresAfterDaysUnopened })}>
          <Padded>
            <View style={{ gap: space.md, paddingVertical: space.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <Text variant="body.primary" style={{ flex: 1 }}>{w.t('video.downloadsMobile')}</Text>
                <Switch
                  value={prefs.downloadsOnMobileData}
                  onValueChange={(downloadsOnMobileData) => setPrefs({ downloadsOnMobileData })}
                  accessibilityLabel={w.t('video.downloadsMobile')}
                  accessibilityRole="switch"
                  trackColor={{ false: colors.border.control, true: colors.brand.fill }}
                  thumbColor={colors.background.card}
                  testID="downloads-mobile"
                />
              </View>
              {/* Watch later works offline (owner, 2026-12-17): on unless switched off here. */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <View style={{ flex: 1, gap: space.xxs }}>
                  <Text variant="body.primary">{w.t('video.laterOffline')}</Text>
                  <Text variant="meta.footnote" tone="secondary">{w.t('video.laterOfflineHint', { n: String(video.lists.laterOffline.newest) })}</Text>
                </View>
                <Switch
                  value={prefs.laterOffline !== false}
                  onValueChange={(laterOffline) => setPrefs({ laterOffline })}
                  accessibilityLabel={w.t('video.laterOffline')}
                  accessibilityRole="switch"
                  trackColor={{ false: colors.border.control, true: colors.brand.fill }}
                  thumbColor={colors.background.card}
                  testID="downloads-later"
                />
              </View>
              <Text variant="body.secondary" tone="secondary" testID="downloads-used">{w.t('video.downloadsUsed', { used: w.size(used), limit: w.size((lite ? video.downloads.spaceMb.lite : video.downloads.spaceMb.free) * 1024 * 1024) })}</Text>
            </View>
          </Padded>
        </Section>
      ) : null}
      <Section title={w.t('video.history')} hint={w.t('video.historyHint', { days: video.history.days })}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Text variant="body.primary" style={{ flex: 1 }}>{w.t('video.historyPause')}</Text>
              <Switch
                value={paused === true}
                disabled={paused === null}
                onValueChange={async (on) => {
                  const r = await session.api.post('/v1/me/video-history', { paused: on });
                  if (r.ok) setPaused(on);
                  else setNote(w.t('video.needsConnection'));
                }}
                accessibilityLabel={w.t('video.historyPause')}
                accessibilityRole="switch"
                trackColor={{ false: colors.border.control, true: colors.brand.fill }}
                thumbColor={colors.background.card}
                testID="history-pause"
              />
            </View>
            <Text variant="body.secondary" tone="secondary" testID="history-count">{seen === null ? w.t('video.needsConnection') : seen.length ? w.tn('video.historyCount', seen.length) : w.t('video.historyNone')}</Text>
            {seen?.slice(0, 10).map((s) => (
              <Text key={s.id} variant="body.secondary">{`${s.title ?? formatName(w, s.format, false)} · ${nameOf(s.creator, w.t('video.someone'))}`}</Text>
            ))}
            <Button
              size="sm"
              variant="secondary"
              icon="delete"
              label={w.t('video.historyClear')}
              disabled={!seen?.length}
              onPress={async () => {
                const r = await session.api.del('/v1/me/video-history');
                if (r.ok) {
                  setSeen([]);
                  setNote(w.t('video.historyCleared'));
                } else setNote(w.t('video.needsConnection'));
              }}
              testID="history-clear"
            />
            {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
          </View>
        </Padded>
      </Section>
      {/* Downloads for later live with the video settings now that Watch is the viewer itself. */}
      <Downloaded />
      <Section title={w.t('video.keepingUpWith')} hint={w.t('video.keepingUpWithHint')}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <KeepUpUndo state={stopper} testID="keeping-undo" />
            {keeping === null ? (
              <Text variant="body.secondary" tone="secondary">{w.t('video.needsConnection')}</Text>
            ) : keeping.length === 0 ? (
              <Text variant="body.secondary" tone="secondary">{w.t('video.keepingNone')}</Text>
            ) : (
              keeping.map((c) => (
                <View key={c.userId} style={{ gap: space.xs }}>
                  <PersonName displayName={c.displayName} username={c.username} fallback={w.t('video.someone')} />
                  <Button
                    size="sm"
                    variant="secondary"
                    label={w.t('video.stopKeepingUp')}
                    onPress={() =>
                      // Stopping waits for Undo; the person comes back to the list if Undo is pressed.
                      stopper.stop(c.userId, c.displayName ?? w.t('video.someone'), (on) => setKeeping((l) => (on ? [...(l ?? []).filter((x) => x.userId !== c.userId), c] : (l ?? []).filter((x) => x.userId !== c.userId))))
                    }
                    testID={`stop-${c.userId}`}
                  />
                </View>
              ))
            )}
          </View>
        </Padded>
      </Section>
    </Page>
  );
}

const DL = video.downloads;

/** The copy a download keeps: at most 720p on the free plans (1080p downloads are a Plus extra). */
function downloadCopy(c: Copies): { copy: 'main' | 'small'; bytes: number } | null {
  if (c.main.height <= DL.freeMaxHeight) return { copy: 'main', bytes: c.main.bytes };
  if (c.small && c.small.height <= DL.freeMaxHeight) return { copy: 'small', bytes: c.small.bytes };
  return null;
}

/** Download for later: size first, Wi-Fi only unless the person allows mobile data, sealed for this account. */
function DownloadButton({ item, who }: { item: Item; who: string }) {
  const { w, session, snap, platform, prefs, lite } = useApp();
  const { colors } = useTheme();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [note, setNote] = useState<string | null>(null);
  // Tap to download, tap again while it downloads to stop it; nothing is kept (owner, 2026-12-11, as Save to phone).
  /** Saved here just now, not on an earlier day. */
  const [just, setJust] = useState(false);
  const running = useRef<AbortController | null>(null);
  const me = snap.me?.userId ?? '';
  useEffect(() => {
    if (downloadsSupported() && me) void listDownloads(me).then((l) => l.some((d) => d.id === item.id) && setState('done'));
  }, [item.id, me]);
  if (!downloadsSupported()) return null;
  const pick = downloadCopy(item.copies);
  if (!pick) return null;
  const waitWifi = platform.meteredData() && !prefs.downloadsOnMobileData;
  // More (owner, 2026-12-10): one row; its size at the end, then progress and "Saved" in the same place.
  if (state === 'done') {
    return (
      <>
      <Row
        icon="delete"
        title={w.t('video.removeDownload')}
        detail={w.t('video.downloaded')}
        trailing={<Text variant="label.control" color={colors.state.success.text} testID="downloaded">{w.t('video.more.saved')}</Text>}
        onPress={async () => { await removeDownload(item.id); setState('idle'); setNote(null); }}
        action
        testID="download-remove"
      />
      <Padded><KeptSafely just={just} /></Padded>
      </>
    );
  }
  const off = waitWifi || snap.connection === 'offline';
  return (
    <Row
      icon="download"
      title={w.t('video.more.download')}
      detail={note ?? (waitWifi ? w.t('video.downloadWifi') : w.t('video.downloadHint', { days: DL.expiresAfterDaysUnopened }))}
      trailing={state === 'busy' ? <ActivityIndicator color={colors.brand.text} /> : <Text variant="label.control" color={off ? colors.text.muted : colors.brand.text} style={{ fontVariant: ['tabular-nums'] }}>{w.size(pick.bytes)}</Text>}
      {...(state === 'busy' ? { accessibilityLabel: w.t('video.stopDownload') } : {})}
      onPress={state === 'busy' ? () => {
        const c = running.current;
        running.current = null;
        c?.abort();
        setState('idle');
        announcePlayback(w.t('video.downloadStopped'));
      } : off ? undefined : async () => {
        const limit = (lite ? DL.spaceMb.lite : DL.spaceMb.free) * 1024 * 1024;
        if ((await bytesUsed(me)) + pick.bytes > limit) return setNote(w.t('video.downloadFull', { size: w.size(limit) }));
        const c = new AbortController();
        running.current = c;
        setState('busy');
        setNote(null);
        const sealer = await session.fileSealer();
        const res = sealer && !c.signal.aborted ? await fetch(`${platform.apiBase}/v1/videos/${item.id}/file?copy=${pick.copy}`, { credentials: 'same-origin', signal: c.signal }).catch(() => null) : null;
        if (running.current !== c) return;
        if (!sealer || !res?.ok) {
          running.current = null;
          setState('idle');
          return setNote(w.t('video.needsConnection'));
        }
        const bytes = await res.arrayBuffer().catch(() => null);
        const sealed = bytes && running.current === c ? await sealer.sealBytes(new Uint8Array(bytes)) : null;
        // Stopped while it came in: nothing is kept.
        if (running.current !== c) return;
        running.current = null;
        if (!sealed) {
          setState('idle');
          return setNote(w.t('video.needsConnection'));
        }
        const now = new Date().toISOString();
        await addDownload({ id: item.id, ownerId: me, format: item.format, title: item.title, creator: who, seconds: item.seconds, aspect: item.aspect, bytes: sealed.length, savedAt: now, openedAt: now, loudness: item.loudness ?? null }, sealed);
        setJust(true);
        setState('done');
      }}
      action
        testID="download"
    />
  );
}

/** Downloaded for later, on Discover: watch offline, remove; tidied by the 30-day rule and against YuhShi when online. */
export function Downloaded() {
  const { w, session, snap } = useApp();
  const [list, setList] = useState<Download[]>([]);
  const [watching, setWatching] = useState<string | null>(null);
  const me = snap.me?.userId ?? '';
  const online = snap.connection !== 'offline';
  // The list is read and tidied in the background; a screen that has closed meanwhile is never updated (found on CI:
  // a state update after the screen left, rule 32).
  const alive = useRef(true);
  useEffect(() => () => {
    alive.current = false;
  }, []);
  const load = useCallback(async () => {
    if (!downloadsSupported() || !me) return;
    const now = new Date();
    let available: string[] | undefined;
    const ids = (await listDownloads(me)).map((d) => d.id);
    if (online && ids.length) {
      const r = await session.api.post<{ available: string[] }>('/v1/videos/available', { ids });
      if (r.ok) available = r.data.available;
    }
    if (!alive.current) return;
    await tidyDownloads(me, now, available);
    const next = await listDownloads(me);
    if (alive.current) setList(next);
  }, [me, online, session]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!list.length) return null;
  return (
    <View testID="downloads">
      <Padded>
        <Text variant={control.label} style={{ paddingTop: space.md }}>{w.t('video.downloads')}</Text>
      </Padded>
      <Padded><KeptSafely /></Padded>
      {list.map((d) => (
        <Padded key={d.id}>
          <View style={{ gap: space.xs, paddingVertical: space.sm }}>
            <Text variant="body.primary">{d.title ?? w.t('video.untitled', { name: d.creator })}</Text>
            <Text variant="meta.footnote" tone="secondary">{`${formatName(w, d.format, false)} · ${w.t('video.length', { seconds: d.seconds })} · ${w.size(d.bytes)}`}</Text>
            {watching === d.id ? <LocalPlayer d={d} /> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {watching !== d.id ? <Button size="sm" icon="video" label={w.t('video.watchDownload')} onPress={() => setWatching(d.id)} testID={`watch-download-${d.id}`} /> : null}
              <Button size="sm" variant="secondary" icon="delete" label={w.t('video.removeDownload')} onPress={async () => { await removeDownload(d.id); void load(); }} testID={`remove-download-${d.id}`} />
            </View>
          </View>
        </Padded>
      ))}
    </View>
  );
}

/** A download opened from its sealed copy, in memory only for as long as it plays. */
function LocalPlayer({ d }: { d: Download }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    void (async () => {
      const sealer = await session.fileSealer();
      const sealed = await readDownload(d.id);
      const plain = sealer && sealed ? await sealer.openBytes(sealed) : null;
      if (!plain) return setFailed(true);
      url = URL.createObjectURL(new Blob([plain as BlobPart], { type: 'video/mp4' }));
      setUri(url);
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [d.id, session]);
  if (failed) return <Text variant="body.secondary" tone="secondary">{w.t('video.downloadLocked')}</Text>;
  if (!uri) return <Skeleton shape="list" />;
  const style = { width: '100%' as const, maxWidth: Math.round(Math.min(480, height * 0.6) * d.aspect), aspectRatio: d.aspect, alignSelf: 'flex-start' as const, borderRadius: radius.md, backgroundColor: colors.background.secondary, overflow: 'hidden' as const };
  return <LocalVideo uri={uri} label={d.title ?? w.t('video.untitled', { name: d.creator })} style={style} loudness={d.loudness ?? null} />;
}

/** A saved video: starts with sound when the person presses play (owner, 2026-12-10). */
function LocalVideo({ uri, label, style, loudness }: { uri: string; label: string; style: object; loudness: Level | null }) {
  const { prefs } = useApp();
  const player = useVideoPlayer({ uri }, (p) => {
    p.loop = false;
    p.muted = prefs.videoMuted === true;
  });
  useEvenVolume(player, loudness);
  return <VideoView playsInline player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={style} />;
}

