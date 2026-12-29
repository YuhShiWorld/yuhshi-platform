/**
 * The YuhShi avatar (Master Blueprint L26), drawn on the phone as a tiny SVG from YuhShi's own shapes:
 * a round head in the person's colour, leaf-wings (never the locked logo's three wings or its emblem), an
 * Orbit ring, sparks, Human Spectrum backgrounds, the Fusion gradient and patterns. Glossy with round
 * gradients only (no lighting filters), flat on Lite. Every part comes from registers/avatars.v1.json.
 */
import { avatars, isAvatarSpec as registerCheck, isCoverSpec as coverCheck, type AvatarParts, type CoverParts } from '@yuhshi/registers';
import { patternPath, type CulturePart } from '@yuhshi/registers/culture-art';

export type AvatarSpec = AvatarParts;

const C = avatars.colours as Record<string, string>;

export const defaultAvatar: AvatarSpec = Object.fromEntries(Object.entries(avatars.parts).map(([k, v]) => [k, v.default])) as unknown as AvatarSpec;

/** True when every part is one of the register's options (devices and the server use the same check). */
export const isAvatarSpec = registerCheck;

/** A random avatar for "Surprise me", from a seed in [0, 1). */
export function surpriseAvatar(random: () => number = Math.random): AvatarSpec {
  return Object.fromEntries(Object.entries(avatars.parts).map(([k, v]) => [k, v.options[Math.floor(random() * v.options.length)]])) as unknown as AvatarSpec;
}

/** Mixes a colour with white: 0 = the colour, 1 = white. */
function tint(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * amount);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

/** A culture pattern's line, checked again where it is drawn; nothing when it isn't there (it was taken down). */
const cultureLine = (c: CulturePart | undefined): string | null => (c?.d ? patternPath(c.d) : null);

/** The wings take a Human Spectrum colour that stands apart from both the head and the background. */
function wingColour(head: string, background: string): string {
  const avoid = new Set([head, background === 'fusion' ? 'spirit' : background, background === 'fusion' ? 'human' : background, background === 'soft' ? head : background]);
  const pick = ['human', 'pulse', 'horizon', 'spirit', 'orbit'].find((c) => !avoid.has(c))!;
  return C[pick]!;
}

export function avatarSvg(spec: AvatarSpec, opts: { lite?: boolean; id?: string } = {}): string {
  const id = opts.id ?? 'a';
  const head = C[spec.head]!;
  const wing = wingColour(spec.head, spec.background);
  const defs: string[] = [`<clipPath id="${id}c"><circle cx="50" cy="50" r="50"/></clipPath>`];
  let bg: string;
  if (spec.background === 'fusion') {
    defs.push(`<linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5141D7"/><stop offset=".5" stop-color="#7860E8"/><stop offset="1" stop-color="#20C6B2"/></linearGradient>`);
    bg = `url(#${id}f)`;
  } else {
    bg = spec.background === 'soft' ? tint(head, 0.82) : tint(C[spec.background]!, 0.55);
  }
  const art: string[] = [`<rect width="100" height="100" fill="${bg}"/>`];
  const culture = cultureLine(spec.culture);
  if (culture) art.push(`<path d="${culture}" fill="#fff" fill-rule="evenodd" opacity=".4"/>`);
  else if (spec.pattern === 'dots') art.push('<g fill="#fff" opacity=".35">' + [15, 35, 55, 75, 95].flatMap((x) => [12, 30].map((y) => `<circle cx="${x}" cy="${y}" r="2.2"/>`)).join('') + '</g>');
  else if (spec.pattern === 'waves') art.push('<path d="M0 20q12-8 25 0t25 0 25 0 25 0M0 32q12-8 25 0t25 0 25 0 25 0" fill="none" stroke="#fff" stroke-width="2.5" opacity=".4"/>');
  else if (spec.pattern === 'rays') art.push('<g stroke="#fff" stroke-width="3" opacity=".3">' + [-60, -30, 0, 30, 60].map((a) => `<path d="M50 56L50 0" transform="rotate(${a} 50 56)"/>`).join('') + '</g>');
  // Leaf-wings behind the head: rounded leaves, never the logo's three flat wings.
  const leaf = 'M50 66C30 64 14 50 16 30C33 31 46 45 50 66Z';
  if (spec.wings === 'leaf') art.push(`<path d="${leaf}" fill="${wing}"/>`);
  if (spec.wings === 'leaf-pair') art.push(`<path d="${leaf}" fill="${wing}"/><path d="${leaf}" fill="${wing}" transform="matrix(-1 0 0 1 100 0)"/>`);
  if (spec.wings === 'sprout') art.push(`<path d="M50 36C44 28 44 20 50 14C56 20 56 28 50 36Z" fill="${wing}"/>`);
  if (spec.ring !== 'none') {
    const rot = spec.ring === 'tilted' ? ' transform="rotate(-18 50 58)"' : '';
    art.push(`<ellipse cx="50" cy="58" rx="36" ry="10" fill="none" stroke="${C.horizon}" stroke-width="3"${rot}/>`);
  }
  if (!opts.lite) defs.push(`<radialGradient id="${id}g" cx=".35" cy=".3" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>`);
  art.push(`<circle cx="50" cy="58" r="22" fill="${head}"/>`);
  if (!opts.lite) art.push(`<circle cx="50" cy="58" r="22" fill="url(#${id}g)"/>`);
  if (spec.ring !== 'none') {
    // The front half of the ring passes in front of the head.
    const rot = spec.ring === 'tilted' ? ' transform="rotate(-18 50 58)"' : '';
    art.push(`<path d="M14 58A36 10 0 0 0 86 58" fill="none" stroke="${C.horizon}" stroke-width="3"${rot}/>`);
  }
  const star = (x: number, y: number, r: number) => `<path d="M${x} ${y - r}L${x + r * 0.3} ${y - r * 0.3}L${x + r} ${y}L${x + r * 0.3} ${y + r * 0.3}L${x} ${y + r}L${x - r * 0.3} ${y + r * 0.3}L${x - r} ${y}L${x - r * 0.3} ${y - r * 0.3}Z"/>`;
  const sparks = spec.sparks === 'few' ? [[78, 24, 6], [22, 84, 4], [84, 80, 3.5]] : spec.sparks === 'many' ? [[78, 24, 6], [22, 84, 4], [84, 80, 3.5], [20, 20, 4], [66, 10, 3], [90, 50, 3]] : [];
  if (sparks.length) art.push(`<g fill="#fff">${sparks.map(([x, y, r]) => star(x!, y!, r!)).join('')}</g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>${defs.join('')}</defs><g clip-path="url(#${id}c)">${art.join('')}</g></svg>`;
}

/** The parts a person picks one by one in the avatar maker (everything but the colour, which is a swatch). */
export type AvatarPart = Exclude<keyof AvatarSpec, 'head' | 'culture'>;

/**
 * A close-up of one part for the avatar maker's option tiles (owner, 2026-12-10): the full avatar at tile size
 * made every option look the same, so each tile shows only the part being chosen, drawn large on the person's
 * own background, with the head as a faint shape for placement. "None" shows a soft slash. Flat (no gloss).
 */
export function avatarPartSvg(spec: AvatarSpec, part: AvatarPart, opts: { id?: string } = {}): string {
  const id = opts.id ?? 'p';
  const head = C[spec.head]!;
  const wing = wingColour(spec.head, spec.background);
  const defs: string[] = [];
  let bg: string;
  if (spec.background === 'fusion') {
    defs.push(`<linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5141D7"/><stop offset=".5" stop-color="#7860E8"/><stop offset="1" stop-color="#20C6B2"/></linearGradient>`);
    bg = `url(#${id}f)`;
  } else {
    bg = spec.background === 'soft' ? tint(head, 0.82) : tint(C[spec.background]!, 0.55);
  }
  // Each part is framed where it sits on the avatar, so it fills the tile.
  const frame: Record<AvatarPart, [number, number, number]> = { background: [0, 0, 100], wings: [12, 8, 76], ring: [8, 16, 84], sparks: [6, 4, 92], pattern: [12, 0, 64] };
  const [x, y, size] = frame[part];
  const cx = x + size / 2;
  const cy = y + size / 2;
  const art: string[] = [`<rect x="-20" y="-20" width="140" height="140" fill="${bg}"/>`];
  const ghost = `<circle cx="50" cy="58" r="22" fill="${head}" opacity=".35"/>`;
  const slash = `<path d="M${x + size * 0.28} ${y + size * 0.72}L${x + size * 0.72} ${y + size * 0.28}" stroke="#fff" stroke-width="${size * 0.06}" stroke-linecap="round" opacity=".8"/>`;
  const option = part === 'pattern' && spec.culture ? 'culture' : spec[part];
  if (part === 'pattern') {
    const culture = cultureLine(spec.culture);
    if (culture) art.push(`<path d="${culture}" fill="#fff" fill-rule="evenodd" opacity=".8"/>`);
    else if (option === 'dots') art.push('<g fill="#fff" opacity=".75">' + [15, 35, 55, 75].flatMap((px) => [12, 30, 48].map((py) => `<circle cx="${px}" cy="${py}" r="3.2"/>`)).join('') + '</g>');
    if (option === 'waves') art.push('<path d="M0 16q12-8 25 0t25 0 25 0 25 0M0 30q12-8 25 0t25 0 25 0 25 0M0 44q12-8 25 0t25 0 25 0 25 0" fill="none" stroke="#fff" stroke-width="3.5" opacity=".75"/>');
    if (option === 'rays') art.push('<g stroke="#fff" stroke-width="4" opacity=".65">' + [-60, -30, 0, 30, 60].map((a) => `<path d="M44 64L44 -20" transform="rotate(${a} 44 64)"/>`).join('') + '</g>');
  }
  if (part === 'wings') {
    art.push(ghost);
    const leaf = 'M50 66C30 64 14 50 16 30C33 31 46 45 50 66Z';
    if (option === 'leaf') art.push(`<path d="${leaf}" fill="${wing}"/>`);
    if (option === 'leaf-pair') art.push(`<path d="${leaf}" fill="${wing}"/><path d="${leaf}" fill="${wing}" transform="matrix(-1 0 0 1 100 0)"/>`);
    if (option === 'sprout') art.push(`<path d="M50 36C44 28 44 20 50 14C56 20 56 28 50 36Z" fill="${wing}"/>`);
  }
  if (part === 'ring') {
    art.push(ghost);
    if (option !== 'none') {
      const rot = option === 'tilted' ? ' transform="rotate(-18 50 58)"' : '';
      art.push(`<ellipse cx="50" cy="58" rx="36" ry="10" fill="none" stroke="${C.horizon}" stroke-width="4.5"${rot}/>`);
    }
  }
  if (part === 'sparks') {
    const star = (sx: number, sy: number, r: number) => `<path d="M${sx} ${sy - r}L${sx + r * 0.3} ${sy - r * 0.3}L${sx + r} ${sy}L${sx + r * 0.3} ${sy + r * 0.3}L${sx} ${sy + r}L${sx - r * 0.3} ${sy + r * 0.3}L${sx - r} ${sy}L${sx - r * 0.3} ${sy - r * 0.3}Z"/>`;
    const pts = option === 'few' ? [[66, 30, 14], [30, 70, 9], [74, 74, 8]] : option === 'many' ? [[66, 28, 12], [30, 70, 8], [74, 74, 8], [28, 28, 9], [50, 12, 6], [88, 50, 6], [50, 88, 6]] : [];
    if (pts.length) art.push(`<g fill="#fff">${pts.map(([sx, sy, r]) => star(sx!, sy!, r!)).join('')}</g>`);
  }
  if (option === 'none') art.push(slash);
  defs.push(`<clipPath id="${id}c"><circle cx="${cx}" cy="${cy}" r="${size / 2}"/></clipPath>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${size} ${size}"><defs>${defs.join('')}</defs><g clip-path="url(#${id}c)">${art.join('')}</g></svg>`;
}

// ---------- YuhShi cover (L26) ----------


export type CoverSpec = CoverParts;
export const isCoverSpec = coverCheck;
export const defaultCover: CoverSpec = Object.fromEntries(Object.entries(avatars.cover.parts).map(([k, v]) => [k, v.default])) as unknown as CoverSpec;
export function surpriseCover(random: () => number = Math.random): CoverSpec {
  return Object.fromEntries(Object.entries(avatars.cover.parts).map(([k, v]) => [k, v.options[Math.floor(random() * v.options.length)]])) as unknown as CoverSpec;
}

/**
 * A YuhShi cover (3:1), drawn on the phone: a base colour or the Fusion gradient, Orbit paths, sparks and a
 * pattern. With no spec, the "none" cover: the person's colour with one soft Orbit line. Under 2 KB, flat on Lite.
 */
export function coverSvg(spec: CoverSpec | null, opts: { lite?: boolean; hue?: string; id?: string } = {}): string {
  const id = opts.id ?? 'c';
  const defs: string[] = [];
  const art: string[] = [];
  const base = spec ? spec.base : null;
  if (base === 'fusion' || (!base && !opts.hue)) {
    defs.push(`<linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5141D7"/><stop offset=".5" stop-color="#7860E8"/><stop offset="1" stop-color="#20C6B2"/></linearGradient>`);
    art.push(`<rect width="300" height="100" fill="url(#${id}f)"/>`);
  } else {
    const colour = base ? C[base]! : opts.hue!;
    art.push(`<rect width="300" height="100" fill="${base ? tint(colour, 0.25) : tint(colour, 0.55)}"/>`);
  }
  if (!spec) {
    art.push('<path d="M-10 78C70 40 170 30 310 52" fill="none" stroke="#fff" stroke-width="3" opacity=".55"/>');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"${defs.length ? `><defs>${defs.join('')}</defs>` : '>'}${art.join('')}</svg>`;
  }
  const culture = cultureLine(spec.culture);
  if (culture) {
    // The same sheet three times along the cover, drawn once.
    defs.push(`<path id="${id}p" d="${culture}" fill="#fff" fill-rule="evenodd" opacity=".35"/>`);
    art.push([0, 100, 200].map((x) => `<use href="#${id}p" x="${x}"/>`).join(''));
  } else if (spec.pattern === 'dots') art.push('<g fill="#fff" opacity=".3">' + Array.from({ length: 12 }, (_, i) => `<circle cx="${12 + i * 25}" cy="${i % 2 ? 22 : 12}" r="2.2"/>`).join('') + '</g>');
  else if (spec.pattern === 'waves') art.push('<path d="M0 18q19-10 38 0t38 0 38 0 38 0 38 0 38 0 38 0 38 0M0 32q19-10 38 0t38 0 38 0 38 0 38 0 38 0 38 0 38 0" fill="none" stroke="#fff" stroke-width="2.5" opacity=".35"/>');
  else if (spec.pattern === 'rays') art.push('<g stroke="#fff" stroke-width="4" opacity=".22">' + [-50, -25, 0, 25, 50].map((a) => `<path d="M220 110L220 -60" transform="rotate(${a} 220 110)"/>`).join('') + '</g>');
  const path = (d: string, w: number, o: number) => `<path d="${d}" fill="none" stroke="${C.horizon}" stroke-width="${w}" opacity="${o}"/>`;
  if (spec.paths === 'orbit' || spec.paths === 'double') art.push(path('M-10 80C70 36 190 26 310 50', 3.5, 0.9));
  if (spec.paths === 'double') art.push(path('M-10 92C90 60 200 58 310 74', 2.5, 0.7));
  if (spec.paths === 'wave') art.push(path('M-10 70q40-30 80 0t80 0 80 0 80 0', 3.5, 0.9));
  if (!opts.lite) {
    defs.push(`<radialGradient id="${id}g" cx=".3" cy=".1" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>`);
    art.push(`<rect width="300" height="100" fill="url(#${id}g)"/>`);
  }
  const star = (x: number, y: number, r: number) => `<path d="M${x} ${y - r}L${x + r * 0.3} ${y - r * 0.3}L${x + r} ${y}L${x + r * 0.3} ${y + r * 0.3}L${x} ${y + r}L${x - r * 0.3} ${y + r * 0.3}L${x - r} ${y}L${x - r * 0.3} ${y - r * 0.3}Z"/>`;
  const pts = spec.sparks === 'few' ? [[240, 22, 7], [180, 70, 4], [280, 80, 4]] : spec.sparks === 'many' ? [[240, 22, 7], [180, 70, 4], [280, 80, 4], [130, 18, 5], [90, 52, 3], [205, 44, 3], [150, 88, 3]] : [];
  if (pts.length) art.push(`<g fill="#fff">${pts.map(([x, y, r]) => star(x!, y!, r!)).join('')}</g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><defs>${defs.join('')}</defs>${art.join('')}</svg>`;
}
