/**
 * The moving mark steps aside from faces (owner, 2026-12-08; registers/create.v1.json mark.signature.faces): a middle place
 * where someone's face sits is passed over, and the mark goes on to its next locked place. Found on this device only with
 * the person finder of the backgrounds (create/person.ts), which says "a person here or not", never who; nothing is kept.
 * Where a device can't run it, on YuhShi Lite, or when anything fails, the mark keeps its usual places.
 */
import { create } from '@yuhshi/registers';
import { loadFinder, SIDE } from '../create/person';
import { slots, type Place } from '../create/video/signature';

const F = create.mark.signature.faces;
type Box = { left: number; right: number; top: number; bottom: number };

/** Where the mark's block is in a middle place, as shares of the picture. */
export const middleBox = (place: Place): Box => {
  const [from, to] = [create.mark.signature.insetOfWidth, create.mark.signature.insetOfWidth + F.blockWidth];
  return { left: place.endsWith('left') ? from : 1 - to, right: place.endsWith('left') ? to : 1 - from, top: 0.5 - F.blockHeight / 2, bottom: 0.5 + F.blockHeight / 2 };
};

/**
 * Whether a face sits in the box. The mask says which spots are a person; the head is the top of that person, about as high
 * as it is wide and a third more, so a shoulder or a chest under the mark never counts. `aspect`: the picture's width by its height.
 */
export function faceSits(mask: ArrayLike<number>, side: number, box: Box, aspect: number): boolean {
  const at = (x: number, y: number) => mask[y * side + x]! >= F.sure;
  const [x0, x1, y0, y1] = [Math.floor(box.left * side), Math.ceil(box.right * side), Math.floor(box.top * side), Math.ceil(box.bottom * side)];
  // Each person in the box: everything joined to them in the picture.
  const seen = new Uint8Array(side * side);
  for (let sy = y0; sy < y1; sy++) {
    for (let sx = x0; sx < x1; sx++) {
      if (seen[sy * side + sx] || !at(sx, sy)) continue;
      const rows = new Map<number, [number, number]>();
      const todo = [sy * side + sx];
      seen[todo[0]!] = 1;
      while (todo.length) {
        const p = todo.pop()!;
        const [x, y] = [p % side, Math.floor(p / side)];
        const r = rows.get(y);
        rows.set(y, r ? [Math.min(r[0], x), Math.max(r[1], x)] : [x, x]);
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
          if (nx < 0 || ny < 0 || nx >= side || ny >= side || seen[ny * side + nx] || !at(nx, ny)) continue;
          seen[ny * side + nx] = 1;
          todo.push(ny * side + nx);
        }
      }
      const ys = [...rows.keys()].sort((a, b) => a - b);
      const top = ys[0]!;
      // The widest part of the head is where the way down is about half its width.
      const wide = ys.find((y) => (y - top) / side >= 0.55 * (((rows.get(y)![1] - rows.get(y)![0]) / side) * aspect)) ?? ys[ys.length - 1]!;
      const [left, right] = rows.get(wide)!;
      const high = Math.min(side - top, ((right - left) / side) * aspect * F.headHeight * side);
      // How much of the box the head takes.
      const over = Math.max(0, Math.min(x1, right) - Math.max(x0, left)) * Math.max(0, Math.min(y1, top + high) - Math.max(y0, top));
      if (over / ((x1 - x0) * (y1 - y0)) >= F.covers) return true;
    }
  }
  return false;
}

/** The mark's places for this video (or the part of it that starts at `from`), passing over middle places where a face sits. Null: its usual places. */
export async function placesAroundFaces(blob: Blob, seconds: number, stopped: () => boolean, from = 0): Promise<Place[] | null> {
  const cycle = create.mark.signature.cycle as readonly Place[];
  const usual = slots(seconds);
  if (!usual.some((s) => s.place.startsWith('middle'))) return null;
  const finder = await loadFinder();
  if (!finder) return null;
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  const url = URL.createObjectURL(blob);
  v.src = url;
  try {
    await new Promise<void>((ok, no) => {
      v.onloadeddata = () => ok();
      v.onerror = () => no(new Error('load'));
      setTimeout(() => no(new Error('slow')), F.waitMs);
    });
    const c = document.createElement('canvas');
    c.width = c.height = SIDE;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const kept = new Map<number, ArrayLike<number> | null>();
    const look = async (t: number) => {
      if (kept.has(t)) return kept.get(t)!;
      v.currentTime = t;
      await new Promise<void>((ok) => {
        v.onseeked = () => ok();
        setTimeout(ok, F.waitMs);
      });
      g.drawImage(v, 0, 0, SIDE, SIDE);
      const m = await finder.find(g.getImageData(0, 0, SIDE, SIDE).data);
      kept.set(t, m);
      return m;
    };
    const out: Place[] = [];
    let next = 0;
    for (const s of usual) {
      for (let tries = 0; tries < cycle.length; tries++) {
        const place = cycle[next % cycle.length]!;
        if (!place.startsWith('middle')) break;
        let face = false;
        for (const share of F.looks) {
          if (stopped()) return null;
          const m = await look(from + s.start + (s.end - s.start) * share);
          if (m && faceSits(m, SIDE, middleBox(place), v.videoWidth / v.videoHeight)) face = true;
          if (face) break;
        }
        if (!face) break;
        next++;
      }
      out.push(cycle[next % cycle.length]!);
      next++;
    }
    return out;
  } catch {
    return null;
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}
