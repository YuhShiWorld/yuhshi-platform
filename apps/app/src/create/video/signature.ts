import { create } from '@yuhshi/registers';

/**
 * The Yuhshi Sequential Signature on saved videos (owner 2026-12-02 and 2026-12-03): the full logo shows in one place
 * at a time and moves by fading, never sliding. Every full minute uses six places in order (bottom left, middle right,
 * top right, top left, middle left, bottom right), 10 seconds each. What is left over uses 2 places up to 15 seconds,
 * 3 up to 30 and 6 up to a minute, sharing its time equally; the order keeps going round the six. So 8 s is 2
 * places, 25 s is 3, 45 s is 6, 1:15 is 6 + 2, 1:30 is 6 + 3 and 2:00 is 6 + 6. The video's length never counts the
 * closing card. At every change it fades out over 400 ms, stays invisible for 150 ms and fades in over 500 ms at
 * the next place; it fades in over 500 ms at the very start. Never more than one at a time.
 */
const S = create.mark.signature;

export type Place = (typeof S.cycle)[number];

export interface Pose {
  /** Centre of the block (logo and the lines under it), in video pixels. */
  x: number;
  y: number;
  opacity: number;
  /** Which slot, from 0. */
  place: number;
}

export interface SignatureBox {
  width: number;
  height: number;
  /** The logo and the lines under it, as one block. */
  block: { width: number; height: number };
  /** How long the video plays, without the closing card. */
  seconds: number;
}

export type Slot = { place: Place; start: number; end: number };

/** Every place the logo takes in a video of this length, with when it is there. */
export function slots(seconds: number): Slot[] {
  const minute = S.minuteSeconds;
  const out: Slot[] = [];
  const add = (count: number, from: number, length: number) => {
    for (let i = 0; i < count; i++) {
      out.push({ place: S.cycle[out.length % S.cycle.length] as Place, start: from + (i * length) / count, end: from + ((i + 1) * length) / count });
    }
  };
  // Full minutes first (a video of exactly one or two minutes is all full minutes), then what is left over.
  let full = Math.floor(seconds / minute);
  let rest = seconds - full * minute;
  if (rest < 1e-6 && full > 0) rest = 0;
  if (full === 0 && rest === 0) return [{ place: S.cycle[0] as Place, start: 0, end: 0 }];
  for (let m = 0; m < full; m++) add(S.cycle.length, m * minute, minute);
  if (rest > 0) add(S.remainder.find((r) => rest <= r.upToSeconds + 1e-6)!.places, full * minute, rest);
  return out;
}

/** The places for a video of this length, in order. */
export function places(seconds: number): Place[] {
  return slots(seconds).map((s) => s.place);
}

function centre(place: Place, b: SignatureBox) {
  const ix = b.width * S.insetOfWidth + b.block.width / 2;
  const iy = b.height * S.insetOfHeight + b.block.height / 2;
  const left = Math.min(ix, b.width / 2);
  const right = Math.max(b.width - ix, b.width / 2);
  const top = Math.min(iy, b.height / 2);
  const bottom = Math.max(b.height - iy, b.height / 2);
  const [v, hz] = place.split('-') as ['top' | 'middle' | 'bottom', 'left' | 'right'];
  return { x: hz === 'left' ? left : right, y: v === 'top' ? top : v === 'bottom' ? bottom : b.height / 2 };
}

export function signaturePose(t: number, b: SignatureBox): Pose {
  const list = slots(b.seconds);
  const out = S.fadeOutMs / 1000;
  const gap = S.invisibleMs / 1000;
  const fadeIn = S.fadeInMs / 1000;
  let index = list.findIndex((s) => t < s.end);
  if (index < 0) index = list.length - 1;
  const slot = list[index]!;
  const here = centre(slot.place, b);
  const into = t - slot.start;
  let opacity = index === 0 ? Math.min(1, Math.max(0, into / fadeIn)) : into < gap ? 0 : Math.min(1, (into - gap) / fadeIn);
  // Fading out before the next place (never after the last one: the closing card follows).
  if (index < list.length - 1 && t > slot.end - out) opacity = Math.min(opacity, Math.max(0, (slot.end - t) / out));
  return { ...here, opacity, place: index };
}

/** The furthest the block reaches, for the inside-the-picture check. */
export function signatureBounds(b: SignatureBox) {
  const all = (S.cycle as readonly Place[]).map((p) => centre(p, b));
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  return { left: Math.min(...xs) - b.block.width / 2, right: Math.max(...xs) + b.block.width / 2, top: Math.min(...ys) - b.block.height / 2, bottom: Math.max(...ys) + b.block.height / 2 };
}
