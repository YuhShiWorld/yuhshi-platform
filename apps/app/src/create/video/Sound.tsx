import { useEffect, useRef, useState, type RefObject } from 'react';
import { Platform, View } from 'react-native';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState, RecordingPresets } from 'expo-audio';
import type { WordKey } from '@yuhshi/i18n';
import { create } from '@yuhshi/registers';
import { acceptFor, media, pickedOk } from '@yuhshi/registers/media';
import { space } from '@yuhshi/tokens';
import { Button, Check, Icon, IconButton, Row, Slider, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../../context';
import { mayStart } from '../../permissions';
import { pickSoundFile, watchChooser } from '../../pick-file';
import { AppSheet } from '../../components/AppSheet';
import { clampVolume, DUCK, isQuiet, FADE_IN_SECONDS, FADE_OUT_SECONDS, playLength, preciseClock, type AddedSound, type VideoEdit } from './timeline';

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

/** The music library: tap a track to hear it, Use to add it. Shared by the editor and the ＋ camera's Add sound. */
export function MusicLibrary({ open, title, chosen, note, onClose, onChoose, onRemove, testID }: { open: boolean; title?: string; chosen: string | null; note?: string; onClose: () => void; onChoose: (id: TrackId) => void; onRemove?: () => void; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [hearing, setHearing] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (open) return;
    player.current?.pause();
    setHearing(null);
  }, [open]);
  useEffect(() => () => player.current?.pause(), []);
  const hear = (id: string) => {
    if (Platform.OS !== 'web' || typeof Audio === 'undefined') return;
    if (!player.current) {
      player.current = new Audio();
      player.current.onended = () => setHearing(null);
    }
    const p = player.current;
    if (hearing === id) {
      p.pause();
      return setHearing(null);
    }
    p.src = libraryUrl(id);
    void p.play().catch(() => setHearing(null));
    setHearing(id);
  };
  return (
    <AppSheet open={open} title={title ?? w.t('videoEditor.libraryTitle')} onClose={onClose} testID={testID}>
      <View>
        {LIBRARY.map((t) => (
          <Row
            key={t.id}
            title={trackName(w, t.id)}
            detail={`${w.t(`videoEditor.mood.${t.mood}` as WordKey)} · ${preciseClock(V.library.seconds).replace(/\.0$/, '')}`}
            trailing={chosen === t.id ? <Icon name="check" color={colors.brand.fill} /> : undefined}
            accessibilityLabel={chosen === t.id ? `${trackName(w, t.id)}, ${w.t('videoEditor.chosenTrack')}` : undefined}
            leading={
              <IconButton
                icon={hearing === t.id ? 'pause' : 'play'}
                accessibilityLabel={w.t(hearing === t.id ? 'videoEditor.stopHearing' : 'videoEditor.hear', { name: trackName(w, t.id) })}
                onPress={() => hear(t.id)}
                testID={`${testID}-hear-${t.id}`}
              />
            }
            onPress={() => {
              player.current?.pause();
              setHearing(null);
              onChoose(t.id);
            }}
            accessibilityHint={w.t('videoEditor.useTrack')}
            testID={`${testID}-${t.id}`}
          />
        ))}
        {onRemove ? <Row title={w.t('videoEditor.noSound')} icon="sound-off" onPress={onRemove} testID={`${testID}-none`} /> : null}
        <Text variant="meta.footnote" tone="secondary" style={{ marginTop: space.sm }}>{note ?? w.t('videoEditor.libraryNote')}</Text>
      </View>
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
  const addedTitle = !a ? '' : a.kind === 'library' ? trackName(w, a.id) : a.kind === 'voice' ? w.t('videoEditor.yourVoice') : a.name || w.t('videoEditor.soundFile');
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
            <Text variant="body.primary" numberOfLines={1} style={{ flex: 1 }} testID="video-added-name">{addedTitle}</Text>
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
        {note ?? (recording ? w.t('videoEditor.voiceHint') : a?.kind === 'phone' ? w.t('videoEditor.rightsNote') : w.t('videoEditor.replaceHint'))}
      </Text>
      <MusicLibrary
        open={library}
        chosen={a?.kind === 'library' ? a.id : null}
        onClose={() => setLibrary(false)}
        onChoose={(id) => {
          setLibrary(false);
          set({ added: { ...libraryTrack(id), volume: a?.volume ?? 1 } });
          audition();
        }}
        testID="video-library"
      />
    </View>
  );
}
