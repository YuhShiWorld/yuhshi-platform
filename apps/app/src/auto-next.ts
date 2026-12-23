/**
 * Replay and play next (owner, 2026-12-23), from `registers/video.v1.json` `playback.autoNext`:
 * - in a set a video plays once and the next starts; when the set ends the next set starts by itself; the YuhBits of a
 *   video play straight through and then it moves on the same way;
 * - a video on its own replays by its length (twice up to a minute, once up to three, never above), then moves on;
 * - "Still watching?" pauses the video after a time with no touch, or after several videos moved on by themselves, so a
 *   phone left playing (someone fell asleep, walked away) stops spending data and battery.
 * This file is the rules and the one activity clock; the screens only ask it what to do.
 */
import { video } from '@yuhshi/registers/video';

const A = video.playback.autoNext;

export type AfterEnd = 'replay' | 'next' | 'next-up' | 'stay';

export interface EndFacts {
  /** The video's length in seconds. */
  seconds: number;
  /** How many times it has played to its end now, this one included. */
  plays: number;
  /** It is one of several in a set. */
  inSet: boolean;
  /** It has more than one YuhBit. */
  bits: boolean;
  /** Battery saver or a low battery: nothing replays. */
  careful: boolean;
  /** Nothing may happen by itself: the person's choice, a screen reader, YuhShi Lite, a still with Play. */
  off: boolean;
}

/** How many times a video on its own replays, by its length. */
export function replaysFor(seconds: number): number {
  return A.replays.find((r) => seconds <= r.upToSeconds)?.replays ?? A.replaysOver;
}

/** What happens when a video reaches its end. */
export function afterEnd(f: EndFacts): AfterEnd {
  if (f.off) return 'stay';
  if (f.inSet || f.bits) return 'next';
  if (!f.careful && f.plays <= replaysFor(f.seconds)) return 'replay';
  return f.seconds >= A.nextUp.fromSeconds ? 'next-up' : 'next';
}

export interface AskFacts {
  /** Seconds of playing since the person last touched anything. */
  idleSeconds: number;
  /** Videos that moved on by themselves since then. */
  moves: number;
  /** Mobile data, Data Saver, battery saver or a low battery: the shorter time. */
  careful: boolean;
  /** The length of the video playing, and whether it is at its end: a long video is never interrupted in the middle. */
  seconds: number;
  atEnd: boolean;
}

/** Preview builds only: the screen checks bring the question up after a few seconds instead of ten minutes. */
export function testIdle(): number | null {
  try {
    if (process.env.EXPO_PUBLIC_PREVIEW !== '1' || typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem('yuh_still_after');
    if (raw === 'now') return 0;
    const v = Number(raw);
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** Whether to pause now and ask "Still watching?". */
export function askNow(f: AskFacts): boolean {
  const S = A.stillWatching;
  const due = f.moves >= S.moves || f.idleSeconds >= (testIdle() ?? (f.careful ? S.idleSecondsCareful : S.idleSeconds));
  if (!due) return false;
  return f.atEnd || f.seconds < S.longVideoSeconds;
}

/**
 * The one activity clock. Only time spent playing counts, so a paused video never brings the question up; any touch,
 * click, key, wheel or remote press says "still here" and starts it again.
 */
const clock = { playedMs: 0, moves: 0, listeners: new Set<() => void>() };

/** The person did something: they are here. */
export function stillHere(): void {
  clock.playedMs = 0;
  clock.moves = 0;
  clock.listeners.forEach((l) => l());
}
/** Playing went on for this long without them. */
export function played(ms: number): void {
  clock.playedMs += ms;
}
/** A video moved on by itself. */
export function movedOn(): void {
  clock.moves += 1;
}
export function idle(): { idleSeconds: number; moves: number } {
  return { idleSeconds: clock.playedMs / 1000, moves: clock.moves };
}
export function onStillHere(l: () => void): () => void {
  clock.listeners.add(l);
  return () => clock.listeners.delete(l);
}

/** On the web: every touch, click, key and wheel anywhere says "still here". Returns how to stop listening. */
export function watchActivity(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const on = () => stillHere();
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
  events.forEach((e) => document.addEventListener(e, on, { capture: true, passive: true }));
  return () => events.forEach((e) => document.removeEventListener(e, on, { capture: true }));
}

/** Battery saver or a low battery, where the device tells us; otherwise false. */
export async function lowPower(): Promise<boolean> {
  try {
    const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> });
    const b = await nav?.getBattery?.();
    return !!b && !b.charging && b.level <= A.lowBattery;
  } catch {
    return false;
  }
}

export const autoNextRules = A;
