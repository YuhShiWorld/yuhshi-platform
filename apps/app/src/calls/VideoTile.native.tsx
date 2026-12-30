/** The same picture in the phone builds, drawn by the phone itself (LiveKit's WebRTC). Same shape as VideoTile.tsx. */
import { RTCView } from '@livekit/react-native-webrtc';
import { useEffect } from 'react';
import { View } from 'react-native';
import { cinemaDark } from '@yuhshi/tokens';
import type { VideoTileProps } from './VideoTile';

export type { VideoTileProps } from './VideoTile';
type Native = MediaStream & { toURL: () => string };
type Track = MediaStreamTrack & { remote?: boolean };

export function VideoTile({ stream, muted, mirror, soft, label, testID, whole }: VideoTileProps) {
  // The phone plays the other person's sound by itself, so Sound off is said to their track; never to your own microphone.
  useEffect(() => {
    for (const t of (stream?.getAudioTracks() ?? []) as Track[]) if (t.remote) t.enabled = !muted;
  }, [stream, muted]);
  return (
    <View accessible accessibilityLabel={label} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, overflow: 'hidden', backgroundColor: cinemaDark.background }} testID={testID}>
      {/* Until both are ready nothing of the picture shows at all. */}
      {stream && !soft ? <RTCView streamURL={(stream as Native).toURL()} mirror={mirror === true} objectFit={whole ? 'contain' : 'cover'} zOrder={mirror ? 1 : 0} style={{ flex: 1 }} /> : null}
    </View>
  );
}
