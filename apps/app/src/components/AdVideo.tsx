/** An ad's moving picture where it stands: one of the maker's own posted videos, with the platform's controls and its sound. */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { PlayResting } from '@yuhshi/ui';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useApp } from '../context';
import { useVideoSource } from '../video-ahead';
import { useCut, useWatched, type Cut } from './ad-watched';
import { playPlan, type Copies } from '../video-data';

export function AdVideo({ id, copies, label, show = null, cut = null, stage = false }: { id: string; copies: Copies; label: string; /** Which showing it is, so watching it can be counted. */ show?: string | null; /** The part it plays. */ cut?: Cut | null; /** Full screen, with words and buttons of its own over it: no play bar; a tap pauses it and plays it on. */ stage?: boolean }) {
  const { prefs, lite, platform } = useApp();
  const source = useVideoSource(id, playPlan(copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite }).copy);
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    // It starts on a tap, so with sound, unless the person starts videos muted (rule "autoplay-sound").
    p.muted = prefs.videoMuted === true;
    p.play();
  });
  useCut(player, cut);
  useWatched(player, show, cut);
  const { w } = useApp();
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (!stage) return;
    const s = player.addListener?.('playingChange', () => setOn(player.playing));
    return () => s?.remove();
  }, [player, stage]);
  if (stage)
    return (
      <View style={{ flex: 1 }}>
        <VideoView player={player} nativeControls={false} contentFit="contain" accessibilityLabel={label} style={{ width: '100%', height: '100%' }} testID="ad-video-player" />
        <Pressable accessibilityRole="button" accessibilityLabel={w.t(on ? 'video.controls.pause' : 'video.controls.play')} onPress={() => (player.playing ? player.pause() : player.play())} style={{ position: 'absolute', top: 0, start: 0, end: 0, bottom: 0 }} testID="ad-video-tap" />
        <PlayResting on={!on} />
      </View>
    );
  return <VideoView player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={{ width: '100%', height: '100%' }} testID="ad-video-player" />;
}
