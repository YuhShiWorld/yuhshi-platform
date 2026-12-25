/**
 * Lenses and backgrounds in calls and lives (registers/lenses.v1.json): your camera's picture is drawn again on your own device
 * with what you chose, and only that drawing is sent, shown to you and recorded. Your sound is never touched. With another
 * background the camera's own picture never leaves the device, not for a moment: until the outline is found, and whenever
 * it is lost, the whole picture is covered. The background is remembered on the device for the next call.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { backOf, isOwnBack, isOwnLens, lenses, type Back, type LensPick } from '@yuhshi/registers/lenses';
import { Backdrop } from '../create/backdrop';
import { drawLens, readyLens } from '../create/lens';
import { loadFinder } from '../create/person';
import { platform, type PrefName } from '../platform';
import { useReducedMotion } from '../reduced-motion';

const KEY = 'yuh_call_back' as PrefName;
const LIVE = lenses.backs.live;
const MAX_SHORT = 720;

export const isBack = (v: unknown): v is Back => v === 'soft' || v === 'strong' || isOwnBack(v);
export function rememberedPick(raw: string | null): LensPick | null {
  return isBack(raw) ? { id: 'none', back: raw } : null;
}

/** Whether this device can send a drawn picture. */
export const canDrawCall = () => Platform.OS === 'web' && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;

export type Trouble = 'covered' | 'slow' | null;

/** Slow only when picture after picture is late, never for one hiccup. */
export function slowness(limitMs: number = LIVE.slowMs, inRow: number = LIVE.slowFrames) {
  let late = 0;
  return (ms: number) => {
    late = ms > limitMs ? late + 1 : 0;
    return late >= inRow;
  };
}

/** A steady beat that a browser doesn't slow down while the call's tab is out of sight. */
function beat(ms: number, tick: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = tick;
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const t = setInterval(tick, ms);
    return () => clearInterval(t);
  }
}

/** Draws the camera's picture with the pick and gives it back as a stream with the same sound. */
export class CallPicture {
  readonly stream: MediaStream;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private video = document.createElement('video');
  private back = new Backdrop(null, true);
  private asked = false;
  private cant = false;
  private busy = false;
  private on = true;
  private from = performance.now();
  private isSlow = slowness();
  private end: () => void;
  private out: MediaStreamTrack;

  constructor(private raw: MediaStream, public pick: LensPick | null, public still: boolean, private tell: (t: Trouble) => void) {
    const set = raw.getVideoTracks()[0]?.getSettings?.() ?? {};
    // A first size, so nothing of another size is ever sent; it follows the camera from its first picture.
    this.canvas.width = set.width ?? 480;
    this.canvas.height = set.height ?? 640;
    Object.assign(this.video, { muted: true, playsInline: true, autoplay: true, srcObject: new MediaStream(raw.getVideoTracks()) });
    void this.video.play().catch(() => undefined);
    this.out = (this.canvas as HTMLCanvasElement & { captureStream(fps: number): MediaStream }).captureStream(LIVE.framesPerSecond).getVideoTracks()[0]!;
    this.stream = new MediaStream([this.out, ...raw.getAudioTracks()]);
    this.end = beat(1000 / LIVE.framesPerSecond, () => void this.draw());
  }

  stop() {
    this.on = false;
    this.end();
    this.out.stop();
    this.video.srcObject = null;
  }

  private async draw() {
    if (this.busy || !this.on) return;
    // Camera off in the call turns the camera's own track off too.
    const show = this.out.enabled;
    for (const t of this.raw.getVideoTracks()) if (t.enabled !== show) t.enabled = show;
    const v = this.video;
    if (!show || v.readyState < 2 || !v.videoWidth) return;
    this.busy = true;
    const began = performance.now();
    try {
      const k = Math.min(1, MAX_SHORT / Math.min(v.videoWidth, v.videoHeight));
      const w = Math.round((v.videoWidth * k) / 2) * 2;
      const h = Math.round((v.videoHeight * k) / 2) * 2;
      const pick = this.pick;
      const behind = backOf(pick);
      if (behind) {
        if (!this.asked) {
          this.asked = true;
          void loadFinder().then((f) => {
            this.back.arrived(f);
            this.cant = !f;
            // Asked again when another background is chosen.
            if (!f) this.asked = false;
          });
        }
        const found = await this.back.paint(v, behind, { from: { x: 0, y: 0, w: v.videoWidth, h: v.videoHeight }, w, h });
        // Chosen away meanwhile: this picture is dropped and the next one is drawn as asked.
        if (!this.on || this.pick !== pick) return;
        this.tell(!found && this.cant ? 'covered' : this.isSlow(performance.now() - began) ? 'slow' : null);
      } else this.tell(null);
      if (this.canvas.width !== w || this.canvas.height !== h) [this.canvas.width, this.canvas.height] = [w, h];
      this.ctx.drawImage(behind ? this.back.canvas : v, 0, 0, w, h);
      drawLens(this.ctx, pick, w, h, this.still ? lenses.motion.stillAt : (performance.now() - this.from) / 1000);
    } finally {
      this.busy = false;
    }
  }
}

export type CallLens = ReturnType<typeof useCallLens>;

export function useCallLens(raw: MediaStream | null) {
  const can = canDrawCall();
  const still = useReducedMotion();
  const [pick, setPick] = useState<LensPick | null>(() => (can ? rememberedPick(platform.prefs.get(KEY)) : null));
  const [recording, setRecording] = useState(false);
  const [drawn, setDrawn] = useState<{ raw: MediaStream; picture: CallPicture } | null>(null);
  const [trouble, setTrouble] = useState<Trouble>(null);
  const now = useRef(pick);
  now.current = pick;
  const stillNow = useRef(still);
  stillNow.current = still;
  // Once drawn, the picture stays drawn while this camera is open: a choice changes it without a new stream, so a recording goes on.
  const wanted = Boolean(raw?.getVideoTracks().length) && can && (pick !== null || recording);
  const [kept, setKept] = useState<MediaStream | null>(null);
  useEffect(() => {
    if (wanted) setKept(raw);
  }, [wanted, raw]);
  const draws = wanted || (kept !== null && kept === raw);
  useEffect(() => {
    if (!draws || !raw) return;
    const picture = new CallPicture(raw, now.current, stillNow.current, setTrouble);
    setDrawn({ raw, picture });
    return () => {
      picture.stop();
      setDrawn(null);
      setTrouble(null);
    };
  }, [draws, raw]);
  useEffect(() => {
    if (!drawn) return;
    drawn.picture.pick = pick;
    drawn.picture.still = still;
  }, [drawn, pick, still]);

  const choose = useCallback((next: LensPick | null) => {
    void readyLens(next).then((ok) => {
      const lens = ok ? next : null;
      setPick(lens);
      if (lens?.back) platform.prefs.set(KEY, lens.back);
      else platform.prefs.remove(KEY);
    });
  }, []);
  const ready = drawn && drawn.raw === raw ? drawn.picture.stream : null;
  const local = draws ? ready : raw;
  return {
    /** What is sent and shown: never the camera's own picture while something is chosen. */
    local,
    /** What a recording may take: only a drawn picture, so a background chosen halfway is in it from then on. */
    forRecording: can && raw?.getVideoTracks().length ? ready : local,
    recording: setRecording,
    can,
    pick,
    choose,
    trouble,
    /** You see yourself as in a mirror, except when that would turn words or a culture's picture round. */
    mirror: !pick || pick.id === 'none' || (isOwnLens(pick.id) && pick.id !== 'hello'),
  };
}
