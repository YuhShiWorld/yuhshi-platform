// The drawings of YuhShi Day (the approved boards, Master Blueprint L37), as SVG words the app, a postcard and yuhshi.com
// share. Colours come from the caller (parts.day in @yuhshi/tokens); the emblem is the official file, never redrawn.
import { stampColours, yuhshiDay } from './yuhshi-day';

const n1 = (v: number) => Math.round(v * 10) / 10;

/** The globe's five routes and their eight places, on a 300 square. */
export const GLOBE_ARCS = ['M112.4 179.4 Q41.8 194.5 26.7 206.8', 'M141.2 185.0 Q112.2 82.6 129.3 75.3', 'M261.8 102.7 Q270.7 131.6 203.5 194.4', 'M184.8 118.5 Q180.9 120.5 131.4 171.9', 'M112.4 179.4 Q244.3 102.0 261.8 102.7'] as const;
export const GLOBE_PLACES = [[112.4, 179.4], [26.7, 206.8], [261.8, 102.7], [129.3, 75.3], [203.5, 194.4], [141.2, 185], [184.8, 118.5], [131.4, 171.9]] as const;

/** Dots along the lines of latitude on the side facing us, tilted a little; the nearer, the brighter. */
function dots(): string {
  const tilt = 0.32;
  const byShade = new Map<number, string>();
  for (let lat = -80; lat <= 80; lat += 10) {
    const a = (lat * Math.PI) / 180;
    const many = Math.max(6, Math.round(36 * Math.cos(a)));
    for (let k = 0; k < many; k++) {
      const b = (k / many) * 2 * Math.PI + lat / 40;
      const [x, y, z] = [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)];
      const [yy, zz] = [y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt)];
      if (zz < 0.06) continue;
      const shade = Math.ceil(zz * 6);
      const [px, py, r] = [n1(150 + 144 * x), n1(150 - 144 * yy), n1(1 + 0.7 * zz)];
      byShade.set(shade, `${byShade.get(shade) ?? ''}M${n1(px - r)} ${py}a${r} ${r} 0 1 0 ${n1(2 * r)} 0a${r} ${r} 0 1 0 ${n1(-2 * r)} 0`);
    }
  }
  return [...byShade].map(([s, d]) => `<path d="${d}" fill="DOT" fill-opacity="${(0.12 + s * 0.09).toFixed(2)}"/>`).join('');
}

export type GlobeColours = { sea: readonly [string, string]; edge: string; dot: string; halo: string; route: readonly [string, string, string]; white: string };
/** The globe. `routes: false` leaves the lines and places to whoever moves them. */
export function globeSvg(c: GlobeColours, o: { size?: number; routes?: boolean; id?: string } = {}): string {
  const id = o.id ?? 'day';
  const routes = o.routes === false ? '' : `${GLOBE_ARCS.map((d) => `<path d="${d}" stroke="url(#${id}-arc)" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-dasharray="6 6"/>`).join('')}${GLOBE_PLACES.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8" fill="${c.route[0]}" fill-opacity="0.28"/><circle cx="${x}" cy="${y}" r="4" fill="${c.white}"/>`).join('')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" width="${o.size ?? 300}" height="${o.size ?? 300}"><defs><radialGradient id="${id}-sea" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="${c.sea[0]}"/><stop offset="1" stop-color="${c.sea[1]}"/></radialGradient><radialGradient id="${id}-halo" cx="0.5" cy="0.5" r="0.5"><stop offset="0.86" stop-color="${c.halo}" stop-opacity="0"/><stop offset="0.95" stop-color="${c.halo}" stop-opacity="0.45"/><stop offset="1" stop-color="${c.route[0]}" stop-opacity="0"/></radialGradient><linearGradient id="${id}-arc" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c.route[0]}"/><stop offset="0.5" stop-color="${c.route[1]}"/><stop offset="1" stop-color="${c.route[2]}"/></linearGradient><radialGradient id="${id}-shine" cx="0.3" cy="0.22" r="0.45"><stop offset="0" stop-color="${c.white}" stop-opacity="0.22"/><stop offset="1" stop-color="${c.white}" stop-opacity="0"/></radialGradient></defs><circle cx="150" cy="150" r="148" fill="url(#${id}-halo)"/><circle cx="150" cy="150" r="144" fill="url(#${id}-sea)" stroke="${c.edge}" stroke-width="1"/>${dots().replaceAll('DOT', c.dot)}${routes}<circle cx="150" cy="150" r="144" fill="url(#${id}-shine)"/></svg>`;
}

// How wide each letter of Figtree Bold is, in its own height.
const WIDE: Record<string, number> = { ' ': 0.24, ',': 0.26, '0': 0.65, '1': 0.42, '2': 0.58, '3': 0.56, '4': 0.63, '5': 0.58, '6': 0.58, '7': 0.56, '8': 0.61, '9': 0.58, 'A': 0.71, 'D': 0.7, 'E': 0.59, 'H': 0.75, 'I': 0.29, 'L': 0.54, 'N': 0.77, 'O': 0.79, 'P': 0.6, 'R': 0.65, 'S': 0.61, 'T': 0.58, 'U': 0.7, 'W': 0.98, 'Y': 0.65, '·': 0.26 };
/** The words round the stamp, one letter at a time from the left, so every phone, browser and canvas draws them the same. */
function around(words: string, font: string, fill: string): string {
  const all = [...words].reduce((n, c) => n + (WIDE[c] ?? 0.6), 0);
  let at = 0;
  return [...words].map((c) => {
    const wide = WIDE[c] ?? 0.6;
    const deg = 180 + ((at + wide / 2) / all) * 360;
    at += wide;
    if (c === ' ') return '';
    const a = (deg * Math.PI) / 180;
    return `<text x="0" y="0" text-anchor="middle" font-family="${font}" font-weight="700" font-size="16" fill="${fill}" transform="translate(${n1(115 + 75.5 * Math.cos(a))} ${n1(115 + 75.5 * Math.sin(a))}) rotate(${n1((deg + 90) % 360)})">${c}</text>`;
  }).join('');
}

/** A year's stamp: its own colour order, the words round it, the emblem and the year on solid white. On a 230 square. */
export function stampSvg(o: { year: number; size: number; /** The official light emblem, as its SVG. */ emblem: string; ink: string; white: string; font: string; id?: string }): string {
  const id = o.id ?? `stamp${o.year}`;
  const font = o.font.replaceAll('"', "'");
  const col = stampColours(o.year);
  const edge = Array.from({ length: 88 }, (_, i) => {
    const [a, r] = [(i / 88) * 2 * Math.PI, i % 2 ? 104.5 : 110.5];
    return `${n1(115 + r * Math.cos(a))},${n1(115 + r * Math.sin(a))}`;
  }).join(' ');
  const words = yuhshiDay.stamp.edge.replace('{year}', String(o.year));
  // The emblem's own size and place; its drawing is untouched.
  const emblem = o.emblem.replace(/<\?xml[^>]*>/, '').replace(/^\s*<svg([^>]*)>/, (_, a: string) => `<svg${a.replace(/ (?:width|height|x|y|role|aria-label)="[^"]*"/g, '')} x="78" y="66" width="74" height="74">`).replace(/<title>[^<]*<\/title>/, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 230 230" width="${o.size}" height="${o.size}"><defs><linearGradient id="${id}-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${col[0]}"/><stop offset="0.45" stop-color="${col[1]}"/><stop offset="0.75" stop-color="${col[2]}"/><stop offset="1" stop-color="${col[3]}"/></linearGradient><radialGradient id="${id}-s" cx="0.32" cy="0.2" r="0.6"><stop offset="0" stop-color="${o.white}" stop-opacity="0.75"/><stop offset="0.5" stop-color="${o.white}" stop-opacity="0.08"/><stop offset="1" stop-color="${o.white}" stop-opacity="0"/></radialGradient></defs><polygon points="${edge}" fill="url(#${id}-g)"/><circle cx="115" cy="115" r="97.2" fill="none" stroke="${o.white}" stroke-opacity="0.7" stroke-width="2" stroke-dasharray="5 4.4"/>${around(words, font, o.white)}<ellipse cx="115" cy="79" rx="82" ry="51" fill="url(#${id}-s)"/><circle cx="115" cy="116.8" r="60.4" fill="${o.ink}" fill-opacity="0.18"/><circle cx="115" cy="115" r="60.4" fill="${o.white}"/>${emblem}<text x="115" y="158" text-anchor="middle" font-family="${font}" font-weight="700" font-size="16" fill="${o.ink}">${o.year}</text></svg>`;
}
