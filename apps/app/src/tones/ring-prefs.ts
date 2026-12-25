/** Whether alerts have a sound at all, as this person set it: known from the last look, so a ringing call never waits for an answer. */
import type { PushPrefs } from '@yuhshi/registers/push';

let sounds = true;
export const setRingPrefs = (p: Pick<PushPrefs, 'sounds'> | null | undefined): void => {
  if (p) sounds = p.sounds;
};
export const soundsOn = (): boolean => sounds;
