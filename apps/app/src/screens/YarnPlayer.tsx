/**
 * The YuhYarn player (owner, 2026-12-23: "It should play with the progress line showing as stories do play. Use the
 * same format as Instagram stories but make a unique style for YuhShi"; registers/video.v1.json `yarns`; rule
 * "yarn-player"). Every YuhYarn opens here and nowhere else: its own screen over the app, with no rail, no video line
 * and no bottom bar.
 *
 *   ▬▬▬▬✦───  ──────          one segment per YuhYarn of this person, the Orbit spark on the playing one
 *   (◎) Adaeze Okafor 🇳🇬 · 2h      🔊  ⋯
 *   [ From Enugu ]
 *
 *                (the YuhYarn)
 *
 *   ( Reply to Adaeze…             )  ♡  ↗
 *
 * Tap the end 65% for the next one and the start 35% for the one before; hold to pause (everything hides); swipe
 * sideways to change person; swipe down to close. With a mouse, keyboard or TV: arrows, Close and the keys ← → Space M
 * Esc, and N for the next person. With a screen reader it never moves on by itself. It ends with "You're up to date"
 * and never plays on into anything else.
 *
 * The next person (owner, 2026-12-24; registers/video.v1.json `yarns.nextPerson`): wherever someone's YuhYarns are
 * opened, the round is everyone you keep up with, starting with them; the last YuhYarn of one person goes straight
 * to the next person with new ones. For the last seconds Up next shows who it is, with Later; another country gets a
 * short hop from flag to flag; the colour and the sound flow across; You're up to date shows today's trail of flags.
 *
 * Replies, quick reactions and answers go to the creator alone, in YuhChat (owner approved, 2026-12-23): there are no
 * public YuhComments on a YuhYarn, and nobody but the creator sees who sent anything.
 */
import { PersonDoor } from '../components/PersonDoor';
import { buzz } from '../haptics';
import { holdZone, startHoldSeek } from '../hold-seek';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Modal, PanResponder, PixelRatio, Platform, Pressable, Share, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { newId } from '@yuhshi/contracts';
import { video } from '@yuhshi/registers/video';
import { cinemaFor, iconSize, motion, neutral, parts, promptMs, radius, space, stage, touchTarget } from '@yuhshi/tokens';
import { announcePlayback, Avatar, Button, Flag, gestureEnd, Icon, KeyboardRoom, OnVideo, PassThroughScrims, PlayPill, PlayPrompt, PlayResting, type PlayPillValue, RailButton, ReactionSeal, Row, Text, threadHue, useInputKind, useScreenReader, useSpacing, YarnProgress, YarnRing, type IconName, type PromptCue, type SealCue } from '@yuhshi/ui';
import { useApp } from '../context';
import { useReducedMotion } from '../reduced-motion';
import { PaidLabel } from '../components/PaidLabel';
import { CardFill, TextCardWords } from '../components/TextCard';
import { StillImage } from '../components/Still';
import { SaveToSheet } from '../components/Lists';
import { ReportForm } from '../components/Report';
import { openKeepUpSettings } from '../components/KeepUp';
import { useAuthHeaders } from '../components/TurnMedia';
import { canSaveVideo, saveVideo } from '../save/save-video';
import { savePhoto } from '../save/save';
import { useSaveRing } from '../save/use-save-ring';
import { allowSound, onSoundAllowed } from '../sound-first';
import { readDownload } from '../downloads';
import { offlineYarns } from '../later-offline';
import { playPlan } from '../video-data';
import { setMini } from '../mini-player';
import { Warm } from '../video-ahead';
import { choosePlace } from '../world-bus';
import { requestCreate } from '../viewer-bus';
import { watchPub } from '../calls/pub';
import type { EndKind } from '../create/video/paint';
import type { WordKey } from '@yuhshi/i18n';
import { isolate } from '../text-breaks';
import { CaptionLanguageChoice, CaptionLines } from './captions';
import { BottomSheet, REACTION_ICONS, ReactionPicker, RowGroup, ShareOutSheet, StagePlayer, type Item } from './Discover';
import { AskAnswers, AskSheet, AskSticker, GotSheet, ReactionFly, ReplyLayer, replyGuess, SentNote, useYarnReplies, WhoSheet, type YarnAsk } from '../components/YarnReplies';
import { canChat, openChat } from '../chat';
import { sendChat, takeBack, UNDO_MS, useOutgoing, type ChatBody, type ChatReaction } from '../chat-store';
import { ControlsCircle, fixedVolume, Timed, usePlayerState, type CircleAim, type Handle } from './watch-tools';
import { ChatHost } from '../components/ChatHost';
import { LeaveHost } from '../components/LeaveHost';
import type { Navigate } from './Shell';
import { YarnCollectionPicks } from '../components/YarnCollections';
import { yarnAdDue } from '@yuhshi/registers/ads';
import { useAd, useOpenAd, useSeen, WhySheet } from '../components/AdSlot';
import { YarnAdStage } from '../components/AdKinds';
import { addToTrail, firstUnwatched, laterInRound, nextInRound, onYarnRequest, openYarns, previousInRound, readTrail, roundFrom, shortAgo, tapZone, textSeconds, upNextNow, yarnOrder, yarnQuery, yarnsAhead, YARN_RULES, type YarnPerson, type YarnPlace, type YarnRequest, type YarnTrail } from '../yarns';
import { useOnce } from '../use-once';

const Y = parts.yarn;
const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

/** A YuhYarn as the player gets it: the viewer's Item with what only YuhYarns carry. */
export type Yarn = Item & { seen: boolean; place?: string | null; replyable?: boolean; replyTo?: string | null; own?: boolean; watched?: number | null; sensitive?: boolean };
type Sheet = 'reply' | 'answer' | 'asked' | 'got' | 'who' | 'ask' | 'react' | 'share' | 'save' | 'more' | 'report' | 'captions' | null;

/** Mounted once by the app shell; any screen opens it with `openYarns()`. */
export function YarnHost({ nav }: { nav: Navigate }) {
  const [req, setReq] = useState<{ r: YarnRequest; key: number } | null>(null);
  useEffect(() => onYarnRequest((r) => setReq({ r, key: Date.now() })), []);
  return (
    <>
      {/* `openChat` from anywhere (YuhChat, build session M1) is listened to here, beside the YuhYarns. */}
      <ChatHost nav={nav} />
      <LeaveHost />
      {req ? <YarnPlayer key={req.key} request={req.r} nav={nav} onClose={() => setReq(null)} /> : null}
    </>
  );
}

export function YarnPlayer({ request, nav, onClose }: { request: YarnRequest; nav: Navigate; onClose: () => void }) {
  const { w, session, snap, prefs, setPrefs, platform, lite } = useApp();
  const once = useOnce();
  const cinema = cinemaFor('dark');
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const { edge, compact } = useSpacing();
  const input = useInputKind();
  const reduced = useReducedMotion();
  const reader = useScreenReader() && Platform.OS !== 'web';
  const me = snap.me?.userId ?? '';
  const rtl = w.dir === 'rtl';
  const authHeaders = useAuthHeaders();

  const [people, setPeople] = useState<YarnPerson<Yarn>[] | null>(null);
  const [problem, setProblem] = useState<'offline' | 'none' | null>(null);
  const [place, setPlace] = useState<YarnPlace>({ person: 0, at: 0 });
  const [ended, setEnded] = useState(false);
  const [paused, setPaused] = useState<string[]>([]);
  const [live, setLive] = useState<Record<string, string>>({});
  const [offline, setOffline] = useState(false);
  // The round (yarns.nextPerson): the people in the order they come, starting with the one opened; `all` when it
  // started on someone already watched, so it goes through everyone rather than only people with new YuhYarns.
  const [round, setRound] = useState<{ order: number[]; all: boolean }>({ order: [0], all: false });
  // Today's trail of places (on this device only, until midnight).
  const [trail, setTrail] = useState<YarnTrail>(() => readTrail(platform.prefs.get('yuh_yarn_trail'), new Date()));
  // Where to start a YuhYarn chosen by a tap on its segment, or opened from a reply (0 to 1), until its player is here.
  const seekTo = useRef<number | null>(null);
  const load = useCallback(async () => {
    setProblem(null);
    let r = await session.api.get<{ yarns: Yarn[]; paused: string[] }>(yarnQuery(request));
    // Someone you don't keep up with (a mention, a chat): their YuhYarns alone.
    if (r.ok && request.from && !r.data.yarns.some((y) => y.creator?.userId === request.from)) r = await session.api.get<{ yarns: Yarn[]; paused: string[] }>(yarnQuery({ user: request.from }));
    // No connection: the YuhYarns kept ready on this phone still play (yarns.offline), the whole round with `from`.
    const kept = r.ok ? null : (await offlineYarns<Yarn>(me)).filter((y) => !request.user || y.creator?.userId === request.user);
    if (!r.ok && !kept?.length) return setProblem('offline');
    setOffline(!r.ok);
    const data = r.ok ? r.data : { yarns: kept!, paused: [] };
    const order = yarnOrder(data.yarns);
    if (!order.length) return setProblem('none');
    const person = request.one ? Math.max(0, order.findIndex((p) => p.items.some((y) => y.id === request.one))) : request.from ? Math.max(0, order.findIndex((p) => p.userId === request.from)) : 0;
    const at = request.one ? Math.max(0, order[person]!.items.findIndex((y) => y.id === request.one)) : firstUnwatched(order[person]!.items);
    setPeople(order);
    setPaused(data.paused);
    // One YuhYarn from a link or a chat, and a collection, stay on their own; everything else is a round.
    const alone = Boolean(request.one || request.collection || request.user);
    setRound({ order: alone ? [person] : roundFrom(order.length, person), all: order[person]!.items.every((y) => y.seen) });
    // A reply in YuhChat opens the YuhYarn at the moment it answers.
    const opened = order[person]?.items[at];
    if (request.at && opened?.seconds) seekTo.current = Math.min(0.98, request.at / opened.seconds);
    setPlace({ person, at });
    setEnded(false);
  }, [session, request, me]);
  useEffect(() => void load(), [load]);
  // Live now (the coral ring): a person who is live opens their YuhPub instead.
  useEffect(() => {
    void session.api.get<{ live: Array<{ id: string; host: { userId: string } }> }>('/v1/pub/live').then((r) => r.ok && setLive(Object.fromEntries(r.data.live.map((p) => [p.host.userId, p.id]))));
  }, [session]);

  const person = people?.[place.person] ?? null;
  const item = person?.items[place.at] ?? null;
  const who = item?.creator?.displayName ?? (item?.creator?.username ? `@${item.creator.username}` : w.t('video.someone'));
  const first = who.split(' ')[0] ?? who;
  const mine = Boolean(item?.own) || item?.creator?.userId === me;

  // The stage: the whole screen on phones; a 9:16 card in the middle on wide screens, with a peek of the people beside it.
  const desk = win.width >= Y.deskFrom && win.width > win.height * 0.8;
  const cardHeight = desk ? Math.min(win.height - space.xl * 2, 900) : win.height;
  const cardWidth = desk ? Math.round(cardHeight * Y.ratio) : win.width;
  const size = { width: cardWidth, height: cardHeight };

  const [handle, setHandle] = useState<Handle | null>(null);
  // Offline, the video plays from its sealed copy on this phone, opened in memory only while it plays.
  const [local, setLocal] = useState<{ id: string; uri: string } | null>(null);
  useEffect(() => {
    if (!offline || !item || item.card) return;
    let url: string | null = null;
    let gone = false;
    void (async () => {
      const sealer = await session.fileSealer();
      const sealed = await readDownload(item.id);
      const plain = sealer && sealed ? await sealer.openBytes(sealed) : null;
      if (!plain || gone) return;
      url = URL.createObjectURL(new Blob([plain as BlobPart], { type: 'video/mp4' }));
      setLocal({ id: item.id, uri: url });
    })();
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, item?.id]);
  const [blocked, setBlocked] = useState(false);
  const [held, setHeld] = useState(false);
  const [stopped, setStopped] = useState(false);
  // Seeking and the play gestures (owner, 2026-12-23): the finger on the segments, a hold's symbol, the controls circle.
  const [scrubbing, setScrubbing] = useState(false);
  const [pill, setPill] = useState<PlayPillValue>(null);
  const [circle, setCircle] = useState(false);
  const circleRef = useRef(false);
  circleRef.current = circle;
  const aimRef = useRef<CircleAim | null>(null);
  // A YuhYarn that ended while the circle was open moves on when it closes (nothing moves on under an open circle).
  const endPending = useRef(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [shown, setShown] = useState(false);
  const [go, setGo] = useState(false);
  const [prompt, setPrompt] = useState<PromptCue | null>(null);
  const [seal, setSeal] = useState<SealCue | null>(null);
  const [reaction, setReaction] = useState<string | null>(null);
  const playing = usePlayerState(handle, { time: false });
  const plan = item && !item.card ? playPlan(item.copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite, reduced: platform.reducedData() }) : null;
  // YuhShi Lite and Data Saver show the still with Play and the size first (registers/video.v1.json yarns, "Light on data").
  const waitsForPlay = Boolean(plan && (lite || plan.tapFirst) && !go);
  const hiddenPicture = Boolean(item?.sensitive) && !shown;
  // An ad between people (registers/ads.v1.json places.yarns): after every 5 people, never twice in a row.
  const [adBreak, setAdBreak] = useState(false);
  const sinceAd = useRef(0);
  const waiting = sheet !== null || held || stopped || scrubbing || waitsForPlay || hiddenPicture || adBreak;

  useEffect(() => {
    // The player hands itself over (and takes itself away) by its own effect, which runs before this one: clearing
    // the handle here left the screen without its player, so the spark stood still and a hold paused nothing
    // (owner, 2026-12-23: "playing but the progress knob not moving").
    setShown(false);
    setCircle(false);
    endPending.current = false;
    setGo(false);
    setStopped(false);
    setReaction(item?.mine?.reaction ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id]);

  // A YuhYarn on the screen is watched: the ring turns grey next time, and the creator's private total counts it once.
  useEffect(() => {
    if (!item || waitsForPlay || hiddenPicture) return;
    if (!item.seen) void session.api.post(`/v1/videos/${item.id}/seen`);
    item.seen = true;
    setTrail((t) => {
      const next = addToTrail(t, item.country, new Date());
      if (next !== t) platform.prefs.set('yuh_yarn_trail', JSON.stringify(next));
      return next;
    });
    announcePlayback(w.t('yarn.segmentSaid', { n: place.at + 1, of: person?.items.length ?? 1, name: who }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, waitsForPlay, hiddenPicture]);

  // Who comes next in the round: never a paused person, and never a Live one by itself (its coral ring stays a choice).
  const nextOf = useCallback(
    (byItself: boolean) => (people ? nextInRound(people, round.order, place.person, { all: round.all, skip: (id) => paused.includes(id) || (byItself && Boolean(live[id])) }) : null),
    [people, round, place.person, paused, live],
  );
  const step = useCallback(
    (way: 1 | -1, whole = false, byItself = false) => {
      if (!people) return;
      const here = people[place.person];
      const at = place.at + way;
      if (!whole && here && at >= 0 && at < here.items.length) return setPlace({ person: place.person, at });
      if (way < 0) {
        const back = previousInRound(round.order, place.person);
        if (back === null) return setPlace({ person: place.person, at: 0 });
        turnPage(-1);
        return setPlace({ person: back, at: whole ? firstUnwatched(people[back]!.items) : people[back]!.items.length - 1 });
      }
      const to = nextOf(byItself);
      if (to === null) return setEnded(true);
      // Live now: their picture opens the Live, never an old YuhYarn (coral ring), and only when chosen.
      const next = people[to]!;
      if (live[next.userId]) {
        onClose();
        return watchPub(live[next.userId]!);
      }
      arrive(place.person, to);
      setPlace({ person: to, at: firstUnwatched(next.items) });
      sinceAd.current += 1;
      if (yarnAdDue(sinceAd.current)) {
        sinceAd.current = 0;
        setAdBreak(true);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [people, place, live, round, nextOf],
  );

  // Arriving at the next person: the page turns (a fade with reduced motion), another country gets its hop, the colour
  // of a text card shows under the next one while the page turns, the sound comes up, and screen readers hear who it is.
  const [hop, setHop] = useState<{ key: number; from: string; to: string; fromCountry: string; toCountry: string } | null>(null);
  const [under, setUnder] = useState<Yarn['card'] | null>(null);
  const rampNext = useRef(false);
  const arrive = (from: number, to: number) => {
    turnPage(1);
    const a = people?.[from]?.items[place.at];
    const b = people?.[to]?.items[firstUnwatched(people[to]!.items)];
    setUnder(a?.card ?? null);
    rampNext.current = true;
    const placeOf = (y: Yarn | undefined) => y?.place || (y?.country ? regionName(y.country, w.lang) : '');
    if (a?.country && b?.country && a.country !== b.country) setHop({ key: Date.now(), from: placeOf(a), to: placeOf(b), fromCountry: a.country, toCountry: b.country });
    const name = b?.creator?.displayName ?? (b?.creator?.username ? `@${b.creator.username}` : w.t('video.someone'));
    const there = placeOf(b);
    announcePlayback(there ? w.t('yarn.arrived', { name, place: there }) : w.t('yarn.nextPerson', { name }));
  };
  useEffect(() => {
    if (!under) return;
    const t = setTimeout(() => setUnder(null), motion.screen);
    return () => clearTimeout(t);
  }, [under]);
  useEffect(() => {
    if (!hop) return;
    const t = setTimeout(() => setHop(null), promptMs);
    return () => clearTimeout(t);
  }, [hop]);
  // The sound comes up over the page-turn rather than starting at full (where the page may set the level at all).
  useEffect(() => {
    if (!handle || !rampNext.current) return;
    rampNext.current = false;
    const p = handle.player;
    if (fixedVolume || p.muted) return;
    const target = p.volume ?? 1;
    const start = Date.now();
    p.volume = 0;
    const t = setInterval(() => {
      const k = Math.min(1, (Date.now() - start) / motion.screen);
      p.volume = target * k;
      if (k >= 1) clearInterval(t);
    }, motion.fast);
    return () => {
      clearInterval(t);
      p.volume = target;
    };
  }, [handle]);
  // Later: that person goes after everyone else in this round (nobody is told).
  const later = (person: number) => {
    setRound((r) => ({ ...r, order: laterInRound(r.order, person) }));
    const y = people?.[person]?.items[0];
    announcePlayback(w.t('yarn.laterSaid', { name: y?.creator?.displayName ?? (y?.creator?.username ? `@${y.creator.username}` : w.t('video.someone')) }));
  };

  // Changing person turns the page about 14° (none with reduced motion), inside the one speed rule.
  const turn = useRef(new Animated.Value(0)).current;
  // With reduced motion the new person fades in instead.
  const fade = useRef(new Animated.Value(1)).current;
  const turnPage = (way: 1 | -1) => {
    if (reduced) {
      fade.setValue(0);
      return Animated.timing(fade, { toValue: 1, duration: motion.screen, useNativeDriver: Platform.OS !== 'web' }).start();
    }
    turn.setValue(way);
    Animated.timing(turn, { toValue: 0, duration: motion.screen, useNativeDriver: Platform.OS !== 'web' }).start();
  };

  // Pausing: a sheet, a hold, Space, a still waiting for Play. The video follows; a text card's clock stops.
  useEffect(() => {
    if (!handle) return;
    if (waiting) handle.player.pause();
    else handle.player.play();
  }, [handle, waiting]);

  // A video YuhYarn moves on when it ends; never by itself while a screen reader is on.
  const endedOnce = useRef<string | null>(null);
  useEffect(() => {
    if (!handle || !item || item.card) return;
    const sub = handle.player.addListener?.('playToEnd', () => {
      if (endedOnce.current === item.id) return;
      endedOnce.current = item.id;
      if (circleRef.current) {
        endPending.current = true;
        return;
      }
      if (!reader) step(1, false, true);
    });
    return () => sub?.remove();
  }, [handle, item, reader, step]);
  const closeCircle = useCallback(() => {
    setCircle(false);
    if (endPending.current) {
      endPending.current = false;
      if (!reader) step(1, false, true);
    }
  }, [reader, step]);
  // A YuhYarn opened by a tap on its segment starts at the moment tapped.
  useEffect(() => {
    if (!handle || !item || item.card || seekTo.current === null) return;
    const to = seekTo.current;
    seekTo.current = null;
    handle.player.currentTime = to * (handle.player.duration || item.seconds || 0);
  }, [handle, item]);

  // A text YuhYarn stays for its reading time (longer for long text, large text and slower-reading languages).
  const [textShare, setTextShare] = useState(0);
  const textLength = item?.card ? textSeconds(item.card.words ?? '', item.language ?? w.lang, PixelRatio.getFontScale()) : 0;
  const textAt = useRef(0);
  useEffect(() => {
    // A text YuhYarn opened by a tap on its segment starts at the moment tapped.
    const from = item?.card && seekTo.current !== null ? seekTo.current : 0;
    if (item?.card) seekTo.current = null;
    textAt.current = from * textLength;
    setTextShare(from);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id]);
  useEffect(() => {
    if (!item?.card || waiting || ended) return;
    const tick = 100;
    const t = setInterval(() => {
      textAt.current += tick / 1000;
      const share = Math.min(1, textAt.current / textLength);
      setTextShare(share);
      if (share >= 1) {
        clearInterval(t);
        if (!reader) step(1, false, true);
      }
    }, tick);
    return () => clearInterval(t);
  }, [item?.id, item?.card, waiting, ended, textLength, reader, step]);

  // Replies, reactions and answers (registers/chat.v1.json): private to the creator, in YuhChat.
  const allIds = useMemo(() => (people ?? []).flatMap((p) => p.items.map((y) => y.id)), [people]);
  const { map: replyMap, change: changeReply } = useYarnReplies(allIds);
  const replies = item ? (replyMap[item.id] ?? replyGuess(canChat(item.creator?.userId), mine, item.country)) : null;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [answer, setAnswer] = useState('');
  const [fly, setFly] = useState<{ key: number; reaction: ChatReaction; x: number; y: number } | null>(null);
  const [sent, setSent] = useState<{ id: string; words: string; back?: { item: string; words: string } } | null>(null);
  const waitingOut = useOutgoing().find((o) => o.id === sent?.id);
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [sent]);
  // The second the YuhYarn was at when the bar was opened: it waits there, so the moment never moves.
  const [moment, setMoment] = useState<number | null>(null);
  const openReply = (what: 'reply' | 'answer') => {
    // The very start is no moment: there is nothing to go back to.
    setMoment(item && !item.card ? Math.floor(handle?.player.currentTime ?? 0) || null : null);
    setSheet(what);
  };
  const closeReply = useCallback(() => setSheet((x) => (x === 'reply' || x === 'answer' ? null : x)), []);
  const sendReply = (body: ChatBody, words: string, back?: { item: string; words: string }) => {
    if (!item?.creator) return;
    const id = sendChat(session, item.creator.userId, body);
    setSent({ id, words, ...(back ? { back } : {}) });
    announcePlayback(words);
    setSheet(null);
  };
  const reactQuick = (r: ChatReaction, from: { x: number; y: number } | null) => {
    if (!item) return;
    buzz(12);
    setFly({ key: Date.now(), reaction: r, x: from?.x ?? win.width / 2 - parts.yarnReply.fly.size / 2, y: from?.y ?? win.height * 0.6 });
    sendReply({ reaction: r, about: { kind: 'yarn', id: item.id, ...(moment === null ? {} : { at: moment }) } }, w.t(snap.connection === 'offline' ? 'yarnReply.waiting' : 'yarnReply.sent', { name: first }));
  };
  // Where the sticker and the bar would not both fit, the question alone stands on the picture.
  const smallAsk = compact || cardHeight < parts.yarnReply.oneRowBelow;
  const askProps = (ask: YarnAsk) => ({ ask, name: first, own: mine, can: replies?.can === true, onAnswer: () => { setAnswer(''); openReply('answer'); }, onChoose: (o: string | null) => void choosePoll(o), onGot: () => setSheet('got') });
  const choosePoll = async (choice: string | null) => {
    if (!item || !replies?.ask) return;
    const before = replies.ask;
    buzz(8);
    changeReply(item.id, { ask: { ...before, answer: choice } });
    const r = await session.api.post(`/v1/yarns/${item.id}/poll`, { choice });
    if (!r.ok) {
      changeReply(item.id, { ask: before });
      say(r.kind === 'offline' ? w.t('yarnReply.cantNow') : (r.message ?? w.t('common.somethingWrong')));
    } else if (choice) say(w.t('yarnReply.answered', { name: first }));
  };

  const say = useCallback((text: string, more: { said?: string; icon?: IconName } = {}) => {
    setSeal(null);
    setPrompt({ key: Date.now(), text, ...more });
  }, []);

  // Seeking, YuhShi's own (owner, 2026-12-23): a tap or a drag along the segments goes to that YuhYarn and that moment.
  const seek = (k: number, share: number) => {
    if (!person || !item) return;
    setEnded(false);
    if (k !== place.at) {
      seekTo.current = share;
      return setPlace({ person: place.person, at: Math.max(0, Math.min(person.items.length - 1, k)) });
    }
    endedOnce.current = null;
    if (item.card) {
      textAt.current = share * textLength;
      return setTextShare(share);
    }
    if (handle) handle.player.currentTime = share * (handle.player.duration || item.seconds || 0);
  };
  const nudge = (way: 1 | -1) => {
    if (!item) return;
    if (item.card) {
      textAt.current = Math.max(0, Math.min(textLength, textAt.current + way * YARN_RULES.seek.nudgeSeconds));
      return setTextShare(textLength ? textAt.current / textLength : 0);
    }
    handle?.player.seekBy(way * YARN_RULES.seek.nudgeSeconds);
  };
  // The small player, from More and from the controls circle: the YuhYarns shrink into the floating player with
  // their progress segments; a tap there comes back here.
  const floatYarns = () => {
    if (!person || !item || item.card) return;
    const vids = person.items.filter((y) => !y.card);
    const items = vids.map((y) => ({ id: y.id, copy: playPlan(y.copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite }).copy, small: Boolean(y.copies.small), title: y.title ?? '', by: who, aspect: y.aspect, seconds: y.seconds, captions: y.captions ?? null }));
    const index = Math.max(0, vids.findIndex((y) => y.id === item.id));
    setMini({ ...items[index]!, at: handle?.player.currentTime ?? 0, playing: true, items, index, kind: 'yarns' });
    setSheet(null);
    setCircle(false);
    onClose();
  };

  // Sound: on from the start; "Tap for sound" where the browser blocks it; it stays as you set it (prefs.videoMuted).
  const muted = prefs.videoMuted === true || blocked;
  // Where the browser refused sound, the first tap or key anywhere hands it back (rule "sound-first").
  useEffect(() => {
    if (!blocked) return;
    return onSoundAllowed(() => {
      setBlocked(false);
      if (handle && prefs.videoMuted !== true) handle.player.muted = false;
    });
  }, [blocked, handle, prefs.videoMuted]);
  const toggleSound = () => {
    if (blocked || prefs.videoMuted) {
      allowSound();
      setBlocked(false);
      setPrefs({ videoMuted: false });
      if (handle) handle.player.muted = false;
      announcePlayback(w.t('video.controls.soundOn'));
    } else {
      setPrefs({ videoMuted: true });
      if (handle) handle.player.muted = true;
      announcePlayback(w.t('video.controls.soundOff'));
    }
  };

  const react = (k: string) => {
    if (!item) return;
    const kind = k === reaction ? null : k;
    setReaction(kind);
    void session.queue('video.reacted', me, { video: item.id, kind }, 'essential');
    setSheet(null);
    if (kind) {
      const word = w.t(`video.reaction.${kind}` as WordKey);
      setPrompt(null);
      setSeal({ key: Date.now(), icon: REACTION_ICONS[kind] ?? 'stamp', word });
      announcePlayback(w.t('video.reactedSaid', { reaction: word }));
    }
  };

  // Save to phone (decision D): by the same rules as videos, with the mark and the closing; only the Orbit ring shows.
  const saver = useSaveRing(w.t('save.stopped'));
  const saveRing = saver.ring;
  const save = async () => {
    if (!item) return;
    setSheet(null);
    if (saver.saving) return saver.stop();
    if (!item.saveable && !mine) return say(w.t('video.saveOffShort'), { said: w.t('video.saveOff', { name: who }), icon: 'rail-save' });
    if (item.card) {
      const card = item.card;
      const r = await saver.run(async (_signal, onProgress) => {
        const ok = await session.api.get(`/v1/videos/${item.id}/save`);
        if (!ok.ok) return 'failed';
        onProgress(0.5);
        const done = await savePhoto({ uri: '', card, username: item.creator?.username ?? null, mark: true, rtl });
        return done === 'saved' ? 'saved' : 'failed';
      });
      if (r === null || r === 'saved') return;
      return say(w.t('save.cardFailedShort'), { said: w.t('save.cardFailed'), icon: 'rail-save' });
    }
    if (!canSaveVideo()) return say(w.t('save.videoCantShort'), { said: w.t('save.videoCant'), icon: 'rail-save' });
    const r = await saver.run((signal, onProgress) => saveVideo({ uri: `${platform.apiBase}/v1/videos/${item.id}/save`, ...(authHeaders ? { headers: authHeaders } : {}), username: item.creator?.username ?? null, codes: [], kind: 'yarns' as EndKind, ...(item.paidBy ? { paid: w.t('camp.paidLabel', { brand: isolate(item.paidBy) }) } : {}), rtl, lite, onProgress, signal }));
    if (r === null || r === 'saved') return;
    say(w.t(r === 'unsupported' ? 'save.videoCantShort' : 'save.videoFailedShort'), { said: w.t(r === 'unsupported' ? 'save.videoCant' : 'save.videoFailed'), icon: 'rail-save' });
  };

  const ringWords = useMemo(() => ({ progress: (percent: number) => w.t(item?.card ? 'save.cardMaking' : 'save.making', { percent }), saved: w.t(item?.card ? 'save.cardSaved' : 'save.videoSaved') }), [w, item?.card]);

  const copyLink = async () => {
    setSheet(null);
    if (!item?.link) return say(w.t('links.cantCopy'));
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(item.link);
        say(w.t('video.more.copied'), { icon: 'rail-share' });
      } else await Share.share({ message: item.link });
    } catch {
      say(w.t('links.cantCopy'));
    }
  };
  const share = () => (item?.card ? void copyLink() : item && (item.saveable || mine) ? setSheet('share') : say(w.t('video.shareOffShort'), { said: w.t('video.shareOff', { name: who }), icon: 'rail-share' }));

  const pausePerson = () => once('pause', async () => {
    if (!item?.creator) return;
    const id = item.creator.userId;
    const on = !paused.includes(id);
    setSheet(null);
    const r = await session.api.post('/v1/yarns/pause', { creator: id, on });
    if (!r.ok) return say(w.t('yarn.cantNow'));
    setPaused(on ? [...paused, id] : paused.filter((p) => p !== id));
    say(w.t(on ? 'yarn.pausedShort' : 'yarn.resumedShort'), { said: w.t(on ? 'yarn.pausedSaid' : 'yarn.resumedSaid', { name: who }) });
    if (on) step(1, true);
  });
  const block = () => once('block', async () => {
    if (!item?.creator) return;
    setSheet(null);
    await session.queue('block.added', newId('block'), { userId: item.creator.userId });
    announcePlayback(w.t('now.blocked'));
    // Their YuhYarns leave at once; the next person, or the end.
    const rest = (people ?? []).filter((p) => p.userId !== item.creator!.userId);
    if (!rest.length) return onClose();
    setPeople(rest);
    const k = Math.min(place.person, rest.length - 1);
    setRound((r) => ({ ...r, order: r.order.length > 1 ? roundFrom(rest.length, k) : [k] }));
    setPlace({ person: k, at: firstUnwatched(rest[k]!.items) });
  });
  const again = () => {
    if (!people) return;
    const first = round.order[0] ?? 0;
    setRound((r) => ({ ...r, all: true }));
    setPlace({ person: first, at: 0 });
    setEnded(false);
  };

  // Gestures, from the one gesture setting: a tap moves; swipes change person or close; and the play screen's own
  // holds (owner, 2026-12-23: "all the play screen gestures should be applicable like fast forward, rewind"): the
  // end side plays at twice the speed, the start side steps back, the middle opens the controls circle
  // (`hold-seek.ts`, the one hold rule of every player). A text YuhYarn has no player: a hold pauses it and hides
  // everything, as before.
  const g = useRef<{ hold: ReturnType<typeof setTimeout> | null; held: boolean; x0: number; y0: number; lx: number; ly: number; kind: null | 'rw' | 'ff' | 'circle'; endSeek: null | (() => void) }>({ hold: null, held: false, x0: 0, y0: 0, lx: 0, ly: 0, kind: null, endSeek: null });
  const latest = useRef({ step, onClose, rtl, width: cardWidth, height: cardHeight, left: 0, handle, card: Boolean(item?.card), stopped, resume: () => setStopped(false) });
  latest.current = { step, onClose, rtl, width: cardWidth, height: cardHeight, left: desk ? (win.width - cardWidth) / 2 : 0, handle, card: Boolean(item?.card), stopped, resume: () => setStopped(false) };
  const endHold = () => {
    const s = g.current;
    if (s.hold) clearTimeout(s.hold);
    s.hold = null;
    s.endSeek?.();
    s.endSeek = null;
    if (s.kind === 'rw' || s.kind === 'ff') setPill(null);
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const s = g.current;
          s.held = false;
          s.kind = null;
          s.x0 = e.nativeEvent.pageX;
          s.lx = e.nativeEvent.locationX;
          s.ly = e.nativeEvent.locationY;
          s.hold = setTimeout(() => {
            const L = latest.current;
            s.hold = null;
            if (L.card || !L.handle) {
              s.held = true;
              return setHeld(true);
            }
            const zone = holdZone(L.width ? (s.x0 - L.left) / L.width : 0.5);
            s.kind = zone;
            buzz(8);
            if (zone === 'circle') return setCircle(true);
            s.endSeek = startHoldSeek(L.handle.player, zone);
            setPill(zone === 'ff' ? { icon: 'speed', text: `${parts.scrub.holdRate}×` } : { icon: 'skip-back' });
            announcePlayback(w.t(zone === 'ff' ? 'video.announce.ff' : 'video.announce.rw'));
          }, YARN_RULES.gestures.holdMs);
        },
        onPanResponderMove: (_e, gs) => {
          // Still holding after the circle opened: slide to a control (it grows) and let go to use it.
          if (g.current.kind === 'circle') {
            if (Math.hypot(gs.dx, gs.dy) > parts.controlsCircle.aimFrom) aimRef.current?.aim(g.current.lx + gs.dx, g.current.ly + gs.dy);
            return;
          }
          // A finger that has started to swipe is not holding.
          if (!g.current.held && g.current.hold && Math.max(Math.abs(gs.dx), Math.abs(gs.dy)) > parts.gesture.start) {
            clearTimeout(g.current.hold);
            g.current.hold = null;
          }
        },
        onPanResponderRelease: (e, gs) => {
          const kind = g.current.kind;
          endHold();
          g.current.kind = null;
          // Letting go of the circle on a control uses it; without moving, the circle stays open.
          if (kind === 'circle' && Math.hypot(gs.dx, gs.dy) > parts.controlsCircle.aimFrom) aimRef.current?.fire(g.current.lx + gs.dx, g.current.ly + gs.dy);
          if (kind) return;
          if (g.current.held) {
            g.current.held = false;
            return setHeld(false);
          }
          const L = latest.current;
          const moved = Math.max(Math.abs(gs.dx), Math.abs(gs.dy)) > parts.gesture.start;
          // Paused from the controls circle or Space: a tap plays on, as on every player; it never skips a paused YuhYarn.
          if (!moved && L.stopped) return L.resume();
          if (!moved) return L.step(tapZone(e.nativeEvent.pageX - L.left, L.width, L.rtl) === 'next' ? 1 : -1);
          if (Math.abs(gs.dx) > Math.abs(gs.dy)) {
            if (gestureEnd({ delta: Math.abs(gs.dx), velocity: Math.sign(gs.dx) * gs.vx, size: L.width }) === 'complete') L.step((L.rtl ? gs.dx > 0 : gs.dx < 0) ? 1 : -1, true);
          } else if (gs.dy > 0 && gestureEnd({ delta: gs.dy, velocity: gs.vy, size: L.height }) === 'complete') L.onClose();
        },
        onPanResponderTerminate: () => {
          endHold();
          g.current.kind = null;
          g.current.held = false;
          setHeld(false);
        },
      }),
    [],
  );

  // Keys (computers and TVs): ← → move, Space pause, M sound, Esc close.
  const keys = useRef({ step, toggleSound, onClose, sheet, nudge });
  keys.current = { step, toggleSound, onClose, sheet, nudge };
  // N: the next person (yarns.nextPerson.keys; no other key on this screen means it).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const on = (e: KeyboardEvent) => {
      const k = keys.current;
      if (k.sheet) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.key === 'ArrowRight') k.step(rtl ? -1 : 1);
      else if (e.key === 'ArrowLeft') k.step(rtl ? 1 : -1);
      else if (e.key === ' ') setStopped((s) => !s);
      else if (e.key === 'j' || e.key === 'J') k.nudge(-1);
      else if (e.key === 'l' || e.key === 'L') k.nudge(1);
      else if (e.key === 'm' || e.key === 'M') k.toggleSound();
      else if (e.key === 'n' || e.key === 'N') k.step(1, true);
      else if (e.key === 'Escape') k.onClose();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [rtl]);

  // The time, short; a tap shows the exact time in your own time zone for the one prompt timing.
  const ago = shortAgo(item?.postedAt, new Date());
  const exact = () => item?.postedAt && say(w.date(item.postedAt, { dateStyle: 'medium', timeStyle: 'short' }));

  // Loaded ahead: this person's next YuhYarns, then the next person's first (Wi-Fi 2, mobile data 1, Data Saver 0).
  const ahead = useMemo(() => {
    if (!people || !person) return [] as Yarn[];
    const n = yarnsAhead({ metered: platform.meteredData(), saver: prefs.videoQuality === 'data-saver', lite });
    const after = nextOf(true);
    const next = [...person.items.slice(place.at + 1), ...(after !== null ? [people[after]!.items[firstUnwatched(people[after]!.items)]!] : [])];
    return next.filter((y) => !y.card).slice(0, n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, place.person, place.at, nextOf]);

  const chrome = !held;
  const writing = sheet === 'reply' || sheet === 'answer';
  // Over the whole app, the bottom bar included: its own layer, like every full-screen stage (YuhPub, calls).
  const frame = { flex: 1, backgroundColor: stage.night } as object;
  const closeButton = input.buttons || reader ? <RailButton icon="close" size={iconSize.md} accessibilityLabel={w.t('yarn.close')} onPress={onClose} testID="yarn-close" /> : null;

  if (!people || !item || !person) {
    return (
      <YarnLayer onClose={onClose} reduced={reduced}>
      <View style={[frame, { alignItems: 'center', justifyContent: 'center', padding: edge, gap: space.md }]} accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel={w.t('discover.yarns')} testID="yarn-player">
        <OnVideo>
          {problem ? (
            <>
              <Text variant="heading.card" color={cinema.ink} align="center">{w.t(problem === 'offline' ? 'yarn.offlineTitle' : 'yarn.noneTitle')}</Text>
              <Text variant="body.primary" color={cinema.inkSoft} align="center" style={{ maxWidth: parts.page.readingWidth }}>{w.t(problem === 'offline' ? 'yarn.offlineBody' : 'yarn.noneBody')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center' }}>
                {problem === 'offline' ? <Button size="sm" label={w.t('common.tryAgain')} onPress={() => void load()} testID="yarn-retry" /> : null}
                <Button size="sm" variant="secondary" label={w.t('yarn.back')} onPress={onClose} testID="yarn-back" />
              </View>
            </>
          ) : (
            <View accessible accessibilityLabel={w.t('yarn.loading')} style={{ width: cardWidth * 0.7, gap: space.sm }} testID="yarn-loading">
              <YarnProgress count={3} at={0} share={0} paused label={w.t('yarn.loading')} />
            </View>
          )}
        </OnVideo>
      </View>
      </YarnLayer>
    );
  }

  if (ended) {
    return (
      <YarnLayer onClose={onClose} reduced={reduced}>
      <View style={[frame, { alignItems: 'center', justifyContent: 'center', padding: edge, gap: space.md }]} accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel={w.t('discover.yarns')} testID="yarn-end">
        <OnVideo>
          <YarnRing state="watched"><View style={{ width: Y.face, height: Y.face, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" color={cinema.ink} /></View></YarnRing>
          <Text variant="heading.card" color={cinema.ink} align="center" accessibilityRole="header">{w.t('yarn.upToDate')}</Text>
          <Text variant="body.primary" color={cinema.inkSoft} align="center" style={{ maxWidth: parts.page.readingWidth }}>{w.t(round.order.length < 2 ? 'yarn.upToDateOne' : 'yarn.upToDateBody')}</Text>
          {/* Today's trail: the places the round went through, joined by the thread; no numbers, no streak. */}
          {round.order.length > 1 && trail.places.length ? (
            <View style={{ alignItems: 'center', gap: space.xs }} testID="yarn-trail">
              <View accessible accessibilityLabel={w.t('yarn.trailSaid', { places: trail.places.map((c) => regionName(c, w.lang)).join(', ') })} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', rowGap: space.xs, maxWidth: parts.page.readingWidth }}>
                {trail.places.map((c, i) => (
                  <View key={c} style={{ flexDirection: 'row', alignItems: 'center' }}>
                    {i ? <View style={{ width: space.md, height: Y.thread, backgroundColor: cinema.rim }} /> : null}
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel={w.t('yarn.trailPlace', { place: regionName(c, w.lang) })}
                      onPress={() => {
                        choosePlace(c);
                        onClose();
                        nav.open('world.country');
                      }}
                      style={{ minWidth: touchTarget.min, minHeight: touchTarget.min, alignItems: 'center', justifyContent: 'center' }}
                      testID={`yarn-trail-${c}`}
                    >
                      <Flag code={c} size={iconSize.md} ring={neutral.white} />
                    </Pressable>
                  </View>
                ))}
              </View>
              <Text variant="meta.footnote" color={cinema.inkSoft} align="center">{w.t('yarn.trail')}</Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center' }}>
            <Button size="sm" variant="secondary" label={w.t('yarn.again')} onPress={again} testID="yarn-again" />
            <Button size="sm" label={w.t('yarn.back')} onPress={onClose} testID="yarn-end-back" />
          </View>
        </OnVideo>
      </View>
      </YarnLayer>
    );
  }

  const nameLine = (
    <View style={{ flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs }}>
      <PersonDoor person={item.creator} name={who} before={onClose} inside style={{ flexShrink: 1 }}><Text variant="body.secondary" color={cinema.ink} style={[{ fontWeight: '700', flexShrink: 1 }, parts.rail.textShadowStrong]} testID="yarn-name">{who}</Text></PersonDoor>
      {item.country ? <Flag code={item.country} size={iconSize.sm} ring={neutral.white} /> : null}
      {ago ? (
        <Pressable accessibilityRole="button" accessibilityLabel={w.t('yarn.postedSaid', { ago })} accessibilityHint={w.t('yarn.exactHint')} onPress={exact} hitSlop={space.sm} testID="yarn-time">
          <Text variant="meta.footnote" color={cinema.ink} style={parts.rail.textShadowStrong}>{`· ${ago}`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
  const ring = live[person.userId] ? 'live' : person.items.every((y) => y.seen) ? 'watched' : 'new';
  const label = w.t('yarn.segmentSaid', { n: place.at + 1, of: person.items.length, name: who });
  const tilt = turn.interpolate({ inputRange: [-1, 0, 1], outputRange: [`${-Y.turnDegrees}deg`, '0deg', `${Y.turnDegrees}deg`] });
  const slide = turn.interpolate({ inputRange: [-1, 0, 1], outputRange: [-cardWidth * 0.25, 0, cardWidth * 0.25] });
  const after = nextOf(true);
  const before = previousInRound(round.order, place.person);
  const beside = (way: 1 | -1) => {
    const k = way > 0 ? after : before;
    const p = k === null ? undefined : people[k];
    if (!desk || !p) return null;
    const y = p.items[0]!;
    const name = y.creator?.displayName ?? (y.creator?.username ? `@${y.creator.username}` : '');
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={w.t(way > 0 ? 'yarn.nextPerson' : 'yarn.previousPerson', { name })} onPress={() => step(way, true)} style={{ width: Math.round(cardWidth * Y.peekScale * 0.5), height: Math.round(cardHeight * Y.peekScale * 0.5), borderRadius: Y.wideRadius, overflow: 'hidden', opacity: Y.peekAlpha, alignItems: 'center', justifyContent: 'center', gap: space.xs, backgroundColor: cinema.glassStrong }} testID={way > 0 ? 'yarn-peek-next' : 'yarn-peek-previous'}>
        <YarnRing state={live[p.userId] ? 'live' : p.seen ? 'watched' : 'new'}><Avatar name={name} size={Y.face} hue={threadHue(p.userId)} /></YarnRing>
        <Text variant="meta.footnote" color={cinema.ink} align="center" style={{ maxWidth: '90%' }}>{name}</Text>
      </Pressable>
    );
  };

  return (
    <YarnLayer onClose={() => (writing ? closeReply() : onClose())} reduced={reduced}>
    <View style={[frame, desk ? { flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg } : null]} accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel={w.t('discover.yarns')} testID="yarn-player" {...({ dataSet: { kind: item.card ? 'text' : item.aspect >= parts.watchPage.wideFrom ? 'wide' : 'upright', held: held ? 'true' : 'false' } } as object)}>
      {desk ? <View style={{ width: Math.round(cardWidth * Y.peekScale * 0.5), alignItems: 'center' }}>{beside(-1)}</View> : null}
      {desk && input.buttons ? <RailButton icon="back" size={iconSize.md} accessibilityLabel={w.t('yarn.previous')} onPress={() => step(-1)} testID="yarn-previous" /> : null}
      {/* The colour flows across: while the page turns, the last text card's colour shows under the next person. */}
      {under ? <View pointerEvents="none" style={[fill, desk ? { left: (win.width - cardWidth) / 2, right: undefined, width: cardWidth, height: cardHeight, top: (win.height - cardHeight) / 2, borderRadius: Y.wideRadius, overflow: 'hidden' } : null]} testID="yarn-under"><CardFill card={under.card} /></View> : null}
      <Animated.View style={[{ width: cardWidth, height: cardHeight, overflow: 'hidden', backgroundColor: stage.night, opacity: fade }, desk ? { borderRadius: Y.wideRadius } : null, reduced ? null : { transform: [{ perspective: 900 }, { translateX: slide }, { rotateY: tilt }] }]} testID="yarn-card">
        {item.card ? (
          <View pointerEvents="none" style={fill}><CardFill card={item.card.card} /></View>
        ) : waitsForPlay || hiddenPicture ? (
          <View pointerEvents="none" style={fill} testID="yarn-still"><StillImage id={item.id} cover blur={hiddenPicture ? parts.videoFill.glowBlur : undefined} /></View>
        ) : offline && local?.id !== item.id ? (
          <View pointerEvents="none" style={fill} testID="yarn-still"><StillImage id={item.id} cover /></View>
        ) : (
          <StagePlayer key={item.id} localUri={offline ? local!.uri : undefined} item={item} plan={plan!} label={item.title ?? w.t('video.untitled', { name: who })} onBlocked={() => { setBlocked(true); announcePlayback(w.t('viewer.tapForSound')); }} onSound={() => setBlocked(false)} onHandle={setHandle} stage={size} />
        )}
        <OnVideo>
          {chrome ? <PassThroughScrims /> : null}
          {/* The top keeps its own shade of the stage's night, so the segments and the name read on a bright picture. */}
          {chrome ? <View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: Y.topShade }, Platform.OS === 'web' ? ({ backgroundImage: stage.topShadeImage } as object) : { backgroundColor: stage.topShadeTint }]} testID="yarn-top-shade" /> : null}
          <View style={fill} {...responder.panHandlers} accessible={false} testID="yarn-surface" {...(Platform.OS === 'web' ? ({ style: [fill, { touchAction: 'none', userSelect: 'none', WebkitTouchCallout: 'none' }] } as object) : {})} />
          {item.card ? <TextCardWords value={item.card} room={{ top: compact ? 0.33 : 0.18, bottom: replies?.ask ? (smallAsk ? 0.3 : 0.44) : 0.2 }} side={0.08} scroll testID="yarn-text" /> : null}

          {/* The creator's Ask sticker, on the picture; it steps aside while a reply is written or everything is held. */}
          {replies?.ask && chrome && !circle && sheet === null && !waitsForPlay && !hiddenPicture ? (
            <AskSticker {...askProps(replies.ask)} onText={Boolean(item.card)} onOpen={smallAsk ? () => setSheet('asked') : undefined} />
          ) : null}

          {/* The top: segments, who and when, Sound and More; the place under it. Hidden while held. */}
          <View pointerEvents="box-none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: (desk ? 0 : insets.top) + Y.edge, paddingHorizontal: edge, gap: space.xs }, chrome ? null : { opacity: 0 }]} testID="yarn-top">
            {item.card ? (
              <YarnProgress count={person.items.length} at={place.at} share={textShare} paused={waiting} label={label} onSeek={seek} onNudge={nudge} onScrub={setScrubbing} />
            ) : (
              <Timed handle={handle}>{(t) => <YarnProgress count={person.items.length} at={place.at} share={t.length > 0 ? Math.min(1, t.time / t.length) : 0} paused={waiting || !playing.playing} label={label} onSeek={seek} onNudge={nudge} onScrub={setScrubbing} />}</Timed>
            )}
            <View pointerEvents={chrome ? 'box-none' : 'none'} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <YarnRing state={ring} testID="yarn-ring"><PersonDoor person={item.creator} name={who} before={onClose}><Avatar name={who} size={Y.face} hue={threadHue(person.userId)} /></PersonDoor></YarnRing>
              {compact ? null : nameLine}
              <View style={{ flex: 1 }} />
              {item.card ? null : <RailButton icon={muted ? 'sound-off' : 'sound'} size={iconSize.md} accessibilityLabel={w.t(muted ? 'yarn.soundOn' : 'yarn.soundOff')} onPress={toggleSound} testID="yarn-sound" />}
              <RailButton icon="rail-more" size={iconSize.md} accessibilityLabel={w.t('video.rail.more')} onPress={() => setSheet('more')} testID="yarn-more" />
              {closeButton}
            </View>
            {/* In very little room the name has its own line, so it never meets Sound and More. */}
            {compact ? <View pointerEvents={chrome ? 'box-none' : 'none'}>{nameLine}</View> : null}
            {item.paidBy ? <PaidLabel brand={item.paidBy} color={cinema.ink} style={parts.rail.textShadowStrong} /> : null}
            {item.place ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={w.t('yarn.fromPlace', { place: item.place })}
                disabled={!chrome || !item.country}
                onPress={() => {
                  choosePlace(item.country!);
                  onClose();
                  nav.open('world.country');
                }}
                style={{ alignSelf: 'flex-start', minHeight: Y.chip, paddingHorizontal: space.sm, borderRadius: radius.full, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder, flexDirection: 'row', alignItems: 'center', gap: space.xxs, maxWidth: '100%' }}
                hitSlop={space.sm}
                testID="yarn-place"
              >
                <Icon name="map" size={iconSize.xs} color={cinema.ink} />
                <Text variant="meta.footnote" color={cinema.ink} style={{ flexShrink: 1 }}>{w.t('yarn.fromPlace', { place: item.place })}</Text>
              </Pressable>
            ) : null}
            {/* A YuhYarn made in answer to another: a small card that opens the one it answers. */}
            {item.replyTo ? (
              <Pressable accessibilityRole="button" accessibilityLabel={w.t('yarn.inReply')} disabled={!chrome} onPress={() => openYarns({ one: item.replyTo! })} style={{ alignSelf: 'flex-start', minHeight: Y.chip, paddingHorizontal: space.sm, borderRadius: radius.md, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder, flexDirection: 'row', alignItems: 'center', gap: space.xxs, maxWidth: '100%' }} hitSlop={space.sm} testID="yarn-in-reply">
                <Icon name="reply" size={iconSize.xs} color={cinema.ink} />
                <Text variant="meta.footnote" color={cinema.ink} style={{ flexShrink: 1 }}>{w.t('yarn.inReply')}</Text>
              </Pressable>
            ) : null}
            {blocked && chrome ? (
              <Pressable accessibilityRole="button" onPress={toggleSound} style={{ alignSelf: 'center', minHeight: touchTarget.min, justifyContent: 'center' }} testID="yarn-tap-sound">
                <View style={{ minHeight: Y.chip, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: cinema.glassStrong, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <Icon name="sound-off" size={iconSize.sm} color={cinema.ink} />
                  <Text variant="meta.footnote" color={cinema.ink}>{w.t('viewer.tapForSound')}</Text>
                </View>
              </Pressable>
            ) : null}
          </View>

          {/* Light on data: the still with Play and the size; a sensitive picture: blurred, with Show. */}
          {hiddenPicture ? (
            <View pointerEvents="box-none" style={[fill, { alignItems: 'center', justifyContent: 'center', padding: edge, gap: space.sm }]}>
              <Text variant="body.primary" color={cinema.ink} align="center">{w.t('yarn.sensitive')}</Text>
              <Button size="sm" variant="secondary" label={w.t('yarn.show')} onPress={() => setShown(true)} testID="yarn-show" />
            </View>
          ) : waitsForPlay ? (
            <View pointerEvents="box-none" style={[fill, { alignItems: 'center', justifyContent: 'center' }]}>
              <Button size="sm" icon="play" label={w.t('video.play', { size: w.size(plan!.bytes) })} onPress={() => setGo(true)} testID="yarn-play" />
            </View>
          ) : null}

          {/* The play screen's own feedback, symbols only (rule 18): the hold's pill, the resting Play, the controls circle. */}
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: Math.round(cardHeight * 0.22), height: space.xl * 3 }}><PlayPill value={pill} /></View>
          <PlayResting on={Boolean(handle) && stopped && !circle && sheet === null} />
          {circle && handle && !item.card ? (
            <ControlsCircle
              handle={handle}
              solid={lite || prefs.videoQuality === 'data-saver'}
              onClose={closeCircle}
              captions={item.captions?.tracks.length ? 'one' : 'none'}
              onSmall={floatYarns}
              aimRef={aimRef}
              firstTime={!prefs.circleHintSeen}
              onHintSeen={() => setPrefs({ circleHintSeen: true })}
              onAct={(what) => {
                buzz(8);
                // Pause and Play from the circle are the person's own: the YuhYarn stays paused until they play it.
                if (what === 'pause') setStopped(true);
                else if (what === 'play') setStopped(false);
                if (what === 'play' || what === 'pause') announcePlayback(w.t(what === 'pause' ? 'video.announce.paused' : 'video.announce.playing'));
              }}
            />
          ) : null}

          {/* The hop to another country: flag to flag with the places' names, for the one prompt timing. */}
          {hop ? <YarnHop key={hop.key} hop={hop} lang={w.lang} label={w.t('yarn.hop', { from: hop.from, to: hop.to })} reduced={reduced} top={Math.round(cardHeight * 0.38)} /> : null}

          {/* Captions in the reader's language, straight above the bar. */}
          <View pointerEvents="box-none" style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: (desk ? 0 : insets.bottom) + Y.edge, paddingHorizontal: edge, gap: space.sm }, chrome && !writing ? null : { opacity: 0 }]} testID="yarn-bottom">
            {prefs.captions && !item.card ? <View pointerEvents="none"><Timed handle={handle}>{(t) => <CaptionLines captions={item.captions} time={t.time} />}</Timed></View> : null}
            {/* Up next, for the last seconds of this person's last YuhYarn: who comes next, with Later. */}
            {!reader && after !== null && place.at === person.items.length - 1 && chrome && sheet === null && !circle && !waiting ? (
              item.card ? (
                <UpNext person={people[after]!} left={(1 - textShare) * textLength} canLater={round.order.indexOf(after) < round.order.length - 1} onGo={() => step(1, true)} onLater={() => later(after)} />
              ) : (
                <Timed handle={handle}>{(t) => <UpNext person={people[after]!} left={t.length > 0 ? t.length - t.time : 0} canLater={round.order.indexOf(after) < round.order.length - 1} onGo={() => step(1, true)} onLater={() => later(after)} />}</Timed>
              )
            ) : null}
            <ReactionSeal cue={seal} above compact />
            <PlayPrompt cue={prompt} above />
            {sent && !fly ? (
              <SentNote words={sent.words} sign={waitingOut?.state === 'refused' ? 'failed' : waitingOut?.state === 'waiting' || snap.connection === 'offline' ? 'waiting' : 'sent'} onUndo={waitingOut && (waitingOut.state === 'holding' || waitingOut.state === 'waiting') ? () => {
                if (takeBack(session, sent.id) && sent.back) setDraft((d) => ({ ...d, [sent.back!.item]: sent.back!.words }));
                setSent(null);
                announcePlayback(w.t('undo.undo'));
              } : undefined} />
            ) : null}
            {/* A screen reader (and anyone without touch on a phone-sized window) moves with buttons, never by a clock. */}
            {reader || (input.buttons && !desk) ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Button size="sm" variant="secondary" label={w.t('yarn.previous')} onPress={() => step(-1)} testID="yarn-previous" />
                <Button size="sm" variant="secondary" label={place.at === person.items.length - 1 && after !== null ? w.t('yarn.nextPersonButton', { name: nameOf(people[after]!.items[0]) }) : w.t('yarn.next')} onPress={() => step(1)} testID="yarn-next" />
              </View>
            ) : null}
            <View pointerEvents={chrome ? 'box-none' : 'none'} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              {/* In very little room (small phones, zoom, very large text) the pill is its icon; the words are still read aloud. */}
              {(() => {
                const can = mine || replies?.can === true;
                const words = mine ? w.t('yarnReply.got') : can ? w.t('yarnReply.to', { name: first }) : w.t(replies?.why === 'off' ? 'yarnReply.off' : 'yarnReply.onlyKeepUps');
                const press = () => (mine ? setSheet('got') : openReply('reply'));
                return compact ? (
                  <>
                    <RailButton icon={mine ? 'rail-comments' : can ? 'reply' : 'lock'} size={iconSize.md} disabled={!can} accessibilityLabel={words} onPress={press} testID="yarn-comment" />
                    <View style={{ flex: 1 }} />
                  </>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={words}
                    disabled={!can}
                    onPress={press}
                    style={({ pressed }) => ({ flex: 1, minHeight: Y.pill, borderRadius: radius.full, borderWidth: 1, borderColor: can ? cinema.rim : cinema.glassBorder, backgroundColor: cinema.glass, paddingHorizontal: space.md, paddingVertical: space.xs, justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}
                    testID="yarn-comment"
                  >
                    <Text variant="body.secondary" color={can ? cinema.ink : cinema.inkSoft}>{words}</Text>
                  </Pressable>
                );
              })()}
              {mine ? <RailButton icon="lock" size={iconSize.md} accessibilityLabel={w.t('yarnReply.who')} onPress={() => setSheet('who')} testID="yarn-who-button" /> : (
              <RailButton icon="rail-react" size={iconSize.md} selected={reaction !== null} accessibilityLabel={w.t('video.rail.react')} onPress={() => react(reaction ?? video.reactions.list[0]!.id)} onLongPress={() => setSheet('react')} longPressLabel={w.t('video.reactTitle')} testID="yarn-like" />
              )}
              <RailButton icon="rail-share" size={iconSize.md} accessibilityLabel={w.t('video.rail.share')} onPress={share} testID="yarn-share" />
            </View>
          </View>

          {/* Saving shows only the Orbit ring in the middle, no words (decision D). */}
          {saveRing.phase !== 'idle' ? (
            <Pressable accessibilityRole="button" accessibilityLabel={w.t('save.stop')} onPress={() => saver.stop()} style={[fill, { alignItems: 'center', justifyContent: 'center' }]} testID="yarn-saving">
              <RailButton icon="rail-save" size={iconSize.lg} accessibilityLabel={w.t('save.stop')} onPress={() => saver.stop()} ring={{ phase: saveRing.phase, progress: saveRing.progress, rtl, lite, words: ringWords, onSettled: saver.settle, testID: 'yarn-save-ring' }} />
            </Pressable>
          ) : null}
        </OnVideo>
      </Animated.View>
      {desk && input.buttons ? <RailButton icon="forward" size={iconSize.md} accessibilityLabel={w.t('yarn.next')} onPress={() => step(1)} testID="yarn-next" /> : null}
      {desk ? <View style={{ width: Math.round(cardWidth * Y.peekScale * 0.5), alignItems: 'center' }}>{beside(1)}</View> : null}

      {/* Loaded ahead, out of sight. */}
      <View pointerEvents="none" aria-hidden style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }} testID="yarn-ahead">
        {ahead.map((y) => <Warm key={y.id} id={y.id} copy={playPlan(y.copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite }).copy} />)}
      </View>

      {(sheet === 'reply' || sheet === 'answer') && item.creator && replies ? (
        <ReplyLayer
          creator={{ userId: item.creator.userId, name: who, country: item.country ?? null }}
          quick={replies.quick}
          at={moment}
          answering={sheet === 'answer' ? (replies.ask ?? null) : null}
          words={sheet === 'answer' ? answer : (draft[item.id] ?? '')}
          onWords={(x) => (sheet === 'answer' ? setAnswer(x) : setDraft((d) => ({ ...d, [item.id]: typeof x === 'string' ? x : x(d[item.id] ?? '') })))}
          onReact={reactQuick}
          onSend={({ words, attachment, at }) => {
            const answering = sheet === 'answer';
            sendReply(
              { ...(words ? { words } : {}), ...(attachment ? { attachment } : {}), about: { kind: 'yarn', id: item.id, ...(at === null ? {} : { at }), ...(answering ? { answer: true } : {}) } },
              answering ? w.t('yarnReply.answered', { name: first }) : w.t(snap.connection === 'offline' ? 'yarnReply.waiting' : 'yarnReply.sent', { name: first }),
              answering ? undefined : { item: item.id, words },
            );
            if (!answering) setDraft((d) => ({ ...d, [item.id]: '' }));
          }}
          onClose={closeReply}
          foot={desk ? 0 : insets.bottom}
          width={desk ? Math.max(cardWidth, 420) : undefined}
        />
      ) : null}
      {fly ? <ReactionFly cue={fly} onDone={() => setFly(null)} /> : null}
      {sheet === 'asked' && replies?.ask ? (
        <BottomSheet title={replies.ask.question} onClose={() => setSheet(null)} testID="yarn-sheet-asked">
          <View style={{ borderRadius: parts.yarnReply.ask.radius, overflow: 'hidden' }}><AskAnswers {...askProps(replies.ask)} /></View>
        </BottomSheet>
      ) : null}
      {sheet === 'got' ? (
        <BottomSheet title={w.t('yarnReply.gotTitle')} onClose={() => setSheet(null)} testID="yarn-sheet-got">
          <GotSheet videoId={item.id} onChat={(id) => { setSheet(null); onClose(); openChat({ with: id }); }} />
        </BottomSheet>
      ) : null}
      {sheet === 'who' ? (
        <BottomSheet title={w.t('yarnReply.whoTitle')} onClose={() => setSheet(null)} testID="yarn-sheet-who">
          <WhoSheet videoId={item.id} setting={replies?.setting ?? { who: 'keepups', chosen: [] }} onSaved={(setting) => { changeReply(item.id, { setting }); setSheet(null); say(w.t('yarnReply.whoSaved')); }} />
        </BottomSheet>
      ) : null}
      {sheet === 'ask' ? (
        <BottomSheet title={w.t('yarnReply.askTitle')} onClose={() => setSheet(null)} testID="yarn-sheet-ask">
          <AskSheet videoId={item.id} ask={replies?.ask ?? null} onSaved={(ask) => { changeReply(item.id, { ask: ask ?? undefined }); setSheet(null); say(w.t(ask ? 'yarnReply.askSaved' : 'yarnReply.askRemoved')); }} />
        </BottomSheet>
      ) : null}
      {sheet === 'react' ? (
        <BottomSheet title={w.t('video.reactTitle')} onClose={() => setSheet(null)} testID="yarn-sheet-react">
          <ReactionPicker chosen={reaction} onPick={react} />
          <Text variant="meta.footnote" tone="secondary">{w.t('yarnReply.likePrivate', { name: first })}</Text>
        </BottomSheet>
      ) : null}
      {item.card ? null : <ShareOutSheet id={item.id} kind={'yarns' as EndKind} seconds={item.seconds} captions={item.captions ?? null} credit={item.creator?.username ?? null} own={mine} open={sheet === 'share'} onClose={() => setSheet(null)} paidBy={item.paidBy ?? null} />}
      <SaveToSheet videoId={item.id} open={sheet === 'save'} onClose={() => setSheet(null)} onPhone={() => void save()} phoneOff={!item.saveable && !mine} onHolding={() => undefined} testID="yarn-save-to" />
      {sheet === 'captions' ? (
        <BottomSheet title={w.t('captions.short')} onClose={() => setSheet(null)} testID="yarn-sheet-captions">
          <RowGroup>
            <Row icon="captions" title={w.t(prefs.captions ? 'captions.turnOff' : 'captions.turnOn')} onPress={() => setPrefs({ captions: !prefs.captions })} checked={prefs.captions} testID="yarn-captions-on" />
          </RowGroup>
          {prefs.captions ? <CaptionLanguageChoice captions={item.captions} testID="yarn-caption-language" /> : null}
        </BottomSheet>
      ) : null}
      {sheet === 'more' ? (
        <BottomSheet title={who} onClose={() => setSheet(null)} testID="yarn-sheet-more">
          {/* Your own YuhYarn: your private total, from 5, never who (decision A). */}
          {mine ? <Text variant="body.secondary" tone="secondary" testID="yarn-watched">{item.watched ? w.tn('yarn.watchedBy', item.watched) : w.t('yarn.watchedFew', { n: video.analytics.totalsFrom })}</Text> : null}
          {mine ? <YarnCollectionPicks videoId={item.id} testID="yarn-collections" /> : null}
          <RowGroup testID="yarn-more-rows">
            {item.card ? null : <Row icon="captions" title={w.t('captions.short')} onPress={() => setSheet('captions')} testID="yarn-row-captions" />}
            <Row icon="share" title={w.t('yarn.copyLink')} onPress={() => void copyLink()} testID="yarn-row-link" />
            {!mine && item.mine?.keepingUp && item.creator ? <Row icon="settings" title={w.t('yarn.keepUpSettings')} onPress={() => { setSheet(null); openKeepUpSettings({ target: 'person', targetId: item.creator!.userId, name: who, hide: () => undefined, restore: () => undefined }); }} testID="yarn-row-keepup" /> : null}
            {!mine && item.creator ? <Row icon="pause" title={w.t(paused.includes(item.creator.userId) ? 'yarn.resume' : 'yarn.pause', { name: first })} detail={w.t('yarn.pauseHint')} onPress={() => void pausePerson()} testID="yarn-row-pause" /> : null}
            {mine ? <Row icon="text" title={w.t('yarnReply.ask')} detail={w.t('yarnReply.askHint')} onPress={() => setSheet('ask')} testID="yarn-row-ask" /> : null}
            {mine ? <Row icon="lock" title={w.t('yarnReply.who')} detail={w.t(`yarnReply.who.${replies?.setting?.who ?? 'keepups'}` as WordKey)} onPress={() => setSheet('who')} testID="yarn-row-who" /> : null}
            {!mine && item.replyable ? <Row icon="camera" title={w.t('yarn.replyWithYarn')} detail={w.t('yarn.replyWithYarnHint')} onPress={() => { setSheet(null); onClose(); requestCreate('yarns', null, null, { replyTo: item.id }); }} testID="yarn-row-reply-yarn" /> : null}
            {item.card ? null : <Row icon="picture-in-picture" title={w.t('float.small')} onPress={floatYarns} testID="yarn-row-small" />}
            <Row icon="download" title={w.t('lists.toPhone')} detail={!item.saveable && !mine ? w.t('lists.toPhoneOff') : w.t('lists.toPhoneHint')} onPress={() => void save()} testID="yarn-row-phone" />
            <Row icon="rail-save" title={w.t('video.rail.save')} onPress={() => setSheet('save')} testID="yarn-row-save" />
            {!mine && item.creator ? <Row icon="block" danger title={w.t('yarn.block', { name: first })} onPress={() => void block()} testID="yarn-row-block" /> : null}
            {!mine ? <Row icon="report" danger title={w.t('video.report')} onPress={() => setSheet('report')} testID="yarn-row-report" /> : null}
          </RowGroup>
        </BottomSheet>
      ) : null}
      {sheet === 'report' ? (
        <BottomSheet title={w.t('video.report')} onClose={() => setSheet(null)} testID="yarn-sheet-report">
          <ReportForm nav={nav} about={{ from: { kind: 'post', id: item.id }, creator: item.creator && !mine ? { userId: item.creator.userId, username: item.creator.username, name: who } : null }} onDone={() => setSheet(null)} onCancel={() => setSheet(null)} testID="yarn-report" />
        </BottomSheet>
      ) : null}
      {adBreak ? <YarnAdBreak nav={nav} onDone={() => setAdBreak(false)} /> : null}
    </View>
    </YarnLayer>
  );
}

/** The ad that may come between people's YuhYarns: none means the next person goes on at once. */
function YarnAdBreak({ nav, onDone }: { nav: Navigate; onDone: () => void }) {
  const { ad, none } = useAd({ place: 'yarns' });
  const openAd = useOpenAd(nav);
  const ref = useSeen(ad);
  const [why, setWhy] = useState(false);
  useEffect(() => {
    if (none) onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [none]);
  if (!ad) return null;
  return (
    <View ref={ref} collapsable={false} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 20 }}>
      <YarnAdStage ad={ad} onOpen={() => { openAd(ad); onDone(); }} onSkip={onDone} onWhy={() => setWhy(true)} />
      <WhySheet ad={ad} place="yarns" country={null} open={why} onClose={() => setWhy(false)} onHide={onDone} nav={nav} />
    </View>
  );
}

/** The player's own layer over the whole app (the bottom bar included), like every full-screen stage. */
function YarnLayer({ children, onClose, reduced }: { children: ReactNode; onClose: () => void; reduced: boolean }) {
  return (
    <Modal visible transparent={false} animationType={reduced ? 'none' : 'fade'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardRoom style={{ backgroundColor: stage.night }} testID="yarn-room">{children}</KeyboardRoom>
    </Modal>
  );
}

/** A person's name as the player shows it. */
function nameOf(y: Yarn | undefined): string {
  return y?.creator?.displayName ?? (y?.creator?.username ? `@${y.creator.username}` : '');
}

/** A country's name in the reader's language (the code itself where the device has no names). */
function regionName(code: string, lang: string): string {
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/**
 * Up next (yarns.nextPerson): for the last seconds of a person's last YuhYarn, the next person's ring and name with
 * their place, and a line that fills as the seconds run out; a tap goes now, Later puts them after everyone else.
 */
function UpNext({ person, left, canLater, onGo, onLater }: { person: YarnPerson<Yarn>; left: number; canLater: boolean; onGo: () => void; onLater: () => void }) {
  const { w } = useApp();
  const cinema = cinemaFor('dark');
  if (!upNextNow(left, true)) return null;
  const y = person.items[firstUnwatched(person.items)] ?? person.items[0]!;
  const name = nameOf(y);
  const first = name.split(' ')[0] ?? name;
  const there = y.place || (y.country ? regionName(y.country, w.lang) : '');
  const share = Math.max(0, Math.min(1, 1 - left / YARN_RULES.nextPerson.upNextSeconds));
  return (
    <View style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%', padding: space.xxs, borderRadius: radius.full, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder }} testID="yarn-up-next">
      <Pressable accessibilityRole="button" accessibilityLabel={there ? w.t('yarn.upNextSaid', { name, place: there }) : w.t('yarn.upNext', { name })} onPress={onGo} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: touchTarget.min, flexShrink: 1, paddingEnd: space.xs }} testID="yarn-up-next-go">
        <YarnRing state={person.seen ? 'watched' : 'new'}><Avatar name={name} size={Y.face} hue={threadHue(person.userId)} /></YarnRing>
        <View style={{ flexShrink: 1, gap: space.xxs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xxs }}>
            <Text variant="body.secondary" color={cinema.ink} style={{ fontWeight: '700', flexShrink: 1 }}>{w.t('yarn.upNext', { name: first })}</Text>
            {y.country ? <Flag code={y.country} size={iconSize.xs} ring={neutral.white} /> : null}
          </View>
          {there ? <Text variant="meta.footnote" color={cinema.inkSoft} style={{ flexShrink: 1 }}>{there}</Text> : null}
          <View style={{ height: Y.thread, borderRadius: radius.full, backgroundColor: cinema.glassBorder, overflow: 'hidden' }}>
            <View style={{ width: `${share * 100}%`, height: '100%', backgroundColor: cinema.ink }} />
          </View>
        </View>
      </Pressable>
      {canLater ? <Button size="sm" variant="secondary" label={w.t('yarn.later')} onPress={onLater} testID="yarn-later" /> : null}
    </View>
  );
}

/** The hop between countries: flag to flag joined by the thread, the places' names under it; gone after the one prompt timing. */
function YarnHop({ hop, label, reduced, top }: { hop: { from: string; to: string; fromCountry: string; toCountry: string }; lang: string; label: string; reduced: boolean; top: number }) {
  const cinema = cinemaFor('dark');
  const grow = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) return;
    Animated.timing(grow, { toValue: 1, duration: motion.screen, useNativeDriver: false }).start();
  }, [grow, reduced]);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, right: 0, top, alignItems: 'center', gap: space.xs }} testID="yarn-hop">
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: space.xs, borderRadius: radius.full, backgroundColor: cinema.glassStrong }}>
        <Flag code={hop.fromCountry} size={iconSize.md} ring={neutral.white} />
        <View style={{ width: space.xl * 2, height: Y.thread, marginHorizontal: space.xs, backgroundColor: cinema.glassBorder, overflow: 'hidden', borderRadius: radius.full }}>
          <Animated.View style={{ height: '100%', backgroundColor: cinema.ink, width: grow.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
        </View>
        <Flag code={hop.toCountry} size={iconSize.md} ring={neutral.white} />
      </View>
      {hop.from && hop.to ? <Text variant="body.secondary" color={cinema.ink} align="center" style={[{ fontWeight: '700' }, parts.rail.textShadowStrong]}>{label}</Text> : null}
    </View>
  );
}
