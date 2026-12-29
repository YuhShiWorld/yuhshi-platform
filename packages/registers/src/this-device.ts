// Settings › This device (NOTICE 124 and 125; registers/this-device.v1.json): the kinds of things YuhShi keeps on a
// device, which can be removed one by one, and which stay. No device in here, so the app and the tests read the same.
import register from '../../../registers/this-device.v1.json';

export const thisDevice = register;
export type HeldKind = { id: string; icon: string; items: string[]; back: 'wifi' | 'open' | 'new' | 'never' };
export const HELD_KINDS = register.kinds as HeldKind[];
export type StaysKind = { id: string; icon: string; items: string[] };
export const STAYS = register.stays as StaysKind[];

/** One thing kept for offline starts, by its name without the person: may it go? What waits to be sent never does. */
export const copyMayGo = (name: string): boolean => !(name in register.neverInCopies);
/** One unfinished draft, by its kind: may it go? A message waiting to be sent never does. */
export const draftMayGo = (kind: string): boolean => !(kind in register.neverInDrafts);
/** Settings that stay when the rest go back to how YuhShi starts. */
export const KEPT_PREFS = Object.keys(register.keptPrefs);
