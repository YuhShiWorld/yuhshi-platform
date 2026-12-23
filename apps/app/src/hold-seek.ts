/**
 * Press and hold to move through a video, the same on every player (owner, 2026-12-11: "left and right press hold";
 * 2026-12-23: "all the play screen gestures should be applicable" in the YuhYarn player too): holding the end side
 * plays at twice the speed, holding the start side steps back, holding the middle opens the controls circle. Numbers
 * from `parts.scrub` only; no player sets its own.
 */
import type { VideoPlayer } from 'expo-video';
import { parts } from '@yuhshi/tokens';

const S = parts.scrub;
export type HoldZone = 'rw' | 'ff' | 'circle';

/** Which hold a finger starts, from how far across the picture it is (0 at the left edge to 1 at the right; video timelines keep their direction in every language). */
export function holdZone(share: number): HoldZone {
  return share > 1 - S.holdSide ? 'ff' : share < S.holdSide ? 'rw' : 'circle';
}

/** Starts fast-forward or rewind on a player; call what it returns when the finger lets go. */
export function startHoldSeek(player: VideoPlayer, zone: 'rw' | 'ff'): () => void {
  if (zone === 'ff') {
    const rate0 = player.playbackRate;
    player.playbackRate = S.holdRate;
    return () => {
      player.playbackRate = rate0;
    };
  }
  const wasPlaying = player.playing;
  player.pause();
  const t = setInterval(() => player.seekBy(-S.holdBackSeconds), S.holdBackEveryMs);
  return () => {
    clearInterval(t);
    if (wasPlaying) player.play();
  };
}
