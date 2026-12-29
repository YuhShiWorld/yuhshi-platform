/** Records a sound with the microphone, on only while it records (rule "permissions"). */
import { useCallback, useEffect } from 'react';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { acceptFor, media, pickedOk } from '@yuhshi/registers/media';
import { notice } from '@yuhshi/registers/notice';
import { Button } from '@yuhshi/ui';
import type { Words } from '@yuhshi/i18n';
import { useApp } from '../context';
import { mayStart } from '../permissions';
import { pickSoundFile } from '../pick-file';

const OWN = notice.sounds.own;

export function Record({ label, onStart, onNote, onDone, testID }: { label: string; onStart: () => boolean; onNote: (n: string) => void; onDone: (b: Blob) => void; testID: string }) {
  const { w } = useApp();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 200);
  const on = state.isRecording;
  const start = async () => {
    if (!onStart()) return;
    try {
      if (!(await mayStart('voice')) || !(await requestRecordingPermissionsAsync()).granted) return onNote(w.t('tones.cantRecord'));
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch {
      onNote(w.t('tones.cantRecord'));
    }
  };
  const stop = useCallback(async () => {
    await recorder.stop().catch(() => undefined);
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    if (recorder.uri) onDone(await (await fetch(recorder.uri)).blob());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder]);
  const long = on && state.durationMillis >= OWN.maxSeconds * 1000;
  useEffect(() => {
    if (long) void stop();
  }, [long, stop]);
  return <Button size="sm" variant="secondary" selected={on} icon="audio" label={on ? w.t('tones.recording') : label} onPress={() => void (on ? stop() : start())} testID={testID} />;
}

/** One sound file of the person's own choosing, or what is wrong with it. Nothing chosen: null. */
export async function chooseSound(w: Words): Promise<{ blob: Blob; name: string | undefined } | { problem: string } | null> {
  const f = await pickSoundFile(acceptFor('audioFile'));
  if (!f) return null;
  if (!pickedOk('audioFile', f)) return { problem: w.t('tones.badType') };
  if (f.size > media.kinds.audioFile.pickedMaxBytes) return { problem: w.t('tones.tooBig') };
  return { blob: f.blob, name: f.name ?? undefined };
}
