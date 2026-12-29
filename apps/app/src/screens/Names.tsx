/**
 * Your names (L19): the real name, private to its owner and used only where law or payments require it, and the
 * name people see. Checked on the device first with the same rules as the server, then saved by YuhShi.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CouldntLoad } from '../components/CouldntLoad';
import { View } from 'react-native';
import { AudioQuality, IOSOutputFormat, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState, type RecordingOptions } from 'expo-audio';
import { edits } from '@yuhshi/registers/edits';
import { withConfirm } from '../components/Confirm';
import { base64Of, useAuthHeaders } from '../components/TurnMedia';
import { checkDisplayName, checkRealName } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Skeleton, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { mayStart } from '../permissions';
import { Padded, Page } from '../components/Chrome';
import type { Navigate } from './Shell';
import { needOnline } from '../needs';

export function Names({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [loaded, setLoaded] = useState(false);
  const [real, setReal] = useState('');
  const [display, setDisplay] = useState('');
  const [script, setScript] = useState(snap.me?.displayNameScript ?? '');
  const [firstDisplay, setFirstDisplay] = useState('');
  const next = snap.me?.changes?.displayNameNext ?? null;
  const [errors, setErrors] = useState<{ real?: string; display?: string }>({});
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const offline = snap.connection === 'offline';

  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    void session.api.get<{ realName: string | null; displayName: string | null }>('/v1/me/names').then((r) => {
      if (r.ok) {
        setReal(r.data.realName ?? '');
        setDisplay(r.data.displayName ?? '');
        setFirstDisplay(r.data.displayName ?? '');
        setLoaded(true);
      } else setFailed(true); // Never empty boxes that would look like names that were never given.
    });
  }, [session]);
  useEffect(load, [load]);

  async function save() {
    const r = checkRealName(real);
    const d = checkDisplayName(display);
    const next = { ...(r.ok ? {} : { real: w.t(`names.reason.${r.reason}` as WordKey) }), ...(d.ok ? {} : { display: w.t(`names.reason.${d.reason}` as WordKey) }) };
    setErrors(next);
    setNotice(null);
    if (next.real || next.display) return;
    setBusy(true);
    // Changing the name people see after sign-up asks "Confirm it's you" (owner, 2026-12-09).
    const res = await withConfirm(() => session.api.post('/v1/me/names', { realName: real, displayName: display }));
    if (res.ok && script.trim() !== (snap.me?.displayNameScript ?? '')) {
      const s2 = await session.api.post('/v1/me/names/script', { script: script.trim() });
      if (!s2.ok) {
        setBusy(false);
        return setNotice({ tone: 'warning', text: s2.message ?? w.t('common.somethingWrong') });
      }
    }
    setBusy(false);
    if (res.ok) {
      setNotice({ tone: 'success', text: w.t('names.saved') });
      await session.refreshMe();
      return;
    }
    setNotice({ tone: 'warning', text: res.kind === 'offline' ? w.t('signIn.needsConnection') : res.message ?? w.t('common.somethingWrong') });
  }

  return (
    <Page testID="names">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('names.intro')}</Text>
      </Padded>
      {failed ? (
        <Padded><CouldntLoad onRetry={load} testID="names-problem" /></Padded>
      ) : !loaded ? (
        <Skeleton shape="form" rows={2} />
      ) : (
        <Padded>
          <View style={{ gap: space.lg }}>
            <TextField label={w.t('names.realName')} hint={w.t('names.realNameHint')} error={errors.real} value={real} onChangeText={setReal} autoComplete="name" secret="kept" testID="real-name" />
            <TextField
              label={w.t('names.displayName')}
              hint={next ? w.t('edits.displayNameNext', { date: w.date(next) }) : w.t('edits.displayNameRule', { days: edits.names.displayNameEveryDays })}
              error={errors.display}
              value={display}
              onChangeText={setDisplay}
              autoComplete="nickname"
              editable={!next || display !== firstDisplay}
              testID="display-name"
            />
            <TextField label={w.t('edits.ownScript')} hint={w.t('edits.ownScriptHint')} value={script} onChangeText={setScript} maxLength={60} testID="display-name-script" />
            <Pronunciation />
            <Text variant="meta.footnote" tone="secondary">{w.t('names.changeRule')}</Text>
            {notice ? <Banner tone={notice.tone} icon={notice.tone === 'success' ? 'check' : 'failed'} message={notice.text} testID="names-notice" /> : null}
            {offline ? <Banner tone="info" icon="offline" message={w.t('signIn.needsConnection')} /> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} label={w.t('names.save')} onPress={() => void save()} loading={busy} testID="save-names" />
              <Button label={w.t('common.back')} variant="ghost" onPress={nav.back} />
            </View>
          </View>
        </Padded>
      )}
    </Page>
  );
}

/**
 * How a name clip is recorded: mono and small, Opus in WebM on the web, AAC in MP4 on phones. A name clip is not a voice
 * note (there are none in YuhShi, owner 2026-12-18): a few seconds of the person saying their own name, on the profile.
 */
const NAME_CLIP: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 24000,
  android: { extension: '.m4a', outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { extension: '.m4a', outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.LOW },
  web: { mimeType: 'audio/webm;codecs=opus', bitsPerSecond: 24000 },
};

/** Name pronunciation (owner, 2026-12-09, improvement 10): a short clip on the profile only, deletable any time. */
function Pronunciation() {
  const { w, session, snap, platform } = useApp();
  const recorder = useAudioRecorder(NAME_CLIP);
  const state = useAudioRecorderState(recorder, 250);
  const headers = useAuthHeaders();
  const [has, setHas] = useState(snap.me?.pronunciation === true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const max = edits.names.pronunciation.maxSeconds;
  const seconds = Math.floor(state.durationMillis / 1000);
  const source = useMemo(() => (snap.me && has ? { uri: `${platform.apiBase}/v1/people/${snap.me.userId}/pronunciation?v=${version}`, ...(headers ? { headers } : {}) } : null), [snap.me, has, platform, headers, version]);
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);
  async function start() {
    if (!(await mayStart('name')) || !(await requestRecordingPermissionsAsync()).granted) return setNote(w.t('turn.micNeeded'));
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
    const r = await session.api.post('/v1/me/pronunciation', { data: await base64Of(recorder.uri) });
    setBusy(false);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('signIn.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    setHas(true);
    setVersion((v) => v + 1);
    setNote(w.t('edits.pronunciationSaved'));
  }
  useEffect(() => {
    if (state.isRecording && seconds >= max) void stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, state.isRecording]);
  return (
    <View style={{ gap: space.xs }} testID="pronunciation">
      <Text variant="label.control">{w.t('edits.pronunciation')}</Text>
      <Text variant="meta.footnote" tone="secondary">{w.t('edits.pronunciationHint', { seconds: max })}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {state.isRecording ? (
          <Button size="sm" icon="check" label={w.t('turn.stopVoice', { seconds })} onPress={() => void stop()} testID="pronunciation-stop" />
        ) : (
          <Button size="sm" variant="secondary" icon="audio" label={w.t(has ? 'edits.pronunciationAgain' : 'edits.pronunciationRecord')} loading={busy} onPress={() => void start()} testID="pronunciation-record" />
        )}
        {has && !state.isRecording ? (
          <>
            <Button size="sm" variant="ghost" icon={status.playing ? 'pause' : 'pronounce'} label={w.t(status.playing ? 'videoEditor.pause' : 'edits.pronunciationPlay')} onPress={() => (status.playing ? player.pause() : (player.seekTo(0), player.play()))} testID="pronunciation-play" />
            <Button
              size="sm"
              variant="ghost"
              icon="delete"
              label={w.t('edits.pronunciationDelete')}
              onPress={async () => {
                const r = await session.api.del('/v1/me/pronunciation');
                if (r.ok) {
                  setHas(false);
                  setNote(w.t('edits.pronunciationDeleted'));
                }
              }}
              testID="pronunciation-delete"
            />
          </>
        ) : null}
      </View>
      {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
    </View>
  );
}
