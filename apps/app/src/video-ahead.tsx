/**
 * Hidden players (registers/video.v1.json playback.exceptions, "hidden players that only read a video's length, frames or
 * encode it"): the next videos loading ahead, out of sight, and the scrub picture, which shows a still frame. Nobody
 * hears them, so they are muted; every video a person watches starts with its sound (rule 22).
 */
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { borderWidth, parts, radius, space } from '@yuhshi/tokens';
import { Text, useCinema } from '@yuhshi/ui';
import { useApp } from './context';

/** 3:12 */
export const timeOf = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/** Where a video plays from, cached on phones so a video loaded ahead plays from what is already there. */
export function useVideoSource(id: string, copy: 'main' | 'small') {
  const { platform } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  return useMemo(() => ({ uri: `${platform.apiBase}/v1/videos/${id}/file?copy=${copy}`, useCaching: Platform.OS !== 'web', ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }), [platform, id, copy, token]);
}

export function Warm({ id, copy }: { id: string; copy: 'main' | 'small' }) {
  const source = useVideoSource(id, copy);
  const player = useVideoPlayer(source, (p) => {
    p.muted = true;
    p.loop = false;
  });
  return <VideoView player={player} nativeControls={false} style={{ width: 1, height: 1 }} testID={`next-up-${id}`} />;
}

/** A small picture of the moment under the finger, with its time; muted and still, its own player seeks there. */
export function ScrubPreview({ id, copy, aspect, at, left, width }: { id: string; copy: 'main' | 'small'; aspect: number; at: number; left: number; width: number }) {
  const cinema = useCinema();
  const source = useVideoSource(id, copy);
  const player = useVideoPlayer(source, (p) => {
    p.muted = true;
    p.loop = false;
  });
  const last = useRef(0);
  useEffect(() => {
    const now = Date.now();
    if (now - last.current < parts.scrub.previewEveryMs) return;
    last.current = now;
    player.currentTime = at;
  }, [player, at]);
  const w = parts.scrub.preview;
  const h = Math.round(w / Math.max(0.3, Math.min(aspect || 1, 3)));
  const x = Math.max(0, Math.min(width - w, left - w / 2));
  return (
    <View pointerEvents="none" style={{ position: 'absolute', bottom: space.xl, left: x, width: w, alignItems: 'center', gap: space.xxs }} testID="video-scrub-preview">
      <View style={{ width: w, height: h, borderRadius: radius.md, overflow: 'hidden', borderWidth: borderWidth.focus, borderColor: cinema.ink, backgroundColor: cinema.glassStrong }}>
        <VideoView player={player} nativeControls={false} contentFit="cover" style={{ width: '100%', height: '100%' }} />
      </View>
      <Text variant="label.control" color={cinema.ink} style={[{ fontWeight: '700' }, parts.rail.textShadow]} testID="video-scrub-time">{timeOf(at)}</Text>
    </View>
  );
}

