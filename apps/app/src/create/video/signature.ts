import { create } from '@yuhshi/registers';

/**
 * The YuhShi Sequential Signature on saved videos (owner 2026-12-02 and 2026-12-03): the full logo shows in one place
 * at a time and moves by fading, never sliding. A video gets 3 places for every full minute, then 2 more for up to
 * 30 seconds left over or 3 more for over 30 seconds: so up to 30 s is 2 places, up to 1:00 is 3, up to 1:30 is 5,
 * up to 2:00 is 6 and up to 2:30 is 8. The places follow the order bottom left, middle right, top right, top left,
 * middle left, bottom right and keep going round it. The video's time is shared equally between its places, so the
 * logo rests about 10 to 20 seconds in each (six places a minute was too quick and distracting). The video's length
 * never counts the closing card. At every change it fades out over 400 ms, stays invisible for 150 ms and fades in
 * over 500 ms at the next place; it fades in over 500 ms at the very start. Never more than one at a time.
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
  /** Its places when it steps aside from faces (save/faces.ts); without them, the usual ones. */
  places?: readonly Place[] | null;
}

export type Slot = { place: Place; start: number; end: number };

/** How many places the logo takes in a video of this length. */
export function placeCount(seconds: number): number {
  const minute = S.minuteSeconds;
  const full = Math.floor(seconds / minute + 1e-9);
  let rest = seconds - full * minute;
  if (rest < 1e-6) rest = 0;
  if (full === 0 && rest === 0) return 1;
  const extra = rest > 0 ? S.remainder.find((r) => rest <= r.upToSeconds + 1e-6)!.places : 0;
  return full * S.placesPerMinute + extra;
}

/** Every place the logo takes in a video of this length, with when it is there: the time is shared equally. */
export function slots(seconds: number): Slot[] {
  if (seconds <= 0) return [{ place: S.cycle[0] as Place, start: 0, end: 0 }];
  const count = placeCount(seconds);
  return Array.from({ length: count }, (_, i) => ({
    place: S.cycle[i % S.cycle.length] as Place,
    start: (i * seconds) / count,
    end: ((i + 1) * seconds) / count,
  }));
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
  const here = centre(b.places?.[index] ?? slot.place, b);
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
