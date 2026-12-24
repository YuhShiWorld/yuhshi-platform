/**
 * Recording a YuhDuet in the browser (registers/duets.v1.json): the first video and the camera are drawn into one
 * picture, always at the same size, and their sound is mixed. Nothing is encoded on YuhShi's server. The front camera
 * looks like a mirror on the screen; the recording itself is never mirrored. The phone apps follow with their builds.
 */
import { cover, duetFrame, duets, type Box, type DuetLayout } from '@yuhshi/registers/duets';
import { stage } from '@yuhshi/tokens';

const FPS = 30;
const VIDEO_BITS = 5_000_000;
/** What YuhEdit reads on the most devices comes first; an MP4 with whatever a browser puts in it comes last. */
const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
export const duetType = (can: (t: string) => boolean = (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)): string | null => TYPES.find(can) ?? null;
export const canDuet = (): boolean => typeof document !== 'undefined' && typeof AudioContext !== 'undefined' && duetType() !== null;

export type DuetTake = { blob: Blob; type: string; seconds: number };
export type DuetRecording = { stop: () => Promise<DuetTake | null> };
type Mix = { ctx: AudioContext; source: MediaElementAudioSourceNode };
/** A video element can be joined to one mixer only, so each keeps its own for every take. */
const mixes = new WeakMap<HTMLVideoElement, Mix>();

export async function recordDuet(o: { first: HTMLVideoElement; camera: HTMLVideoElement; stream: MediaStream; aspect: number; layout: DuetLayout }): Promise<DuetRecording | null> {
  const mimeType = duetType();
  if (!mimeType) return null;
  const frame = duetFrame(o.aspect, o.layout);
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const g = canvas.getContext('2d');
  if (!g) return null;
  let mix = mixes.get(o.first);
  if (!mix) {
    const ctx = new AudioContext();
    mix = { ctx, source: ctx.createMediaElementSource(o.first) };
    // Still heard while recording.
    mix.source.connect(ctx.destination);
    mixes.set(o.first, mix);
  }
  const { ctx, source } = mix;
  await ctx.resume().catch(() => undefined);
  const out = ctx.createMediaStreamDestination();
  const firstGain = ctx.createGain();
  firstGain.gain.value = duets.sound.first;
  source.connect(firstGain).connect(out);
  const voice = o.stream.getAudioTracks().length ? ctx.createMediaStreamSource(o.stream) : null;
  const voiceGain = ctx.createGain();
  voiceGain.gain.value = duets.sound.you;
  voice?.connect(voiceGain).connect(out);

  const draw = (v: HTMLVideoElement, b: Box) => {
    if (v.readyState < 2 || !v.videoWidth) return;
    const c = cover(v.videoWidth, v.videoHeight, b);
    g.drawImage(v, c.x, c.y, c.w, c.h, b.x, b.y, b.w, b.h);
  };
  // Painted once: a picture that is late for a moment keeps its last frame instead of turning black.
  g.fillStyle = stage.night;
  g.fillRect(0, 0, frame.width, frame.height);
  const tick = () => {
    draw(o.first, frame.first);
    draw(o.camera, frame.you);
  };
  const picture = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(FPS);
  const rec = new MediaRecorder(new MediaStream([...picture.getVideoTracks(), ...out.stream.getAudioTracks()]), { mimeType, videoBitsPerSecond: VIDEO_BITS });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  o.first.pause();
  // Back at the start with its first frame there, so the recording never opens on an empty half.
  if (o.first.currentTime > 0 || o.first.readyState < 2)
    await new Promise<void>((done) => {
      const late = setTimeout(done, 1500);
      o.first.addEventListener('seeked', () => (clearTimeout(late), done()), { once: true });
      o.first.currentTime = 0;
    });
  tick();
  try {
    await o.first.play();
  } catch {
    return null;
  }
  rec.start(1000);
  const begun = performance.now();
  const timer = setInterval(tick, 1000 / FPS);
  let done: Promise<DuetTake | null> | null = null;
  return {
    stop: () =>
      (done ??= (async () => {
        const seconds = (performance.now() - begun) / 1000;
        clearInterval(timer);
        o.first.pause();
        await new Promise<void>((r) => {
          rec.onstop = () => r();
          if (rec.state === 'inactive') r();
          else rec.stop();
        });
        picture.getTracks().forEach((t) => t.stop());
        source.disconnect(firstGain);
        voice?.disconnect();
        const type = mimeType.split(';')[0]!;
        return parts.length ? { blob: new Blob(parts, { type }), type, seconds } : null;
      })()),
  };
}
/** Lets go of a video's mixer when the recorder closes. */
export function endMix(v: HTMLVideoElement): void {
  void mixes.get(v)?.ctx.close().catch(() => undefined);
  mixes.delete(v);
}
