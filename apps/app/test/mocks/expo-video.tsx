/** expo-video in tests: a player that never loads anything, and a plain view. */
import { forwardRef, useState } from 'react';
import { View } from 'react-native';

export function useVideoPlayer(_source: unknown, setup?: (p: { loop: boolean; muted: boolean; volume: number; play(): void }) => void) {
  // One player for the life of the component, as the real one keeps it.
  const [p] = useState(() => {
  const p = { loop: false, muted: false, volume: 1, playing: false, currentTime: 0, duration: 0, playbackRate: 1, preservesPitch: true, timeUpdateEventInterval: 0, play() {}, pause() {}, seekBy() {}, addListener: () => ({ remove() {} }) };
  setup?.(p);
  return p;
  });
  return p;
}
export const VideoView = forwardRef(function VideoView(props: { testID?: string; accessibilityLabel?: string }, _ref) {
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} />;
});
export function isPictureInPictureSupported() {
  return false;
}
