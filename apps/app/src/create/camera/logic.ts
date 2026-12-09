/**
 * ＋ Create as a camera (owner, 2026-12-09, approved brief): the pure rules behind the screen, so they are tested
 * without a camera. Modes, lengths and prompts come from registers/create.v1.json; what a length becomes from
 * registers/video.v1.json.
 */
import { create } from '@yuhshi/registers';
import { videoFormat } from '@yuhshi/registers/video';

const C = create.camera;
export type ModeId = 'glints' | 'yarns' | 'yuhshi' | 'live' | 'lessons';
export type CameraMode = Omit<(typeof C.modes)[number], 'id'> & { id: ModeId };
export type RecordMode = 'glints' | 'yarns' | 'lessons';
export type Timer = (typeof C.timerSeconds)[number];
export type Speed = (typeof C.speeds)[number];
export type Prompt = (typeof C.prompts)[number];

export const MODES: readonly CameraMode[] = C.modes as readonly CameraMode[];
export const PROMPTS: readonly Prompt[] = C.prompts;
export const TIMERS: readonly Timer[] = C.timerSeconds;
export const SPEEDS: readonly Speed[] = C.speeds;

export const isMode = (id: unknown): id is ModeId => MODES.some((m) => m.id === id);
export const mode = (id: ModeId): CameraMode => MODES.find((m) => m.id === id)!;
export const records = (id: ModeId): id is RecordMode => mode(id).records;

/** YuhShi the first time; then the mode used last. */
export function startMode(last: unknown): ModeId {
  return isMode(last) ? last : (C.firstMode as ModeId);
}

/** The mode one step along the strip (swipe or arrow key), stopping at the ends. */
export function stepMode(id: ModeId, by: 1 | -1): ModeId {
  const i = MODES.findIndex((m) => m.id === id);
  return MODES[Math.min(MODES.length - 1, Math.max(0, i + by))]!.id;
}

export function lengthsFor(id: RecordMode): readonly number[] {
  return (mode(id) as { lengths: readonly number[] }).lengths;
}

/** Each mode remembers its own length; a remembered length no longer offered falls back to the default. */
export function lengthFor(id: RecordMode, remembered: Partial<Record<string, number>> | undefined): number {
  const r = remembered?.[id];
  const m = mode(id) as { lengths: readonly number[]; defaultLength: number };
  return r && m.lengths.includes(r) ? r : m.defaultLength;
}

/** The next choice in a short list (Timer, Speed, Length): each tap moves one along and wraps. */
export function cycle<T>(list: readonly T[], now: T): T {
  return list[(list.indexOf(now) + 1) % list.length]!;
}

/** How full the ring around the record button is, 0 to 1. */
export function ringFraction(usedSeconds: number, lengthSeconds: number): number {
  if (lengthSeconds <= 0) return 0;
  return Math.min(1, Math.max(0, usedSeconds / lengthSeconds));
}

/** m:ss for the clips line and the counter (tabular, read aloud through words elsewhere). */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Room left on the phone, in seconds of video at the recording's bit rate; amber below the register's line. */
export function secondsOfSpace(freeBytes: number | null, bytesPerSecond: number): number | null {
  if (freeBytes === null || !Number.isFinite(freeBytes) || bytesPerSecond <= 0) return null;
  return Math.floor(freeBytes / bytesPerSecond);
}
export const lowSpace = (seconds: number | null): boolean => seconds !== null && seconds < C.lowSpaceSeconds;

/** What a length becomes in each format ("Post as"): one video, YuhBits, story parts, a lesson or YuhSteps. */
export type Makes =
  | { kind: 'one' }
  | { kind: 'bits'; n: number }
  | { kind: 'story'; n: number }
  | { kind: 'lesson' }
  | { kind: 'steps'; n: number; course: false }
  | { kind: 'too-short'; min: number }
  | { kind: 'too-long'; max: number }
  | { kind: 'teachers' };

export function makes(format: RecordMode, seconds: number, teacher: boolean): Makes {
  const f = videoFormat(format);
  if (format === 'lessons') {
    if (!teacher) return { kind: 'teachers' };
    const steps = (f as unknown as { steps: { oneLessonUnderSeconds: number; stepMinSeconds: number } }).steps;
    if (seconds < f.minSeconds) return { kind: 'too-short', min: f.minSeconds };
    if (seconds > f.maxSeconds + 0.5) return { kind: 'too-long', max: f.maxSeconds };
    if (seconds < steps.oneLessonUnderSeconds) return { kind: 'lesson' };
    // Equal parts of at least 5 minutes: 10–15 min makes 2, 15 min or more makes 3 or more.
    return { kind: 'steps', n: Math.floor(seconds / steps.stepMinSeconds), course: false };
  }
  if (format === 'yarns') {
    const story = (f as unknown as { story: { singleUpToSeconds: number; partSeconds: number; maxParts: number } }).story;
    if (seconds < f.minSeconds) return { kind: 'too-short', min: f.minSeconds };
    if (seconds <= story.singleUpToSeconds + 0.5) return { kind: 'one' };
    const n = Math.ceil(seconds / story.partSeconds);
    return n <= story.maxParts ? { kind: 'story', n } : { kind: 'too-long', max: story.partSeconds * story.maxParts };
  }
  const bits = (f as unknown as { bits: { singleUpToSeconds: number; count: number } }).bits;
  if (seconds < f.minSeconds) return { kind: 'too-short', min: f.minSeconds };
  if (seconds > f.maxSeconds + 0.5) return { kind: 'too-long', max: f.maxSeconds };
  return seconds <= bits.singleUpToSeconds + 0.5 ? { kind: 'one' } : { kind: 'bits', n: bits.count };
}

/** Whether a format can be posted from here today (YuhYarn story parts post as one story in YuhBits; YuhSteps arrive with YuhLearn). */
export function postsNow(m: Makes): boolean {
  return m.kind === 'one' || m.kind === 'bits' || m.kind === 'story';
}

/** The longest a format takes, for Trim to fit. */
export function longest(format: RecordMode): number {
  return videoFormat(format).maxSeconds;
}

/** Desktop keys: Space records, U uploads, 1–5 choose a mode, arrows step, Esc closes. */
export type KeyAction = { do: 'record' } | { do: 'upload' } | { do: 'close' } | { do: 'mode'; mode: ModeId } | { do: 'step'; by: 1 | -1 };
export function keyAction(key: string, rtl: boolean): KeyAction | null {
  if (key === ' ' || key === 'Spacebar') return { do: 'record' };
  if (key === 'u' || key === 'U') return { do: 'upload' };
  if (key === 'Escape') return { do: 'close' };
  if (/^[1-5]$/.test(key)) return { do: 'mode', mode: MODES[Number(key) - 1]!.id };
  // The strip follows the reading direction: in right-to-left the next mode is to the left.
  if (key === 'ArrowRight') return { do: 'step', by: rtl ? -1 : 1 };
  if (key === 'ArrowLeft') return { do: 'step', by: rtl ? 1 : -1 };
  return null;
}

/** "Need an idea?" moves through the prompts in turn, starting at a different one each day. */
export function promptAt(index: number, day = Math.floor(Date.now() / 86_400_000)): Prompt {
  return PROMPTS[(((index + day) % PROMPTS.length) + PROMPTS.length) % PROMPTS.length]!;
}
