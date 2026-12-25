// YuhPassport (registers/passport.v1.json): its stamps, Fusion Moments, Your Sky and milestones, drawn from the same words
// in the app, on a picture to share and on yuhshi.com. Colours come from the caller.
import register from '../../../registers/passport.v1.json';
import places from '../../../registers/world-map.v1.json';

export const passport = register;
export type StampKind = 'cultural-exchange' | 'yuhhop' | 'yuhgo';
export type MapView = keyof typeof register.map.views;
export const MAP_VIEWS = Object.keys(register.map.views) as MapView[];
export const FREE_COVERS = register.covers.free as readonly string[];
export type MilestoneId = 'first' | 'five' | 'ten' | 'regions' | 'twenty-five' | 'fifty' | 'hundred' | 'all';

const n1 = (v: number) => Math.round(v * 10) / 10;
/** A number from words, the same on every device for good. */
export function seedOf(words: string): number {
  let h = 2166136261;
  for (const c of words) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}
/** The next numbers from 0 to 1 of a seed, always the same ones. */
function numbers(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which of the spectrum's colours (0 to `of` - 1) someone has: the same sum as `threadHue` in @yuhshi/ui. */
export function spectrumOf(id: string | null | undefined, of = 6): number {
  let h = 0;
  for (const c of id ?? '') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % of;
}

type Place = { a3: string; region?: string; dots: number[] };
const MAP = places.places as Record<string, Place>;
export const mapSize = places.size as [number, number];
/** The place's three letters, as on every passport. */
export const lettersOf = (code: string): string => MAP[code]?.a3 ?? code;
/** The part of the world a place is in; null for Antarctica. */
export const regionOf = (code: string): string | null => MAP[code]?.region ?? null;
/** A place's dots as one path, on the 360 wide map. */
export function dotsPath(codes: readonly string[], r = 0.74): string {
  const out: string[] = [];
  for (const c of codes) {
    const d = MAP[c]?.dots ?? [];
    for (let i = 0; i < d.length; i += 2) out.push(`M${n1(d[i]! / 10 - r)} ${d[i + 1]! / 10}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`);
  }
  return out.join('');
}
export const MAP_PLACES = Object.keys(MAP);
/** The middle of a place's dots, for a ring round a place too small to see. */
export function middleOf(code: string): [number, number] {
  const d = MAP[code]?.dots ?? [0, 0];
  let [x, y] = [0, 0];
  for (let i = 0; i < d.length; i += 2) { x += d[i]!; y += d[i + 1]!; }
  return [n1((x * 2) / d.length / 10), n1((y * 2) / d.length / 10)];
}
export const dotsOf = (code: string): number => (MAP[code]?.dots.length ?? 0) / 2;

const ring = (points: number, r: (i: number) => number) => Array.from({ length: points }, (_, i) => { const a = (i / points) * 2 * Math.PI - Math.PI / 2; return `${n1(60 + r(i) * Math.cos(a))},${n1(60 + r(i) * Math.sin(a))}`; }).join(' ');
/** The eight edges: outside and inside, on a 120 square. */
const EDGE: Array<(ink: string) => string> = [
  (k) => `<circle cx="60" cy="60" r="55" stroke="${k}" stroke-width="3"/><circle cx="60" cy="60" r="49" stroke="${k}" stroke-width="1.2"/>`,
  (k) => `<rect x="5" y="20" width="110" height="80" rx="10" stroke="${k}" stroke-width="3"/><rect x="10.5" y="25.5" width="99" height="69" rx="6" stroke="${k}" stroke-width="1.2"/>`,
  (k) => `<ellipse cx="60" cy="60" rx="56" ry="43" stroke="${k}" stroke-width="3"/><ellipse cx="60" cy="60" rx="50" ry="37" stroke="${k}" stroke-width="1.2"/>`,
  (k) => `<polygon points="${ring(8, () => 57)}" stroke="${k}" stroke-width="3" stroke-linejoin="round" transform="rotate(22.5 60 60)"/><polygon points="${ring(8, () => 50)}" stroke="${k}" stroke-width="1.2" stroke-linejoin="round" transform="rotate(22.5 60 60)"/>`,
  (k) => `<polygon points="${ring(64, (i) => (i % 2 ? 51 : 57))}" stroke="${k}" stroke-width="2.2" stroke-linejoin="round"/><circle cx="60" cy="60" r="46" stroke="${k}" stroke-width="1.2"/>`,
  (k) => `<path d="M60 4 112 34V86L60 116 8 86V34z" stroke="${k}" stroke-width="3" stroke-linejoin="round"/><path d="M60 11 106 37.5V82.5L60 109 14 82.5V37.5z" stroke="${k}" stroke-width="1.2" stroke-linejoin="round"/>`,
  (k) => `<rect x="12" y="12" width="96" height="96" rx="20" stroke="${k}" stroke-width="3"/><rect x="18" y="18" width="84" height="84" rx="15" stroke="${k}" stroke-width="1.2"/>`,
  (k) => `<path d="M12 104V56a48 48 0 0 1 96 0v48z" stroke="${k}" stroke-width="3" stroke-linejoin="round"/><path d="M18 98V56a42 42 0 0 1 84 0v42z" stroke="${k}" stroke-width="1.2" stroke-linejoin="round"/>`,
];
/** The eight patterns over the letters: YuhShi's own shapes, never a sign of any place. */
const PATTERN: Array<(ink: string) => string> = [
  (k) => `<ellipse cx="60" cy="36" rx="20" ry="7" stroke="${k}" stroke-width="1.8" transform="rotate(-18 60 36)"/><circle cx="60" cy="36" r="4.5" fill="${k}"/>`,
  (k) => Array.from({ length: 7 }, (_, i) => { const a = Math.PI * (i / 6); return `<path d="M${n1(60 - 11 * Math.cos(a))} ${n1(43 - 11 * Math.sin(a))}L${n1(60 - 18 * Math.cos(a))} ${n1(43 - 18 * Math.sin(a))}" stroke="${k}" stroke-width="2" stroke-linecap="round"/>`; }).join('') + `<path d="M53 43a7 7 0 0 1 14 0z" fill="${k}"/>`,
  (k) => [30, 36, 42].map((y) => `<path d="M38 ${y}q5.5 -4.5 11 0t11 0t11 0t11 0" stroke="${k}" stroke-width="1.8" stroke-linecap="round"/>`).join(''),
  (k) => `<path d="M38 43l12 -14 8 9 6 -7 14 12" stroke="${k}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  (k) => [-28, 0, 28].map((r) => `<path d="M60 44c-6 -5 -6 -13 0 -19c6 6 6 14 0 19z" fill="${k}" fill-opacity="${r ? 0.55 : 1}" transform="rotate(${r} 60 45)"/>`).join(''),
  (k) => [[46, 37, 4], [60, 32, 7], [74, 37, 4]].map(([x, y, s]) => `<path d="M${x} ${y! - s!}q${s! * 0.22} ${s! * 0.78} ${s} ${s}q${-s! * 0.78} ${s! * 0.22} ${-s!} ${s}q${-s! * 0.22} ${-s! * 0.78} ${-s!} ${-s!}q${s! * 0.78} ${-s! * 0.22} ${s} ${-s!}z" fill="${k}"/>`).join(''),
  (k) => [4, 9, 14].map((r) => `<path d="M${60 - r} 44a${r} ${r} 0 0 1 ${2 * r} 0" stroke="${k}" stroke-width="1.8" stroke-linecap="round"/>`).join(''),
  (k) => [44, 52, 60, 68, 76].map((x, i) => `<path d="M${x} ${i % 2 ? 31 : 35}l4.5 4.500l-4.5 4.500l-4.5 -4.500z" ${i % 2 ? `stroke="${k}" stroke-width="1.5"` : `fill="${k}"`}/>`).join(''),
];
export const stampLook = (code: string): { edge: number; pattern: number; ink: number; turn: number } => {
  const s = seedOf(`stamp:${code}`);
  return { edge: s % register.stamps.edges, pattern: (s >>> 5) % register.stamps.patterns, ink: (s >>> 11) % 5, turn: ((s >>> 17) % 13) - 6 };
};
/** One place's stamp for one way of meeting, on a 120 square. */
export function placeStampSvg(o: { code: string; kind: StampKind; inks: readonly string[]; size: number; font: string }): string {
  const look = stampLook(o.code);
  const ink = o.inks[look.ink % o.inks.length]!;
  const font = o.font.replaceAll('"', "'");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="${o.size}" height="${o.size}" fill="none"><g transform="rotate(${look.turn} 60 60)">${EDGE[look.edge]!(ink)}${PATTERN[look.pattern]!(ink)}<text x="60" y="70" text-anchor="middle" font-family="${font}" font-weight="700" font-size="25" letter-spacing="1" fill="${ink}">${lettersOf(o.code)}</text><text x="60" y="84" text-anchor="middle" font-family="${font}" font-weight="600" font-size="10.5" fill="${ink}">${register.stamps.names[o.kind]}</text></g></svg>`;
}

/** A Fusion Moment: two colours blending, one drawing for each YuhShi. On a 200 square. */
export function fusionSvg(o: { id: string; from: string; to: string; size: number; light?: string; still?: boolean }): string {
  const next = numbers(seedOf(`fusion:${o.id}`));
  const petals = register.keepsake.petals[Math.floor(next() * register.keepsake.petals.length)]!;
  const key = `f${seedOf(o.id).toString(36)}`;
  const [wide, long, lean, turn] = [18 + next() * 16, 62 + next() * 20, -14 + next() * 28, next() * 360];
  const leaf = `M100 100C${n1(100 - wide + lean)} ${n1(100 - long * 0.45)} ${n1(100 - wide * 0.5)} ${n1(100 - long * 0.9)} 100 ${n1(100 - long)}C${n1(100 + wide * 1.2)} ${n1(100 - long * 0.8)} ${n1(100 + wide + lean)} ${n1(100 - long * 0.35)} 100 100z`;
  const layer = (scale: number, shift: number, fill: string, opacity: number) =>
    Array.from({ length: petals }, (_, i) => `<path d="${leaf}" fill="url(#${key}${(i + (fill === 'b' ? 1 : 0)) % 2 ? 'b' : 'a'})" fill-opacity="${opacity}" transform="rotate(${n1(turn + shift + (i * 360) / petals)} 100 100) translate(100 100) scale(${scale}) translate(-100 -100)"/>`).join('');
  const light = o.light ?? '#FFFFFF';
  const [ox, oy] = [88 + next() * 8, 26 + next() * 16];
  const spark = next() * 2 * Math.PI;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="${o.size}" height="${o.size}"><defs><linearGradient id="${key}a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${o.from}"/><stop offset="1" stop-color="${o.to}"/></linearGradient><linearGradient id="${key}b" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${o.to}"/><stop offset="1" stop-color="${o.from}"/></linearGradient><radialGradient id="${key}g"><stop offset="0" stop-color="${o.from}" stop-opacity="0.45"/><stop offset="0.6" stop-color="${o.to}" stop-opacity="0.18"/><stop offset="1" stop-color="${o.to}" stop-opacity="0"/></radialGradient><radialGradient id="${key}c"><stop offset="0" stop-color="${light}" stop-opacity="0.95"/><stop offset="0.35" stop-color="${light}" stop-opacity="0.5"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient></defs><circle cx="100" cy="100" r="99" fill="url(#${key}g)"/>${layer(1.12, 180 / petals, 'b', 0.5)}${layer(0.92, 0, 'a', 0.82)}<ellipse cx="100" cy="100" rx="${n1(ox)}" ry="${n1(oy)}" fill="none" stroke="url(#${key}a)" stroke-width="2" transform="rotate(${n1(turn)} 100 100)"/><circle cx="100" cy="100" r="30" fill="url(#${key}c)"/>${sparkPath(100 + ox * Math.cos(spark), 100 + oy * Math.sin(spark), 8, light, `rotate(${n1(turn)} 100 100)`)}</svg>`;
}
/** YuhShi's four-point spark. */
export function sparkPath(x: number, y: number, r: number, fill: string, transform = ''): string {
  const k = r * 0.24;
  const p = [[0, -r], [k, -k], [r, 0], [k, k], [0, r], [-k, k], [-r, 0], [-k, -k]].map(([a, b]) => `${n1(x + a!)} ${n1(y + b!)}`);
  return `<path d="M${p.join('L')}z" fill="${fill}"${transform ? ` transform="${transform}"` : ''}/>`;
}

/** Where each Fusion Moment stands in Your Sky, oldest first: its own place for good, never on top of another while there is room. */
export function skySpots(ids: readonly string[], width: number, height: number, room = 30): Array<{ id: string; x: number; y: number; r: number }> {
  const out: Array<{ id: string; x: number; y: number; r: number }> = [];
  const near = Math.min(room, Math.sqrt((width * height) / Math.max(1, ids.length)) * 0.7);
  for (const id of ids) {
    const next = numbers(seedOf(`sky:${id}`));
    let best = { x: width / 2, y: height / 2, far: -1 };
    for (let i = 0; i < 24; i++) {
      const [x, y] = [18 + next() * (width - 36), 18 + next() * (height - 36)];
      const far = out.length ? Math.min(...out.map((s) => Math.hypot(s.x - x, s.y - y))) : 999;
      if (far > best.far) best = { x, y, far };
      if (far >= near) break;
    }
    out.push({ id, x: n1(best.x), y: n1(best.y), r: n1(6 + (seedOf(id) % 4)) });
  }
  return out;
}

/** The milestones reached, each with the day it was and the place that made it. */
export function milestonesOf(stamps: ReadonlyArray<{ country: string; awardedAt: string }>): Array<{ id: MilestoneId; at: string; country: string }> {
  const met = new Set<string>();
  const regions = new Set<string>();
  const out: Array<{ id: MilestoneId; at: string; country: string }> = [];
  for (const s of [...stamps].sort((a, b) => a.awardedAt.localeCompare(b.awardedAt))) {
    if (met.has(s.country)) continue;
    met.add(s.country);
    const region = regionOf(s.country);
    if (region) regions.add(region);
    for (const m of register.milestones.list) {
      if (out.some((o) => o.id === m.id)) continue;
      if (('places' in m && m.places !== undefined && met.size >= m.places) || ('regions' in m && m.regions !== undefined && regions.size >= m.regions)) out.push({ id: m.id as MilestoneId, at: s.awardedAt, country: s.country });
    }
  }
  return out;
}

/** Whether what someone privately said means the YuhShi was good for them (E5). */
export function saidGood(choices: readonly string[], never: readonly string[]): boolean {
  return choices.some((c) => (register.stamps.good as readonly string[]).includes(c)) && !choices.some((c) => never.includes(c));
}
