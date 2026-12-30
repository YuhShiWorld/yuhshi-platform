/** The phone builds' side of phone.ts: modules/yuh-calls (Android's call notice, the iPhone's own call screen). */
import { AndroidAudioTypePresets, AudioSession } from '@livekit/react-native';
import { AudioDeviceModule, AudioEngineAvailability } from '@livekit/react-native-webrtc';
import { requireOptionalNativeModule } from 'expo';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { ALERT_SOUNDS } from '@yuhshi/registers/push';
import type { PhoneNow, PhoneSays } from './phone';

export type { PhoneNow, PhoneSays } from './phone';
type Event = 'onRing' | 'onAnswer' | 'onDeclined' | 'onQuiet' | 'onOver' | 'onEnd' | 'onMute' | 'onSound' | 'onAddress';
interface Calls {
  addListener: (event: Event, f: (e: { id?: string; muted?: boolean; on?: boolean }) => void) => { remove: () => void };
  words: (all: Record<string, string>) => void;
  now: () => { ringing: string | null; named: boolean; answered: string | null; locked: boolean };
  stop: (id: string | null) => void;
  quiet: () => void;
  onCall: (on: boolean) => void;
  overLock: (show: boolean) => Promise<void>;
  unlock: () => Promise<void>;
  mayFill: () => boolean;
  openFill: () => void;
  address: () => Promise<string | null>;
}
const phone = requireOptionalNativeModule<Calls>('YuhCalls');
const apple = Platform.OS === 'ios';
export const NOT_A_PHONE: PhoneNow = { ringing: null, named: true, locked: false };
export const PHONE_SHOWS = apple;

let now: PhoneNow = NOT_A_PHONE;
let says: PhoneSays | null = null;
/** Pressed before YuhShi stood. */
let answered: string | null = null;
const heard = new Set<() => void>();
const mutes = new Set<(muted: boolean) => void>();
let looking: ReturnType<typeof setInterval> | null = null;

function answer(id: string): void {
  // The iPhone gives the sound over a moment later (onSound): opened before that, the call would stay silent.
  if (apple) void AudioDeviceModule.setEngineAvailability(AudioEngineAvailability.none).catch(() => undefined);
  if (says) says.answer(id);
  else answered = id;
}
function look(): void {
  if (!phone) return;
  const n = phone.now();
  if (n.answered) answer(n.answered);
  if (n.ringing !== now.ringing || n.named !== now.named || n.locked !== now.locked) {
    // Who it is stays hidden for the whole call if the ring hid it.
    now = { ringing: n.ringing, named: n.ringing ? n.named : now.named, locked: n.locked };
    heard.forEach((f) => f());
  }
  // The phone doesn't say when it is unlocked while YuhShi stands over it.
  if (now.locked && !looking) looking = setInterval(look, 700);
  if (!now.locked && looking) {
    clearInterval(looking);
    looking = null;
  }
}
if (phone) {
  phone.addListener('onRing', () => {
    look();
    says?.ring();
  });
  phone.addListener('onAnswer', (e) => {
    // Taken here, so the next look doesn't answer it a second time.
    phone.now();
    if (e.id) answer(e.id);
    look();
  });
  phone.addListener('onDeclined', (e) => {
    look();
    if (e.id) says?.declined(e.id);
  });
  phone.addListener('onQuiet', (e) => e.id && says?.quiet(e.id));
  phone.addListener('onOver', () => look());
  phone.addListener('onEnd', () => says?.end());
  phone.addListener('onMute', (e) => mutes.forEach((f) => f(e.muted === true)));
  phone.addListener('onSound', (e) => {
    if (e.on) void AudioDeviceModule.setEngineAvailability(AudioEngineAvailability.default).catch(() => undefined);
  });
  AppState.addEventListener('change', look);
  look();
}

const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
const read = () => now;
export const usePhoneNow = (): PhoneNow => useSyncExternalStore(listen, read, read);
export function onPhone(s: PhoneSays): () => void {
  says = s;
  if (answered) {
    const id = answered;
    answered = null;
    s.answer(id);
  }
  return () => {
    if (says === s) says = null;
  };
}
export function onPhoneMute(f: (muted: boolean) => void): () => void {
  mutes.add(f);
  return () => void mutes.delete(f);
}
export function phoneStop(id: string | null): void {
  phone?.stop(id);
  look();
}
export const phoneQuiet = (): void => phone?.quiet();
export function phoneCall(on: boolean): void {
  phone?.onCall(on);
  if (apple) {
    // Whatever happened to the sound in this call, the next one starts clean.
    if (!on) void AudioDeviceModule.setEngineAvailability(AudioEngineAvailability.default).catch(() => undefined);
    return;
  }
  // The loudspeaker unless a headset is there, as in every video call.
  if (on) void AudioSession.configureAudio({ android: { preferredOutputList: ['bluetooth', 'headset', 'speaker', 'earpiece'], audioTypeOptions: AndroidAudioTypePresets.communication } }).then(() => AudioSession.startAudioSession()).catch(() => undefined);
  else void AudioSession.stopAudioSession().catch(() => undefined);
}
export function leaveLock(): void {
  void phone?.overLock(false).catch(() => undefined).then(look);
}
export const unlockPhone = (): void => void phone?.unlock().then(look, () => undefined);
/** The few words the phone needs with YuhShi closed: a name for each ring in its settings, and the line while a call is on. */
export function phoneWords(say: (key: WordKey, vars?: Record<string, string>) => string): void {
  const ring = (sound: string) => say('phone.ring', { sound });
  phone?.words({
    'on-call': say('phone.onCall'),
    'ring-device': ring(say('tones.device')),
    'ring-vibrate': ring(say('tones.vibrate')),
    'ring-quiet': ring(say('push.sound.none')),
    ...Object.fromEntries(ALERT_SOUNDS.map((s) => [`ring-${s}`, ring(say(`push.sound.${s}` as WordKey))])),
  });
}
export const callAddress = async (): Promise<string | null> => (await phone?.address().catch(() => null)) ?? null;
export const mayFillLock = (): boolean | null => (phone && !apple ? phone.mayFill() : null);
export const openFillLock = (): void => phone?.openFill();
