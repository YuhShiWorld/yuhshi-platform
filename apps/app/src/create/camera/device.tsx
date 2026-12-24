/**
 * The camera on the web (＋ Create, owner 2026-12-09): the webcam or phone camera, shown in a
 * plain <video> placed inside a View, and recorded clip by clip with MediaRecorder. The camera and microphone are
 * asked for only when ＋ Create opens, through the one door (rule "permissions"), and released as soon as it closes or
 * Quick hide covers YuhShi.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useApp } from '../../context';
import { onAllowed, openMedia } from '../../permissions';

export type CameraState = 'asking' | 'on' | 'off' | 'none';
export type Facing = 'front' | 'back';
export type Recorded = { blob: Blob | null; uri: string | null; type: string; seconds: number };
export interface Camera {
  state: CameraState;
  facing: Facing;
  flip: () => void;
  torch: boolean;
  /** Flash: a phone's torch where the browser offers it; false when it can't. */
  setTorch: (on: boolean) => boolean;
  start: () => boolean;
  stop: () => Promise<Recorded | null>;
  /** A still photo from the camera as it is now (never mirrored), or null when there is no picture yet. */
  snap: () => Promise<Recorded | null>;
  retry: () => void;
  /** About how many bytes a second of recording takes, for the space left. */
  bytesPerSecond: number;
  surface: ReactNode;
}

const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const BITS = 2_500_000;

function pickType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  return TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) ?? '';
}

export function useCamera(active: boolean): Camera {
  const [state, setState] = useState<CameraState>('asking');
  const [facing, setFacing] = useState<Facing>('front');
  const [torch, setTorchOn] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<{ r: MediaRecorder; chunks: Blob[]; at: number; type: string } | null>(null);
  const host = useRef<unknown>(null);
  const videoEl = useRef<HTMLVideoElement | null>(null);
  const { hidden } = useApp();

  useEffect(() => {
    if (!active || hidden) return;
    let live = true;
    setState((s) => (s === 'on' ? s : 'asking'));
    const video = { facingMode: facing === 'front' ? 'user' : 'environment', width: { ideal: 1080 }, height: { ideal: 1920 } };
    void openMedia('film', { video, again: attempt > 0 }).then((r) => {
      if (!live) return r.stream?.getTracks().forEach((t) => t.stop());
      stream.current = r.stream;
      if (videoEl.current) videoEl.current.srcObject = r.stream;
      setTorchOn(false);
      setState(r.camera === 'quiet' ? 'off' : r.camera);
    });
    return () => {
      live = false;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, [active, facing, attempt, hidden]);
  useEffect(() => (active && (state === 'off' || state === 'none') ? onAllowed(() => setAttempt((n) => n + 1)) : undefined), [active, state]);

  // The picture: a plain video element inside the View (the web build draws Views as elements).
  useEffect(() => {
    const el = host.current as unknown as HTMLElement | null;
    if (!el || typeof document === 'undefined') return;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.autoplay = true;
    v.setAttribute('aria-hidden', 'true');
    Object.assign(v.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover' });
    el.appendChild(v);
    videoEl.current = v;
    if (stream.current) v.srcObject = stream.current;
    return () => {
      v.srcObject = null;
      v.remove();
      videoEl.current = null;
    };
  }, [state === 'on']);
  // The front camera shows as a mirror, like looking at yourself; the recording itself is never mirrored.
  useEffect(() => {
    if (videoEl.current) videoEl.current.style.transform = facing === 'front' ? 'scaleX(-1)' : 'none';
  }, [facing, state]);

  const start = useCallback(() => {
    if (!stream.current || recorder.current || typeof MediaRecorder === 'undefined') return false;
    const type = pickType();
    const r = new MediaRecorder(stream.current, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: BITS });
    const rec = { r, chunks: [] as Blob[], at: Date.now(), type: (type || 'video/webm').split(';')[0]! };
    r.ondataavailable = (e) => e.data.size && rec.chunks.push(e.data);
    r.start(1000);
    recorder.current = rec;
    return true;
  }, []);

  const stop = useCallback(
    () =>
      new Promise<Recorded | null>((done) => {
        const rec = recorder.current;
        recorder.current = null;
        if (!rec) return done(null);
        const whole = () => done({ blob: new Blob(rec.chunks, { type: rec.type }), uri: null, type: rec.type, seconds: (Date.now() - rec.at) / 1000 });
        // The camera may already be off (Quick hide): what was recorded is kept.
        if (rec.r.state === 'inactive') return whole();
        rec.r.onstop = whole;
        rec.r.stop();
      }),
    [],
  );

  const snap = useCallback(
    () =>
      new Promise<Recorded | null>((done) => {
        const v = videoEl.current;
        if (!v || !v.videoWidth || typeof document === 'undefined') return done(null);
        const c = document.createElement('canvas');
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        const g = c.getContext('2d');
        if (!g) return done(null);
        g.drawImage(v, 0, 0);
        c.toBlob((b) => done(b ? { blob: b, uri: null, type: 'image/jpeg', seconds: 0 } : null), 'image/jpeg', 0.92);
      }),
    [],
  );

  const setTorch = useCallback((on: boolean) => {
    const track = stream.current?.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
    if (!track || !caps?.torch) return false;
    void track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).then(() => setTorchOn(on), () => setTorchOn(false));
    return true;
  }, []);

  return {
    state,
    facing,
    flip: () => setFacing((f) => (f === 'front' ? 'back' : 'front')),
    torch,
    setTorch,
    start,
    stop,
    snap,
    retry: () => setAttempt((n) => n + 1),
    bytesPerSecond: (BITS + 128_000) / 8,
    surface: <View ref={host as never} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, overflow: 'hidden' }} />,
  };
}

/** Free space on this device, in bytes, when the system says; null when it doesn't. */
export async function freeBytes(): Promise<number | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e?.quota != null ? Math.max(0, e.quota - (e.usage ?? 0)) : null;
  } catch {
    return null;
  }
}

/** Open Settings: the browser has no settings page to open; the words say where the camera is allowed. */
export const canOpenSettings = false;
export function openSettings(): void {}
