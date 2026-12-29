/** Whether alerts have a sound at all, as this person set it: known from the last look, so a ringing call never waits for an answer. */
import type { PushPrefs } from '@yuhshi/registers/push';

let sounds = true;
let dot = true;
const heard = new Set<() => void>();
export const setRingPrefs = (p: (Pick<PushPrefs, 'sounds'> & Partial<Pick<PushPrefs, 'dot'>>) | null | undefined): void => {
  if (!p) return;
  sounds = p.sounds;
  dot = p.dot !== false;
  heard.forEach((f) => f());
};
/** Whether the icon may have its dot. */
export const dotOn = (): boolean => dot;
export const onRingPrefs = (f: () => void): (() => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
export const soundsOn = (): boolean => sounds;
