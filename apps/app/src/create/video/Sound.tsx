import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Platform, View } from 'react-native';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState, RecordingPresets } from 'expo-audio';
import type { WordKey } from '@yuhshi/i18n';
import { create } from '@yuhshi/registers';
import { findMatches } from '@yuhshi/registers/find';
import { acceptFor, media, pickedOk } from '@yuhshi/registers/media';
import { music, trackLine } from '@yuhshi/registers/music';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, ChipTabs, Icon, IconButton, KeyboardGroup, Row, Skeleton, Slider, Text, TextField, useTheme } from '@yuhshi/ui';
import { useApp } from '../../context';
import { isolate } from '../../text-breaks';
import { mayStart } from '../../permissions';
import { pickSoundFile, watchChooser } from '../../pick-file';
import { AppSheet } from '../../components/AppSheet';
import { clampVolume, DUCK, isQuiet, FADE_IN_SECONDS, FADE_OUT_SECONDS, playLength, preciseClock, type AddedSound, type PartnerUse, type VideoEdit } from './timeline';

/**
 * Sound in the video editor (owner, 2026-12-09): Mute in one tap, an added sound from YuhShi's music library, a sound
 * file from the phone or your own voice, and one volume slider for each sound (0% to 200%, centre mark at 100%,
 * double tap resets). The mix plays as you slide. Library tracks are YuhShi's own (scripts/create/music.py), cleared
 * for saving and sharing out.
 */
const V = create.editor.video;
const VOL = V.volume;
export const LIBRARY = V.library.tracks;
export type TrackId = (typeof LIBRARY)[number]['id'];

export const libraryUrl = (id: string) => `${V.library.web}${id}.m4a`;
export const trackName = (w: { t: (k: WordKey) => string }, id: string) => w.t(`videoEditor.track.${id}` as WordKey);
export const isTrack = (id: string): id is TrackId => LIBRARY.some((t) => t.id === id);

/** An added library track, as the edit keeps it. */
export function libraryTrack(id: TrackId): AddedSound {
  // Library tracks loop to the video's end, so they fade in and out by default (owner's follow-up, 2026-12-18).
  return { kind: 'library', id, name: id, seconds: V.library.seconds, volume: 1, fadeIn: true, fadeOut: true };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** How long a sound file lasts, read in the browser; null when it can't be read. */
async function soundSeconds(blob: Blob): Promise<number | null> {
  if (typeof window === 'undefined') return null;
  const AC = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    return buf.duration;
  } catch {
    return null;
  } finally {
    void ctx.close().catch(() => undefined);
  }
}

/**
 * The editor's preview sound: the hidden player's own sound and the added sound, each through its own volume, so
 * 200% is heard as 200% and the mix follows the sliders at once. The added sound follows the edited video's time;
 * library tracks loop, as they do in the saved video.
 */
export function usePreviewMix(video: RefObject<HTMLVideoElement | null>, e: VideoEdit | null, addedUrl: string | null, playing: boolean, out: number, quiet: boolean) {
  const loop = e?.added?.kind === 'library';
  const graph = useRef<{ ctx: AudioContext; own: GainNode; extra: GainNode; meter: AnalyserNode; audio: HTMLAudioElement; url: string | null } | null>(null);
  useEffect(() => {
    if (!playing || graph.current || !video.current || Platform.OS !== 'web') return;
    const AC = (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!AC) return;
    try {
      const ctx = new AC();
      const own = ctx.createGain();
      ctx.createMediaElementSource(video.current).connect(own).connect(ctx.destination);
      const audio = new Audio();
      audio.preload = 'auto';
      const extra = ctx.createGain();
      // A meter on the added sound before its gain, so ducking hears the voice even while it fades.
      const meter = ctx.createAnalyser();
      meter.fftSize = 1024;
      const source = ctx.createMediaElementSource(audio);
      source.connect(meter);
      source.connect(extra).connect(ctx.destination);
      graph.current = { ctx, own, extra, meter, audio, url: null };
    } catch {
      graph.current = null;
    }
  }, [playing, video]);
  useEffect(
    () => () => {
      const g = graph.current;
      if (!g) return;
      g.audio.pause();
      g.audio.removeAttribute('src');
      void g.ctx.close().catch(() => undefined);
      graph.current = null;
    },
    [],
  );
  // Volumes: through the graph when it is there, otherwise the player's own (100% at most).
  useEffect(() => {
    const v = video.current;
    if (!e || !v) return;
    // Silenced parts of the original (the copyright check's fixes) are heard silent here too.
    const ownLevel = quiet || !e.sound || isQuiet(e, video.current?.currentTime ?? 0) ? 0 : e.volume;
    const g = graph.current;
    if (g) {
      v.muted = false;
      // Fades and voice-over ducking as the saved video will have them (mixSound), smoothed so nothing clicks.
      const a = e.added;
      const end = a ? (loop ? playLength(e) : Math.min(playLength(e), a.seconds)) : 0;
      let fade = 1;
      if (a?.fadeIn) fade = Math.min(fade, out / FADE_IN_SECONDS);
      if (a?.fadeOut) fade = Math.min(fade, (end - out) / FADE_OUT_SECONDS);
      fade = Math.max(0, Math.min(1, fade));
      let duck = 1;
      if (a?.duck && !g.audio.paused) {
        const buf = new Float32Array(g.meter.fftSize);
        g.meter.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((n, x) => n + x * x, 0) / buf.length);
        if (rms > DUCK.threshold) duck = DUCK.level;
      }
      const t = g.ctx.currentTime;
      g.own.gain.setTargetAtTime(ownLevel * duck, t, duck < 1 ? DUCK.attackSeconds / 3 : DUCK.releaseSeconds / 3);
      g.extra.gain.setTargetAtTime(quiet || !a ? 0 : a.volume * fade, t, 0.05);
    } else {
      v.muted = ownLevel === 0;
      v.volume = Math.min(1, ownLevel);
    }
  });
  // The added sound plays along with the edited video's time, and stops at its own end.
  useEffect(() => {
    const g = graph.current;
    if (!g) return;
    if (g.url !== addedUrl) {
      g.url = addedUrl;
      if (addedUrl) g.audio.src = addedUrl;
      else g.audio.removeAttribute('src');
    }
    g.audio.loop = loop;
    if (g.ctx.state === 'suspended' && playing) void g.ctx.resume().catch(() => undefined);
    const d = g.audio.duration;
    if (!addedUrl || !playing || quiet || (!loop && Number.isFinite(d) && out >= d)) {
      if (!g.audio.paused) g.audio.pause();
      return;
    }
    const want = loop && Number.isFinite(d) && d > 0 ? out % d : out;
    if (Math.abs(g.audio.currentTime - want) > 0.2) g.audio.currentTime = want;
    if (g.audio.paused) void g.audio.play().catch(() => undefined);
  }, [addedUrl, playing, out, quiet, loop]);
}

/** What Add sound hands back: one of YuhShi's own tracks, or a partner's track ready to use. */
export type MusicChoice = { kind: 'library'; id: TrackId } | { kind: 'partner'; track: PartnerUse };
export const choiceKey = (c: MusicChoice | null) => (!c ? null : c.kind === 'library' ? c.id : c.track.key);
export const choiceUrl = (c: MusicChoice) => (c.kind === 'library' ? libraryUrl(c.id) : c.track.file);
export const choiceName = (w: { t: (k: WordKey) => string; lang: string }, c: MusicChoice) => (c.kind === 'library' ? trackName(w, c.id) : trackLine(c.track, w.lang));

/** A partner track as it is added to a video: it plays to its own end, fading in and out like YuhShi's own. */
export function partnerTrack(t: PartnerUse): AddedSound {
  return { kind: 'partner', id: t.key, name: t.title, seconds: t.seconds, volume: 1, fadeIn: true, fadeOut: true, track: t };
}
export const addedFor = (c: MusicChoice): AddedSound => (c.kind === 'library' ? libraryTrack(c.id) : partnerTrack(c.track));

type Listed = { key: string; source: PartnerUse['source']; title: string; artists: string[]; seconds: number; mood: string | null; explicit: boolean };
type Source = { id: PartnerUse['source']; credit: string; tracks: Listed[]; more: boolean; available: boolean };
const MOODS = music.moods;
const M = music;
const clock = (s: number) => preciseClock(s).replace(/\.\d$/, '');

/** Plays a partner's HLS stream: the browser's own player where it can (Safari, iPhone), else hls.js, loaded only now. */
async function playStream(p: HTMLAudioElement, url: string, kind: 'hls' | 'file', hls: { current: { destroy(): void } | null }) {
  hls.current?.destroy();
  hls.current = null;
  if (kind === 'file' || p.canPlayType('application/vnd.apple.mpegurl')) {
    p.src = url;
    return p.play();
  }
  const { default: Hls } = await import('hls.js');
  if (!Hls.isSupported()) throw new Error('no HLS');
  const h = new Hls({ enableWorker: true, maxBufferLength: 20 });
  hls.current = h;
  h.loadSource(url);
  h.attachMedia(p);
  return p.play();
}

/**
 * The music library (registers/music.v1.json): YuhShi's own tracks first, then each partner that is switched on, under
 * its own name. Search finds a track from the start of a word; the moods narrow every list. Tap a track to hear it, the
 * row to use it. Shared by the editor and the ＋ camera's Add sound.
 */
export function MusicLibrary({ open, title, chosen, note, onClose, onChoose, onRemove, testID }: { open: boolean; title?: string; chosen: string | null; note?: string; onClose: () => void; onChoose: (c: MusicChoice) => void; onRemove?: () => void; testID: string }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const offline = snap.connection === 'offline';
  const [hearing, setHearing] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const [mood, setMood] = useState<string | null>(null);
  // One source at a time (YuhMarket's two rows of chips): YuhShi's own, then each partner that is on.
  const [src, setSrc] = useState<'yuhshi' | PartnerUse['source']>('yuhshi');
  const [sources, setSources] = useState<Source[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [again, setAgain] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const hls = useRef<{ destroy(): void } | null>(null);
  const stop = () => {
    player.current?.pause();
    hls.current?.destroy();
    hls.current = null;
    setHearing(null);
  };
  useEffect(() => {
    if (!open) stop();
  }, [open]);
  useEffect(() => () => stop(), []);

  // The partners' lists: asked again a moment after typing stops, and at once for a mood.
  const q = term.replace(/\s+/g, ' ').trim();
  useEffect(() => {
    if (!open || offline) return;
    let live = true;
    setFailed(false);
    const t = setTimeout(() => {
      void session.api.get<{ sources: Source[] }>(`/v1/music?page=${page}${q ? `&term=${encodeURIComponent(q)}` : ''}${mood ? `&mood=${mood}` : ''}`).then((r) => {
        if (!live) return;
        if (!r.ok) return setFailed(r.kind !== 'offline');
        setSources((was) => (page > 1 && was ? r.data.sources.map((s) => ({ ...s, tracks: [...(was.find((x) => x.id === s.id)?.tracks ?? []), ...s.tracks] })) : r.data.sources));
      });
    }, q ? 350 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open, offline, q, mood, page, again, session]);
  useEffect(() => setPage(1), [q, mood]);

  const own = useMemo(() => {
    const byMood = LIBRARY.filter((t) => !mood || t.mood === mood);
    return q ? findMatches(byMood, q, { name: (t) => trackName(w, t.id), also: (t) => [w.t(`videoEditor.mood.${t.mood}` as WordKey)] }) : byMood;
  }, [q, mood, w]);

  const audioFor = () => {
    if (!player.current) {
      player.current = new Audio();
      player.current.onended = () => setHearing(null);
    }
    return player.current;
  };
  const hearOwn = (id: string) => {
    if (Platform.OS !== 'web' || typeof Audio === 'undefined') return;
    if (hearing === id) return stop();
    const p = audioFor();
    hls.current?.destroy();
    hls.current = null;
    p.src = libraryUrl(id);
    void p.play().catch(() => setHearing(null));
    setHearing(id);
  };
  const hearPartner = async (t: Listed) => {
    if (Platform.OS !== 'web' || typeof Audio === 'undefined') return;
    if (hearing === t.key) return stop();
    setProblem(null);
    setHearing(t.key);
    const r = await session.api.post<{ url: string; stream: 'hls' | 'file' }>(`/v1/music/${encodeURIComponent(t.key)}/hear`);
    if (!r.ok) {
      setHearing(null);
      return setProblem(r.kind === 'offline' ? w.t('music.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    }
    await playStream(audioFor(), r.data.url, r.data.stream, hls).catch(() => {
      setHearing(null);
      setProblem(w.t('music.cantHear'));
    });
  };
  const usePartner = async (t: Listed) => {
    stop();
    setProblem(null);
    setBusy(t.key);
    const r = await session.api.post<{ track: Listed; credit: string; file: string }>(`/v1/music/${encodeURIComponent(t.key)}/use`);
    setBusy(null);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('music.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    const x = r.data.track;
    onChoose({ kind: 'partner', track: { key: x.key, source: x.source, title: x.title, artists: x.artists, seconds: x.seconds, credit: r.data.credit, file: r.data.file } });
  };

  const tick = (on: boolean, name: string) => ({ trailing: on ? <Icon name="check" color={colors.brand.fill} /> : undefined, accessibilityLabel: on ? `${name}, ${w.t('videoEditor.chosenTrack')}` : undefined });
  const moodTabs = useMemo(() => {
    const c = new Intl.Collator(w.lang);
    return MOODS.map((m) => ({ value: m, label: w.t(`videoEditor.mood.${m}` as WordKey) })).sort((a, b) => c.compare(a.label, b.label));
  }, [w]);
  const listed = (sources ?? []).filter((s) => s.available || s.tracks.length);
  const srcTabs = [{ value: 'yuhshi' as const, label: w.t('music.fromYuhShi') }, ...listed.map((s) => ({ value: s.id, label: M.sources[s.id].name }))];
  const tab = srcTabs.some((t) => t.value === src) ? src : 'yuhshi';
  const shown = tab === 'yuhshi' ? [] : listed.filter((s) => s.id === tab);
  const nothing = tab === 'yuhshi' ? own.length === 0 : (sources !== null && !failed && shown.every((s) => s.tracks.length === 0));

  return (
    <AppSheet open={open} title={title ?? w.t('videoEditor.libraryTitle')} onClose={onClose} testID={testID}>
      <KeyboardGroup style={{ gap: space.sm }}>
        <TextField label={w.t('music.search')} value={term} onChangeText={setTerm} autoCorrect={false} autoCapitalize="none" returnKeyType="search" accessibilityHint={w.t('music.searchHint')} testID={`${testID}-search`} />
        {srcTabs.length > 1 ? <ChipTabs label={w.t('music.sources')} tabs={srcTabs} value={tab} onChange={(v) => v && setSrc(v)} testID={`${testID}-sources`} /> : null}
        <ChipTabs label={w.t('music.moods')} tabs={moodTabs} value={mood} onChange={setMood} quiet={srcTabs.length > 1} testID={`${testID}-moods`} />
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID={`${testID}-problem`} /> : null}

        {tab === 'yuhshi' && own.length ? (
          <View>
            <Text variant="label.control" tone="secondary" accessibilityRole="header" style={{ paddingBlock: space.xs }} testID={`${testID}-own-title`}>{w.t('music.fromYuhShi')}</Text>
            {own.map((t) => (
              <Row
                key={t.id}
                title={trackName(w, t.id)}
                detail={`${w.t(`videoEditor.mood.${t.mood}` as WordKey)} · ${clock(V.library.seconds)}`}
                {...tick(chosen === t.id, trackName(w, t.id))}
                leading={<IconButton icon={hearing === t.id ? 'pause' : 'play'} accessibilityLabel={w.t(hearing === t.id ? 'videoEditor.stopHearing' : 'videoEditor.hear', { name: trackName(w, t.id) })} onPress={() => hearOwn(t.id)} testID={`${testID}-hear-${t.id}`} />}
                onPress={() => {
                  stop();
                  onChoose({ kind: 'library', id: t.id });
                }}
                accessibilityHint={w.t('videoEditor.useTrack')}
                testID={`${testID}-${t.id}`}
              />
            ))}
          </View>
        ) : null}

        {tab === 'yuhshi' && !offline && !failed ? null : offline ? (
          <Text variant="meta.footnote" tone="secondary" testID={`${testID}-offline`}>{w.t('music.offline')}</Text>
        ) : failed ? (
          <Banner tone="warning" icon="failed" message={w.t('music.couldntLoad')} action={{ label: w.t('music.tryAgain'), onPress: () => setAgain((n) => n + 1) }} testID={`${testID}-failed`} />
        ) : sources === null ? (
          <Skeleton shape="list" rows={3} />
        ) : (
          shown.map((s) => (
            <View key={s.id} testID={`${testID}-source-${s.id}`}>
              <Text variant="label.control" tone="secondary" accessibilityRole="header" style={{ paddingBlock: space.xs }} testID={`${testID}-credit-${s.id}`}>{w.t(`music.credit.${s.id}` as WordKey)}</Text>
              {s.tracks.map((t) => {
                const name = trackLine(t, w.lang);
                return (
                  <Row
                    key={t.key}
                    title={isolate(t.title)}
                    detail={[t.artists.length ? isolate(new Intl.ListFormat(w.lang, { style: 'short' }).format(t.artists)) : null, t.explicit ? w.t('music.explicit') : null, clock(t.seconds)].filter(Boolean).join(' · ')}
                    {...tick(chosen === t.key, name)}
                    leading={<IconButton icon={hearing === t.key ? 'pause' : 'play'} accessibilityLabel={w.t(hearing === t.key ? 'videoEditor.stopHearing' : 'videoEditor.hear', { name })} onPress={() => void hearPartner(t)} testID={`${testID}-hear-${t.key}`} />}
                    onPress={busy ? undefined : () => void usePartner(t)}
                    accessibilityHint={w.t('videoEditor.useTrack')}
                    testID={`${testID}-${t.key}`}
                  />
                );
              })}
              {s.more ? <Button size="sm" variant="ghost" label={w.t('music.more')} onPress={() => setPage((n) => n + 1)} testID={`${testID}-more-${s.id}`} /> : null}
            </View>
          ))
        )}

        {nothing && !failed ? <Text variant="body.secondary" tone="secondary" testID={`${testID}-nomatch`}>{w.t('music.none')}</Text> : null}
        {onRemove ? <Row title={w.t('videoEditor.noSound')} icon="sound-off" onPress={onRemove} testID={`${testID}-none`} /> : null}
        <Text variant="meta.footnote" tone="secondary" style={{ marginTop: space.sm }}>{note ?? w.t(tab === 'yuhshi' ? 'videoEditor.libraryNote' : 'music.partnerNote')}</Text>
      </KeyboardGroup>
    </AppSheet>
  );
}

type Props = {
  edit: VideoEdit;
  set: (patch: Partial<VideoEdit>) => void;
  /** Starts the preview playing, so a change is heard at once. */
  audition: () => void;
  /** Keeps the bytes of a chosen file or recording; returns its id. */
  keep: (blob: Blob) => string;
  /** Voice-over: the video plays muted from the start while the person speaks. */
  onRecording: (on: boolean) => void;
  /** Seconds of the edited video. */
  length: number;
};

export function SoundPanel({ edit, set, audition, keep, onRecording, length }: Props) {
  const { w } = useApp();
  const [library, setLibrary] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 200);
  const recording = state.isRecording;
  const said = state.durationMillis / 1000;

  async function fromPhone() {
    setNote(null);
    const stop = Platform.OS === 'web' ? watchChooser(() => setNote(w.t('comments.filesBlocked'))) : () => {};
    const file = await pickSoundFile(acceptFor('audioFile')).catch(() => null);
    stop();
    if (!file) return;
    const kind = media.kinds.audioFile;
    if (!pickedOk('audioFile', file)) return setNote(w.t('videoEditor.soundWrongType'));
    if (file.size > kind.pickedMaxBytes) return setNote(w.t('videoEditor.soundTooBig', { mb: Math.round(kind.pickedMaxBytes / 1048576) }));
    const seconds = await soundSeconds(file.blob);
    if (seconds === null) return setNote(w.t('videoEditor.soundUnreadable'));
    if (seconds > kind.maxSeconds + 0.5) return setNote(w.t('videoEditor.soundTooLong', { minutes: Math.round(kind.maxSeconds / 60) }));
    const id = keep(file.blob);
    set({ added: { kind: 'phone', id, name: file.name ?? '', seconds, volume: 1, fadeOut: true } });
    audition();
  }

  async function startVoice() {
    setNote(null);
    try {
      if (!(await mayStart('voice')) || !(await requestRecordingPermissionsAsync()).granted) return setNote(w.t('videoEditor.micNeeded'));
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      onRecording(true);
      recorder.record();
    } catch {
      onRecording(false);
      setNote(w.t('videoEditor.micNeeded'));
    }
  }
  async function stopVoice() {
    await recorder.stop().catch(() => undefined);
    onRecording(false);
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    if (!recorder.uri) return;
    try {
      const blob = await (await fetch(recorder.uri)).blob();
      const id = keep(blob);
      // A voice-over keeps the video's own sound and lowers it while you speak (ducking), the way editors do.
      set({ added: { kind: 'voice', id, name: '', seconds: said, volume: 1, duck: true } });
    } catch {
      setNote(w.t('videoEditor.soundUnreadable'));
    }
  }
  // A voice-over ends with the video.
  useEffect(() => {
    if (recording && said >= Math.min(length, V.addedSound.voice.maxSeconds)) void stopVoice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [said, recording]);

  const a = edit.added;
  const addedTitle = !a ? '' : a.kind === 'library' ? trackName(w, a.id) : a.kind === 'partner' && a.track ? a.track.title : a.kind === 'voice' ? w.t('videoEditor.yourVoice') : a.name || w.t('videoEditor.soundFile');
  return (
    <View style={{ gap: space.md }}>
      <Slider
        label={w.t('videoEditor.ownVolume')}
        value={edit.sound ? edit.volume : 0}
        min={VOL.min}
        max={VOL.max}
        step={VOL.step}
        centre={VOL.centre}
        format={(v) => (edit.sound ? pct(v) : w.t('videoEditor.muted'))}
        onChange={(v) => {
          set({ volume: clampVolume(v), sound: v > 0 });
          audition();
        }}
        accessibilityHint={w.t('videoEditor.volumeHint')}
        testID="video-volume-own"
      />
      {a ? (
        <View style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Icon name={a.kind === 'voice' ? 'audio' : 'music'} />
            <View style={{ flex: 1, gap: space.xxs }}>
              <Text variant="body.primary" testID="video-added-name">{addedTitle}</Text>
              {a.kind === 'partner' && a.track ? <Text variant="meta.footnote" tone="secondary" testID="video-added-by">{[a.track.artists.length ? isolate(new Intl.ListFormat(w.lang, { style: 'short' }).format(a.track.artists)) : null, isolate(w.t(`music.credit.${a.track.source}` as WordKey))].filter(Boolean).join(' · ')}</Text> : null}
            </View>
          </View>
          <Slider
            label={w.t('videoEditor.addedVolume')}
            value={a.volume}
            min={VOL.min}
            max={VOL.max}
            step={VOL.step}
            centre={VOL.centre}
            format={pct}
            onChange={(v) => {
              set({ added: { ...a, volume: clampVolume(v) } });
              audition();
            }}
            accessibilityHint={w.t('videoEditor.volumeHint')}
            testID="video-volume-added"
          />
          {/* Fades and voice-over ducking (one tap each; the saved video has exactly what is heard here). */}
          <View>
            <Check label={w.t('videoEditor.fadeIn')} checked={!!a.fadeIn} onChange={(on) => set({ added: { ...a, fadeIn: on } })} testID="video-sound-fade-in" />
            <Check label={w.t('videoEditor.fadeOut')} checked={!!a.fadeOut} onChange={(on) => set({ added: { ...a, fadeOut: on } })} testID="video-sound-fade-out" />
            {edit.sound && edit.volume > 0 ? <Check label={w.t('videoEditor.duck')} hint={w.t('videoEditor.duckHint')} checked={!!a.duck} onChange={(on) => set({ added: { ...a, duck: on } })} testID="video-sound-duck" /> : null}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" variant="secondary" icon="music" label={w.t('videoEditor.changeSound')} onPress={() => setLibrary(true)} testID="video-sound-change" />
            <Button size="sm" variant="ghost" icon="delete" label={w.t('videoEditor.removeSound')} onPress={() => set({ added: null })} testID="video-sound-remove" />
          </View>
        </View>
      ) : recording ? (
        <Button variant="primary" icon="check" label={w.t('videoEditor.stopVoice', { time: preciseClock(said) })} onPress={() => void stopVoice()} testID="video-voice-stop" />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" variant="secondary" icon="music" label={w.t('videoEditor.library')} onPress={() => setLibrary(true)} testID="video-sound-library" />
          <Button size="sm" variant="secondary" icon="add" label={w.t('videoEditor.fromPhone')} onPress={() => void fromPhone()} testID="video-sound-file" />
          <Button size="sm" variant="secondary" icon="audio" label={w.t('videoEditor.recordVoice')} onPress={() => void startVoice()} testID="video-sound-voice" />
        </View>
      )}
      <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="video-sound-note">
        {note ?? (recording ? w.t('videoEditor.voiceHint') : a?.kind === 'phone' ? w.t('videoEditor.rightsNote') : a?.kind === 'partner' && a.track ? w.t('music.creditNote', { credit: M.sources[a.track.source].name }) : w.t('videoEditor.replaceHint'))}
      </Text>
      <MusicLibrary
        open={library}
        chosen={a?.kind === 'library' || a?.kind === 'partner' ? a.id : null}
        onClose={() => setLibrary(false)}
        onChoose={(c) => {
          setLibrary(false);
          set({ added: { ...addedFor(c), volume: a?.volume ?? 1 } });
          audition();
        }}
        testID="video-library"
      />
    </View>
  );
}
