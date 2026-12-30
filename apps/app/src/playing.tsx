/**
 * One video's player: its source, sound, even volume and sizes. `usePlaying` is the player alone (the deck keeps it before and
 * after the video is on screen, video-deck.tsx); `Playing` is the player with its picture, for a video on its own.
 */
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useMemo, useRef } from 'react';
import { Platform, View } from 'react-native';
import { useApp } from './context';
import { useEvenVolume, type Level } from './even-volume';
import { onSoundAllowed, onSoundRefused, soundAllowed } from './sound-first';
import { useVideoSource } from './video-ahead';
import { useFeed, useFollowed, type Stream } from './video-follow';

type Which = { id: string; copy: 'main' | 'small'; localUri?: string | undefined; stream?: Stream | null | undefined; limit?: number; loudness: Level | null };

/** The browser's own <video> of a player shown on this page. */
const elementOf = (id: string) =>
  typeof document === 'undefined' ? null : document.querySelector<HTMLVideoElement>(`[data-testid="video-player-${id}"] video, video[data-testid="video-player-${id}"]`);

/** `on`: it is the video being watched. Off, it only gets ready: paused, at its start, with its first seconds and picture. */
export function usePlaying({ id, copy, localUri, stream, limit = Infinity, loudness, on: autoPlay, onBlocked, onSound }: Which & { on: boolean; onBlocked?: (() => void) | undefined; onSound?: (() => void) | undefined }): { player: VideoPlayer } {
  const remote = useVideoSource(id, copy);
  const file = useMemo(() => (localUri ? { uri: localUri } : remote), [localUri, remote]);
  // Its sizes, once YuhShi's server has made them (rule "video-stream"); else the file, as before.
  const { source, feed, failed } = useFollowed(id, file, stream, limit, Boolean(localUri), autoPlay);
  // Every video starts with sound (owner, 2026-12-10: "throughout the entire YuhShi ecosystem").
  // The player itself never loops; replaying and moving on are decided by the rule "auto-next" (useAutoNext).
  const { prefs } = useApp();
  const chosenMute = prefs.videoMuted === true;
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    // With sound, unless the person chose to start videos muted (rule "autoplay-sound").
    p.muted = chosenMute;
    if (autoPlay) p.play();
  });
  useEvenVolume(player, loudness);
  useFeed(id, player, { feed, failed, followed: feed !== null || (source !== null && source !== file), autoPlay });
  const says = useRef({ onBlocked, onSound });
  says.current = { onBlocked, onSound };
  const was = useRef(autoPlay);
  // Start again once the view is on screen: on the web the player drops a play() that comes before its video
  // element exists (the setup above runs first), so videos never started there. Calling it twice is harmless.
  useEffect(() => {
    // From getting ready to being watched: with its sound, unless the person chose otherwise.
    if (autoPlay && !was.current) player.muted = chosenMute;
    if (!autoPlay && was.current) {
      // Left: it waits at its start, for the swipe back.
      player.pause();
      player.currentTime = 0;
    }
    was.current = autoPlay;
    if (autoPlay) player.play();
    if (!autoPlay || chosenMute || Platform.OS !== 'web' || soundAllowed()) return;
    // A browser may refuse sound before the first tap of a visit: then it plays muted, with "Tap for sound", and
    // gets its sound back at the first tap or key anywhere.
    let cancel = () => undefined as void;
    const stop = onSoundRefused(() => {
      player.muted = true;
      player.play();
      says.current.onBlocked?.();
      cancel = onSoundAllowed(() => {
        player.muted = false;
        player.play();
        says.current.onSound?.();
      });
    });
    return () => {
      stop();
      cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, autoPlay]);
  // Some browsers (iPhone's) fetch nothing of a video until it plays: one that gets ready there plays silently for a moment,
  // out of sight, and waits at its first picture.
  useEffect(() => {
    if (autoPlay || Platform.OS !== 'web') return;
    let live = true;
    const wake = setTimeout(() => {
      const el = elementOf(id);
      if (!el || !el.paused || el.readyState >= 2 || el.networkState !== el.NETWORK_IDLE || !el.src) return;
      el.muted = true;
      void el.play().then(
        () => {
          if (!live) return;
          el.pause();
          el.currentTime = 0;
        },
        () => undefined,
      );
    }, 400);
    return () => {
      live = false;
      clearTimeout(wake);
    };
  }, [autoPlay, id, player]);
  return { player };
}

export function Playing({ label, style, autoPlay, onBlocked, onSound, fit = 'contain', onHandle, ...which }: Which & { label: string; style: object; autoPlay: boolean; onBlocked?: () => void; onSound?: () => void; fit?: 'contain' | 'cover'; onHandle?: (h: { player: VideoPlayer; view: VideoView | null } | null) => void }) {
  const { player } = usePlaying({ ...which, on: autoPlay, onBlocked, onSound });
  const view = useRef<VideoView>(null);
  useEffect(() => {
    onHandle?.({ player, view: view.current });
    return () => onHandle?.(null);
  }, [player, onHandle]);
  // On the stage YuhShi's own controls take over (onHandle); elsewhere the platform's controls.
  const picture = (box: object, name?: string) => <VideoView ref={view} player={player} nativeControls={!onHandle} allowsPictureInPicture playsInline contentFit={fit} accessibilityLabel={label} {...(name ? { testID: name } : {})} style={box} />;
  if (Platform.OS !== 'web') return picture(style, `video-player-${which.id}`);
  // In a browser expo-video gives its <video> no name of its own, so it is found inside this one: by hls.js, by floating when
  // YuhShi is left, and by the shadow behind the words on a bright picture.
  return <View style={style} testID={`video-player-${which.id}`}>{picture({ width: '100%', height: '100%' })}</View>;
}
