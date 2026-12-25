/**
 * The phone's side of permissions (registers/permissions.v1.json; build session M1): same shape as media-door.ts. The
 * phone shows its own question once; after a no, only the phone's settings can change it.
 */
import { AppState, Linking } from 'react-native';
import { setIsAudioActiveAsync } from 'expo-audio';
import { Camera } from 'expo-camera';
import type { Browser, SystemSays } from '@yuhshi/registers/permissions';

export type Kind = 'camera' | 'microphone';
const now = { camera: () => Camera.getCameraPermissionsAsync(), microphone: () => Camera.getMicrophonePermissionsAsync() };
const ask = { camera: () => Camera.requestCameraPermissionsAsync(), microphone: () => Camera.requestMicrophonePermissionsAsync() };

export async function systemSays(kind: Kind): Promise<SystemSays> {
  const p = await now[kind]();
  return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked';
}
/** Coming back from the phone's settings. */
export function onSystemChange(tell: () => void): () => void {
  const s = AppState.addEventListener('change', (state) => state === 'active' && tell());
  return () => s.remove();
}
export const pretendSaid = (): boolean => false;
export const canOpenMedia = (): boolean => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
export const openStream = (c: MediaStreamConstraints): Promise<MediaStream> => navigator.mediaDevices.getUserMedia(c);
export async function askSystem(kinds: readonly Kind[]): Promise<void> {
  for (const k of kinds) if ((await systemSays(k)) === 'ask') await ask[k]();
}
export const where = (): { browser: Browser | 'phone'; computer: 'windows' | 'mac' | null } => ({ browser: 'phone', computer: null });
export const canOpenSettings = true;
export const openSettings = (): void => void Linking.openSettings();
/** An app's own files are never cleared by the phone by itself. */
export const keptSafe = async (): Promise<boolean | null> => true;
export const keepSafe = async (): Promise<boolean> => true;
export const keepAsks = (): boolean => false;
export const smallWindow = (): boolean => true;
export function hush(): () => void {
  void setIsAudioActiveAsync(false).catch(() => undefined);
  return () => void setIsAudioActiveAsync(true).catch(() => undefined);
}
/** Showing a screen waits for the phone builds (registers/permissions.v1.json "screen"). */
export const canShowScreen = (): boolean => false;
export const openScreen = (): Promise<MediaStream> => Promise.reject(new Error('not on phones yet'));
