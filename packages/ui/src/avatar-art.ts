/**
 * The Yuhshi avatar (Master Blueprint L26), drawn on the phone as a tiny SVG from Yuhshi's own shapes:
 * a round head in the person's colour, leaf-wings (never the locked logo's three wings or its emblem), an
 * Orbit ring, sparks, Human Spectrum backgrounds, the Fusion gradient and patterns. Glossy with round
 * gradients only (no lighting filters), flat on Lite. Every part comes from registers/avatars.v1.json.
 */
import { avatars, isAvatarSpec as registerCheck, type AvatarParts } from '@yuhshi/registers';

export type AvatarSpec = AvatarParts;

const C = avatars.colours as Record<string, string>;

export const defaultAvatar: AvatarSpec = Object.fromEntries(Object.entries(avatars.parts).map(([k, v]) => [k, v.default])) as AvatarSpec;

/** True when every part is one of the register's options (devices and the server use the same check). */
export const isAvatarSpec = registerCheck;

/** A random avatar for "Surprise me", from a seed in [0, 1). */
export function surpriseAvatar(random: () => number = Math.random): AvatarSpec {
  return Object.fromEntries(Object.entries(avatars.parts).map(([k, v]) => [k, v.options[Math.floor(random() * v.options.length)]])) as AvatarSpec;
}

/** Mixes a colour with white: 0 = the colour, 1 = white. */
function tint(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * amount);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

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
  if (spec.pattern === 'dots') art.push('<g fill="#fff" opacity=".35">' + [15, 35, 55, 75, 95].flatMap((x) => [12, 30].map((y) => `<circle cx="${x}" cy="${y}" r="2.2"/>`)).join('') + '</g>');
  if (spec.pattern === 'waves') art.push('<path d="M0 20q12-8 25 0t25 0 25 0 25 0M0 32q12-8 25 0t25 0 25 0 25 0" fill="none" stroke="#fff" stroke-width="2.5" opacity=".4"/>');
  if (spec.pattern === 'rays') art.push('<g stroke="#fff" stroke-width="3" opacity=".3">' + [-60, -30, 0, 30, 60].map((a) => `<path d="M50 56L50 0" transform="rotate(${a} 50 56)"/>`).join('') + '</g>');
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
