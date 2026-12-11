import { useEffect, useMemo, useState } from 'react';
import { Image, Platform, useWindowDimensions, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEvenVolume, volumeAt, type Level } from '../even-volume';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { AudioQuality, IOSOutputFormat, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState, type RecordingOptions } from 'expo-audio';
import type { WordKey } from '@yuhshi/i18n';
import { exchanges, photos } from '@yuhshi/registers';
import { acceptFor, media, pickedOk } from '@yuhshi/registers/media';
import { parts, radius, space } from '@yuhshi/tokens';
import { Button, Check, Icon, OrbitProgress, Text, useTheme, type OrbitPhase } from '@yuhshi/ui';
import { useApp } from '../context';
import { savePhoto } from '../save/save';
import { editPhoto } from '../create/host';
import { editVideo } from '../create/video/host';
import { canSaveVideo, saveVideo } from '../save/save-video';
import { secondsOf } from '../video-length';
import { pickFileWeb, watchChooser } from '../pick-file';

/**
 * Photo, voice and video turns (W6.2, W6.4). Made small on the phone first: photos cropped between 3:4 and 4:3, shrunk and
 * re-encoded (nothing from the original file is kept); voice recorded mono at a low bitrate. Both are then
 * checked by YuhShi, and only the two people in the exchange can open them.
 */
const VOICE = exchanges.voice;
const VIDEO = exchanges.video;
const KIND = photos.kinds.exchange;
const SOUND = media.kinds.audioFile;
const PHOTO = media.kinds.photo;

/** Mono, low bitrate, the same everywhere: Opus in WebM on the web, AAC in MP4 on phones. */
export const VOICE_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: VOICE.bitrateKbps * 1000,
  android: { extension: '.m4a', outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { extension: '.m4a', outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.LOW },
  web: { mimeType: 'audio/webm;codecs=opus', bitsPerSecond: VOICE.bitrateKbps * 1000 },
};

/** Bytes of a local recording (blob: on the web, file: on phones) as base64. */
export async function base64Of(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The way to ask YuhShi for a file: the cookie on the web, the session on phones. */
export function useAuthHeaders(): Record<string, string> | undefined {
  const { platform } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  return token ? { authorization: `Bearer ${token}` } : undefined;
}

/**
 * The media tools of a turn. With `start`, the tool has no button of its own: the turn's Attach sheet starts it
 * (owner 2026-12-03: extras live one tap away in a sheet, so Send stays in view). Its notes still show in the turn.
 */
export type StartRef = { current: (() => void) | null };

/**
 * Where a tool sends and fetches its media: a YuhShi turn by default, or a comment's (`/v1/videos/{id}/comment-media`,
 * owner 2026-12-11: the same checks as turn media). `quiet` leaves the "added" notes to the caller (comments show a chip).
 */
type Place = { base?: string; quiet?: boolean };
const baseOf = (exchangeId: string, base?: string) => base ?? `/v1/exchanges/${exchangeId}`;

export function PhotoButton({ exchangeId, onAdded, start, camera, base, quiet }: { exchangeId: string; onAdded: (id: string, status: 'shown' | 'held' | 'checking') => void; start?: StartRef; camera?: StartRef } & Place) {
  const { w, session, snap } = useApp();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const offline = snap.connection === 'offline';
  async function pick(from: 'library' | 'camera' = 'library') {
    if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return setNote(w.t('comments.cameraNeeded'));
    setNote(null);
    // The phone's own camera; where a browser inside another app opens nothing, say so rather than stay silent.
    const stop = Platform.OS === 'web' ? watchChooser(() => setNote(w.t(from === 'camera' ? 'comments.cameraBlocked' : 'comments.filesBlocked'))) : () => {};
    const picked = from === 'camera' ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    stop();
    if (picked.canceled || !picked.assets[0]) return;
    setNote(null);
    const a = picked.assets[0];
    // The kinds of photo YuhShi takes (registers/media.v1.json photo): JPEG, PNG, WebP, and HEIC or HEIF made into JPEG here.
    const named = { type: a.mimeType ?? null, name: a.fileName ?? a.uri.split('?')[0]!.split('/').pop() ?? null };
    if ((a.mimeType || a.fileName) && !pickedOk('photo', named)) return setNote(w.t('turn.photoWrongType'));
    if (a.fileSize && a.fileSize > PHOTO.pickedMaxBytes) return setNote(w.t('turn.photoTooBig', { size: w.size(PHOTO.pickedMaxBytes) }));
    if (Math.min(a.width, a.height) < KIND.minSidePx) return setNote(w.t('turn.photoSmall', { px: KIND.minSidePx }));
    const heic = /hei[cf]/i.test(`${named.type ?? ''} ${named.name ?? ''}`);
    // Made smaller on the phone first so the editor stays quick on Lite; nothing from the original file is kept.
    const big = Math.max(a.width, a.height);
    let start: { uri: string };
    try {
      start = big > 2048 || heic ? await manipulateAsync(a.uri, big > 2048 ? [{ resize: a.width >= a.height ? { width: 2048 } : { height: 2048 } }] : [], { compress: 0.92, format: SaveFormat.JPEG }) : { uri: a.uri };
    } catch {
      return setNote(w.t('turn.photoWrongType'));
    }
    const edited = await editPhoto(start.uri, 'exchange');
    if (!edited) return;
    setBusy(true);
    setNote(null);
    const r = await session.api.post<{ id: string; status: 'shown' | 'held' | 'checking' | 'refused'; reason?: string }>(`${baseOf(exchangeId, base)}/photos`, { data: edited });
    setBusy(false);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('turn.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    if (r.data.status === 'refused') return setNote(w.t(`turn.refused.${r.data.reason === 'contact-details' || r.data.reason === 'payment-details' ? r.data.reason : 'other'}` as WordKey));
    onAdded(r.data.id, r.data.status);
    if (!quiet) setNote(r.data.status === 'shown' ? w.t('turn.photoAdded') : w.t('turn.photoChecking'));
  }
  if (start) start.current = offline ? null : () => void pick();
  if (camera) camera.current = offline ? null : () => void pick('camera');
  if (start && !note && !busy) return null;
  return (
    <View style={{ gap: space.xs, maxWidth: '100%', flexShrink: 1 }}>
      {start ? (busy ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{w.t('turn.photoSending')}</Text> : null) : <Button size="sm" variant="secondary" icon="photo" label={w.t('turn.addPhoto')} loading={busy} disabled={offline} onPress={() => void pick()} testID={`photo-${exchangeId}`} />}
      {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
    </View>
  );
}

export function VoiceButton({ exchangeId, onAdded, start: startRef, base, quiet }: { exchangeId: string; onAdded: (id: string, seconds: number, kind: 'voice' | 'audio') => void; start?: StartRef } & Place) {
  const { w, session, snap } = useApp();
  const recorder = useAudioRecorder(VOICE_OPTIONS);
  const state = useAudioRecorderState(recorder, 250);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const offline = snap.connection === 'offline';
  const seconds = Math.floor(state.durationMillis / 1000);

  async function start() {
    let recording = false;
    try {
      const p = await requestRecordingPermissionsAsync();
      if (p.granted) {
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        recording = true;
        setNote(null);
      }
    } catch {
      recording = false;
    }
    if (recording) return;
    // A browser that can't record here (no microphone allowed for this page) opens the phone's own sound recorder
    // instead; what it records is sent like a chosen sound file (owner, 2026-12-11: "audio record opens phone recording").
    if (Platform.OS !== 'web') return setNote(w.t('turn.micNeeded'));
    const stop = watchChooser(() => setNote(w.t('comments.micBlocked')));
    const file = await pickFileWeb(acceptFor('audioFile'), 'user');
    stop();
    if (!file) return;
    setBusy(true);
    const r = await sendSoundFile(file);
    setBusy(false);
    if (!r.ok) return setNote(r.message);
    onAdded(r.id, r.seconds, 'audio');
    if (!quiet) setNote(w.t('turn.soundAdded', { seconds: r.seconds }));
  }
  const sendSoundFile = useSendSoundFile(exchangeId, base);
  async function stop() {
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    if (!recorder.uri) return;
    setBusy(true);
    const data = await base64Of(recorder.uri);
    const r = await session.api.post<{ id: string }>(`${baseOf(exchangeId, base)}/voice`, { data });
    setBusy(false);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('turn.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    onAdded(r.data.id, seconds, 'voice');
    if (!quiet) setNote(w.t('turn.voiceAdded', { seconds }));
  }
  // Long notes stop on their own at the register's limit; never a countdown.
  useEffect(() => {
    if (state.isRecording && seconds >= VOICE.maxSeconds) void stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, state.isRecording]);

  if (startRef) startRef.current = offline ? null : () => void start();
  if (startRef && !state.isRecording && !note && !busy) return null;
  return (
    <View style={{ gap: space.xs, maxWidth: '100%', flexShrink: 1 }}>
      {state.isRecording ? (
        <Button size="sm" variant="primary" icon="check" label={w.t('turn.stopVoice', { seconds })} onPress={() => void stop()} testID={`voice-stop-${exchangeId}`} />
      ) : startRef ? (
        busy ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{w.t('turn.voiceSending')}</Text> : null
      ) : (
        <Button size="sm" variant="secondary" icon="audio" label={w.t('turn.recordVoice')} loading={busy} disabled={offline} onPress={() => void start()} testID={`voice-${exchangeId}`} />
      )}
      {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
    </View>
  );
}

/** Sends a chosen or recorded sound file (registers/media.v1.json audioFile): checked here first, made small on the server. */
function useSendSoundFile(exchangeId: string, base?: string) {
  const { w, session } = useApp();
  return async (file: File | Blob & { name?: string }): Promise<{ ok: true; id: string; seconds: number } | { ok: false; message: string }> => {
    if (!pickedOk('audioFile', { type: file.type, name: 'name' in file ? file.name : null })) return { ok: false, message: w.t('turn.soundWrongType') };
    if (file.size > SOUND.pickedMaxBytes) return { ok: false, message: w.t('turn.soundTooBig', { size: w.size(SOUND.pickedMaxBytes) }) };
    const r = await session.api.upload<{ id: string; seconds: number }>(`${baseOf(exchangeId, base)}/audio`, file, 'application/octet-stream');
    if (!r.ok) return { ok: false, message: r.kind === 'offline' ? w.t('turn.needsConnection') : (r.message ?? w.t('common.somethingWrong')) };
    return { ok: true, id: r.data.id, seconds: r.data.seconds };
  };
}

/** Whether this device can choose a sound file: browsers now; the apps once they carry a file picker. */
export const canChooseSoundFile = Platform.OS === 'web';

/**
 * A sound file from the phone or computer (owner, 2026-12-11): MP3, M4A, WAV, OGG or FLAC, up to 4 minutes and 20 MB
 * when chosen (registers/media.v1.json audioFile). YuhShi's server keeps a small clean copy and measures it for even
 * volume; it goes where a voice note goes.
 */
export function SoundFileButton({ exchangeId, onAdded, start, base, quiet }: { exchangeId: string; onAdded: (id: string, seconds: number) => void; start?: StartRef } & Place) {
  const { w, snap } = useApp();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const offline = snap.connection === 'offline';
  const send = useSendSoundFile(exchangeId, base);
  async function pick() {
    setNote(null);
    const stop = watchChooser(() => setNote(w.t('comments.filesBlocked')));
    const file = await pickFileWeb(acceptFor('audioFile'));
    stop();
    if (!file) return;
    setBusy(true);
    setNote(w.t('turn.soundSending', { size: w.size(file.size) }));
    const r = await send(file);
    setBusy(false);
    if (!r.ok) return setNote(r.message);
    onAdded(r.id, r.seconds);
    setNote(quiet ? null : w.t('turn.soundAdded', { seconds: r.seconds }));
  }
  if (start) start.current = offline || !canChooseSoundFile ? null : () => void pick();
  if (!canChooseSoundFile || (start && !note && !busy)) return null;
  return (
    <View style={{ gap: space.xs, maxWidth: '100%', flexShrink: 1 }}>
      {start ? null : <Button size="sm" variant="secondary" icon="audio" label={w.t('turn.addSound')} loading={busy} disabled={offline} onPress={() => void pick()} testID={`sound-${exchangeId}`} />}
      {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
    </View>
  );
}

/**
 * Save to phone (L27): YuhShi's copy with the still Orbit Mark and the creator's @username. Only a person's own photo
 * may go without the mark; someone else's is offered only when they allowed saving it.
 */
export function SavePhotoButton({ uri, username, own }: { uri: string; username: string | null; own: boolean }) {
  const { w } = useApp();
  const headers = useAuthHeaders();
  const [mark, setMark] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <View style={{ gap: space.xs }}>
      {own ? <Check flush label={w.t('save.mark')} checked={mark} onChange={setMark} testID="save-mark" /> : null}
      <Button
        size="sm"
        variant="secondary"
        icon="download"
        label={w.t('save.button')}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          const r = await savePhoto({ uri, ...(headers ? { headers } : {}), username, mark: own ? mark : true, rtl: w.dir === 'rtl' });
          setBusy(false);
          setNote(w.t(r === 'saved' ? 'save.saved' : r === 'denied' ? 'save.denied' : 'save.failed'));
        }}
        testID="save-photo"
      />
      {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
    </View>
  );
}

/** A photo in a turn: the picture once YuhShi has shown it, otherwise an honest "Checking". */
export function TurnPhoto({ exchangeId, photo, canSave, own, username, base, checkingOwn }: { exchangeId: string; photo: { id: string; status: 'shown' | 'checking' | 'refused' }; canSave?: boolean; own?: boolean; username?: string | null; base?: string; checkingOwn?: string }) {
  const { w, platform, lite } = useApp();
  const { colors } = useTheme();
  const headers = useAuthHeaders();
  if (photo.status !== 'shown') {
    return (
      <View style={{ borderRadius: radius.md, borderWidth: parts.card.border, borderColor: colors.border.subtle, padding: space.md }}>
        <Text variant="body.secondary" tone="secondary">{photo.status === 'refused' ? w.t('turn.photoRefused') : own ? (checkingOwn ?? w.t('turn.photoChecking')) : w.t('turn.photoCheckingThem')}</Text>
      </View>
    );
  }
  const width = lite ? KIND.maxSidePxLite : KIND.maxSidePx / 2;
  const uri = `${platform.apiBase}${baseOf(exchangeId, base)}/photos/${photo.id}?w=${width}`;
  return (
    <View style={{ gap: space.sm }}>
    <Image
      source={{ uri, ...(headers ? { headers } : {}) }}
      accessibilityLabel={w.t('turn.photoLabel')}
      resizeMode="contain"
      style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, backgroundColor: colors.background.secondary }}
    />
    {canSave ? <SavePhotoButton uri={`${platform.apiBase}${baseOf(exchangeId, base)}/photos/${photo.id}?w=${KIND.maxSidePx}`} username={username ?? null} own={Boolean(own)} /> : null}
    </View>
  );
}

/** A voice note in a turn: play and pause, read as words for screen readers. */
export function TurnVoice({ exchangeId, id, loudness = null, base, seconds, file, path = 'voice' }: { exchangeId: string; id: string; loudness?: Level | null; base?: string; seconds?: number | null; file?: boolean; path?: 'voice' | 'audio' }) {
  const { w, platform, prefs } = useApp();
  const headers = useAuthHeaders();
  const source = useMemo(() => ({ uri: `${platform.apiBase}${baseOf(exchangeId, base)}/${path}/${id}`, ...(headers ? { headers } : {}) }), [platform, exchangeId, id, headers, base, path]);
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);
  const playing = status.playing;
  // Even volume: a loud voice note never startles the other person.
  const volume = volumeAt(loudness, status.currentTime ?? 0, prefs.evenVolume !== false);
  useEffect(() => {
    player.volume = volume;
  }, [player, volume]);
  return (
    <Button
      size="sm"
      variant="secondary"
      icon="audio-postcard"
      label={`${playing ? w.t(file ? 'turn.pauseSound' : 'turn.pauseVoice') : w.t(file ? 'turn.playSound' : 'turn.playVoice')}${seconds ? ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : ''}`}
      onPress={() => {
        if (playing) player.pause();
        else {
          if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration)) void player.seekTo(0);
          player.play();
        }
      }}
      testID={`play-${id}`}
    />
  );
}


/**
 * A video turn (W6.4, L27): chosen or recorded on the phone, made smaller there (720p on Lite, at most 1080p),
 * sent as the file itself with its size said first, then checked by YuhShi frame by frame before the other
 * person sees it. A person may mark it as sign language.
 */
export function VideoButton({ exchangeId, onAdded, start, base, quiet }: { exchangeId: string; onAdded: (v: { id: string; seconds: number }) => void; start?: StartRef } & Place) {
  const { w, session, snap, lite } = useApp();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const offline = snap.connection === 'offline';
  async function pick() {
    setNote(null);
    const stop = Platform.OS === 'web' ? watchChooser(() => setNote(w.t('comments.filesBlocked'))) : () => {};
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      videoMaxDuration: VIDEO.maxSeconds,
      videoExportPreset: lite ? ImagePicker.VideoExportPreset.H264_1280x720 : ImagePicker.VideoExportPreset.H264_1920x1080,
      videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    });
    stop();
    if (picked.canceled || !picked.assets[0]) return;
    setNote(null);
    const a = picked.assets[0];
    // MP4, WebM or MOV (registers/media.v1.json clip); MOV goes as MP4, which the server reads.
    if ((a.mimeType || a.fileName) && !pickedOk('clip', { type: a.mimeType ?? null, name: a.fileName ?? null })) return setNote(w.t('turn.videoWrongType'));
    const chosen = await (await fetch(a.uri)).blob();
    // The editor (web) trims, splits, colours and makes it smaller; it also shortens anything over the limit.
    const edited = await editVideo(chosen);
    if (!edited) return;
    const blob = edited === 'as-chosen' ? chosen : edited.blob;
    const seconds = edited === 'as-chosen' ? (Platform.OS === 'web' || !a.duration ? await secondsOf(blob) : a.duration / 1000) : 0;
    if (seconds > VIDEO.maxSeconds + 1) return setNote(w.t('turn.videoTooLong', { minutes: Math.round(VIDEO.maxSeconds / 60) }));
    if (blob.size > VIDEO.maxBytes) return setNote(w.t('turn.videoTooBig', { size: w.size(VIDEO.maxBytes) }));
    const type = edited === 'as-chosen' ? ([a.mimeType, blob.type].find((t): t is string => !!t && (VIDEO.types as readonly string[]).includes(t)) ?? 'application/octet-stream') : 'video/mp4';
    setBusy(true);
    setNote(w.t('turn.videoSending', { size: w.size(blob.size) }));
    const r = await session.api.upload<{ id: string; status: 'checking'; seconds: number }>(`${baseOf(exchangeId, base)}/video`, blob, type);
    setBusy(false);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('turn.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    onAdded({ id: r.data.id, seconds: r.data.seconds });
    setNote(quiet ? null : w.t('turn.videoAdded', { seconds: r.data.seconds }));
  }
  if (start) start.current = offline ? null : () => void pick();
  if (start && !note && !busy) return null;
  return (
    <View style={{ gap: space.xs, maxWidth: '100%', flexShrink: 1 }}>
      {start ? null : <Button size="sm" variant="secondary" icon="video" label={w.t('turn.addVideo')} loading={busy} disabled={offline} onPress={() => void pick()} testID={`video-${exchangeId}`} />}
      {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
    </View>
  );
}

type VideoState = { id: string; status: 'shown' | 'checking' | 'refused'; seconds: number | null; aspect?: number | null; signed: boolean; loudness?: Level | null };

/** A video in a turn: the player once YuhShi has shown it, otherwise an honest "Checking"; sign language said in words. */
export function TurnVideo({ exchangeId, video, own, canSave, username, codes, base, checkingOwn }: { exchangeId: string; video: VideoState; own?: boolean; canSave?: boolean; username?: string | null; codes?: string[]; base?: string; checkingOwn?: string }) {
  const { w, platform } = useApp();
  const { colors } = useTheme();
  const signed = video.signed ? (
    <Text variant="label.control" tone="secondary" testID={`signed-${video.id}`}>
      {w.t('turn.signed')}
    </Text>
  ) : null;
  if (video.status !== 'shown' && !(own && video.status === 'checking')) {
    return (
      <View style={{ gap: space.xs, borderRadius: radius.md, borderWidth: parts.card.border, borderColor: colors.border.subtle, padding: space.md }}>
        {signed}
        <Text variant="body.secondary" tone="secondary">{video.status === 'refused' ? w.t('turn.videoRefused') : w.t('turn.videoCheckingThem')}</Text>
      </View>
    );
  }
  return (
    <View style={{ gap: space.xs }}>
      {signed}
      <TurnVideoPlayer exchangeId={exchangeId} base={base} id={video.id} loudness={video.loudness ?? null} aspect={video.aspect ?? 9 / 16} label={video.signed ? `${w.t('turn.videoLabel')}, ${w.t('turn.signed')}` : w.t('turn.videoLabel')} />
      {own && video.status === 'checking' ? <Text variant="meta.footnote" tone="secondary">{checkingOwn ?? w.t('turn.videoChecking')}</Text> : null}
      {canSave && video.status === 'shown' && canSaveVideo() ? <SaveVideoButton uri={`${platform.apiBase}${baseOf(exchangeId, base)}/video/${video.id}`} username={username ?? null} codes={codes ?? []} /> : null}
    </View>
  );
}

function TurnVideoPlayer({ exchangeId, base, id, label, aspect, loudness }: { exchangeId: string; base?: string | undefined; id: string; label: string; aspect: number; loudness: Level | null }) {
  const { platform } = useApp();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const headers = useAuthHeaders();
  const source = useMemo(() => ({ uri: `${platform.apiBase}${baseOf(exchangeId, base)}/video/${id}`, ...(headers ? { headers } : {}) }), [platform, exchangeId, id, headers, base]);
  // Never plays by itself and never loops: the person presses play.
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
  });
  useEvenVolume(player, loudness);
  return (
    <VideoView
      player={player}
      nativeControls
      contentFit="contain"
      accessibilityLabel={label}
      testID={`video-player-${id}`}
      // The video's own shape, never taller than 480 points or 60% of the screen: portrait videos narrow instead of gaining bands.
      style={{ width: '100%', maxWidth: Math.round(Math.min(480, height * 0.6) * aspect), aspectRatio: aspect, alignSelf: 'flex-start', borderRadius: radius.md, backgroundColor: colors.background.secondary, overflow: 'hidden' }}
    />
  );
}

/** Save to phone for a video (L27): always with the YuhShi mark and the closing; the progress is said in words. */
export function SaveVideoButton({ uri, username, codes, testID = 'save-video', fullWidth = false }: { uri: string; username: string | null; codes: string[]; testID?: string; fullWidth?: boolean }) {
  const { w, lite } = useApp();
  const headers = useAuthHeaders();
  // The YuhShi Orbit ring round the Save icon, no words on screen (owner, 2026-12-10, LOCKED); a failure still says why.
  const [ring, setRing] = useState<{ phase: OrbitPhase; progress: number }>({ phase: 'idle', progress: 0 });
  const [note, setNote] = useState<string | null>(null);
  const words = useMemo(() => ({ progress: (percent: number) => w.t('save.making', { percent }), saved: w.t('save.videoSaved') }), [w]);
  const busy = ring.phase === 'saving';
  return (
    <View style={{ gap: space.xs }}>
      <Button
        size={fullWidth ? undefined : 'sm'}
        fullWidth={fullWidth}
        variant="secondary"
        icon="download"
        leading={(color) => (
          <View style={{ marginVertical: -parts.saveRing.stroke * 2, marginHorizontal: -parts.saveRing.stroke }}>
            <OrbitProgress phase={ring.phase} progress={ring.progress} onStage={false} size={parts.saveRing.box * 0.62} rtl={w.dir === 'rtl'} lite={lite} words={words} onSettled={() => setRing({ phase: 'idle', progress: 0 })} testID={`${testID}-ring`}>
              <Icon name="download" size={20} color={color} />
            </OrbitProgress>
          </View>
        )}
        label={w.t('save.button')}
        {...(busy ? { accessibilityValue: { min: 0, max: 100, now: Math.round(ring.progress * 100) } } : {})}
        onPress={async () => {
          if (ring.phase !== 'idle') return;
          setRing({ phase: 'saving', progress: 0 });
          setNote(null);
          const r = await saveVideo({ uri, ...(headers ? { headers } : {}), username, codes, rtl: w.dir === 'rtl', lite, onProgress: (k) => setRing({ phase: 'saving', progress: k }) });
          if (r === 'saved') return setRing({ phase: 'saved', progress: 1 });
          setRing((x) => ({ ...x, phase: 'failed' }));
          setNote(w.t(r === 'unsupported' ? 'save.videoCant' : 'save.videoFailed'));
        }}
        testID={testID}
      />
      {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
    </View>
  );
}
