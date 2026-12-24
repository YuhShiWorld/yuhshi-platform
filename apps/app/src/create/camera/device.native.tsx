/**
 * The camera on phones (＋ Create, owner 2026-12-09): expo-camera's CameraView in video mode. The camera and
 * microphone are asked for only when ＋ Create opens (Permissions canvas: in context); a clip is a file on the phone
 * from the moment it stops.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking } from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useApp } from '../../context';
import { mayUse, onAllowed } from '../../permissions';
import type { Camera, CameraState, Facing, Recorded } from './device';

export type { Camera, CameraState, Facing, Recorded };

export function useCamera(active: boolean): Camera {
  const [cam, , readCam] = useCameraPermissions();
  const [mic, , readMic] = useMicrophonePermissions();
  const { hidden } = useApp();
  const [tries, setTries] = useState(0);
  const [said, setSaid] = useState<'yes' | 'no' | null>(null);
  const [facing, setFacing] = useState<Facing>('front');
  const [torch, setTorchOn] = useState(false);
  const view = useRef<CameraView | null>(null);
  const rec = useRef<{ done: Promise<{ uri: string } | undefined>; at: number } | null>(null);

  useEffect(() => {
    if (!active) return;
    // Why first, then the phone's own question (rule "permissions"); the two hooks then read the answer.
    void mayUse('film', { again: tries > 0 }).then((may) => {
      setSaid(may.camera ? 'yes' : 'no');
      void readCam();
      void readMic();
    });
  }, [active, tries, readCam, readMic]);

  // Allowed in the phone's settings meanwhile: it opens by itself on coming back.
  const shut = active && cam !== null && !cam.granted && !cam.canAskAgain;
  useEffect(() => (shut ? onAllowed(() => setTries((n) => n + 1)) : undefined), [shut]);

  const state: CameraState = !cam || said === null ? 'asking' : said === 'yes' && cam.granted ? 'on' : 'off';

  const start = useCallback(() => {
    if (!view.current || rec.current) return false;
    rec.current = { done: view.current.recordAsync(), at: Date.now() };
    return true;
  }, []);
  const stop = useCallback(async (): Promise<Recorded | null> => {
    const r = rec.current;
    rec.current = null;
    if (!r) return null;
    view.current?.stopRecording();
    const out = await r.done.catch(() => undefined);
    return out?.uri ? { blob: null, uri: out.uri, type: 'video/mp4', seconds: (Date.now() - r.at) / 1000 } : null;
  }, []);

  const snap = useCallback(async (): Promise<Recorded | null> => {
    const out = await view.current?.takePictureAsync({ quality: 0.92 }).catch(() => undefined);
    return out?.uri ? { blob: null, uri: out.uri, type: 'image/jpeg', seconds: 0 } : null;
  }, []);

  const surface: ReactNode =
    active && !hidden && state === 'on' ? (
      <CameraView ref={view} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} facing={facing} mode="video" enableTorch={torch} mute={!mic?.granted} />
    ) : null;

  return {
    state,
    facing,
    flip: () => setFacing((f) => (f === 'front' ? 'back' : 'front')),
    torch,
    setTorch: (on) => {
      if (facing === 'front') return false;
      setTorchOn(on);
      return true;
    },
    start,
    stop,
    snap,
    retry: () => setTries((n) => n + 1),
    bytesPerSecond: 1_000_000,
    surface,
  };
}

export async function freeBytes(): Promise<number | null> {
  return null;
}

export const canOpenSettings = true;
export function openSettings(): void {
  void Linking.openSettings();
}
