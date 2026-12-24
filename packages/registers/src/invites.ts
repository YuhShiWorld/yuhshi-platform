// Inviting friends (registers/invites.v1.json): the numbers, and the passport drawn for the app and yuhshi.com.
import register from '../../../registers/invites.v1.json';

export const invites = register;
export const COVERS = [register.covers.own, ...register.covers.thanks] as const;
export type CoverId = 'plain' | 'dawn' | 'sky' | 'waves' | 'weave';
export const isCover = (v: unknown): v is CoverId => typeof v === 'string' && (COVERS as readonly string[]).includes(v);
export type CoverColours = { from: string; to: string; line: string; soft: string };

const seq = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Each cover's own pattern, over its colours. */
const PATTERN: Record<CoverId, (c: CoverColours) => string> = {
  plain: (c) => `<path d="M-10 262C50 210 90 300 150 246S230 196 260 214" fill="none" stroke="${c.line}" stroke-width="2" stroke-dasharray="7 7"/>`,
  dawn: (c) => `${seq(5).map((i) => `<circle cx="120" cy="330" r="${70 + i * 34}" fill="none" stroke="${c.line}" stroke-opacity="${0.75 - i * 0.13}" stroke-width="2"/>`).join('')}<circle cx="120" cy="330" r="46" fill="${c.soft}"/>`,
  sky: (c) => seq(34).map((i) => `<circle cx="${(i * 181.17) % 240}" cy="${(i * 191.44) % 330}" r="${1 + (i % 4) * 0.7}" fill="${i % 3 ? c.line : c.soft}" fill-opacity="${0.4 + (i % 5) * 0.13}"/>`).join(''),
  waves: (c) => seq(7).map((i) => `<path d="M-20 ${232 + i * 17}q35 -18 70 0t70 0t70 0t70 0" fill="none" stroke="${i % 2 ? c.soft : c.line}" stroke-opacity="0.75" stroke-width="2.4"/>`).join(''),
  weave: (c) => seq(4).map((r) => seq(9).map((k) => `<path d="M${14 + k * 27} ${236 + r * 25}l12 -11l12 11l-12 11z" fill="${(r + k) % 2 ? c.line : c.soft}" fill-opacity="${(r + k) % 3 ? 0.75 : 0.35}"/>`).join('')).join(''),
};

/** A closed passport. The emblem is the official file for dark grounds; nothing on it names a person. */
export function passportSvg(o: { cover: CoverId; colours: CoverColours; width: number; emblem: string; font: string; id?: string }): string {
  const c = o.colours;
  const id = o.id ?? `pass-${o.cover}`;
  const font = o.font.replaceAll('"', "'");
  const emblem = o.emblem.replace(/<\?xml[^>]*>/, '').replace(/^\s*<svg([^>]*)>/, (_, a: string) => `<svg${a.replace(/ (?:width|height|x|y|role|aria-label)="[^"]*"/g, '')} x="78" y="70" width="84" height="84">`).replace(/<title>[^<]*<\/title>/, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 336" width="${o.width}" height="${Math.round(o.width * 1.4)}"><defs><linearGradient id="${id}-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.from}"/><stop offset="1" stop-color="${c.to}"/></linearGradient><clipPath id="${id}-c"><rect x="3" y="3" width="234" height="330" rx="18"/></clipPath></defs><g clip-path="url(#${id}-c)"><rect x="3" y="3" width="234" height="330" fill="url(#${id}-g)"/>${PATTERN[o.cover](c)}<rect x="3" y="3" width="12" height="330" fill="${c.line}" fill-opacity="0.16"/></g><rect x="24" y="16" width="200" height="304" rx="10" fill="none" stroke="${c.line}" stroke-opacity="0.45" stroke-width="1.4"/>${emblem}<text x="124" y="190" text-anchor="middle" font-family="${font}" font-weight="700" font-size="22" fill="${c.line}">YuhPassport</text></svg>`;
}
