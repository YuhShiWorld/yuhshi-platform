import { create } from '@yuhshi/registers';
import type { MarkLayout } from '../../save/mark';

/**
 * The moving Orbit Mark on saved videos (L22, L27): where the locked emblem is at a moment of the video. Only its
 * position, size, tilt and opacity change; it is drawn from the official emblem file and never reshaped or
 * recoloured. It unfolds at the start, breathes softly at rest, and every 7 seconds glides once clockwise round a
 * small loop beside its corner, banking 8 degrees into the turn with the Fusion trail behind it. The loop stays
 * inside the safe zone. Reduced motion: it fades in and stays still.
 */
const MO = create.mark.motion;

export interface Pose {
  /** Centre of the emblem, in video pixels. */
  x: number;
  y: number;
  scale: number;
  /** Tilt in degrees; clockwise is positive. */
  tilt: number;
  opacity: number;
  /** Earlier centres along the glide, newest first, for the Fusion trail; empty at rest. */
  trail: { x: number; y: number }[];
}

const easeOut = (k: number) => 1 - (1 - k) ** 3;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);

/**
 * The loop: a circle through the rest point, its centre stepped inward toward the middle of the frame, travelled
 * clockwise on screen (y down) from the rest point and back.
 */
function loop(L: MarkLayout, width: number, height: number) {
  const rx = L.emblem.x + L.emblem.width / 2;
  const ry = L.emblem.y + L.emblem.height / 2;
  const r = L.emblem.height * MO.glideRadiusOfMark;
  const ix = rx < width / 2 ? 1 : -1;
  const iy = ry < height / 2 ? 1 : -1;
  const cx = rx + (ix * r) / Math.SQRT2;
  const cy = ry + (iy * r) / Math.SQRT2;
  const a0 = Math.atan2(ry - cy, rx - cx);
  return { rx, ry, r, cx, cy, a0 };
}

export function orbitPose(t: number, L: MarkLayout, width: number, height: number, reduced = false): Pose {
  const { rx, ry, r, cx, cy, a0 } = loop(L, width, height);
  const rest: Pose = { x: rx, y: ry, scale: 1, tilt: 0, opacity: 1, trail: [] };
  if (reduced) return { ...rest, opacity: Math.min(1, Math.max(0, t / MO.unfoldSeconds)) };
  if (t < MO.unfoldSeconds) {
    const k = easeOut(Math.max(0, t) / MO.unfoldSeconds);
    return { ...rest, scale: 0.6 + 0.4 * k, tilt: -MO.bankDegrees * (1 - k), opacity: k };
  }
  // Glides happen at 7 s, 14 s, 21 s…; between them the mark breathes.
  const since = t % MO.glideEverySeconds;
  if (t >= MO.glideEverySeconds && since < MO.glideSeconds) {
    const k = easeInOut(since / MO.glideSeconds);
    // Clockwise on screen with y pointing down means the angle grows.
    const at = (q: number) => ({ x: cx + r * Math.cos(a0 + q * 2 * Math.PI), y: cy + r * Math.sin(a0 + q * 2 * Math.PI) });
    const p = at(k);
    const trail = [0.04, 0.08, 0.12, 0.16, 0.2].filter((d) => k - d > 0).map((d) => at(k - d));
    return { x: p.x, y: p.y, scale: 1, tilt: MO.bankDegrees * Math.sin(k * Math.PI), opacity: 1, trail };
  }
  const breath = 1 + MO.breathScale * Math.sin(((t - MO.unfoldSeconds) / MO.breathSeconds) * 2 * Math.PI);
  return { ...rest, scale: breath };
}

/** The furthest the emblem reaches from its rest box during a glide, for the safe-zone check. */
export function glideBounds(L: MarkLayout, width: number, height: number) {
  const { cx, cy, r } = loop(L, width, height);
  const half = Math.hypot(L.emblem.width, L.emblem.height) / 2;
  return { left: cx - r - half, right: cx + r + half, top: cy - r - half, bottom: cy + r + half };
}
