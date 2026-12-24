/** An ad's moving picture where it stands: one of the maker's own posted videos, with the platform's controls and its sound. */
import { useVideoPlayer, VideoView } from 'expo-video';
import { useApp } from '../context';
import { useVideoSource } from '../video-ahead';
import { playPlan, type Copies } from '../video-data';

export function AdVideo({ id, copies, label }: { id: string; copies: Copies; label: string }) {
  const { prefs, lite, platform } = useApp();
  const source = useVideoSource(id, playPlan(copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite }).copy);
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    // It starts on a tap, so with sound, unless the person starts videos muted (rule "autoplay-sound").
    p.muted = prefs.videoMuted === true;
    p.play();
  });
  return <VideoView player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={{ width: '100%', height: '100%' }} testID="ad-video-player" />;
}
