/**
 * Your camera and microphone in a call, a YuhPub or on a stage (rule "permissions"; build session M1): opened through
 * the one door while you are there, and shut at once when you leave, sign out or use Quick hide. The connection stays up
 * meanwhile, so coming back never drops the call.
 */
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context';
import { onAllowed, openMedia, type CameraIs } from '../permissions';

export type SelfCamera = 'asking' | CameraIs;

export function useCallMedia(o: { on: boolean; need: 'call' | 'talk' | 'look' | 'stage'; height: number; name?: string }): { local: MediaStream | null; camera: SelfCamera; /** The first answer is in: the call can connect, with or without a picture. */ settled: boolean; retry: () => void } {
  const { hidden } = useApp();
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [camera, setCamera] = useState<SelfCamera>('asking');
  const [settled, setSettled] = useState(false);
  const [tries, setTries] = useState(0);
  const { on, need, height, name } = o;
  useEffect(() => {
    if (!on) {
      setLocal(null);
      setSettled(false);
      return;
    }
    if (hidden) return;
    setCamera((c) => (c === 'on' ? c : 'asking'));
    let live = true;
    let got: MediaStream | null = null;
    void openMedia(need, { video: { facingMode: 'user', height: { ideal: height } }, again: tries > 0, ...(name ? { name } : {}) }).then((r) => {
      if (!live) return r.stream?.getTracks().forEach((t) => t.stop());
      got = r.stream;
      setLocal(r.stream);
      setCamera(r.camera);
      setSettled(true);
    });
    return () => {
      live = false;
      got?.getTracks().forEach((t) => t.stop());
      setLocal(null);
    };
    // The name is only for the words; a change of it never opens the camera again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, need, height, hidden, tries]);
  const retry = useCallback(() => setTries((n) => n + 1), []);
  // Someone who chose to go on without is never asked again by itself; only a blocked or missing camera is tried again.
  useEffect(() => (on && (camera === 'off' || camera === 'none') ? onAllowed(retry) : undefined), [on, camera, retry]);
  return { local, camera, settled, retry };
}
