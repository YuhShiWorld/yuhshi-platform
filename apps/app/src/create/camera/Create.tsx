/**
 * ＋ Create as a camera (owner, 2026-12-09, approved brief "create-camera-brief"; replaces the Start a sheet). ＋ opens
 * the camera at once, full screen and immersive (white on dark scrims). The mode strip at the bottom reads Glint ·
 * Yarn · YuhShi · Live · Lesson; YuhShi sits in the centre and is where the camera opens the first time, then on the
 * mode used last. Glint, Yarn and Lesson record clip by clip (tap, or hold while pressed), each clip kept on the
 * device as it is recorded; YuhShi and Live open a small glass panel whose main button stays pinned when it scrolls.
 * Never: beauty or face-changing filters, fake counts, numbers on rising topics, or anything that leaves YuhShi.
 */
import { CouldntLoad } from '../../components/CouldntLoad';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PanResponder, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import Svg, { Circle } from 'react-native-svg';
import { newId } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { countriesAlphabetical } from '@yuhshi/geo';
import { create } from '@yuhshi/registers';
import { video } from '@yuhshi/registers/video';
import { hashtagOf, topicName } from '@yuhshi/registers/topics';
import { brand, iconSize, neutral, parts, promptMs, radius, space, touchTarget } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Flag, gestureEnd, gestureStarts, GlassPill, Icon, KeyboardGroup, OnVideo, PassThroughBar, PassThroughPill, PassThroughScrims, PassThroughTile, RailButton, Row, Text, TextField, useCinema, useSpacing, useTheme, type IconName, KeyboardScroll } from '@yuhshi/ui';
import { useApp } from '../../context';
import { HopChoices, useHopChoices, useHopStatus, type HopCallView } from '../../components/HopChoices';
import { KeyboardHides } from '@yuhshi/ui';
import { waitsInApp } from '../../calls/here';
import { BetweenAd, CallStage, handOverHopEnd } from '../../screens/Now';
import { LivePlace } from '../../components/LivePlace';
import { chosenCount, LiveElsewhereRow, NOTHING, type Chosen } from '../../components/LiveElsewhere';
import { ImportantLive } from '../../components/ImportantLive';
import { GROUP_MAX_CHOSEN, roomEndWords, type RoomView } from '../../calls/GroupStage';
import { holdGroup, sayLeftOut } from '../../calls/held';
import { CALL_ABOUT, nightIn, type CallAbout, type Later } from '@yuhshi/registers/calls';
import { openChat } from '../../chat';
import { watchPub, type PubMe } from '../../calls/pub';
import { buy } from '../../pay';
import { pub as PUB } from '@yuhshi/registers/pub';
import { now as NOW_REGISTER } from '@yuhshi/registers/now';
import { ExceptButton } from '../../components/Except';
import { AppSheet } from '../../components/AppSheet';
import { addTags, HashtagNotice, HashtagsField, withTopic, type Tag } from '../../components/Hashtags';
import { TopicPicker } from '../../components/Topics';
import { findCountries } from '../../screens/Countries';
import type { KeptPerson } from '../../screens/KeepUps';
import { canMeet } from '../../screens/Yuhshi';
import { peekCreateStart, preparePost, releaseCreateStart } from '../../viewer-bus';
import { TextYarnFields, TEXT_YARN } from './TextYarn';
import { secondsOf } from '../../video-length';
import { buzz } from '../../haptics';
import { useReducedMotion } from '../../reduced-motion';
import { editVideo, videoEditorAvailable } from '../video/host';
import type { VideoEdit } from '../video/timeline';
import { choiceKey, choiceName, choiceUrl, MusicLibrary, type MusicChoice } from '../video/Sound';
import { opensNow } from '../../permissions';
import { backOf, isOwnLens, type LensPick } from '@yuhshi/registers/lenses';
import { LensLayer } from '../../components/LensLayer';
import { LensPanel } from '../../components/LensPanel';
import { canOpenSettings, freeBytes, openSettings, useCamera } from './device';
import { clipFile, forgetClips, keepClip, type Clip } from './clips';
import { useMentionProblem } from '../../components/Mentions';
import { clock, cycle, keyAction, lengthFor, lengthsFor, lowSpace, makes, mode as modeOf, MODES, postsNow, promptAt, records, ringFraction, secondsOfSpace, SPEEDS, startMode, stepMode, TIMERS, type Makes, type ModeId, type RecordMode } from './logic';
import { reportedKey } from '../../calls/keep-safety';
import { need, needChoice, needOnline, needWords } from '../../needs';

const C = create.camera;
type Sheet = 'ready' | 'upload' | 'close' | 'more' | 'lens' | 'sound' | 'country' | 'people' | 'drafts' | 'text' | null;
type Picked = { blob: Blob; type: string; seconds: number; uri: string | null };
type Way = 'live' | 'go' | 'group' | 'now';
type Audience = 'public' | 'keepups' | 'private';
/** A recording not yet posted; `edit` is where its editing got to, so an edit is never lost when the app closes. */
type CameraDraft = { mode: RecordMode; clips: Clip[]; caption: string; topic: string | null; hashtags: Tag[]; speed: number; lens?: LensPick | null; edit?: VideoEdit | null; editFor?: string };

/** Ids for things that stay on this device (clips, drafts). */
const localId = (kind: string) => `${kind}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const MODE_COLOUR: Record<ModeId, 'horizon' | 'connection' | 'brand' | 'pulse' | 'orbit'> = { glints: 'horizon', yarns: 'connection', yuhshi: 'brand', live: 'pulse', lessons: 'orbit' };
const RAIL_ICON: Record<string, IconName> = { text: 'text-card', flip: 'flip-camera', timer: 'timer', length: 'time-capsule', speed: 'speed', enhance: 'enhance', lens: 'fusion', more: 'more' };

export function Create({ open, onClose, onOpenScreen }: { open: boolean; onClose: () => void; onOpenScreen: (id: string) => void }) {
  if (!open) return null;
  return <CameraScreen onClose={onClose} onOpenScreen={onOpenScreen} />;
}

function CameraScreen({ onClose, onOpenScreen }: { onClose: () => void; onOpenScreen: (id: string) => void }) {
  const { w, hidden, prefs, setPrefs, session, snap, country } = useApp();
  const isRtl = w.dir === 'rtl';
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const offline = snap.connection === 'offline';
  const [mode, setModeState] = useState<ModeId>(() => startMode(prefs.cameraMode));
  const [lengths, setLengths] = useState<Partial<Record<string, number>>>(prefs.cameraLengths ?? {});
  const [timer, setTimer] = useState<number>(0);
  const [speed, setSpeed] = useState<number>(1);
  const [enhance, setEnhance] = useState(false);
  // The lens shows over the camera; the clip is recorded without it and YuhEdit opens with it on (registers/lenses.v1.json).
  const [lens, setLensState] = useState<LensPick | null>(null);
  const setLens = (next: LensPick | null) => {
    setLensState(next);
    if (editSoFar.current) editSoFar.current = { ...editSoFar.current, lens: next };
  };
  const [grid, setGrid] = useState(false);
  // Opened from elsewhere: a mission's YuhTopic, or the YuhGo list to call someone back (a missed call).
  const [start] = useState(() => peekCreateStart());
  useEffect(() => releaseCreateStart(start), [start]);
  // A video already prepared elsewhere (a cut from a YuhDrop, open build list B8): straight on to YuhStudio's screen.
  useEffect(() => {
    if (!start.post) return;
    onClose();
    onOpenScreen('discover.post');
  }, [start.post]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sheet, setSheet] = useState<Sheet>(start.people ? 'people' : null);
  // Add sound: a library track plays while recording and comes into the editor added (owner, 2026-12-09).
  const [track, setTrack] = useState<MusicChoice | null>(null);
  const trackPlayer = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => trackPlayer.current?.pause(), []);
  const [labels, setLabels] = useState(true);
  const [clips, setClips] = useState<Clip[]>([]);
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [countdown, setCountdown] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [space_, setSpace] = useState<number | null>(null);
  const [promptIndex, setPromptIndex] = useState<number | null>(null);
  const [draftId, setDraftId] = useState(() => localId('draft'));
  // The edit so far and the clips it belongs to: it only comes back for exactly the same clips.
  const editSoFar = useRef<VideoEdit | null>(null);
  const editFor = useRef('');
  const clipsKey = (list: Clip[]) => list.map((c) => c.id).join(',');
  const [drafts, setDrafts] = useState<Array<{ id: string; body: CameraDraft; updatedAt: string }>>([]);
  // Text YuhYarn (MVP2 decision 5): words on a colour card, written here and posted from the post screen.
  const [textWords, setTextWords] = useState('');
  const [textCard, setTextCard] = useState<string>(TEXT_YARN.defaultCard);
  // The ready sheet: caption, YuhTopic and hashtags.
  const [caption, setCaption] = useState('');
  // @mentions in the caption and a text YuhYarn's words follow the YuhComments rule, said under the box as typed.
  const captionMention = useMentionProblem(caption);
  const textMention = useMentionProblem(textWords);
  // A mission's Take Part opens the camera on its YuhTopic (MVP2); otherwise none until chosen.
  const [topic, setTopic] = useState<string | null>(start.topic);
  const [tags, setTags] = useState<Tag[]>([]);
  const [busy, setBusy] = useState(false);
  // Upload.
  const [picked, setPicked] = useState<Picked[]>([]);
  const [postAs, setPostAs] = useState<RecordMode | null>(null);
  const holding = useRef(false);
  // Room for the whole rail; with little room (small phones, large text) it keeps Flip and More, and More holds the rest.
  const [middle, setMiddle] = useState(0);
  const railFits = middle >= 7 * (touchTarget.min + space.xxs) + space.md;
  // YuhHop from ＋ (owner, 2026-12-10: "YuhHop in + works in +"): the call runs here, over the camera, which pauses so
  // the call has the camera to itself. Next asks the choices again here; only when the call is over does the person go
  // to YuhHop in World.
  const [hopCall, setHopCall] = useState<{ call: HopCallView; plus: boolean } | null>(null);
  // YuhGo: who to call (one person) or G-YuhGo (a group, still being built), and how the last call went.
  const [peopleWay, setPeopleWay] = useState<'go' | 'group'>('go');
  const [callNote, setCallNote] = useState<string | null>(null);
  // G-YuhGo: the group call you started from here.
  const [groupRoom, setGroupRoom] = useState<RoomView | null>(null);
  // Asked for only when a mode that films is chosen (rule "permissions"); once allowed, it shows behind every mode.
  const [cameraReady, setCameraReady] = useState(false);
  useEffect(() => void opensNow('film').then((yes) => yes && setCameraReady(true)), []);
  const camera = useCamera(!hopCall && !groupRoom && (cameraReady || records(mode)));
  // A G-YuhGo started here is held by the app (rule 63), so it goes on over every screen once it floats: ＋ steps
  // aside then, and says how it went only if it is still open when the call ends.
  const here = useRef(true);
  useEffect(() => () => void (here.current = false), []);
  useEffect(() => {
    if (!groupRoom) return;
    holdGroup({
      room: groupRoom,
      onDone: (how) => {
        if (!here.current) return;
        setGroupRoom(null);
        const words = roomEndWords(how);
        setCallNote(words ? w.t(words) : null);
      },
      onFloat: onClose,
    });
  }, [groupRoom]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (camera.state === 'on') setCameraReady(true);
  }, [camera.state]);
  const record = records(mode) ? mode : null;
  const length = record ? lengthFor(record, lengths) : 0;
  const used = clips.reduce((n, c) => n + c.seconds, 0) + (recordingSince ? (now - recordingSince) / 1000 : 0);
  const recording = recordingSince !== null;
  // Quick hide ends the clip and keeps it: the camera and microphone go off at once (rule "permissions").
  useEffect(() => {
    if (hidden && recording) void stopClip();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, recording]);
  const wide = width >= 768;
  const columnWidth = wide ? Math.min(width, Math.round((height * parts.camera.columnRatio))) : width;
  const compact = columnWidth < parts.compact.below;

  const setMode = useCallback(
    (m: ModeId) => {
      if (recording || countdown !== null) return;
      setModeState(m);
      setProblem(null);
      setLabels(true);
      setPrefs({ cameraMode: m });
      buzz();
    },
    [recording, countdown, setPrefs],
  );

  // Words beside the rail's icons for about 2.5 s when the camera opens or the mode changes.
  useEffect(() => {
    if (!labels) return;
    const t = setTimeout(() => setLabels(false), C.railWordsSeconds * 1000);
    return () => clearTimeout(t);
  }, [labels, mode]);

  // The counter while recording; it stops by itself when the length is used.
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [recording]);
  useEffect(() => {
    if (recording && length && used >= length) void stopClip();
  });

  // Space on the device, for the amber low-space status.
  useEffect(() => {
    void freeBytes().then((b) => setSpace(secondsOfSpace(b, camera.bytesPerSecond)));
  }, [clips.length, camera.bytesPerSecond]);

  const loadDrafts = useCallback(async () => {
    const list = await session.drafts('camera');
    setDrafts(list.map((d) => ({ id: d.id, body: d.body as unknown as CameraDraft, updatedAt: d.updatedAt })));
  }, [session]);
  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts]);

  const saveDraft = useCallback(
    async (list: Clip[]) => {
      if (!record) return;
      if (!list.length) return session.removeDraft(draftId);
      const body: CameraDraft = { mode: record, clips: list, caption, topic, hashtags: tags, speed, ...(lens ? { lens } : {}), ...(editSoFar.current && editFor.current === clipsKey(list) ? { edit: editSoFar.current, editFor: editFor.current } : {}) };
      await session.saveDraft(draftId, 'camera', body as unknown as Record<string, unknown>);
    },
    [record, session, draftId, caption, topic, tags, speed, lens],
  );

  const startClip = useCallback(() => {
    if (!record || camera.state !== 'on' || recording) return;
    if (lowSpace(space_) && space_ !== null && space_ <= 0) return setProblem(w.t('create.full'));
    if (used >= length) return;
    if (camera.start()) {
      if (track && Platform.OS === 'web' && typeof Audio !== 'undefined') {
        // The track follows the recorded time across clips, looping like it does in the video.
        // YuhShi's own tracks loop; a partner's track plays on to its own end, as in the video.
        const p = (trackPlayer.current ??= new Audio());
        p.loop = track.kind === 'library';
        if (p.src !== new URL(choiceUrl(track), location.href).href) p.src = choiceUrl(track);
        p.currentTime = track.kind === 'library' ? used % create.editor.video.library.seconds : Math.min(used, track.track.seconds);
        void p.play().catch(() => undefined);
      }
      setRecordingSince(Date.now());
      setNow(Date.now());
      setPromptIndex(null);
      setSaved(false);
      buzz();
    }
  }, [record, camera, recording, space_, used, length, w, track]);

  async function stopClip() {
    if (!recordingSince) return;
    setRecordingSince(null);
    trackPlayer.current?.pause();
    const r = await camera.stop();
    if (!r || r.seconds < 0.5) return;
    const clip: Clip = { id: localId('clip'), seconds: Math.min(r.seconds, Math.max(0.5, length - clips.reduce((n, c) => n + c.seconds, 0))), type: r.type, uri: r.uri };
    const kept = await keepClip(clip.id, r.blob);
    if (!kept && !r.uri) return setProblem(w.t('create.notKept'));
    const list = [...clips, clip];
    setClips(list);
    setSaved(true);
    void saveDraft(list);
    buzz();
  }

  const pressRecord = () => {
    if (recording) return void stopClip();
    if (countdown !== null) return setCountdown(null);
    if (timer > 0) return setCountdown(timer);
    startClip();
  };
  // The big countdown for the timer.
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      startClip();
      return;
    }
    const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown, startClip]);
  // "Saved on your phone" shows for the one prompt timing after each clip (owner, 2026-12-11).
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), promptMs);
    return () => clearTimeout(t);
  }, [saved]);

  const undoClip = async () => {
    const last = clips[clips.length - 1];
    if (!last) return;
    const list = clips.slice(0, -1);
    setClips(list);
    await forgetClips([last.id]);
    void saveDraft(list);
  };

  const close = () => {
    if (recording) return void stopClip();
    if (sheet) return setSheet(null);
    if (clips.length) return setSheet('close');
    onClose();
  };
  const discard = async () => {
    await forgetClips(clips.map((c) => c.id));
    await session.removeDraft(draftId);
    onClose();
  };

  const openDraft = (d: { id: string; body: CameraDraft }) => {
    setDraftId(d.id);
    setModeState(d.body.mode);
    setClips(d.body.clips);
    setCaption(d.body.caption);
    setTopic(d.body.topic);
    setTags(d.body.hashtags);
    setSpeed(d.body.speed);
    setLensState(d.body.lens ?? null);
    editSoFar.current = d.body.edit ?? null;
    editFor.current = d.body.editFor ?? '';
    setSheet(null);
  };

  async function choose() {
    setProblem(null);
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], allowsMultipleSelection: true, selectionLimit: 10, orderedSelection: true });
    if (r.canceled || !r.assets.length) return;
    const out: Picked[] = [];
    for (const a of r.assets) {
      const blob = await (await fetch(a.uri)).blob();
      const seconds = Platform.OS === 'web' || !a.duration ? await secondsOf(blob) : a.duration / 1000;
      const type = [a.mimeType, blob.type].find((t) => t === 'video/mp4' || t === 'video/webm') ?? 'video/mp4';
      out.push({ blob, type, seconds, uri: a.uri });
    }
    setPicked(out);
    const total = out.reduce((n, p) => n + p.seconds, 0);
    const first = (['glints', 'yarns', 'lessons'] as const).find((f) => postsNow(makes(f, total)));
    setPostAs(record && postsNow(makes(record, total)) ? record : (first ?? null));
    setSheet('upload');
  }

  // Next: the post screen, with the clips (joined on YuhShi's server) or one edited video.
  async function toPost(format: 'glints' | 'yarns', files: Blob[], type: string, seconds: number, clipIds: string[]) {
    setBusy(true);
    let blobs = files;
    let t = type;
    let s = seconds;
    let music = false;
    let musicTrack: string | undefined;
    if (videoEditorAvailable()) {
      // Every recording opens the editor (owner, 2026-12-15): several clips, or a WebM clip, are first joined into one
      // MP4 on the device (offline, the picture copied as it is). If they can't be, YuhShi's server joins them as before.
      let source: Blob | null = files.length === 1 && files[0]!.type === 'video/mp4' ? files[0]! : null;
      let sourceSeconds = seconds;
      if (!source) {
        // Loaded only when needed, like the editor itself, so the camera screen stays light.
        const joined = await import('../video/join').then((m) => m.joinOnDevice(files)).catch(() => null);
        if (joined) {
          source = joined.blob;
          sourceSeconds = joined.seconds;
        }
      }
      // A background is put in by YuhEdit: without it the real one would show, so nothing goes on by itself.
      const stay = () => {
        setBusy(false);
        setSheet(null);
        setProblem(w.t('lens.back.notIn'));
      };
      if (!source && backOf(lens)) return stay();
      if (source) {
        // The editor opens over the camera (above it, never hidden behind it); the sheet steps aside first.
        setSheet(null);
        // Camera recordings carry on with their earlier edit and keep every change in their draft.
        const keep = clipIds.length
          ? {
              edit: editFor.current === clipsKey(clips) ? editSoFar.current : null,
              onEdit: (ed: VideoEdit) => {
                editSoFar.current = ed;
                editFor.current = clipsKey(clips);
                void saveDraft(clips);
              },
            }
          : {};
        const edited = await editVideo(source, { ...(speed !== 1 ? { speed } : {}), ...(track ? { sound: track.kind === 'library' ? track.id : track.track } : {}), ...(lens ? { lens } : {}), ...(enhance ? { enhance: true } : {}), ...keep });
        setBusy(false);
        if (!edited) return;
        if (edited === 'as-chosen' && backOf(clipIds.length && editSoFar.current ? editSoFar.current.lens : lens)) return stay();
        if (edited !== 'as-chosen') {
          blobs = [edited.blob];
          t = 'video/mp4';
          s = edited.seconds;
          music = edited.music === true;
          musicTrack = edited.musicTrack;
        } else if (source !== files[0]) {
          blobs = [source];
          t = 'video/mp4';
          s = sourceSeconds;
        }
      }
    }
    setBusy(false);
    preparePost({ format, parts: blobs, type: t, seconds: s, ...(music ? { music } : {}), ...(musicTrack ? { musicTrack } : {}), caption, topic, hashtags: tags, clipIds, draftId: clipIds.length ? draftId : null, ...(format === 'yarns' && start.replyTo ? { replyTo: start.replyTo } : {}) });
    onClose();
    onOpenScreen('discover.post');
  }

  async function readyNext() {
    if (!record || record === 'lessons') return;
    const files = (await Promise.all(clips.map(clipFile))).filter((b): b is Blob => !!b);
    if (files.length !== clips.length) return setProblem(w.t('create.clipMissing'));
    await saveDraft(clips);
    await toPost(record, files, clips[0]?.type ?? 'video/webm', used, clips.map((c) => c.id));
  }

  // Desktop keys: Space records, U uploads, 1–5 choose a mode, arrows step, Esc closes. Heard from the moment
  // Create is on the screen: a key pressed at once was lost before (layout effect, not after the first paint).
  useLayoutEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const el = typeof HTMLElement !== 'undefined' && e.target instanceof HTMLElement ? e.target : null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const a = keyAction(e.key, isRtl);
      if (!a) return;
      if (sheet && a.do !== 'close') return;
      // Space on a focused button presses that button (keyboard only), not the record button.
      if (e.key === ' ' && el && (el.getAttribute('role') === 'button' || el.getAttribute('role') === 'tab' || el.tagName === 'BUTTON')) return;
      e.preventDefault();
      if (a.do === 'close') close();
      else if (a.do === 'record' && record) pressRecord();
      else if (a.do === 'upload') void choose();
      else if (a.do === 'mode') setMode(a.mode);
      else if (a.do === 'step') setMode(stepMode(mode, a.by));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  // Drop a video anywhere on the screen (web).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const over = (e: DragEvent) => e.preventDefault();
    const drop = async (e: DragEvent) => {
      e.preventDefault();
      const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('video/'));
      if (!files.length) return;
      const out: Picked[] = [];
      for (const f of files) out.push({ blob: f, type: f.type, seconds: await secondsOf(f), uri: null });
      setPicked(out);
      const total = out.reduce((n, p) => n + p.seconds, 0);
      setPostAs((['glints', 'yarns', 'lessons'] as const).find((f) => postsNow(makes(f, total))) ?? null);
      setSheet('upload');
    };
    document.addEventListener('dragover', over);
    document.addEventListener('drop', drop);
    return () => {
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
    };
  }, []);

  // Swipe across the camera to change mode (the strip follows the reading direction).
  const swipe = useMemo(
    () =>
      PanResponder.create({
        // The one gesture setting (owner, 2026-12-10): a flick or a short drag changes mode.
        onMoveShouldSetPanResponder: (_e, g) => gestureStarts(g.dx, g.dy),
        onPanResponderRelease: (_e, g) => {
          if (gestureEnd({ delta: Math.abs(g.dx), velocity: Math.sign(g.dx) * g.vx, size: width }) !== 'complete') return;
          const forward = isRtl ? g.dx > 0 : g.dx < 0;
          setMode(stepMode(mode, forward ? 1 : -1));
        },
      }),
    [mode, isRtl, setMode, width],
  );

  const lengthWords = (s: number) => (s < 120 ? w.t('create.seconds', { n: s }) : w.t('create.minutes', { n: Math.round(s / 60) }));
  const postsLine = record ? w.t(`create.posts.${record}` as WordKey, { time: lengthWords(length) }) : '';
  const status = lowSpace(space_) ? 'space' : offline && record ? 'offline' : saved ? 'saved' : null;

  return (
    <>
      {hopCall ? (
        <CallStage
          call={hopCall.call}
          plus={hopCall.plus}
          onDone={(how) => {
            const wasGo = hopCall.call.kind === 'go';
            setHopCall(null);
            // YuhGo stays in ＋ and says how it went; YuhHop goes on to YuhHop in World as before.
            if (wasGo) {
              const name = hopCall.call.other?.displayName ?? w.t('video.someone');
              return setCallNote(
                how === 'no-answer' ? w.t('go.noAnswerNow', { name }) : how === 'wrote' ? w.t('go.wroteSaid', { name }) : how === 'moved' ? w.t('go.movedAway') : how.startsWith('later-') ? w.t(`go.laterSaid.${how.slice(6) as Later}`, { name }) : how === 'report' ? w.t(reportedKey()) : how === 'block' ? w.t('now.blocked') : how === 'they-left' ? w.t('go.ended') : null,
              );
            }
            if (how === 'next') return;
            handOverHopEnd(how);
            onClose();
            onOpenScreen('world.now');
          }}
        />
      ) : null}
      <OnVideo>
        <CameraFrame column={columnWidth}>
          {camera.surface}
          {record && camera.state === 'on' && lens ? <LensLayer lens={lens} /> : null}
          {grid && camera.state === 'on' ? <Grid /> : null}
          <PassThroughScrims />
          {countdown !== null ? <Countdown n={countdown} /> : null}
          <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }} {...swipe.panHandlers}>
            <TopRow
              onClose={close}
              sound={mode === 'glints' || mode === 'yarns'}
              onSound={() => setSheet('sound')}
              track={track ? choiceName(w, track) : null}
              clips={clips}
              recording={recording}
              used={used}
              length={length}
              status={status}
              spaceSeconds={space_}
              onFree={() => {
                onClose();
                onOpenScreen('settings.storage');
              }}
            />
            <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }} onLayout={(e) => setMiddle(e.nativeEvent.layout.height)}>
              <View style={{ flex: 1, minHeight: 0, justifyContent: 'flex-end', overflow: 'hidden' }}>
                {record && (camera.state === 'off' || camera.state === 'none') ? <CameraOff state={camera.state} onRetry={camera.retry} /> : null}
                {/* A text YuhYarn needs no camera: without one, Text stays one tap away in Yarn mode. */}
                {record === 'yarns' && (camera.state === 'off' || camera.state === 'none') ? (
                  <View style={{ alignItems: 'center', paddingBottom: space.sm }}>
                    <PassThroughPill icon="text-card" label={w.t('textYarn.title')} onPress={() => setSheet('text')} testID="create-text-nocamera" />
                  </View>
                ) : null}
                {mode === 'yuhshi' ? <YuhShiPanel onCountry={() => setSheet('country')} onOpenScreen={(id) => { onClose(); onOpenScreen(id); }} country={country} /> : null}
                {mode === 'live' ? <LivePanel
                    onPeople={(way) => {
                      setPeopleWay(way);
                      setCallNote(null);
                      setSheet('people');
                    }}
                    note={callNote}
                    onMatched={(call, plus) => setHopCall({ call, plus })}
                    onAge={() => {
                      onClose();
                      onOpenScreen('settings.age-check');
                    }}
                    // A YuhPub for later is a YuhEvent: its page, reminders and calendar (registers/events.v1.json).
                    onSchedule={() => {
                      onClose();
                      onOpenScreen('world.events');
                    }}
                    onOpen={(id) => {
                      onClose();
                      onOpenScreen(id);
                    }}
                    offline={offline}
                  /> : null}
              </View>
              {record && camera.state === 'on' && !recording ? (
                <Rail
                  collapsed={!railFits}
                  labels={labels && !reduced ? true : labels}
                  mode={record}
                  timer={timer}
                  speed={speed}
                  enhance={enhance}
                  lens={lens ? w.t((isOwnLens(lens.id) ? `lens.own.${lens.id}` : 'create.on') as WordKey) : null}
                  length={length}
                  lengthWords={lengthWords}
                  onFlip={camera.flip}
                  onTimer={() => setTimer((t) => cycle(TIMERS as readonly number[], t))}
                  onLength={() => {
                    if (!record) return;
                    const next = cycle(lengthsFor(record), length);
                    if (next < used) return setProblem(w.t('create.lengthUsed'));
                    const all = { ...lengths, [record]: next };
                    setLengths(all);
                    setPrefs({ cameraLengths: all });
                  }}
                  onSpeed={() => setSpeed((s) => cycle(SPEEDS as readonly number[], s))}
                  onEnhance={() => setEnhance((e) => !e)}
                  onLens={videoEditorAvailable() ? () => setSheet('lens') : undefined}
                  onMore={() => setSheet('more')}
                  onLongPress={() => setLabels(true)}
                  onText={() => setSheet('text')}
                />
              ) : null}
            </View>
            {problem ? (
              <View style={{ paddingHorizontal: compact ? space.sm : space.md, paddingBottom: space.sm }}>
                <Banner tone="warning" icon="failed" message={problem} testID="create-problem" />
              </View>
            ) : null}
            {record ? (
              <Bottom
                compact={compact}
                prompt={!recording && !clips.length && promptIndex !== null ? w.t(`create.prompt.${promptAt(promptIndex)}` as WordKey) : null}
                onIdea={recording || clips.length || camera.state !== 'on' || countdown !== null ? null : () => setPromptIndex((i) => (i === null ? 0 : i + 1))}
                postsLine={recording || countdown !== null || camera.state !== 'on' ? null : postsLine}
                colour={MODE_COLOUR[mode]}
                recording={recording}
                fraction={ringFraction(used, length)}
                disabled={camera.state !== 'on'}
                onPress={pressRecord}
                onHoldStart={() => {
                  if (recording || countdown !== null) return;
                  holding.current = true;
                  startClip();
                }}
                onHoldEnd={() => {
                  if (holding.current) {
                    holding.current = false;
                    void stopClip();
                  }
                }}
                clips={clips.length}
                drafts={drafts.length}
                onUpload={() => void choose()}
                onDrafts={() => {
                  void loadDrafts();
                  setSheet('drafts');
                }}
                onUndo={() => void undoClip()}
                onNext={() => setSheet('ready')}
                modeName={modeOf(mode).name}
                used={used}
                length={length}
              />
            ) : null}
            {/* The mode strip is Create's bottom bar: it steps aside while someone types, so a panel's field, its list and
                its button sit on the keyboard like the comments bar (owner, 2026-12-11; rule "keyboard"). */}
            <KeyboardHides>
              <ModeStrip mode={mode} onMode={setMode} compact={compact} disabled={recording || countdown !== null} />
            </KeyboardHides>
          </View>
        </CameraFrame>
      </OnVideo>

      <AppSheet
        open={sheet === 'text'}
        title={w.t('textYarn.title')}
        onClose={() => setSheet(null)}
        testID="create-text"
        footer={
          <Button
            fullWidth
            label={w.t('create.next')}
            needs={[needWords(w, textWords, { label: w.t('textYarn.words'), field: 'text-yarn-words' }), need(!textMention, textMention ?? '', 'text-yarn-words', w.t('textYarn.words'))]}
            onPress={() => {
              preparePost({ format: 'yarns', parts: [], type: '', seconds: 0, caption: '', topic, hashtags: tags, clipIds: [], draftId: null, card: { words: textWords.trim(), card: textCard }, ...(start.replyTo ? { replyTo: start.replyTo } : {}) });
              onClose();
              onOpenScreen('discover.post');
            }}
            testID="create-text-next"
          />
        }
      >
        <TextYarnFields words={textWords} onWords={setTextWords} card={textCard} onCard={setTextCard} error={textMention} />
      </AppSheet>

      <AppSheet open={sheet === 'close'} title={w.t('create.keepDraft')} onClose={() => setSheet(null)} testID="create-close-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('create.keepDraftLine')}</Text>
          <Button fullWidth label={w.t('create.keep')} onPress={() => { void saveDraft(clips).then(onClose); }} testID="create-keep" />
          <Button fullWidth variant="secondary" label={w.t('create.discard')} onPress={() => void discard()} testID="create-discard" />
        </View>
      </AppSheet>

      <AppSheet
        open={sheet === 'ready'}
        title={w.t(`create.ready.${record ?? 'glints'}` as WordKey)}
        onClose={() => setSheet(null)}
        testID="create-ready"
        footer={<Button fullWidth label={w.t('create.next')} loading={busy} needs={[need(!captionMention, captionMention ?? '')]} onPress={() => void readyNext()} testID="create-ready-next" />}
      >
        <View style={{ gap: space.lg }}>
          <Text variant="body.secondary" tone="secondary" testID="create-ready-clips">{w.tn('create.clips', clips.length, { time: clock(used) })}</Text>
          <View style={{ gap: space.sm }}>
            <TextField label={w.t('create.caption')} hint={w.t('create.captionHint')} error={captionMention ?? undefined} value={caption} onChangeText={setCaption} multiline maxLength={video.posting.descriptionMaxChars} counter testID="create-caption" />
            <HashtagNotice
              text={caption}
              have={tags}
              onMove={(rest, moved) => {
                setCaption(rest);
                setTags((t) => addTags(t, moved));
              }}
              testID="create-hashtag-notice"
            />
          </View>
          <TopicPicker
            value={topic}
            onChange={(t) => {
              setTopic(t);
              setTags((old) => withTopic(old, t));
            }}
            testID="create-topic"
          />
          <HashtagsField value={tags} onChange={setTags} testID="create-hashtags" />
        </View>
      </AppSheet>

      <AppSheet
        open={sheet === 'upload'}
        title={w.t('create.upload.title')}
        onClose={() => setSheet(null)}
        testID="create-upload"
        footer={
          <Button
            fullWidth
            label={w.t('create.next')}
            loading={busy}
            needs={[needChoice(w, postAs && postAs !== 'lessons')]}
            onPress={() => {
              if (!postAs || postAs === 'lessons') return;
              void toPost(postAs, picked.map((p) => p.blob), picked[0]?.type ?? 'video/mp4', picked.reduce((n, p) => n + p.seconds, 0), []);
            }}
            testID="create-upload-next"
          />
        }
      >
        <UploadBody picked={picked} postAs={postAs} onPostAs={setPostAs} onTrim={async () => {
          const one = picked[0];
          if (!one) return;
          const edited = await editVideo(one.blob);
          if (edited && edited !== 'as-chosen') setPicked([{ blob: edited.blob, type: 'video/mp4', seconds: edited.seconds, uri: null }]);
        }} />
      </AppSheet>

      <AppSheet open={sheet === 'more'} title={w.t('create.more')} onClose={() => setSheet(null)} testID="create-more">
        <View style={{ gap: space.md }}>
          {record === 'yarns' ? <Row icon="text-card" title={w.t('textYarn.title')} detail={w.t('textYarn.hint')} onPress={() => { setSheet(null); setTimeout(() => setSheet('text'), 0); }} testID="create-more-text" /> : null}
          {record ? (
            <>
              <Text variant="label.control" tone="primary">{w.t('create.timer')}</Text>
              <Choice<string> order={{ fixed: 'amounts' }} label={w.t('create.timer')} flush value={String(timer)} onChange={(v) => setTimer(Number(v))} options={TIMERS.map((t) => ({ value: String(t), label: t ? w.t('create.seconds', { n: t }) : w.t('create.off') }))} testID="create-more-timer" />
              <Text variant="label.control" tone="primary">{w.t('create.length')}</Text>
              <Choice<string> order={{ fixed: 'amounts' }}
                label={w.t('create.length')}
                flush
                value={String(length)}
                onChange={(v) => {
                  const next = Number(v);
                  if (next < used) return setProblem(w.t('create.lengthUsed'));
                  const all = { ...lengths, [record]: next };
                  setLengths(all);
                  setPrefs({ cameraLengths: all });
                }}
                options={lengthsFor(record).map((l) => ({ value: String(l), label: lengthWords(l) }))}
                testID="create-more-length"
              />
              <Text variant="label.control" tone="primary">{w.t('create.speed')}</Text>
              <Choice<string> order={{ fixed: 'amounts' }} label={w.t('create.speed')} flush value={String(speed)} onChange={(v) => setSpeed(Number(v))} options={SPEEDS.map((x) => ({ value: String(x), label: `${x}×` }))} testID="create-more-speed" />
              <Check flush label={w.t('create.enhance')} hint={w.t('create.enhanceHint')} checked={enhance} onChange={setEnhance} testID="create-more-enhance" />
              {Platform.OS === 'web' ? <Row icon="fusion" title={w.t('lens.title')} onPress={() => { setSheet(null); setTimeout(() => setSheet('lens'), 0); }} testID="create-more-lens" /> : null}
            </>
          ) : null}
          <Check flush label={w.t('create.flash')} hint={w.t('create.flashHint')} checked={camera.torch} onChange={(on) => { if (!camera.setTorch(on)) setProblem(w.t('create.noFlash')); }} testID="create-flash" />
          <Check flush label={w.t('create.grid')} checked={grid} onChange={setGrid} testID="create-grid" />
          <Text variant="meta.footnote" tone="secondary">{w.t('create.captionsLater')}</Text>
        </View>
      </AppSheet>

      <AppSheet open={sheet === 'lens'} title={w.t('lens.title')} onClose={() => setSheet(null)} testID="create-lens">
        <View style={{ gap: space.md }}>
          <LensPanel value={lens} onChange={setLens} testPrefix="create" />
          <Text variant="meta.footnote" tone="secondary">{w.t('lens.cameraHint')}</Text>
        </View>
      </AppSheet>

      <MusicLibrary
        open={sheet === 'sound'}
        title={w.t('create.sound')}
        chosen={choiceKey(track)}
        note={w.t('create.soundChosen')}
        onClose={() => setSheet(null)}
        onChoose={(c) => {
          setTrack(c);
          setSheet(null);
        }}
        onRemove={track ? () => {
          setTrack(null);
          setSheet(null);
        } : undefined}
        testID="create-sound"
      />

      <AppSheet open={sheet === 'drafts'} title={w.t('create.drafts')} onClose={() => setSheet(null)} testID="create-drafts">
        {drafts.length ? (
          <View>
            {drafts.map((d) => (
              <Row
                key={d.id}
                icon="video"
                title={w.t(`create.draftOf.${d.body.mode}` as WordKey)}
                detail={`${w.tn('create.clips', d.body.clips.length, { time: clock(d.body.clips.reduce((n, c) => n + c.seconds, 0)) })} · ${w.date(d.updatedAt)}`}
                onPress={() => openDraft(d)}
                testID={`create-draft-${d.id}`}
              />
            ))}
          </View>
        ) : (
          <Text variant="body.secondary" tone="secondary" testID="create-drafts-none">{w.t('create.noDrafts')}</Text>
        )}
      </AppSheet>

      <CountrySheet open={sheet === 'country'} onClose={() => setSheet(null)} />
      <PeopleSheet
        open={sheet === 'people'}
        way={peopleWay}
        first={start.call}
        onClose={() => setSheet(null)}
        onCall={(call) => {
          setSheet(null);
          setHopCall({ call, plus: false });
        }}
        onRoom={(room) => {
          setSheet(null);
          setGroupRoom(room);
        }}
        onWrite={(userId) => {
          setSheet(null);
          onClose();
          openChat({ with: userId });
        }}
      />
    </>
  );
}

/** Full screen on phones; a centred 9:16 column on wide screens, the space around it dark. */
export function CameraFrame({ column, children }: { column: number; children: ReactNode }) {
  const cinema = useCinema();
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 50, backgroundColor: neutral.deepUniverse, alignItems: 'center' }} testID="create">
      <View style={{ width: column, maxWidth: '100%', flex: 1, overflow: 'hidden', backgroundColor: cinema.background }}>{children}</View>
    </View>
  );
}

function Grid() {
  const line = { position: 'absolute' as const, backgroundColor: 'rgba(255,255,255,0.35)' };
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} aria-hidden>
      {['33.3%', '66.6%'].map((p) => (
        <View key={`v${p}`} style={[line, { left: p as `${number}%`, top: 0, bottom: 0, width: 1 }]} />
      ))}
      {['33.3%', '66.6%'].map((p) => (
        <View key={`h${p}`} style={[line, { top: p as `${number}%`, left: 0, right: 0, height: 1 }]} />
      ))}
    </View>
  );
}

function TopRow(props: { onClose: () => void; sound: boolean; onSound: () => void; track: string | null; clips: Clip[]; recording: boolean; used: number; length: number; status: 'space' | 'offline' | 'saved' | null; spaceSeconds: number | null; onFree: () => void }) {
  const { w } = useApp();
  const cinema = useCinema();
  const { edge } = useSpacing();
  const { colors } = useTheme();
  const showLine = props.recording || props.clips.length > 0;
  return (
    <View style={{ paddingHorizontal: edge, paddingTop: space.sm, gap: space.sm }}>
      <PassThroughBar
        start={<RailButton icon="close" size={iconSize.md + 4} accessibilityLabel={w.t('create.close')} onPress={props.onClose} testID="create-close" />}
        end={props.sound ? <PassThroughPill icon="music" label={props.track ?? w.t('create.addSound')} accessibilityLabel={props.track ?? w.t('create.sound')} onPress={props.onSound} compactIcon testID="create-sound-open" /> : undefined}
      />
      {showLine ? (
        <View style={{ alignItems: 'center' }}>
          <GlassPill testID="create-time">
            {props.recording ? <View style={{ width: space.sm, height: space.sm, borderRadius: radius.full, backgroundColor: brand.pulse }} /> : null}
            <Text variant="data.value" color={cinema.ink} accessibilityLabel={w.t('create.timeA11y', { used: clock(props.used), length: clock(props.length) })}>
              {`\u2066${clock(props.used)} / ${clock(props.length)}\u2069`}
            </Text>
          </GlassPill>
        </View>
      ) : null}
      {showLine ? <Segments clips={props.clips} used={props.used} length={props.length} /> : null}
      {props.status ? (
        <View style={{ alignItems: 'center' }} accessibilityLiveRegion="polite">
          {props.status === 'space' ? (
            <Pressable accessibilityRole="button" onPress={props.onFree} testID="create-status-space" style={{ minHeight: touchTarget.min, justifyContent: 'center', maxWidth: '100%' }}>
              <View style={{ borderRadius: parts.passThrough.pillRadius, backgroundColor: colors.state.warning.fill, paddingHorizontal: parts.passThrough.pillPaddingInline, paddingVertical: parts.passThrough.pillPaddingBlock, flexDirection: 'row', gap: parts.passThrough.pillGap, alignItems: 'center', maxWidth: '100%' }}>
                <Icon name="storage" size={iconSize.sm} color={colors.state.warning.onFill} />
                <Text variant="label.control" color={colors.state.warning.onFill} style={{ flexShrink: 1 }}>
                  {w.t('create.lowSpace', { time: clock(Math.max(0, props.spaceSeconds ?? 0)) })}
                </Text>
              </View>
            </Pressable>
          ) : (
            <GlassPill testID={`create-status-${props.status}`}>
              <Icon name={props.status === 'offline' ? 'offline' : 'saved-locally'} size={iconSize.sm} color={cinema.ink} />
              <Text variant="label.control" color={cinema.ink} style={{ flexShrink: 1 }}>{w.t(props.status === 'offline' ? 'create.offline' : 'create.saved')}</Text>
            </GlassPill>
          )}
        </View>
      ) : null}
    </View>
  );
}

/** The segments line: one piece per clip, the one being recorded growing; shown only once there is something. */
function Segments({ clips, used, length }: { clips: Clip[]; used: number; length: number }) {
  const cinema = useCinema();
  const done = clips.reduce((n, c) => n + c.seconds, 0);
  const pct = (s: number) => `${Math.min(100, (s / Math.max(1, length)) * 100)}%` as `${number}%`;
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 4, borderRadius: radius.full, backgroundColor: cinema.glass, flexDirection: 'row', overflow: 'hidden', gap: 2 }} testID="create-segments">
      {clips.map((c) => (
        <View key={c.id} style={{ width: pct(c.seconds), backgroundColor: neutral.white }} />
      ))}
      {used > done ? <View style={{ width: pct(used - done), backgroundColor: brand.pulse }} /> : null}
    </View>
  );
}

function Countdown({ n }: { n: number }) {
  const { w } = useApp();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }} accessibilityLiveRegion="assertive" testID="create-countdown">
      <Text variant="display.hero" color={neutral.white} style={{ fontSize: parts.camera.countdown, lineHeight: parts.camera.countdown * 1.1 }} accessibilityLabel={w.t('create.countdown', { n })}>
        {String(n)}
      </Text>
    </View>
  );
}

export function CameraOff({ state, onRetry }: { state: 'off' | 'none'; onRetry: () => void }) {
  const { w } = useApp();
  const cinema = useCinema();
  const { edge } = useSpacing();
  return (
    <KeyboardScroll style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: edge, paddingVertical: space.lg, alignItems: 'center', gap: space.sm }} testID="create-camera-off">
      <Icon name="camera-off" size={iconSize.lg} color={cinema.ink} />
      <Text variant="heading.card" color={cinema.ink} align="center">{w.t(state === 'off' ? 'create.cameraOff' : 'create.noCamera')}</Text>
      <Text variant="body.secondary" color={cinema.ink} align="center">{w.t(state === 'off' ? (canOpenSettings ? 'create.cameraOffPhone' : 'create.cameraOffWeb') : 'create.noCameraLine')}</Text>
      {/* Blocked or missing, there is always a way back (owner, 2026-12-11): Open Settings on phones, Try again elsewhere. */}
      <Button size="sm" variant="secondary" label={w.t(state === 'off' && canOpenSettings ? 'create.openSettings' : 'create.tryAgain')} onPress={state === 'off' && canOpenSettings ? openSettings : onRetry} testID="create-camera-retry" />
    </KeyboardScroll>
  );
}

function Rail(props: {
  collapsed: boolean;
  labels: boolean;
  mode: RecordMode;
  timer: number;
  speed: number;
  enhance: boolean;
  /** The chosen lens's name; null when none. */
  lens: string | null;
  length: number;
  lengthWords: (s: number) => string;
  onFlip: () => void;
  onTimer: () => void;
  onLength: () => void;
  onSpeed: () => void;
  onEnhance: () => void;
  onLens?: () => void;
  onMore: () => void;
  onLongPress: () => void;
  /** Yarn mode: words on a colour card instead of a video (text YuhYarns, MVP2 decision 5). */
  onText?: () => void;
}) {
  const { w } = useApp();
  const cinema = useCinema();
  const items: Array<{ id: string; label: string; value?: string; selected?: boolean; onPress: () => void }> = [
    ...(props.mode === 'yarns' && props.onText ? [{ id: 'text', label: w.t('textYarn.tool'), onPress: props.onText }] : []),
    { id: 'flip', label: w.t('create.flip'), onPress: props.onFlip },
    { id: 'timer', label: w.t('create.timer'), value: props.timer ? w.t('create.seconds', { n: props.timer }) : w.t('create.off'), selected: props.timer > 0, onPress: props.onTimer },
    { id: 'length', label: w.t('create.length'), value: props.lengthWords(props.length), onPress: props.onLength },
    { id: 'speed', label: w.t('create.speed'), value: `${props.speed}×`, selected: props.speed !== 1, onPress: props.onSpeed },
    { id: 'enhance', label: w.t('create.enhance'), value: w.t(props.enhance ? 'create.on' : 'create.off'), selected: props.enhance, onPress: props.onEnhance },
    ...(props.onLens ? [{ id: 'lens', label: w.t('lens.title'), value: props.lens ?? w.t('create.off'), selected: Boolean(props.lens), onPress: props.onLens }] : []),
    { id: 'more', label: w.t('create.more'), onPress: props.onMore },
  ];
  return (
    <KeyboardScroll style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: space.xs, paddingVertical: space.sm, gap: space.xxs, alignItems: 'flex-end' }} testID="create-rail">
      {items.filter((it) => !props.collapsed || it.id === 'flip' || it.id === 'text' || it.id === 'more').map((it) => (
        <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          {/* Words beside the icons for 2.5 s (and on a long press); afterwards only a choice that is on stays shown. */}
          {props.labels || it.selected ? (
            <GlassPill>
              <Text variant="label.control" color={cinema.ink} numberOfLines={1}>
                {props.labels ? (it.value ? `${it.label} · ${it.value}` : it.label) : it.value}
              </Text>
            </GlassPill>
          ) : null}
          <Pressable onLongPress={props.onLongPress} delayLongPress={400}>
            <RailButton icon={RAIL_ICON[it.id]!} size={iconSize.md + 4} selected={it.selected} accessibilityLabel={it.value ? `${it.label}, ${it.value}` : it.label} onPress={it.onPress} testID={`create-${it.id}`} />
          </Pressable>
        </View>
      ))}
    </KeyboardScroll>
  );
}

function Bottom(props: {
  compact: boolean;
  prompt: string | null;
  onIdea: (() => void) | null;
  postsLine: string | null;
  colour: 'horizon' | 'connection' | 'brand' | 'pulse' | 'orbit';
  recording: boolean;
  fraction: number;
  disabled: boolean;
  onPress: () => void;
  onHoldStart: () => void;
  onHoldEnd: () => void;
  clips: number;
  drafts: number;
  onUpload: () => void;
  onDrafts: () => void;
  onUndo: () => void;
  onNext: () => void;
  modeName: string;
  used: number;
  length: number;
}) {
  const { w } = useApp();
  const cinema = useCinema();
  const { edge } = useSpacing();
  const between = props.clips > 0 && !props.recording;
  return (
    <View style={{ paddingHorizontal: edge, paddingBottom: space.sm, gap: space.sm, alignItems: 'center' }}>
      {props.onIdea ? (
        <Pressable accessibilityRole="button" onPress={props.onIdea} testID="create-idea" style={{ minHeight: touchTarget.min, justifyContent: 'center', maxWidth: '100%' }}>
          <GlassPill>
            <Icon name="idea" size={iconSize.sm} color={cinema.ink} />
            <Text variant="label.control" color={cinema.ink} style={{ flexShrink: 1 }} accessibilityLiveRegion="polite">{props.prompt ?? w.t('create.idea')}</Text>
          </GlassPill>
        </Pressable>
      ) : null}
      {props.postsLine ? (
        <Text variant="meta.footnote" color={cinema.ink} align="center" style={[{ fontWeight: '600' }, parts.rail.textShadow]} testID="create-posts-line">{props.postsLine}</Text>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch', gap: space.sm }}>
        <View style={{ flex: 1, alignItems: 'flex-start', minWidth: 0 }}>
          {props.recording ? null : between ? (
            <PassThroughTile icon="undo" label={w.t('create.undoClip')} onPress={props.onUndo} testID="create-undo" />
          ) : (
            <PassThroughTile icon="photo" label={w.t('create.upload')} compactIcon={[...w.t('create.upload')].length > 8} onPress={props.onUpload} testID="create-upload-open" />
          )}
        </View>
        <RecordButton {...props} />
        <View style={{ flex: 1, alignItems: 'flex-end', minWidth: 0 }}>
          {props.recording ? null : between ? (
            <PassThroughTile icon="forward" label={w.t('create.next')} onPress={props.onNext} main testID="create-next" />
          ) : (
            <PassThroughTile icon="saved-locally" label={props.drafts ? w.t('create.draftsCount', { n: props.drafts }) : w.t('create.drafts')} compactIcon={[...w.t('create.drafts')].length > 8} onPress={props.onDrafts} testID="create-drafts-open" />
          )}
        </View>
      </View>
    </View>
  );
}

/** Tap to start and stop, or hold to record while pressed; the inner colour is the format's, a ring fills as the length is used. */
export function RecordButton(props: { colour: 'horizon' | 'connection' | 'brand' | 'pulse' | 'orbit'; recording: boolean; fraction: number; disabled: boolean; onPress: () => void; onHoldStart: () => void; onHoldEnd: () => void; modeName: string; used: number; length: number; label?: string; hint?: string; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const size = parts.camera.record;
  const r = (size - parts.camera.ring) / 2;
  const around = 2 * Math.PI * r;
  const fill = colors[props.colour].bright;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.recording ? w.t('create.stop') : (props.label ?? w.t('create.record', { name: props.modeName }))}
      accessibilityHint={props.hint ?? w.t('create.recordHint', { used: clock(props.used), length: clock(props.length) })}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      onLongPress={props.onHoldStart}
      onPressOut={props.onHoldEnd}
      delayLongPress={350}
      testID={props.testID ?? 'create-record'}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', opacity: props.disabled ? 0.5 : 1 }}
    >
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.45)" strokeWidth={parts.camera.ring} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={neutral.white}
          strokeWidth={parts.camera.ring}
          fill="none"
          strokeDasharray={`${around} ${around}`}
          strokeDashoffset={around * (1 - props.fraction)}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={{ width: props.recording ? parts.camera.recordInner / 2 : parts.camera.recordInner, height: props.recording ? parts.camera.recordInner / 2 : parts.camera.recordInner, borderRadius: props.recording ? radius.sm : radius.full, backgroundColor: fill }} />
    </Pressable>
  );
}

function ModeStrip({ mode, onMode, compact, disabled }: { mode: ModeId; onMode: (m: ModeId) => void; compact: boolean; disabled: boolean }) {
  const { w } = useApp();
  const cinema = useCinema();
  const { colors } = useTheme();
  const current = modeOf(mode);
  if (compact) {
    // Very little room (small phones, large text): the current mode with a step either side.
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: space.xs }} testID="create-modes">
        <RailButton icon="back" size={iconSize.md} disabled={disabled || mode === MODES[0]!.id} accessibilityLabel={w.t('create.modeBefore')} onPress={() => onMode(stepMode(mode, -1))} testID="create-mode-before" />
        <Text variant="label.control" color={cinema.ink} style={{ fontWeight: '700', flexShrink: 1 }} align="center" accessibilityLabel={w.t('create.modeNow', { name: current.name })}>{current.label}</Text>
        <RailButton icon="forward" size={iconSize.md} disabled={disabled || mode === MODES[MODES.length - 1]!.id} accessibilityLabel={w.t('create.modeAfter')} onPress={() => onMode(stepMode(mode, 1))} testID="create-mode-after" />
      </View>
    );
  }
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: parts.camera.modeGap, paddingVertical: space.xs, paddingHorizontal: space.sm, flexWrap: 'wrap' }} testID="create-modes">
      {MODES.map((m) => {
        const on = m.id === mode;
        return (
          <Pressable
            key={m.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on, disabled }}
            aria-selected={on}
            accessibilityLabel={m.name}
            disabled={disabled && !on}
            onPress={() => onMode(m.id)}
            testID={`create-mode-${m.id}`}
            style={{ minHeight: touchTarget.min, justifyContent: 'center', alignItems: 'center', gap: space.xxs }}
          >
            {/* YuhShi, the main thing, in slightly bolder and larger words (owner, 2026-12-09; parts.mainAction); never a button shape. */}
            <Text variant={m.id === 'yuhshi' ? parts.mainAction.label['label.control'] : 'label.control'} color={cinema.ink} style={[{ fontWeight: on || m.id === 'yuhshi' ? parts.mainAction.weight : '500', opacity: on || m.id === 'yuhshi' ? 1 : 0.85 }, parts.rail.textShadow]}>{m.label}</Text>
            <View style={{ width: space.xs, height: space.xs, borderRadius: radius.full, backgroundColor: on ? colors[MODE_COLOUR[m.id]].bright : 'transparent' }} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** A glass panel above the mode strip: scrolls when taller than the screen; its main button stays pinned. */
function Panel({ title, children, footer, testID }: { title: string; children: ReactNode; footer?: ReactNode; testID?: string }) {
  const cinema = useCinema();
  const { edge, compact } = useSpacing();
  return (
    <View style={{ paddingHorizontal: edge, paddingBottom: parts.keyboard.dock, flexShrink: 1, minHeight: 0, alignItems: 'center' }} testID={testID}>
      <View style={{ width: '100%', maxWidth: parts.camera.panelMaxWidth, flexShrink: 1, minHeight: 0, borderRadius: parts.camera.panelRadius, backgroundColor: cinema.glassSolid, borderWidth: 1, borderColor: cinema.glassBorder, overflow: 'hidden' }}>
        <KeyboardScroll style={{ flexShrink: 1 }} contentContainerStyle={{ padding: compact ? parts.compact.cardPadding : space.md, gap: space.md }}>
          <Text variant="heading.card" color={cinema.ink}>{title}</Text>
          {children}
        </KeyboardScroll>
        {footer ? <View style={{ padding: compact ? parts.compact.cardPadding : space.md, paddingTop: space.sm, gap: space.sm }}>{footer}</View> : null}
      </View>
    </View>
  );
}

let chosenCountry: string | null = null;
const countryListeners = new Set<(c: string | null) => void>();
function setChosenCountry(c: string | null) {
  chosenCountry = c;
  countryListeners.forEach((l) => l(c));
}
function useChosenCountry(): string | null {
  const [c, setC] = useState(chosenCountry);
  useEffect(() => {
    countryListeners.add(setC);
    return () => void countryListeners.delete(setC);
  }, []);
  return c;
}

function YuhShiPanel({ onCountry, onOpenScreen, country }: { onCountry: () => void; onOpenScreen: (id: 'world.yuhshi' | 'settings.age-check') => void; country: string | null }) {
  const { w, session, snap } = useApp();
  const cinema = useCinema();
  const chosen = useChosenCountry();
  const [topic, setTopic] = useState<string | null>(null);
  const [cameraOff, setCameraOff] = useState(false);
  const [asked, setAsked] = useState<'asked' | 'full' | null>(null);
  const ageFirst = snap.me && !snap.me.ageChecked;
  const open = canMeet(country);
  async function find() {
    const ok = await session.queue(
      'exchange.requested',
      newId('exchange'),
      { matching: 'surprise-me', ...(chosen ? { country: chosen } : {}), ...(topic ? { topic: topicName(topic) } : {}), ...(cameraOff ? { cameraOff: true } : {}) },
      'essential',
    );
    setAsked(ok ? 'asked' : 'full');
  }
  return (
    <Panel
      title={w.t('create.yuhshi.title')}
      testID="create-yuhshi"
      footer={
        asked === 'asked' ? (
          <>
            <Banner tone="success" icon="check" message={w.t('create.yuhshi.asked')} testID="create-yuhshi-asked" />
            <Button fullWidth variant="secondary" label={w.t('create.yuhshi.see')} onPress={() => onOpenScreen('world.yuhshi')} testID="create-yuhshi-see" />
          </>
        ) : ageFirst ? (
          <Banner tone="info" icon="safety" message={w.t('video.ageFirst')} action={{ label: w.t('age.title'), onPress: () => onOpenScreen('settings.age-check') }} testID="create-yuhshi-age" />
        ) : !open ? (
          <Banner tone="info" icon="world" message={w.t('create.yuhshi.notOpen')} testID="create-yuhshi-closed" />
        ) : (
          <>
            {asked === 'full' ? <Banner tone="error" icon="failed" message={w.t('yuhshi.full')} /> : null}
            <Button fullWidth icon="exchange" label={w.t('create.yuhshi.find')} onPress={() => void find()} testID="create-yuhshi-find" />
          </>
        )
      }
    >
      <View style={{ gap: space.sm }}>
        <Text variant="label.control" color={cinema.ink}>{w.t('create.yuhshi.where')}</Text>
        <Choice<'any' | 'choose'> order={{ fixed: 'pairs' }}
          label={w.t('create.yuhshi.where')}
          flush
          value={chosen ? 'choose' : 'any'}
          onChange={(v) => (v === 'any' ? setChosenCountry(null) : onCountry())}
          options={[
            { value: 'any', label: w.t('create.yuhshi.any') },
            { value: 'choose', label: chosen ? w.country(chosen) : w.t('create.yuhshi.choose'), hint: chosen ? w.t('create.yuhshi.change') : w.t('create.yuhshi.equal') },
          ]}
          testID="create-yuhshi-where"
        />
      </View>
      <TopicPicker value={topic} onChange={setTopic} testID="create-yuhshi-topic" />
      {topic ? <Text variant="meta.footnote" color={cinema.inkSoft} testID="create-yuhshi-tag">{w.t('create.yuhshi.addsTag', { tag: `#${hashtagOf(topic)}` })}</Text> : null}
      <Check flush label={w.t('create.yuhshi.cameraOff')} hint={w.t('create.yuhshi.cameraOffHint')} checked={cameraOff} onChange={setCameraOff} testID="create-yuhshi-camera-off" />
      <Text variant="meta.footnote" color={cinema.inkSoft}>{w.t('create.yuhshi.wait')}</Text>
    </Panel>
  );
}

type NowGate = 'ready' | 'age' | 'closed' | 'unknown';
const HOP_POLL = NOW_REGISTER.calls.signalPollMs;

function LivePanel({ onPeople, onMatched, onAge, onSchedule, onOpen, offline, note }: { /** A tapped ad opens its screen, and ＋ closes. */ onOpen: (id: string) => void; onPeople: (way: 'go' | 'group') => void; onMatched: (call: HopCallView, plus: boolean) => void; onAge: () => void; onSchedule: () => void; offline: boolean; note?: string | null }) {
  const { w, snap, session } = useApp();
  const cinema = useCinema();
  const [way, setWay] = useState<Way>('now');
  const [audience, setAudience] = useState<Audience>(C.live.defaultAudience as Audience);
  const [except, setExcept] = useState<string[]>([]);
  const [locked, setLocked] = useState<string | null>(null);
  // YuhPub (registers/pub.v1.json): the plan, the age check and the minutes left decide what Go live does.
  const [pubMe, setPubMe] = useState<PubMe | null>(null);
  const [replay, setReplay] = useState(false);
  const [starting, setStarting] = useState(false);
  const refreshPubMe = useCallback(() => session.api.get<PubMe>('/v1/pub/me').then((r) => r.ok && setPubMe(r.data)), [session]);
  useEffect(() => {
    if (way !== 'live' || offline) return;
    let on = true;
    void session.api.get<PubMe>('/v1/pub/me').then((r) => on && r.ok && setPubMe(r.data));
    return () => {
      on = false;
    };
  }, [way, offline, session]);
  const [important, setImportant] = useState(false);
  const [place, setPlace] = useState<string | null>(null);
  // Also live on: never ticked beforehand, chosen for each live.
  const [outside, setOutside] = useState<Chosen>(NOTHING);
  const goLive = async () => {
    if (!pubMe) return;
    if (waitsInApp('yuhpub')) return setLocked(`${w.t('phone.notHere')}. ${w.t('phone.notHereLine')}`);
    if (pubMe.live) return watchPub(pubMe.live);
    if (pubMe.plan !== 'ok') return setLocked(w.t('create.live.plus'));
    if (!pubMe.ageChecked) return onAge();
    setStarting(true);
    const r = await session.api.post<{ pub: { id: string } }>('/v1/pub', { audience, except, invited: [], keepReplay: replay, important: important && audience !== 'private', place });
    setStarting(false);
    if (r.ok) {
      // Every place says for itself, on the live's own sheet, whether it took it.
      if (audience === 'public' && chosenCount(outside)) void session.api.post(`/v1/pub/${r.data.pub.id}/outside`, outside);
      watchPub(r.data.pub.id);
    }
    else setLocked(r.kind === 'offline' ? w.t('create.live.offline') : (r.message ?? w.t('pub.chatFailed')));
  };
  // YuhHop (owner, 2026-12-10): its honest state, its choices and finding someone all stay inside this box; the
  // choices are asked every time, filled in from last time, and nothing connects before Meet someone now.
  const hop = useHopStatus(way === 'now' && !offline);
  const hopStatus = hop.status;
  const nowGate: NowGate = !hopStatus ? 'unknown' : !hopStatus.ageChecked ? 'age' : !hopStatus.open ? 'closed' : 'ready';
  const { wants, setWants, learning, setLearning, fit } = useHopChoices();
  useEffect(() => {
    if (hopStatus) fit(hopStatus);
  }, [hopStatus, fit]);
  const [finding, setFinding] = useState(false);
  const [hopNote, setHopNote] = useState<string | null>(null);
  // Free sees one short ad between matches, never before the first and never in a call (owner, 2026-12-09).
  const [matches, setMatches] = useState(0);
  const [ad, setAd] = useState(false);
  useEffect(() => {
    if (!finding) return;
    if (waitsInApp('yuhhop')) {
      setFinding(false);
      return setHopNote(`${w.t('phone.notHere')}. ${w.t('phone.notHereLine')}`);
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const r = await session.api.post<{ state: 'waiting' | 'matched'; call?: HopCallView }>('/v1/now/queue', { wants, learning });
      if (!live) return;
      if (!r.ok) {
        setFinding(false);
        return setHopNote(r.kind === 'offline' ? w.t('now.offline') : (r.message ?? w.t('now.failed')));
      }
      if (r.data.state === 'matched' && r.data.call) {
        setFinding(false);
        setMatches((n) => n + 1);
        return onMatched(r.data.call, hopStatus?.plus ?? false);
      }
      timer = setTimeout(() => void tick(), HOP_POLL);
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [finding, session, wants, learning, w, onMatched, hopStatus]);
  const stopFinding = () => {
    setFinding(false);
    void session.api.del('/v1/now/queue');
  };
  const weak = snap.connection === 'weak';
  const main =
    way === 'live' ? (
      pubMe && !pubMe.ageChecked && pubMe.plan === 'ok' ? (
        <Button fullWidth icon="safety" label={w.t('now.checkAge')} onPress={onAge} testID="create-live-age" />
      ) : (
        <Button fullWidth icon="live" label={w.t('create.live.go')} needs={[needOnline(w, offline ? 'offline' : 'online')]} disabled={!offline && (!pubMe || (pubMe.plan === 'ok' && !pubMe.live && (pubMe.minutesLeft <= 0 || !pubMe.roomsOpen)))} loading={starting} onPress={() => void goLive()} testID="create-live-go" />
      )
    ) : way === 'now' ? (
      // YuhHop (owner, 2026-12-09): the same flow as YuhGo, with someone new in another country.
      nowGate === 'age' && !offline ? (
        <Button fullWidth icon="safety" label={w.t('now.checkAge')} onPress={onAge} testID="create-live-now-age" />
      ) : nowGate === 'closed' && !offline ? (
        <Button fullWidth icon="time-capsule" label={w.t('create.live.nowClosed')} disabled onPress={() => undefined} testID="create-live-now-closed" />
      ) : (
        finding || ad ? (
          <Button fullWidth variant="secondary" icon="close" label={w.t('common.cancel')} onPress={() => { setAd(false); stopFinding(); }} testID="create-live-now-cancel" />
        ) : (
          <Button
            fullWidth
            icon="video"
            label={w.t('now.open')}
            needs={[needOnline(w, offline ? 'offline' : 'online'), needChoice(w, hopStatus)]}
            onPress={() => {
              setHopNote(null);
              if (hopStatus?.ads && matches > 0) setAd(true);
              else setFinding(true);
            }}
            testID="create-live-now"
          />
        )
      )
    ) : (
      <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="friends" label={w.t(way === 'go' ? 'create.live.choosePerson' : 'create.live.choosePeople')} onPress={() => onPeople(way === 'go' ? 'go' : 'group')} testID="create-live-people" />
    );
  return (
    <Panel
      title={w.t('create.live.title')}
      testID="create-live"
      footer={
        <>
          {offline ? <Banner tone="info" icon="offline" message={w.t('create.live.offline')} testID="create-live-offline" /> : null}
          {note && (way === 'go' || way === 'group') ? <Banner tone="info" icon="video" message={note} testID="create-live-call-note" /> : null}
          {locked ? <Banner tone="info" icon="lock" message={locked} testID="create-live-locked" /> : null}
          {main}
        </>
      }
    >
      <WayTiles
        value={way}
        onChange={(v) => {
          setWay(v);
          setLocked(null);
        }}
      />
      <Text variant="body.secondary" color={cinema.inkSoft} testID="create-live-way-hint">{w.t(way === 'now' ? 'create.live.nowHint' : way === 'live' ? 'create.live.everyoneHint' : way === 'go' ? 'create.live.goHint' : 'create.live.groupHint')}</Text>
      {/* The reason sits with the words above, so at large text the pinned button keeps room (owner, 2026-12-10). */}
      {way === 'now' && !offline && nowGate === 'age' ? <Banner tone="info" icon="safety" message={w.t('now.ageFirst')} testID="create-live-now-age-note" /> : null}
      {way === 'now' && !offline && nowGate === 'closed' ? <Banner tone="info" icon="time-capsule" message={w.t('now.notOpen')} testID="create-live-now-closed-note" /> : null}
      {way === 'now' && !offline && nowGate === 'ready' && hopStatus ? (
        ad ? (
          <BetweenAd
            nav={{ open: onOpen }}
            onDone={() => {
              setAd(false);
              setFinding(true);
            }}
          />
        ) : finding ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} accessibilityLiveRegion="polite" testID="create-live-now-finding">
            <Icon name="synced" size={iconSize.sm} color={cinema.ink} />
            <Text variant="body.primary" color={cinema.ink} style={{ flex: 1 }}>{w.t('now.finding')}</Text>
          </View>
        ) : (
          <HopChoices
            status={hopStatus}
            wants={wants}
            onWants={setWants}
            learning={learning}
            onLearning={setLearning}
            onGender={(g) => {
              hop.setStatus({ ...hopStatus, gender: g });
              void session.api.put('/v1/me/gender', { gender: g });
            }}
            onLocked={setHopNote}
            onStage
            safety={false}
            testID="create-live-now-choices"
          />
        )
      ) : null}
      {way === 'now' && hopNote ? <Banner tone="info" icon="lock" message={hopNote} testID="create-live-now-note" /> : null}
      {way === 'live' ? (
        <>
          <Text variant="label.control" color={cinema.ink}>{w.t('create.live.audience')}</Text>
          <Choice<Audience> order={{ fixed: 'scale' }}
            label={w.t('create.live.audience')}
            flush
            value={audience}
            onChange={setAudience}
            options={(['public', 'keepups', 'private'] as const).map((a) => ({ value: a, label: w.t(`create.live.audience.${a}` as WordKey), hint: w.t(`create.live.audience.${a}Hint` as WordKey) }))}
            testID="create-live-audience"
          />
          <ExceptButton chosen={except} onChange={setExcept} testID="create-live-except" />
          {pubMe?.plan === 'ok' && audience === 'public' ? <LiveElsewhereRow value={outside} onChange={setOutside} /> : null}
          {pubMe?.plan === 'ok' ? <Check label={w.t('pub.replay')} hint={w.t('pub.replayHint')} checked={replay} onChange={setReplay} testID="create-live-replay" flush /> : null}
          {pubMe?.plan === 'ok' ? <LivePlace value={place} onChange={setPlace} /> : null}
          {pubMe?.plan === 'ok' && audience !== 'private' ? <ImportantLive value={important} onChange={setImportant} /> : null}
          {pubMe?.plan === 'ok' ? (
            <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
              {/* A YuhPass Fam's minutes are the family's together; bought minutes carry on past the month (pub.v1.json hours). */}
              <Text variant="meta.footnote" color={cinema.ink} testID="create-live-minutes">{w.tn(pubMe.team ? 'pub.minutesTeam' : pubMe.shared ? 'pub.minutesShared' : 'pub.minutesLeftNow', pubMe.minutesLeft)}</Text>
              {pubMe.minutesLeft <= PUB.warnMinutesLeft ? <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} size="sm" variant="secondary" icon="live" label={w.t('pub.addHours')} onPress={() => void buy({ kind: 'hours', id: 'liveHours' }).then(() => void refreshPubMe())} testID="create-live-add-hours" /> : null}
            </View>
          ) : null}
          {pubMe?.plan === 'ok' && !pubMe.roomsOpen ? <Banner tone="info" icon="time-capsule" message={w.t('pub.serverOff')} testID="create-live-server-off" /> : null}
          {pubMe?.plan === 'ok' && !pubMe.ageChecked ? <Banner tone="info" icon="safety" message={w.t('pub.ageFirst')} testID="create-live-age-note" /> : null}
          <Text variant="meta.footnote" color={cinema.inkSoft}>{w.t('create.live.after')}</Text>
          <View style={{ flexDirection: 'row', gap: space.xs, alignItems: 'center' }} testID="create-live-connection">
            <Icon name={offline ? 'offline' : weak ? 'weak-connection' : 'synced'} size={iconSize.sm} color={cinema.ink} />
            <Text variant="meta.footnote" color={cinema.ink} style={{ flex: 1 }}>{w.t(offline ? 'create.live.connOffline' : weak ? 'create.live.connWeak' : 'create.live.connGood')}</Text>
          </View>
          <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} size="sm" variant="secondary" icon="time-capsule" label={w.t('create.live.schedule')} onPress={() => (pubMe?.plan === 'ok' ? onSchedule() : setLocked(w.t('create.live.plus')))} testID="create-live-schedule" />
        </>
      ) : (
        <Text variant="meta.footnote" color={cinema.inkSoft}>{w.t(way === 'now' ? 'create.live.nowSafety' : 'create.live.callsSafety')}</Text>
      )}
    </Panel>
  );
}

/**
 * How to go live, as the approved ＋ Create design (2026-12-09): one tile each with its icon, name and who it reaches;
 * Plus marked at the tile's top corner; the chosen tile outlined in Pulse coral. YuhHop first (owner, 2026-12-09:
 * "Now · Live · YuhGo · G-YuhGo"). Large text or a narrow panel turns the tiles into rows.
 */
const WAYS: { id: Way; icon: IconName; name: (w: { t: (k: WordKey) => string }) => string; who: WordKey; plus?: boolean }[] = [
  { id: 'now', icon: 'yuh-hop', name: () => 'YuhHop', who: 'create.live.whoNow' },
  { id: 'live', icon: 'yuh-pub', name: (w) => w.t('create.live.everyone'), who: 'create.live.whoLive', plus: true },
  { id: 'go', icon: 'yuh-go', name: () => 'YuhGo', who: 'create.live.whoGo' },
  { id: 'group', icon: 'g-yuh-go', name: () => 'G-YuhGo', who: 'create.live.whoGroup' },
];
function WayTiles({ value, onChange }: { value: Way; onChange: (v: Way) => void }) {
  const { w } = useApp();
  const cinema = useCinema();
  const { fontScale } = useWindowDimensions();
  const [inner, setInner] = useState(0);
  const rows = fontScale >= 1.3 || (inner > 0 && (inner - space.xs * 3) / 4 < TILE_MIN);
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={w.t('create.live.how')}
      onLayout={(e) => setInner(e.nativeEvent.layout.width)}
      style={{ flexDirection: rows ? 'column' : 'row', gap: space.xs }}
      testID="create-live-way"
    >
      {WAYS.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            accessibilityLabel={`${o.name(w)}. ${w.t(o.who)}${o.plus ? `. ${w.t('create.live.plusTag')}` : ''}`}
            onPress={() => onChange(o.id)}
            testID={`create-live-way-${o.id}`}
            style={{
              flex: rows ? undefined : 1,
              flexDirection: rows ? 'row' : 'column',
              alignItems: 'center',
              justifyContent: rows ? 'flex-start' : 'center',
              gap: rows ? space.sm : space.xxs,
              minHeight: rows ? touchTarget.comfortable : TILE_HEIGHT,
              paddingTop: rows ? space.sm : space.lg,
              paddingBottom: space.sm,
              paddingHorizontal: space.xs,
              borderRadius: radius.lg,
              borderWidth: on ? 2 : 1,
              borderColor: on ? brand.pulse : cinema.glassBorder,
              backgroundColor: on ? cinema.pulseGlass : cinema.glass,
            }}
          >
            <Icon name={o.icon} size={iconSize.sm} color={cinema.ink} />
            {/* Rows (large text): the name with who it reaches under it, the Plus mark at the end. */}
            <View style={rows ? { flex: 1, minWidth: 0 } : { alignItems: 'center' }}>
              <Text variant="label.control" color={cinema.ink} align={rows ? undefined : 'center'} style={{ fontWeight: '700' }}>{o.name(w)}</Text>
              <Text variant="meta.footnote" color={cinema.inkSoft} align={rows ? undefined : 'center'}>{w.t(o.who)}</Text>
            </View>
            {o.plus ? (
              <View style={rows ? { flexShrink: 0, borderRadius: radius.full, paddingHorizontal: space.xs, backgroundColor: cinema.ink } : { position: 'absolute', top: space.xxs, end: space.xxs, borderRadius: radius.full, paddingHorizontal: space.xs, backgroundColor: cinema.ink }}>
                <Text variant="meta.footnote" color={cinema.background} style={{ fontWeight: '700' }}>{w.t('create.live.plusTag')}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
const TILE_MIN = 70;
const TILE_HEIGHT = 84;

function UploadBody({ picked, postAs, onPostAs, onTrim }: { picked: Picked[]; postAs: RecordMode | null; onPostAs: (f: RecordMode) => void; onTrim: () => void }) {
  const { w } = useApp();
  const total = picked.reduce((n, p) => n + p.seconds, 0);
  const rows = (['glints', 'yarns', 'lessons'] as const).map((f) => ({ f, m: makes(f, total) }));
  const anyFits = rows.some((r) => postsNow(r.m));
  const say = (f: RecordMode, m: Makes): string => {
    switch (m.kind) {
      case 'one': return w.t('create.makes.one');
      case 'bits': return w.t('create.makes.bits', { n: m.n });
      case 'story': return w.t('create.makes.story', { n: m.n });
      case 'lesson': return w.t('create.makes.lesson');
      case 'steps': return w.t('create.makes.steps', { n: m.n });
      case 'too-short': return w.t('create.makes.tooShort', { time: clock(m.min) });
      case 'too-long': return w.t('create.makes.tooLong', { time: clock(m.max) });
    }
    return f;
  };
  return (
    <View style={{ gap: space.lg }}>
      <View testID="create-upload-list">
        {picked.map((p, i) => (
          <Row key={i} icon="video" title={w.t('create.upload.item', { n: i + 1 })} detail={clock(p.seconds)} testID={`create-upload-${i}`} />
        ))}
        <Text variant="body.secondary" tone="secondary" testID="create-upload-total">
          {picked.length > 1 ? w.t('create.upload.joined', { n: picked.length, time: clock(total) }) : w.t('create.upload.one', { time: clock(total) })}
        </Text>
      </View>
      <Text variant="label.control" tone="primary">{w.t('create.upload.postAs')}</Text>
      <Choice<RecordMode> order={{ fixed: 'amounts' }}
        label={w.t('create.upload.postAs')}
        layout="list"
        flush
        value={postAs}
        onChange={(f) => postsNow(makes(f, total)) && onPostAs(f)}
        options={rows.map((r) => ({ value: r.f, label: modeOf(r.f).name, hint: say(r.f, r.m) + (postsNow(r.m) ? '' : r.m.kind === 'story' || r.m.kind === 'steps' || r.m.kind === 'lesson' ? ` ${w.t('create.makes.soon')}` : '') }))}
        testID="create-upload-post-as"
      />
      {!anyFits ? (
        picked.length === 1 && videoEditorAvailable() ? (
          <Banner tone="info" icon="edit" message={w.t('create.upload.noFit')} action={{ label: w.t('create.upload.trim'), onPress: onTrim }} testID="create-upload-trim" />
        ) : (
          <Banner tone="info" icon="edit" message={w.t('create.upload.noFitPhone')} testID="create-upload-trim" />
        )
      ) : null}
    </View>
  );
}

function CountrySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { w } = useApp();
  const [query, setQuery] = useState('');
  const all = useMemo(() => countriesAlphabetical(w.lang).map((c) => ({ ...c, name: w.country(c.code) })), [w]);
  const found = useMemo(() => findCountries(all, query), [all, query]);
  return (
    <AppSheet open={open} title={w.t('create.yuhshi.choose')} onClose={onClose} testID="create-country">
      <View style={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary">{w.t('create.yuhshi.equal')}</Text>
        {/* The search and its countries are one group: they show under it above the keyboard (rule "keyboard"). */}
        <KeyboardGroup style={{ gap: space.md }}>
        <TextField label={w.t('countries.search')} value={query} onChangeText={setQuery} testID="create-country-find" />
        <View>
          {found.map((c) => (
            <Row
              key={c.code}
              leading={<Flag code={c.code} />}
              title={c.name}
              onPress={() => {
                setChosenCountry(c.code);
                onClose();
              }}
              testID={`create-country-${c.code}`}
            />
          ))}
        </View>
        </KeyboardGroup>
      </View>
    </AppSheet>
  );
}

function PeopleSheet({ first, open, way, onClose, onCall, onRoom, onWrite }: { /** Opened from someone's profile: the question before ringing is about them. */ first?: string | undefined; /** YuhChat instead of a call. */ onWrite: (userId: string) => void; open: boolean; way: 'go' | 'group'; onClose: () => void; onCall: (call: HopCallView) => void; onRoom: (room: RoomView) => void }) {
  const { w, session } = useApp();
  const [people, setPeople] = useState<KeptPerson[] | null>(null);
  const [calling, setCalling] = useState<string | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [noPeople, setNoPeople] = useState(false);
  // Before it rings: the time there when it is night, and why, only if they want to say it (registers/calls.v1.json incoming).
  const [asking, setAsking] = useState<KeptPerson | null>(null);
  const [about, setAbout] = useState<CallAbout | null>(null);
  const read = useCallback(() => {
    if (!open) return;
    setPeople(null);
    setNote(null);
    setChosen([]);
    setAsking(null);
    setAbout(null);
    setNoPeople(false);
    // YuhGo and G-YuhGo ring only people who keep up with you too (registers/calls.v1.json).
    void session.api.get<{ people: KeptPerson[] }>('/v1/go/people').then((r) => {
      if (!r.ok) return setNoPeople(true);
      setPeople(r.data.people);
      if (first && way === 'go') setAsking(r.data.people.find((p) => p.userId === first) ?? null);
    });
  }, [open, way, session, first]);
  useEffect(read, [read]);
  const failed = (r: { kind: string; status: number; message: string | null }, name: string) =>
    setNote(r.kind === 'offline' ? w.t('create.live.offline') : r.status === 409 ? w.t('go.busy', { name }) : r.status === 403 ? (r.message ?? w.t('go.notMutual')) : (r.message ?? w.t('now.failed')));
  const ring = async (p: KeptPerson) => {
    setCalling(p.userId);
    setNote(null);
    const r = await session.api.post<{ call: HopCallView }>('/v1/go/calls', { to: p.userId, ...(about ? { about } : {}) });
    setCalling(null);
    // Only a call that really came back opens; anything else says it couldn't start, never a blank screen.
    if (r.ok && r.data.call) return onCall(r.data.call);
    if (r.ok) return setNote(w.t('now.failed'));
    failed(r, nameOf(p));
  };
  // G-YuhGo: everyone ticked is rung at once; you are in the room straight away.
  const ringGroup = async () => {
    setCalling('group');
    setNote(null);
    const r = await session.api.post<{ room: RoomView; away?: string[] }>('/v1/go/rooms', { people: chosen, ...(about ? { about } : {}) });
    setCalling(null);
    if (r.ok && r.data.room) {
      // Someone became unavailable meanwhile: the call says who isn't rung.
      if (r.data.away?.length) sayLeftOut(r.data.room.id, r.data.away.map((id) => nameOf(people?.find((p) => p.userId === id))));
      return onRoom(r.data.room);
    }
    if (r.ok) return setNote(w.t('now.failed'));
    failed(r, chosen.length === 1 ? nameOf(people?.find((p) => p.userId === chosen[0])) : w.t('group.everyone'));
  };
  const toggle = (id: string, on: boolean) => setChosen((c) => (on ? (c.length < GROUP_MAX_CHOSEN && !c.includes(id) ? [...c, id] : c) : c.filter((x) => x !== id)));
  const nameOf = (p: KeptPerson | undefined) => p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone'));
  const full = chosen.length >= GROUP_MAX_CHOSEN;
  const why = (
    <View style={{ gap: space.sm }}>
      <Text variant="label.control" aria-hidden>{w.t('go.why')}</Text>
      <View role="group" aria-label={w.t('go.why')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {CALL_ABOUT.map((a) => <Button key={a} size="sm" variant="secondary" selected={about === a} label={w.t(`ring.about.${a}`)} onPress={() => setAbout(about === a ? null : a)} testID={`go-about-${a}`} />)}
      </View>
    </View>
  );
  if (asking) {
    const name = nameOf(asking);
    const night = nightIn(asking.country, new Date());
    return (
      <AppSheet open={open} title={w.t('go.askTitle', { name })} onClose={onClose} testID="go-ask">
        <View style={{ gap: space.lg }}>
          {note ? <Banner tone="info" icon="video" message={note} testID="create-people-note" /> : null}
          {night && asking.country ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }} testID="go-ask-night">
              <Flag code={asking.country} size={iconSize.md} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="label.control">{w.t('go.askNight', { time: new Intl.DateTimeFormat(w.lang, { timeStyle: 'short', timeZone: night }).format(new Date()), country: w.country(asking.country) })}</Text>
                <Text variant="body.secondary" tone="secondary">{w.t('go.askNightLine')}</Text>
              </View>
            </View>
          ) : null}
          {why}
          <View style={{ gap: space.sm }}>
            <Button fullWidth icon="call" label={w.t('go.call')} accessibilityLabel={w.t('go.callLabel', { name })} loading={calling === asking.userId} disabled={calling !== null} onPress={() => void ring(asking)} testID="go-call-now" />
            <Button fullWidth variant="secondary" icon="yuh-chat" label={w.t('go.write')} onPress={() => { onClose(); onWrite(asking.userId); }} testID="go-write" />
            <Button fullWidth variant="ghost" label={w.t('go.backToPeople')} onPress={() => { setAsking(null); setNote(null); }} testID="go-ask-back" />
          </View>
          <Text variant="meta.footnote" tone="secondary">{w.t('create.live.callsSafety')}</Text>
        </View>
      </AppSheet>
    );
  }
  return (
    <AppSheet open={open} title={w.t(way === 'go' ? 'create.live.choosePerson' : 'create.live.choosePeople')} onClose={onClose} testID="create-people">
      <View style={{ gap: space.md }}>
        {way === 'group' ? <Text variant="body.secondary" tone="secondary" testID="create-people-limit">{w.tn('group.chooseUpTo', GROUP_MAX_CHOSEN)}</Text> : null}
        {note ? <Banner tone="info" icon="video" message={note} testID="create-people-note" /> : null}
        {people === null ? noPeople ? <CouldntLoad onRetry={read} testID="create-people-problem" /> : null : people.length ? (
          <View>
            {people.map((p) =>
              way === 'go' ? (
                <Row
                  key={p.userId}
                  icon="video"
                  title={nameOf(p)}
                  detail={p.away ? w.t('go.awayNow') : p.country ? w.country(p.country) : undefined}
                  trailing={p.away ? <Button size="sm" variant="secondary" icon="yuh-chat" label={w.t('go.write')} onPress={() => { onClose(); onWrite(p.userId); }} testID={`go-write-${p.userId}`} /> : <Button size="sm" icon="video" label={w.t('go.call')} accessibilityLabel={w.t('go.callLabel', { name: nameOf(p) })} loading={calling === p.userId} disabled={calling !== null} onPress={() => { setNote(null); setAsking(p); }} testID={`go-call-${p.userId}`} />}
                  testID={`create-person-${p.userId}`}
                />
              ) : p.away ? (
                <Row key={p.userId} flush icon="timer" title={nameOf(p)} detail={w.t('go.awayNow')} trailing={<Button size="sm" variant="secondary" icon="yuh-chat" label={w.t('go.write')} onPress={() => { onClose(); onWrite(p.userId); }} testID={`go-write-${p.userId}`} />} testID={`group-away-${p.userId}`} />
              ) : (
                <Check
                  key={p.userId}
                  label={nameOf(p)}
                  hint={p.country ? w.country(p.country) : undefined}
                  checked={chosen.includes(p.userId)}
                  onChange={(on) => (on && full ? setNote(w.tn('group.full', GROUP_MAX_CHOSEN)) : toggle(p.userId, on))}
                  testID={`group-choose-${p.userId}`}
                  flush
                />
              ),
            )}
          </View>
        ) : (
          <Text variant="body.secondary" tone="secondary" testID="create-people-nobody">{w.t('create.live.nobodyMutual')}</Text>
        )}
        {way === 'group' && chosen.length ? why : null}
        {way === 'group' && people?.length ? (
          // A form's main button keeps its fill (rule 30).
          <Button
            fullWidth
            icon="video"
            label={chosen.length ? w.tn('group.callPeople', chosen.length) : w.t('group.chooseFirst')}
            disabled={calling !== null}
            needs={[needChoice(w, chosen.length)]}
            loading={calling === 'group'}
            onPress={() => void ringGroup()}
            testID="group-call-start"
          />
        ) : null}
        <Text variant="meta.footnote" tone="secondary">{w.t('create.live.callsSafety')}</Text>
      </View>
    </AppSheet>
  );
}
