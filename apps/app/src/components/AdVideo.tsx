/** An ad's moving picture where it stands: one of the maker's own posted videos, with the platform's controls and its sound. */
import { useVideoPlayer, VideoView } from 'expo-video';
import { useApp } from '../context';
import { useVideoSource } from '../video-ahead';
import { useWatched } from './ad-watched';
import { playPlan, type Copies } from '../video-data';

export function AdVideo({ id, copies, label, show = null }: { id: string; copies: Copies; label: string; /** Which showing it is, so watching it can be counted. */ show?: string | null }) {
  const { prefs, lite, platform } = useApp();
  const source = useVideoSource(id, playPlan(copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite }).copy);
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    // It starts on a tap, so with sound, unless the person starts videos muted (rule "autoplay-sound").
    p.muted = prefs.videoMuted === true;
    p.play();
  });
  useWatched(player, show);
  return <VideoView player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={{ width: '100%', height: '100%' }} testID="ad-video-player" />;
}
