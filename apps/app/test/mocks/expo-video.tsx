/** expo-video in tests: a player that never loads anything, and a plain view. */
import { View } from 'react-native';

export function useVideoPlayer(_source: unknown, setup?: (p: { loop: boolean; muted: boolean; volume: number; play(): void }) => void) {
  const p = { loop: false, muted: false, volume: 1, timeUpdateEventInterval: 0, play() {}, pause() {}, addListener: () => ({ remove() {} }) };
  setup?.(p);
  return p;
}
export function VideoView(props: { testID?: string; accessibilityLabel?: string }) {
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} />;
}
