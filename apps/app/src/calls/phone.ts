/**
 * A call and the phone itself (registers/calls.v1.json incoming.locked; modules/yuh-calls): the ring a phone gives by
 * itself, also locked and with YuhShi closed, and a call shown over a locked phone. The phone builds have it
 * (phone.native.ts); in a browser YuhShi rings by itself and there is never a lock to stand over.
 */
import type { WordKey } from '@yuhshi/i18n';

export interface PhoneNow {
  /** The call this phone rings for by itself: YuhShi then makes no ring of its own. */
  ringing: string | null;
  /** Whether a locked phone may show who it is. */
  named: boolean;
  /** YuhShi stands over a locked phone, for a call and nothing else. */
  locked: boolean;
}
export interface PhoneSays {
  ring: () => void;
  answer: (id: string) => void;
  declined: (id: string) => void;
  /** Turned face down. */
  quiet: (id: string) => void;
  /** Ended on the iPhone's own call screen. */
  end: () => void;
}
export const NOT_A_PHONE: PhoneNow = { ringing: null, named: true, locked: false };
/** The screen checks try a locked phone in a browser too (checks/lanes/incoming.py). */
export const usePhoneNow = (): PhoneNow => (globalThis as { __yuhPhone?: PhoneNow }).__yuhPhone ?? NOT_A_PHONE;
/** What the phone says about a call, also what was pressed before YuhShi stood. */
export const onPhone = (_says: PhoneSays): (() => void) => () => undefined;
export const onPhoneMute = (_f: (muted: boolean) => void): (() => void) => () => undefined;
/** Answered, declined or over: the phone's own ring stops. */
export const phoneStop = (_id: string | null): void => undefined;
export const phoneQuiet = (): void => undefined;
/** A call is on, or over. */
export const phoneCall = (_on: boolean): void => undefined;
/** No call any more: the lock screen is back at once. */
export const leaveLock = (): void => undefined;
export const unlockPhone = (): void => undefined;
/** An iPhone shows a call on its own screen, so YuhShi shows none beside it. */
export const PHONE_SHOWS = false;
export const phoneWords = (_say: (key: WordKey, vars?: Record<string, string>) => string): void => undefined;
export const callAddress = async (): Promise<string | null> => null;
/** Whether the phone lets a call fill a locked screen; null where that is no question. */
export const mayFillLock = (): boolean | null => null;
export const openFillLock = (): void => undefined;
