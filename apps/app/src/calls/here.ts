/**
 * Which calls work on this device (registers/calls.v1.json phoneApps). A browser has them all. The phone apps have those
 * between people who keep up with each other; a YuhHop, a YuhPub and the rooms wait there, because the check that covers
 * nudity and the picture that goes with a report run only in a browser so far.
 */
import { Platform } from 'react-native';
import { calls } from '@yuhshi/registers/calls';

export type CallKind = 'yuhgo' | 'g-yuhgo' | 'yuhhop' | 'yuhpub' | 'room';
/** This kind waits for a later build of the phone apps, and says so instead of opening. */
export const waitsInApp = (kind: CallKind): boolean => Platform.OS !== 'web' && !(calls.phoneApps.kinds as readonly string[]).includes(kind);
export const callsHere = (kind: CallKind): boolean => typeof RTCPeerConnection !== 'undefined' && !waitsInApp(kind);
