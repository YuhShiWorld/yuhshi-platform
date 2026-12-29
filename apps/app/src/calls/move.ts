/**
 * A YuhGo or G-YuhGo that may go on on another device of the same person (registers/calls.v1.json incoming.move):
 * offered here for a while, with the camera and microphone as they are, so the other device starts the same way.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { calls as CALLS } from '@yuhshi/registers/calls';
import type { Api } from '../api';

export function useMove(o: { api: Api; /** The call's own address. */ path: string; can: boolean; camera: boolean; mic: boolean }) {
  const { api, path, can, camera, mic } = o;
  const [moving, setMoving] = useState(false);
  // What the other device was last told of the camera and microphone.
  const told = useRef('');
  const as = `${camera}/${mic}`;
  const toggle = useCallback(async () => {
    told.current = as;
    const r = await api.post(`${path}/move`, { on: !moving, camera, mic });
    if (r.ok) setMoving(!moving);
  }, [api, path, moving, camera, mic, as]);
  useEffect(() => {
    if (!moving) return;
    // Turned off or on while it waits: said again, which offers it for the same time from now.
    if (told.current !== as) {
      told.current = as;
      void api.post(`${path}/move`, { on: true, camera, mic });
    }
    const t = setTimeout(() => setMoving(false), CALLS.incoming.move.offerSeconds * 1000);
    return () => clearTimeout(t);
  }, [moving, camera, mic, as, api, path]);
  // A recording began, or the others left: it stays here.
  useEffect(() => {
    if (!moving || can) return;
    setMoving(false);
    void api.post(`${path}/move`, { on: false });
  }, [moving, can, api, path]);
  return { moving, toggle };
}
