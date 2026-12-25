/**
 * YuhShi's own alert sounds (registers/push.v1.json sounds; made by scripts/alert-sounds.py). The phone apps play them
 * with an alert; here one is heard when someone taps it to choose. Never by itself.
 */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import type { AlertSound } from '@yuhshi/registers/push';

export const SOUND_FILES: Record<AlertSound, () => number> = {
  live: () => require('./sounds/yuhshi_live.wav'),
  video: () => require('./sounds/yuhshi_video.wav'),
  event: () => require('./sounds/yuhshi_event.wav'),
  message: () => require('./sounds/yuhshi_message.wav'),
  tine: () => require('./sounds/yuhshi_tine.wav'),
  breath: () => require('./sounds/yuhshi_breath.wav'),
  bell: () => require('./sounds/yuhshi_bell.wav'),
  drum: () => require('./sounds/yuhshi_drum.wav'),
};

let player: AudioPlayer | null = null;
/** Plays it once; a second tap starts again, and only one is ever heard. */
export function hearSound(sound: AlertSound): void {
  player?.remove();
  player = createAudioPlayer(SOUND_FILES[sound]());
  player.play();
}
export function stopSound(): void {
  player?.remove();
  player = null;
}
