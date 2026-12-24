/** expo-audio in tests: nothing records or plays; the screens only need the shapes. */
export const AudioQuality = { MIN: 0, LOW: 32, MEDIUM: 64, HIGH: 96, MAX: 127 } as const;
export const IOSOutputFormat = { MPEG4AAC: 'aac ' } as const;
export type RecordingOptions = Record<string, unknown>;
export async function requestRecordingPermissionsAsync() {
  return { granted: false };
}
export async function setAudioModeAsync() {}
export function useAudioRecorder() {
  return { uri: null, record() {}, async stop() {}, async prepareToRecordAsync() {} };
}
export function useAudioRecorderState() {
  return { isRecording: false, durationMillis: 0 };
}
export function useAudioPlayer() {
  return { play() {}, pause() {}, async seekTo() {} };
}
export function useAudioPlayerStatus() {
  return { playing: false, didJustFinish: false, duration: 0, currentTime: 0 };
}
export function createAudioPlayer() {
  return { play() {}, pause() {}, remove() {} };
}
