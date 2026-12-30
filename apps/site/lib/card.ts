import { join } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';
import { loadFlag } from '@yuhshi/icons/src/flags/index';
import { readFile } from 'node:fs/promises';
import { CARD } from './card-link';

/**
 * Draws the picture of a shared link in the approved design (owner, 2026-12-30): a page, a wide video, an upright video.
 * The words are laid out by the server's own text engine, so Arabic, Hindi, Chinese and every other script YuhShi has are
 * joined and turned the right way; long ones get smaller and then end in "…", never cut in the middle.
 */
export interface Card {
  title: string;
  about?: string | null;
  /** The page's address, without https. */
  address?: string;
  rtl?: boolean;
  flag?: string | null;
  /** A video: its Yuh name, who made it, who paid, and a frame where it may show one. */
  kind?: string | null;
  by?: string | null;
  paid?: string | null;
  still?: { bytes: Buffer; wide: boolean } | null;
}

const { width: W, height: H } = CARD;
const EDGE = 64;
const TOP = 60;
// The brand's dark world (packages/tokens): these pictures are always dark, whatever the reader's own theme.
const C = { universe: '#17192A', indigo: '#5141D7', violet: '#7860E8', teal: '#20C6B2', amber: '#F5B942', coral: '#FF705E', soft: '#C9CDE4', white: '#FFFFFF' };
const FACES = { 400: ['Figtree', '400Regular/Figtree_400Regular.ttf'], 600: ['Figtree Semi-Bold', '600SemiBold/Figtree_600SemiBold.ttf'], 700: ['Figtree Bold', '700Bold/Figtree_700Bold.ttf'] } as const;
const faceFile = (w: keyof typeof FACES) => join(/*turbopackIgnore: true*/ process.cwd(), 'node_modules', '@expo-google-fonts', 'figtree', FACES[w][1]);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type Drawn = { input: Buffer; width: number; height: number };
type Look = { size: number; weight?: keyof typeof FACES; color?: string; width: number; lines?: number; least?: number };

async function draw(words: string, size: number, o: Look): Promise<Drawn> {
  const weight = o.weight ?? 400;
  const { data, info } = await sharp({ text: { text: `<span foreground="${o.color ?? C.white}">${esc(words)}</span>`, font: `${FACES[weight][0]} ${size}`, fontfile: faceFile(weight), width: o.width, dpi: 72, rgba: true, wrap: 'word-char' } }).png().toBuffer({ resolveWithObject: true });
  return { input: data, width: info.width, height: info.height };
}

/** Back to the last whole word, unless that would lose more than a third. */
const wholeWords = (part: string, next: string | undefined) => {
  if (!next || /\s/u.test(next)) return part.trimEnd();
  const space = part.search(/\s\S*$/u);
  return (space > part.length * 0.66 ? part.slice(0, space) : part).replace(/[\s,;:–·]+$/u, '');
};

/** Words in at most `lines` lines: smaller down to `least`, then shortened after a whole word (or, where a script has no spaces, a whole letter). */
export async function write(raw: string, o: Look): Promise<Drawn | null> {
  const words = raw.replace(/\s+/gu, ' ').trim();
  if (!words) return null;
  const lines = o.lines ?? 1;
  const fits = (d: Drawn, size: number) => d.height <= lines * size * 1.42 && d.width <= o.width;
  for (let size = o.size; size >= (o.least ?? o.size); size -= 6) {
    const d = await draw(words, size, o);
    if (fits(d, size)) return d;
  }
  const size = o.least ?? o.size;
  const letters = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(words)].map((x) => x.segment);
  let low = 1;
  let high = Math.min(letters.length - 1, 240);
  let best = await draw('…', size, o);
  while (low <= high) {
    const mid = (low + high) >> 1;
    const d = await draw(`${wholeWords(letters.slice(0, mid).join(''), letters[mid])}…`, size, o);
    if (fits(d, size)) {
      best = d;
      low = mid + 1;
    } else high = mid - 1;
  }
  return best;
}

const star = (x: number, y: number, k: number, fill: string) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0-14C2-4 4-2 14 0 4 2 2 4 0 14-2 4-4 2-14 0-4-2-2-4 0-14z" fill="${fill}"/>`;
const orbits = (rtl: boolean) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${C.indigo}"/><stop offset=".55" stop-color="${C.violet}"/><stop offset="1" stop-color="${C.teal}"/></linearGradient><radialGradient id="r" cx=".8667" cy=".476" r=".55"><stop stop-color="${C.indigo}" stop-opacity=".55"/><stop offset="1" stop-color="${C.indigo}" stop-opacity="0"/></radialGradient></defs><g${rtl ? ` transform="matrix(-1 0 0 1 ${W} 0)"` : ''}><rect width="${W}" height="${H}" fill="url(#r)"/><circle cx="1040" cy="300" r="96" stroke="url(#g)" stroke-width="10"/><circle cx="1040" cy="300" r="168" stroke="url(#g)" stroke-width="6" opacity=".8"/><circle cx="1040" cy="300" r="248" stroke="url(#g)" stroke-width="4" opacity=".5"/>${star(958, 250, 2.2, C.white)}${star(1158, 180, 1.6, C.amber)}${star(900, 505, 1.6, C.coral)}</g></svg>`);
const rounded = (w: number, h: number, r: number) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}"/></svg>`);

let mark: Promise<Buffer> | null = null;
/** The official logo for dark places (@yuhshi/brand), never redrawn. */
const logo = (height: number) => (mark ??= readFile(join(/*turbopackIgnore: true*/ process.cwd(), 'public', 'brand', 'yuhshi-logo-dark.svg'))).then((svg) => sharp(svg, { density: 300 }).resize({ height }).png().toBuffer({ resolveWithObject: true }));

async function flagOf(code: string, size: number, radius: number): Promise<Drawn | null> {
  const svg = await loadFlag(code);
  if (!svg) return null;
  const input = await sharp(Buffer.from(svg), { density: 200 }).resize(size, size, { fit: 'cover' }).composite([{ input: rounded(size, size, radius), blend: 'dest-in' }]).png().toBuffer();
  return { input, width: size, height: size };
}

export async function drawCard(c: Card): Promise<Buffer> {
  const rtl = c.rtl === true;
  const layers: OverlayOptions[] = [];
  const put = (d: Drawn, y: number, edge = EDGE) => layers.push({ input: d.input, top: Math.round(y), left: Math.round(rtl ? W - edge - d.width : edge) });
  const upright = c.still && !c.still.wide ? c.still : null;
  const wide = c.still?.wide ? c.still : null;
  const l = await logo(c.still ? 52 : 58);
  const mk: Drawn = { input: l.data, width: l.info.width, height: l.info.height };

  let ground = sharp({ create: { width: W, height: H, channels: 4, background: C.universe } });
  if (wide) {
    ground = sharp(await sharp(wide.bytes).rotate().resize(W, H, { fit: 'cover' }).png().toBuffer());
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${C.universe}" stop-opacity=".6"/><stop offset=".28" stop-color="${C.universe}" stop-opacity="0"/><stop offset=".42" stop-color="${C.universe}" stop-opacity="0"/><stop offset="1" stop-color="${C.universe}" stop-opacity=".95"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#s)"/><circle cx="600" cy="285" r="58" fill="${C.universe}" fill-opacity=".6"/><path d="M588 263l36 22-36 22z" fill="#fff"/></svg>`), top: 0, left: 0 });
  } else if (upright) {
    ground = sharp(await sharp(upright.bytes).rotate().resize(W, H, { fit: 'cover' }).blur(44).linear(0.45, 0).png().toBuffer());
    const [w, h] = [309, 550];
    const left = rtl ? 84 : W - 84 - w;
    const shade = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="24"/></filter></defs><rect x="${left}" y="54" width="${w}" height="${h}" rx="26" fill="#000" fill-opacity=".5" filter="url(#b)"/></svg>`;
    layers.push({ input: Buffer.from(shade), top: 0, left: 0 });
    layers.push({ input: await sharp(upright.bytes).rotate().resize(w, h, { fit: 'cover' }).composite([{ input: rounded(w, h, 26), blend: 'dest-in' }]).png().toBuffer(), top: 40, left });
  } else layers.push({ input: orbits(rtl), top: 0, left: 0 });
  put(mk, TOP);

  if (c.still || c.kind) {
    // A video: its title, who made it, and that it was paid for where it was (rule 92).
    const room = wide ? 760 : 640;
    const title = await write(c.title, { size: 58, least: 40, weight: 700, width: room, lines: wide ? 2 : 3 });
    const kind = c.kind ? await write(c.kind, { size: 34, weight: 700, color: wide ? C.white : C.soft, width: 400 }) : null;
    const flag = c.flag ? await flagOf(c.flag, 32, 5) : null;
    const by = c.by ? await write(`@${c.by}`, { size: 30, least: 24, weight: 600, width: room - 60 }) : null;
    const paid = c.paid ? await write(`Paid partnership with ${c.paid}`, { size: 28, least: 22, weight: 700, width: room }) : null;
    const under = [by && { d: by, gap: 26 }, paid && { d: paid, gap: 22 }].filter((x) => !!x);
    const tall = (wide || !kind ? 0 : kind.height + 26) + (title?.height ?? 0) + under.reduce((n, x) => n + x.gap + x.d.height, 0);
    let y = wide ? H - TOP - tall : Math.max(TOP + mk.height + 34, (H - tall) / 2 + 24);
    if (kind && wide) layers.push({ input: kind.input, top: Math.round(TOP + (mk.height - kind.height) / 2), left: rtl ? EDGE : W - EDGE - kind.width });
    else if (kind) {
      put(kind, y);
      y += kind.height + 26;
    }
    if (title) {
      put(title, y);
      y += title.height;
    }
    for (const x of under) {
      y += x.gap;
      const lead = x.d === by && flag ? flag.width + 16 : 0;
      if (lead) put(flag!, y + (x.d.height - flag!.height) / 2);
      put(x.d, y, EDGE + lead);
      y += x.d.height;
    }
  } else {
    const flag = c.flag ? await flagOf(c.flag, 96, 14) : null;
    const title = await write(c.title, { size: flag ? 72 : 76, least: 46, weight: 700, width: 700, lines: flag ? 2 : 3 });
    const about = c.about ? await write(c.about, { size: 32, least: 28, color: C.soft, width: 660, lines: title && title.height > 170 ? 1 : 2 }) : null;
    const address = c.address ? await write(c.address, { size: 28, least: 22, color: C.soft, width: 760 }) : null;
    const parts = [flag && { d: flag, gap: 0 }, title && { d: title, gap: 34 }, about && { d: about, gap: 30 }].filter((x) => !!x);
    const tall = parts.reduce((n, x, i) => n + x.d.height + (i ? x.gap : 0), 0);
    const from = TOP + mk.height + 20;
    const to = H - TOP - (address?.height ?? 0) - 20;
    let y = from + Math.max(0, (to - from - tall) / 2);
    parts.forEach((x, i) => {
      y += i ? x.gap : 0;
      put(x.d, y);
      y += x.d.height;
    });
    if (address) put(address, H - TOP - address.height);
  }
  return ground.composite(layers).png({ compressionLevel: 9, palette: !c.still, quality: 90 }).toBuffer().then((b) => (c.still ? sharp(b).jpeg({ quality: 82, mozjpeg: true }).toBuffer() : b));
}
