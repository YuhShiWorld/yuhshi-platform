import { useEffect, useMemo, useState } from 'react';
import { Image, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { AudioQuality, IOSOutputFormat, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState, type RecordingOptions } from 'expo-audio';
import type { WordKey } from '@yuhshi/i18n';
import { exchanges, photos } from '@yuhshi/registers';
import { parts, radius, space } from '@yuhshi/tokens';
import { Button, Check, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { savePhoto } from '../save/save';

/**
 * Photo and voice turns (W6.2). Made small on the phone first: photos cropped between 3:4 and 4:3, shrunk and
 * re-encoded (nothing from the original file is kept); voice recorded mono at a low bitrate. Both are then
 * checked by Yuhshi, and only the two people in the exchange can open them.
 */
const VOICE = exchanges.voice;
const KIND = photos.kinds.exchange;

/** Mono, low bitrate, the same everywhere: Opus in WebM on the web, AAC in MP4 on phones. */
const VOICE_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: VOICE.bitrateKbps * 1000,
  android: { extension: '.m4a', outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { extension: '.m4a', outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.LOW },
  web: { mimeType: 'audio/webm;codecs=opus', bitsPerSecond: VOICE.bitrateKbps * 1000 },
};

/** Bytes of a local recording (blob: on the web, file: on phones) as base64. */
async function base64Of(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The way to ask Yuhshi for a file: the cookie on the web, the session on phones. */
function useAuthHeaders(): Record<string, string> | undefined {
  const { platform } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  return token ? { authorization: `Bearer ${token}` } : undefined;
}

export function PhotoButton({ exchangeId, onAdded }: { exchangeId: string; onAdded: (id: string) => void }) {
  const { w, session, lite, snap } = useApp();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const offline = snap.connection === 'offline';
  async function pick() {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (picked.canceled || !picked.assets[0]) return;
    const a = picked.assets[0];
    // Crop to between portrait 3:4 and landscape 4:3, then shrink to the kept size (smaller on Lite).
    const ratio = Math.min(Math.max(a.width / a.height, 3 / 4), 4 / 3);
    const cw = Math.round(Math.min(a.width, a.height * ratio));
    const ch = Math.round(Math.min(a.height, cw / ratio));
    if (Math.min(cw, ch) < KIND.minSidePx) return setNote(w.t('turn.photoSmall', { px: KIND.minSidePx }));
    const max = lite ? KIND.maxSidePxLite : KIND.maxSidePx;
    const scale = Math.min(1, max / Math.max(cw, ch));
    setBusy(true);
    setNote(null);
    const out = await manipulateAsync(
      a.uri,
      [{ crop: { originX: Math.floor((a.width - cw) / 2), originY: Math.floor((a.height - ch) / 2), width: cw, height: ch } }, { resize: { width: Math.round(cw * scale), height: Math.round(ch * scale) } }],
      { compress: 0.8, format: SaveFormat.JPEG, base64: true },
    );
    const r = await session.api.post<{ id: string; status: 'shown' | 'held' | 'checking' | 'refused'; reason?: string }>(`/v1/exchanges/${exchangeId}/photos`, { data: out.base64 });
    setBusy(false);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('turn.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    if (r.data.status === 'refused') return setNote(w.t(`turn.refused.${r.data.reason === 'contact-details' || r.data.reason === 'payment-details' ? r.data.reason : 'other'}` as WordKey));
    onAdded(r.data.id);
    setNote(r.data.status === 'shown' ? w.t('turn.photoAdded') : w.t('turn.photoChecking'));
  }
  return (
    <View style={{ gap: space.xs, maxWidth: '100%', flexShrink: 1 }}>
      <Button size="sm" variant="secondary" icon="photo" label={w.t('turn.addPhoto')} loading={busy} disabled={offline} onPress={() => void pick()} testID={`photo-${exchangeId}`} />
      {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
    </View>
  );
}

export function VoiceButton({ exchangeId, onAdded }: { exchangeId: string; onAdded: (id: string) => void }) {
  const { w, session, snap } = useApp();
  const recorder = useAudioRecorder(VOICE_OPTIONS);
  const state = useAudioRecorderState(recorder, 250);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const offline = snap.connection === 'offline';
  const seconds = Math.floor(state.durationMillis / 1000);

  async function start() {
    const p = await requestRecordingPermissionsAsync();
    if (!p.granted) return setNote(w.t('turn.micNeeded'));
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setNote(null);
  }
  async function stop() {
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    if (!recorder.uri) return;
    setBusy(true);
    const data = await base64Of(recorder.uri);
    const r = await session.api.post<{ id: string }>(`/v1/exchanges/${exchangeId}/voice`, { data });
    setBusy(false);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('turn.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    onAdded(r.data.id);
    setNote(w.t('turn.voiceAdded', { seconds }));
  }
  // Long notes stop on their own at the register's limit; never a countdown.
  useEffect(() => {
    if (state.isRecording && seconds >= VOICE.maxSeconds) void stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, state.isRecording]);

  return (
    <View style={{ gap: space.xs, maxWidth: '100%', flexShrink: 1 }}>
      {state.isRecording ? (
        <Button size="sm" variant="primary" icon="check" label={w.t('turn.stopVoice', { seconds })} onPress={() => void stop()} testID={`voice-stop-${exchangeId}`} />
      ) : (
        <Button size="sm" variant="secondary" icon="audio" label={w.t('turn.recordVoice')} loading={busy} disabled={offline} onPress={() => void start()} testID={`voice-${exchangeId}`} />
      )}
      {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
    </View>
  );
}

/**
 * Save to phone (L27): Yuhshi's copy with the still Orbit Mark and the creator's @username. Only a person's own photo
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

/** A photo in a turn: the picture once Yuhshi has shown it, otherwise an honest "Checking". */
export function TurnPhoto({ exchangeId, photo, canSave, own, username }: { exchangeId: string; photo: { id: string; status: 'shown' | 'checking' | 'refused' }; canSave?: boolean; own?: boolean; username?: string | null }) {
  const { w, platform, lite } = useApp();
  const { colors } = useTheme();
  const headers = useAuthHeaders();
  if (photo.status !== 'shown') {
    return (
      <View style={{ borderRadius: radius.md, borderWidth: parts.card.border, borderColor: colors.border.subtle, padding: space.md }}>
        <Text variant="body.secondary" tone="secondary">{photo.status === 'refused' ? w.t('turn.photoRefused') : w.t('turn.photoChecking')}</Text>
      </View>
    );
  }
  const width = lite ? KIND.maxSidePxLite : KIND.maxSidePx / 2;
  const uri = `${platform.apiBase}/v1/exchanges/${exchangeId}/photos/${photo.id}?w=${width}`;
  return (
    <View style={{ gap: space.sm }}>
    <Image
      source={{ uri, ...(headers ? { headers } : {}) }}
      accessibilityLabel={w.t('turn.photoLabel')}
      resizeMode="contain"
      style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, backgroundColor: colors.background.secondary }}
    />
    {canSave ? <SavePhotoButton uri={`${platform.apiBase}/v1/exchanges/${exchangeId}/photos/${photo.id}?w=${KIND.maxSidePx}`} username={username ?? null} own={Boolean(own)} /> : null}
    </View>
  );
}

/** A voice note in a turn: play and pause, read as words for screen readers. */
export function TurnVoice({ exchangeId, id }: { exchangeId: string; id: string }) {
  const { w, platform } = useApp();
  const headers = useAuthHeaders();
  const source = useMemo(() => ({ uri: `${platform.apiBase}/v1/exchanges/${exchangeId}/voice/${id}`, ...(headers ? { headers } : {}) }), [platform, exchangeId, id, headers]);
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);
  const playing = status.playing;
  return (
    <Button
      size="sm"
      variant="secondary"
      icon="audio-postcard"
      label={playing ? w.t('turn.pauseVoice') : w.t('turn.playVoice')}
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

