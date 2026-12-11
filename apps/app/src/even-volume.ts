/**
 * Even volume (registers/video.v1.json loudness): every video and voice note plays at the same comfortable level.
 * Loud ones are turned down to -14 LUFS (never turned up); with Even volume on (the default, Settings > Videos),
 * sudden loud moments are also brought down gently, except in videos their creator marked as music. Playback only:
 * the creator's file is never changed.
 */
import { useEffect } from 'react';
import { steadyCutDb, volumeFor } from '@yuhshi/loudness';
import { useApp } from './context';

export type Level = { integrated: number | null; gainDb: number; shortTerm: number[] | null; stepSeconds: number; music: boolean };

/** The player volume (0–1) for a moment of a sound. */
export function volumeAt(level: Level | null | undefined, t: number, steady: boolean): number {
  if (!level) return 1;
  const cut = steady && !level.music && level.shortTerm ? steadyCutDb(t, level.shortTerm, level.stepSeconds, level.gainDb) : 0;
  return volumeFor(level.gainDb + cut);
}

type VolumePlayer = {
  volume: number;
  timeUpdateEventInterval?: number;
  addListener?: (event: 'timeUpdate', fn: (e: { currentTime: number }) => void) => { remove(): void };
};

/**
 * The person's own volume (owner, 2026-12-11: volume gestures), from 0.01 to 1, on top of Even volume: every player
 * plays at Even volume's level times this, so turning a loud video down never undoes the evening out, and a level set
 * on one video carries to the next for the rest of the visit. Silence is sound off (`muted`), never level 0.
 */
let personal = 1;
const listeners = new Set<() => void>();
const gains = new WeakMap<object, number>();
export function personalVolume(): number {
  return personal;
}
export function setPersonalVolume(v: number): void {
  personal = Math.max(0.01, Math.min(1, v));
  listeners.forEach((f) => f());
}
const apply = (player: VolumePlayer, gain: number) => {
  gains.set(player, gain);
  player.volume = gain * personal;
};

/** Applies Even volume (and the person's own level) to an expo-video player for as long as it is shown. */
export function useEvenVolume(player: VolumePlayer, level: Level | null | undefined): void {
  const { prefs } = useApp();
  const steady = prefs.evenVolume !== false;
  useEffect(() => {
    const again = () => apply(player, gains.get(player) ?? 1);
    listeners.add(again);
    return () => void listeners.delete(again);
  }, [player]);
  useEffect(() => {
    apply(player, volumeAt(level, 0, steady));
    if (!level || !steady || level.music || !level.shortTerm || !player.addListener) return;
    player.timeUpdateEventInterval = 0.25;
    const sub = player.addListener('timeUpdate', ({ currentTime }) => {
      apply(player, volumeAt(level, currentTime, true));
    });
    return () => sub.remove();
  }, [player, level, steady]);
}
