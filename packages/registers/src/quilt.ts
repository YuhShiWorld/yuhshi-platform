/** World quilt (registers/quilt.v1.json): where each patch lies, the picture they make together, and how it is drawn. */
import register from '../../../registers/quilt.v1.json';
import meet from '../../../registers/meet.v1.json';

export const quilt = register;
export type QuiltDesign = 'sunrise' | 'rosette' | 'waves' | 'star';
/** How many places a quilt has: one in the middle and `rings` rings of six-sided patches round it. */
export const QUILT_PLACES = 1 + 3 * register.rings * (register.rings + 1);
export const quiltMissions: readonly string[] = meet.missions.list.map((m) => m.id);
export const designOf = (number: number): QuiltDesign => register.designs[(number - 1) % register.designs.length] as QuiltDesign;

/** The places from the middle outwards, ring by ring, as [q, r] on a six-sided grid. */
export const cells: ReadonlyArray<readonly [number, number]> = (() => {
  const steps = [[0, -1], [-1, 0], [-1, 1], [0, 1], [1, 0], [1, -1]] as const;
  const out: Array<[number, number]> = [[0, 0]];
  for (let ring = 1; ring <= register.rings; ring++) {
    let [q, r] = [ring, 0];
    for (const [dq, dr] of steps) for (let i = 0; i < ring; i++) {
      out.push([q, r]);
      q += dq;
      r += dr;
    }
  }
  return out;
})();
const S3 = Math.sqrt(3);
/** The middle of a place, with the whole quilt between -1 and 1. */
const reach = S3 * (register.rings + 0.5);
export const centreOf = (place: number): readonly [number, number] => {
  const [q, r] = cells[place]!;
  return [(S3 * (q + r / 2)) / reach, (1.5 * r) / reach];
};

/** How light a place is in the picture, 0 dark to 1 light: the design, whatever the colours of the people. */
export function lightAt(design: QuiltDesign, place: number): number {
  const [x, y] = centreOf(place);
  const d = Math.hypot(x, y);
  const a = Math.atan2(y, x);
  const v = design === 'sunrise' ? (y > 0.36 ? 0.06 + (Math.abs((y * 8) % 2) < 1 ? 0.2 : 0) : Math.hypot(x, y - 0.36) < 0.46 ? 1 : Math.cos(Math.atan2(y - 0.36, x) * 14) > 0 ? 0.8 : 0.3)
    : design === 'rosette' ? (d < 0.14 ? 1 : d < 0.3 ? 0.1 : d < 0.36 + 0.34 * Math.abs(Math.cos(a * 3)) ? 0.92 : d < 0.88 ? 0.12 : 0.66)
    : design === 'waves' ? (Math.sin(y * 11 + Math.sin(x * 4) * 1.5) > 0 ? 0.9 : 0.12)
    : d < 0.34 + 0.6 * Math.max(0, Math.cos(a * 6)) ** 1.5 ? 1 - d * 0.2 : 0.1;
  return Math.min(1, Math.max(0, v));
}

const mix = (a: string, b: string, t: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('')}`;
const f = (n: number) => String(Math.round(n * 10) / 10);
const hex = (cx: number, cy: number, r: number) => `M${[0, 1, 2, 3, 4, 5].map((k) => `${f(cx + r * Math.sin((k * Math.PI) / 3))} ${f(cy - r * Math.cos((k * Math.PI) / 3))}`).join('L')}Z`;
/** One small mark for each mission: five shapes, each as a line or filled. */
const markOf = (mission: string, x: number, y: number, r: number): { d: string; full: boolean } => {
  const n = Math.max(0, quiltMissions.indexOf(mission));
  const p = (dx: number, dy: number) => `${f(x + dx * r)} ${f(y + dy * r)}`;
  const d = [
    `M${p(-1, 0)}A${f(r)} ${f(r)} 0 1 0 ${p(1, 0)}A${f(r)} ${f(r)} 0 1 0 ${p(-1, 0)}Z`,
    `M${p(0, -1.15)}L${p(1.15, 0)}L${p(0, 1.15)}L${p(-1.15, 0)}Z`,
    `M${p(0, -1.1)}L${p(1, 0.8)}L${p(-1, 0.8)}Z`,
    `M${p(-0.9, -0.9)}L${p(0.9, -0.9)}L${p(0.9, 0.9)}L${p(-0.9, 0.9)}Z`,
    `M${p(0, -1.3)}L${p(0.35, -0.35)}L${p(1.3, 0)}L${p(0.35, 0.35)}L${p(0, 1.3)}L${p(-0.35, 0.35)}L${p(-1.3, 0)}L${p(-0.35, -0.35)}Z`,
  ][n % 5]!;
  return { d, full: n >= 5 };
};
export interface Patch { place: number; hue: number; mission: string }
export interface QuiltLook { hues: readonly string[]; light: string; dark: string; line: string; ink: string }

/** The quilt as a drawing. A free place shows the picture to come very faintly; `chosen` has a stronger edge. */
export function quiltSvg(design: QuiltDesign, patches: readonly Patch[], look: QuiltLook, size: number, chosen?: number | null): string {
  const half = size / 2;
  const span = half * 0.97;
  const r = span / reach;
  const by = new Map(patches.map((p) => [p.place, p]));
  let free = '';
  let sewn = '';
  let last = '';
  for (let i = 0; i < QUILT_PLACES; i++) {
    const [u, v] = centreOf(i);
    const [x, y] = [half + u * span, half + v * span];
    const light = lightAt(design, i);
    const p = by.get(i);
    if (!p) {
      free += `<path d="${hex(x, y, r * 0.93)}" fill="${look.ink}" fill-opacity="${(0.02 + 0.14 * (1 - light)).toFixed(3)}" stroke="${look.line}" stroke-width="${f(size / 700)}"/>`;
      continue;
    }
    const base = look.hues[((p.hue % look.hues.length) + look.hues.length) % look.hues.length]!;
    const fill = light >= 0.5 ? mix(base, look.light, (light - 0.5) * 1.3) : mix(base, look.dark, (0.5 - light) * 1.3);
    const thread = light >= 0.5 ? mix(base, look.dark, 0.5) : mix(base, look.light, 0.7);
    const m = markOf(p.mission, x, y, r * 0.27);
    sewn += `<path d="${hex(x, y, r * 0.97)}" fill="${fill}"/><path d="${hex(x, y, r * 0.78)}" fill="none" stroke="${thread}" stroke-width="${f(r * 0.06)}" stroke-dasharray="${f(r * 0.16)} ${f(r * 0.11)}"/><path d="${m.d}" fill="${m.full ? thread : 'none'}" stroke="${thread}" stroke-width="${f(r * 0.07)}"/>`;
    if (i === chosen) last = `<path d="${hex(x, y, r)}" fill="none" stroke="${look.ink}" stroke-width="${f(r * 0.2)}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${free}${sewn}${last}</svg>`;
}
/** The place under a touch, from 0 to 1 across and down; nothing beside the quilt. */
export function placeAt(across: number, down: number): number | null {
  const [x, y] = [(across - 0.5) / 0.485, (down - 0.5) / 0.485];
  let best = -1;
  let near = 1.05 / reach;
  for (let i = 0; i < QUILT_PLACES; i++) {
    const [u, v] = centreOf(i);
    const d = Math.hypot(u - x, v - y);
    if (d < near) {
      near = d;
      best = i;
    }
  }
  return best < 0 ? null : best;
}
