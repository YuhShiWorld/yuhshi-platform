import { canvasFont } from '../../save/canvas-font';
import { showsAt } from '../text-layer';
import { loadFlag } from '@yuhshi/icons/src/flags/index';
import { brand, captionColors, fusion, parts, space, themes } from '@yuhshi/tokens';
import { create } from '@yuhshi/registers';
import { editColour } from '../color';
import { withEnhance } from './enhance';
import { drawLines } from '../draw';
import { drawFinish, drawBlurItem, drawText } from '../render';
import { drawLens } from '../lens';
import { drawDayFrame } from '../day-studio';
import { logoParts, logoSvgs, logoWidth, luma, markLayout, type MarkLayout } from '../../save/mark';
import { signaturePose, type Place } from './signature';
import type { VideoEdit } from './timeline';
import { captionRows, cueAt, wordStarts, type CaptionPiece, type CaptionTrack } from '@yuhshi/registers/video';
import { qrCells } from '../../qr';

/** How the picture goes into a different shape (Share Out, L22): cropped from the middle or kept whole over a blur. */
export interface Layout {
  fit: 'same' | 'crop' | 'fill';
  /** The picture's own upright size. */
  source: { width: number; height: number };
}

/** Captions burned into a shared file, above the platform's own buttons (Share Out improvement). */
export interface BurnCaptions {
  /** One language (owner, 2026-12-11: two lines only): the video's own words. */
  track: CaptionTrack | null;
  /** Share of the height kept clear at the bottom. */
  bottom: number;
  /** Seconds of the original at the start of this file. */
  offset: number;
}

/**
 * Paints one video frame (web, L27): the colour matrix on the graphics card (WebGL), then on a 2D canvas the filter's
 * overlay, the vignette, the text, burned-in captions when sharing and, when saving or sharing, the YuhShi mark. The editor's preview, the video that is
 * sent and the saved video all go through this one painter, so they match.
 */
const VERT = `attribute vec2 p; attribute vec2 uv; varying vec2 v; void main() { v = uv; gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `precision mediump float; varying vec2 v; uniform sampler2D tex; uniform mat3 m; uniform vec3 o;
void main() { vec4 c = texture2D(tex, v); gl_FragColor = vec4(clamp(m * c.rgb + o, 0.0, 1.0), 1.0); }`;

export interface MarkDraw {
  username: string | null;
  /**
   * Both people's country codes on a YuhShi, e.g. ['NG', 'BR']: the person who asked for the YuhShi first, the person
   * who accepted second. The bridge runs from the first to the second (owner, 2026-12-03).
   */
  codes?: string[];
  /**
   * The saver's own profile picture for the Creator Label when they show initials (YuhShi's default): the initials
   * and their colour. A photo or YuhShi avatar comes as an image in LogoImages.picture instead.
   */
  picture?: { initials: string; hue: string; onHue?: string };
  /** The saver's own photo or YuhShi avatar (a same-origin or data address); loaded once into LogoImages.picture. */
  pictureUri?: string | null;
  rtl: boolean;
  reduced: boolean;
  /** How long the video plays (without the end card): one loop of the mark takes this long. */
  seconds?: number;
  /** Where the moving mark goes when it steps aside from faces. */
  places?: readonly Place[] | null;
  /**
   * What kind of video this is, for its end screen (owner, 2026-12-22: "build the end screens for all" the video
   * types; registers/create.v1.json mark.endCard.kinds). Its YuhShi name sits in one quiet line under the Creator Label.
   */
  kind?: EndKind;
  /** YuhShi Lite's end screen: everything fades in together and nothing moves, so it adds almost nothing to the file. */
  lite?: boolean;
  /**
   * A video made for a business (rule 92, `paidBy` on the item): its "Paid partnership with {business}" words, already
   * in the saver's language. They ride with the moving mark for the whole video, under the @username, and close the end
   * screen, so the file says it is paid wherever it goes and nobody can save or share it out without them.
   */
  paid?: string;
  /**
   * The video's own address on yuhshi.com and the words under its QR code, for the end screen (owner, 2026-12-30). Only
   * for a video everyone can open and that stays: never a YuhYarn, which is gone after a day.
   */
  scan?: Scan;
}
export interface Scan {
  link: string;
  words: string;
}

/**
 * Where everything on the end screen goes when it carries the QR code: under the lines on an upright video, beside them
 * on a wide one, the whole group in the middle and made a little smaller where it wouldn't fit. Without a code the
 * approved places stay exactly as they are.
 */
export function scanLayout(w: number, h: number, column: { width: number; height: number }) {
  const S = create.mark.endCard.scan;
  const short = Math.min(w, h);
  const beside = w >= h * S.besideFrom;
  const size = short * (beside ? S.size.beside : S.size.under);
  const words = short * S.words;
  const under = size + short * S.wordsGap + words;
  const gap = short * (beside ? S.gap.beside : S.gap.under);
  const group = beside ? { width: column.width + gap + size, height: Math.max(column.height, under) } : { width: Math.max(column.width, size), height: column.height + gap + under };
  const fit = Math.min(1, (w * S.most) / group.width, (h * S.most) / group.height);
  return { beside, size, words, under, gap, group, fit };
}

/** Every kind of video that can be saved or shared out, each with its own end screen. */
export type EndKind = keyof typeof create.mark.endCard.kinds;

/** The end screen's kind line: the kind's own Yuh name (the same in every language), and the plan's on YuhShi Lite. */
export function endKindLine(kind: EndKind | undefined, lite: boolean): string | null {
  const name = kind ? create.mark.endCard.kinds[kind].name : null;
  // Lite is said on the logo itself (the small Lite beside the wordmark), never in this line.
  void lite;
  return name;
}

/** How the end screen shows countries: two flags joined by the YuhShi bridge, a plain row of flags, or none. */
export function endFlags(kind: EndKind | undefined, codes: string[] | undefined): { how: 'bridge' | 'row'; codes: string[] } | null {
  const K = kind ? create.mark.endCard.kinds[kind] : null;
  const list = [...new Set((codes ?? []).map((c) => c.toUpperCase()))];
  // A video with no kind given keeps what was always so: two countries mean a YuhShi's bridge.
  const how = K ? K.flags : list.length >= 2 ? 'bridge' : 'none';
  if (how === 'none' || !list.length) return null;
  if (how === 'bridge') return list.length >= 2 ? { how: 'bridge', codes: list.slice(0, 2) } : null;
  return { how: 'row', codes: list.slice(0, create.mark.endCard.rowMaxFlags) };
}

export type LogoImages = {
  light: HTMLImageElement;
  dark: HTMLImageElement;
  parts: { wings: HTMLImageElement[]; head: HTMLImageElement; word: HTMLImageElement; dot: HTMLImageElement };
  /** Country flags for the closing card, by code (flag-icons, MIT, 4:3). A missing flag is left out, never guessed. */
  flags?: Record<string, HTMLImageElement>;
  /** The saver's own photo or YuhShi avatar for the Creator Label, from YuhShi's own copy (same origin). */
  picture?: HTMLImageElement;
};

/**
 * Loads the flags the end screen needs from YuhShi's one flag file (rule 26; `@yuhshi/icons`), each as a picture the
 * canvas can draw. A flag that is missing or fails to load is simply not drawn. (Until 2026-12-22 this asked for
 * /flags/4x3/*.svg, an address the app never served, so no flag was ever drawn on a saved video.)
 */
export async function loadFlags(codes: string[]): Promise<Record<string, HTMLImageElement>> {
  const out: Record<string, HTMLImageElement> = {};
  await Promise.all(
    [...new Set(codes.map((c) => c.toUpperCase()))].filter((c) => /^[A-Z]{2}$/.test(c)).map(async (c) => {
      const svg = await loadFlag(c).catch(() => null);
      if (!svg) return;
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          out[c] = img;
          resolve();
        };
        img.onerror = () => resolve();
        // A size the canvas can rely on in every browser (an SVG without one draws at nothing in some).
        const sized = /\swidth=/.test(svg.slice(0, svg.indexOf('>'))) ? svg : svg.replace('<svg', '<svg width="512" height="512"');
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
      });
    }),
  );
  return out;
}

/** Loads the saver's own picture for the Creator Label; any failure falls back to their initials, never a blank. */
export function loadPicture(uri: string | null | undefined): Promise<HTMLImageElement | undefined> {
  if (!uri) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const img = new Image();
    // Never a picture that would lock the canvas: the mark reads the picture under it to choose light or dark.
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(undefined);
    img.src = uri;
  });
}


/** Loads the official full logo files once, and the dark logo's parts for the closing animation. */
let logos: Promise<LogoImages> | null = null;
export function loadLogos() {
  const load = (svg: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });
  const P = logoParts();
  logos ??= Promise.all([load(logoSvgs.light), load(logoSvgs.dark), ...P.wings.map(load), load(P.head), load(P.word), load(P.dot)]).then(([light, dark, w1, w2, w3, head, word, dot]) => ({
    light: light!,
    dark: dark!,
    parts: { wings: [w1!, w2!, w3!], head: head!, word: word!, dot: dot! },
  }));
  return logos;
}

/** A crop as shares of the upright picture. */
export type CropRect = { x: number; y: number; w: number; h: number };

/** The coloured picture's size for a crop: big enough that the kept part fills the output, at most 4096 a side. */
export function glSizeFor(width: number, height: number, crop: CropRect): { gw: number; gh: number } {
  const gw = width / Math.max(0.01, crop.w);
  const gh = height / Math.max(0.01, crop.h);
  const k = Math.min(1, 4096 / Math.max(gw, gh));
  return { gw: Math.max(2, Math.round(gw * k)), gh: Math.max(2, Math.round(gh * k)) };
}

/** YuhShi's own flags are square (@yuhshi/icons, since 11 December), so their cards are too: a wider card had empty bars. */
const FLAG_WIDE = 1;

export class FramePainter {
  readonly canvas: HTMLCanvasElement;
  private readonly glCanvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly uv: WebGLBuffer;
  private readonly loc: { m: WebGLUniformLocation; o: WebGLUniformLocation; uv: number };
  private rotation = -1;
  private flipped = false;
  private onLight = true;
  private place = -1;
  private frames = 0;
  private code: ReturnType<typeof qrCells> | null = null;
  /** Where the picture lands on the output, and (for a blurred fill) where its cover copy lands. */
  private readonly box: { x: number; y: number; w: number; h: number } | null = null;
  private readonly cover: { x: number; y: number; w: number; h: number } | null = null;
  private captions: BurnCaptions | null = null;
  /** The kept part of the upright picture (shares), when cropped in the editor. */
  private crop: CropRect | null = null;

  constructor(
    public width: number,
    public height: number,
    layout?: Layout,
    crop?: CropRect | null,
  ) {
    // The picture is coloured at its own shape; the 2D canvas then places it in the output's shape.
    let gw = width;
    let gh = height;
    if (layout && layout.fit !== 'same') {
      const a = layout.source.width / layout.source.height;
      const contain = width / height > a ? { w: height * a, h: height } : { w: width, h: width / a };
      const coverBox = width / height > a ? { w: width, h: width / a } : { w: height * a, h: height };
      const box = layout.fit === 'crop' ? coverBox : contain;
      gw = Math.max(2, Math.round(box.w));
      gh = Math.max(2, Math.round(box.h));
      this.box = { x: (width - box.w) / 2, y: (height - box.h) / 2, w: box.w, h: box.h };
      if (layout.fit === 'fill') this.cover = { x: (width - coverBox.w) / 2, y: (height - coverBox.h) / 2, w: coverBox.w, h: coverBox.h };
    }
    if (crop && !this.box) {
      this.crop = crop;
      ({ gw, gh } = glSizeFor(width, height, crop));
    }
    this.glCanvas = document.createElement('canvas');
    this.glCanvas.width = gw;
    this.glCanvas.height = gh;
    const gl = this.glCanvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('webgl');
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    this.uv = gl.createBuffer()!;
    this.loc = { m: gl.getUniformLocation(prog, 'm')!, o: gl.getUniformLocation(prog, 'o')!, uv: gl.getAttribLocation(prog, 'uv') };
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.viewport(0, 0, gw, gh);
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  }

  /**
   * Crops the editor's preview (or shows the whole picture with null) at a new output size: the picture is coloured
   * whole, at the size that makes the kept part `width` × `height`, and the kept part is drawn on the output.
   */
  setCrop(crop: CropRect | null, width: number, height: number) {
    if (this.box) return;
    this.crop = crop;
    this.width = width;
    this.height = height;
    const { gw, gh } = crop ? glSizeFor(width, height, crop) : { gw: width, gh: height };
    this.glCanvas.width = gw;
    this.glCanvas.height = gh;
    this.gl.viewport(0, 0, gw, gh);
    this.canvas.width = width;
    this.canvas.height = height;
  }

  /** Texture corners for a picture that must be turned upright (0, 90, 180 or 270 degrees clockwise). */
  private turn(rotation: number, flip = false) {
    if (rotation === this.rotation && flip === this.flipped) return;
    this.rotation = rotation;
    this.flipped = flip;
    // Screen corners: bottom-left, bottom-right, top-left, top-right (WebGL y up; textures load top row first).
    const corners: Record<number, number[]> = {
      0: [0, 1, 1, 1, 0, 0, 1, 0],
      90: [1, 1, 1, 0, 0, 1, 0, 0],
      180: [1, 0, 0, 0, 1, 1, 0, 1],
      270: [0, 0, 0, 1, 1, 0, 1, 1],
    };
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uv);
    const uv = [...(corners[rotation] ?? corners[0]!)];
    // Mirrored: the left and right screen corners swap their texture points.
    const shown = flip ? [uv[2]!, uv[3]!, uv[0]!, uv[1]!, uv[6]!, uv[7]!, uv[4]!, uv[5]!] : uv;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shown), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.loc.uv);
    gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 0, 0);
  }

  /** Draws a frame of the original (a VideoFrame or a playing video) with the edit; `t` is its time in the result. */
  paint(source: TexImageSource, rotation: number, edit: Pick<VideoEdit, 'light' | 'filter' | 'strength' | 'lens' | 'texts' | 'lines'> & { enhance?: VideoEdit['enhance']; flip?: boolean; dayFrame?: number | null }, t: number, mark?: MarkDraw | null, markImages?: LogoImages) {
    const gl = this.gl;
    this.turn(rotation, edit.flip === true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const { matrix: m, overlay } = editColour(withEnhance(edit.light, edit.enhance), edit.filter, edit.strength);
    // Column-major 3×3 from the 4×5 colour matrix rows, plus the offsets.
    gl.uniformMatrix3fv(this.loc.m, false, new Float32Array([m[0]!, m[5]!, m[10]!, m[1]!, m[6]!, m[11]!, m[2]!, m[7]!, m[12]!]));
    gl.uniform3f(this.loc.o, m[4]!, m[9]!, m[14]!);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const { ctx, width: w, height: h } = this;
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    if (!this.box && this.crop) {
      const g = this.glCanvas;
      const c = this.crop;
      ctx.drawImage(g, c.x * g.width, c.y * g.height, c.w * g.width, c.h * g.height, 0, 0, w, h);
    } else if (!this.box) ctx.drawImage(this.glCanvas, 0, 0);
    else {
      if (this.cover) {
        // A soft, darker copy of the same picture fills the space around it: never black bars, never squashed.
        ctx.save();
        ctx.filter = `blur(${Math.round(Math.min(w, h) * 0.04)}px) brightness(0.62)`;
        ctx.drawImage(this.glCanvas, this.cover.x, this.cover.y, this.cover.w, this.cover.h);
        ctx.restore();
      }
      ctx.drawImage(this.glCanvas, this.box.x, this.box.y, this.box.w, this.box.h);
    }
    drawFinish(ctx, w, h, overlay, edit.light.vignette);
    for (const x of edit.texts) if (x.kind === 'blur' && showsAt(x, t)) drawBlurItem(ctx, x, w, h);
    drawLens(ctx, edit.lens, w, h, t);
    if (edit.dayFrame) drawDayFrame(ctx, w, h, edit.dayFrame);
    // Each item shows only while its own time runs (B11: "choose when the text shows during the video").
    drawLines(ctx, edit.lines, w, h, t);
    for (const x of edit.texts) if (showsAt(x, t)) drawText(ctx, x, w, h);
    if (this.captions) this.drawCaptions(t + this.captions.offset, mark?.username ?? null);
    if (mark && markImages) this.drawMark(t, mark, markImages);
    this.frames += 1;
    return this.canvas;
  }

  /** Burns captions into the frames from now on (null stops). */
  burnCaptions(c: BurnCaptions | null) {
    this.captions = c;
  }

  /**
   * The caption lines at `time` seconds of the original, in the same clean look as the player (owner, 2026-12-11):
   * Figtree semibold in pure white edged by a soft black shadow, key words in YuhShi Living Teal, about 16 points on a
   * phone's screen (4.2% of the short side). Always above the platform's own buttons and the mark's bottom places. The mark's
   * places are all at the left or right edge (locked), so captions that would reach a middle place keep to the column
   * between the places.
   */
  private drawCaptions(time: number, username: string | null) {
    const cue = cueAt(this.captions!.track, time);
    if (!cue) return;
    const c = this.captions!;
    const { ctx, width: w, height: h } = this;
    const S = create.mark.signature;
    const lw = logoWidth(w, h);
    const logoH = lw / 3.79;
    const markBlock = logoH + Math.max(12, Math.round(logoH * 0.42)) * 1.3;
    const middle = { top: h / 2 - markBlock / 2, bottom: h / 2 + markBlock / 2 };
    // The mark is as wide as the logo or its @username line, whichever is wider.
    ctx.font = canvasFont(600, Math.max(12, Math.round(logoH * 0.42)));
    const markWidth = Math.max(lw, username ? ctx.measureText(`@${username}`).width : 0);
    const base = Math.max(14, Math.round(Math.min(w, h) * 0.042));
    const rtl = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(cue.t);
    const starts = wordStarts(cue);
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    type Row = { pieces: CaptionPiece[]; width: number };
    const widthOf = (pieces: CaptionPiece[]) => pieces.reduce((n, p) => n + ctx.measureText(p.t).width, 0);
    const layout = (size: number, max: number) => {
      ctx.font = canvasFont(600, size);
      const chars = Math.max(8, Math.floor(max / (size * parts.caption.charEm)));
      const all: Row[] = [];
      for (const pieces of captionRows(cue, chars)) {
        // A row still too wide for the room (wide letters) wraps again by words, keeping each word's place.
        if (widthOf(pieces) <= max) all.push({ pieces, width: widthOf(pieces) });
        else {
          const again = captionRows({ t: pieces.map((p) => p.t.trim()).join(' ') }, Math.max(4, Math.floor(chars * 0.75)));
          for (const part of again) {
            const placed = part.map((p) => ({ ...p, key: pieces[p.i]!.key, i: pieces[p.i]!.i }));
            all.push({ pieces: placed, width: widthOf(placed) });
          }
        }
      }
      // Never more than two rows on screen: a longer line shows two rows at a time as it is said.
      let page = 0;
      for (let p = 2; p < all.length; p += 2) if (time >= (starts[all[p]!.pieces[0]!.i] ?? Infinity)) page = p;
      const rows = all.slice(page, page + 2);
      const lh = size * 1.3;
      const height = lh * rows.length;
      const bottom = Math.min(h * (1 - c.bottom), h * (1 - S.insetOfHeight) - markBlock - size * 0.5);
      const top = bottom - height;
      return { size, rows, lh, bottom, top, clear: top >= middle.bottom + size * 0.5 || bottom <= middle.top };
    };
    // Full width first, a little smaller, then the column between the mark's side places. Captions never cover the mark.
    const side = w * S.insetOfWidth + markWidth;
    const small = Math.round(base * 0.78);
    const tries = [
      () => layout(base, w * 0.86),
      () => layout(Math.round(base * 0.88), w * 0.86),
      () => layout(small, w * 0.86),
      () => layout(small, Math.max(w * 0.3, w - side * 2 - base)),
    ];
    let L = tries[0]!();
    for (const t of tries) {
      L = t();
      if (L.clear) break;
    }
    ctx.font = canvasFont(600, L.size);
    ctx.textAlign = rtl ? 'right' : 'left';
    ctx.direction = rtl ? 'rtl' : 'ltr';
    // Pure white with a soft black shadow: the wide faint halo first, then the tight edge on top.
    const shadows = [
      { color: captionColors.halo, blur: L.size * (parts.caption.haloRadius / 18), y: 0 },
      { color: captionColors.edge, blur: L.size * (parts.caption.edgeRadius / 18), y: L.size * (parts.caption.edgeOffset / 18) },
    ];
    for (const sh of shadows) {
      ctx.shadowColor = sh.color;
      ctx.shadowBlur = sh.blur;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = sh.y;
      L.rows.forEach((r, i) => {
        const baseline = L.top + L.lh * i + L.lh * 0.78;
        // Words in reading order, each in its place, drawn once it is said.
        let x = rtl ? w / 2 + r.width / 2 : w / 2 - r.width / 2;
        for (const p of r.pieces) {
          const pw = ctx.measureText(p.t).width;
          if (time >= (starts[p.i] ?? cue.s)) {
            ctx.fillStyle = p.key ? captionColors.key : captionColors.ink;
            ctx.fillText(p.t, x, baseline);
          }
          x += rtl ? -pw : pw;
        }
      });
    }
    ctx.restore();
  }

  /** The room YuhShi Lite's tag takes beside a logo of this height: its gap and its own width. */
  private liteTagRoom(lh: number, grow = 1): number {
    const L = create.mark.endCard.lite.word;
    const size = lh * L.sizeOfLogoHeight * grow;
    this.ctx.font = canvasFont(700, size);
    return lh * L.gapOfLogoHeight + this.ctx.measureText(L.text).width + size * L.tagPadX * 2;
  }

  /**
   * YuhShi Lite's tag (owner approved, 2026-12-23): a small tag with rounded corners, no background, a bold Lite, edged
   * in Fusion light like the Creator Label, beside a logo drawn at (lx, ly, lw, lh). Its bottom edge sits on the
   * wordmark's baseline (or its top edge level with the letters' top, by the register). The same tag closes the end
   * screen and rides with the moving mark on Lite saves.
   */
  private liteTag(lx: number, ly: number, lw: number, lh: number, alpha: number, grow = 1, ink: string = themes.dark.text.primary) {
    const { ctx } = this;
    const L = create.mark.endCard.lite.word;
    const size = lh * L.sizeOfLogoHeight * grow;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = canvasFont(700, size);
    const tw = ctx.measureText(L.text).width;
    const bh = size * L.tagHeight;
    const bw = tw + size * L.tagPadX * 2;
    const bx = lx + lw + lh * L.gapOfLogoHeight;
    const br = bh * L.tagCorner;
    const line = Math.max(1.5, bh * L.tagLine);
    const by = L.place === 'superscript' ? ly + lh * L.wordTop + line / 2 : ly + lh * L.wordBottom - bh - line / 2;
    ctx.beginPath();
    ctx.moveTo(bx + br, by);
    ctx.arcTo(bx + bw, by, bx + bw, by + bh, br);
    ctx.arcTo(bx + bw, by + bh, bx, by + bh, br);
    ctx.arcTo(bx, by + bh, bx, by, br);
    ctx.arcTo(bx, by, bx + bw, by, br);
    ctx.closePath();
    // No background (owner, 2026-12-23: "only the enclosed border"): the picture shows through the tag.
    const g = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    g.addColorStop(0, fusion.violet);
    g.addColorStop(0.55, fusion.teal);
    g.addColorStop(1, brand.horizon);
    ctx.strokeStyle = g;
    ctx.lineWidth = line;
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(L.text, bx + bw / 2, by + bh / 2 + size * 0.04);
    ctx.restore();
  }

  /** The moving mark over what is already drawn; also over a live picture that goes out elsewhere (live-out). */
  drawMark(t: number, mark: MarkDraw, images: LogoImages) {
    const { ctx, width: w, height: h } = this;
    // Under the logo: the @username; on a YuhShi, the two flags (asker first) joined by a small bridge, never letters
    // (owner, 2026-12-03). A video that is only the creator's carries only the @username.
    // Only two people's flags ride with the mark (a YuhShi, a YuhHop, a YuhGo); a row of many waits for the end screen.
    const two = endFlags(mark.kind, mark.codes);
    const pair = two?.how === 'bridge' && images.flags ? two.codes.map((c) => images.flags![c]) : null;
    const flagsRow = pair && pair.every(Boolean) ? (pair as HTMLImageElement[]) : null;
    const lines = [mark.username ? `@${mark.username}` : null, flagsRow ? ' ' : null].filter((l): l is string => !!l);
    const paid = mark.paid?.trim() || null;
    const lw = logoWidth(w, h);
    const lh = lw / (images.dark.naturalWidth / images.dark.naturalHeight || 3.79);
    let size = Math.max(12, Math.round(lh * 0.42));
    // The block is as wide as its widest line, so a long @username stays whole inside the picture at every place
    // (owner's saved video, 2026-12-22: a long name ran off the left edge). A name too wide for the
    // picture is drawn a little smaller instead, never cut.
    const font = (px: number) => canvasFont(600, px);
    ctx.font = font(size);
    let nameWidth = mark.username ? ctx.measureText(`@${mark.username}`).width : 0;
    const room = w * create.mark.signature.maxBlockShare;
    if (nameWidth > room) {
      size = Math.max(10, Math.floor((size * room) / nameWidth));
      ctx.font = font(size);
      nameWidth = ctx.measureText(`@${mark.username}`).width;
    }
    // The paid words (rule 92) are a step smaller and bold, as wide as the block allows, never cut and never under 10.
    const paidFont = (px: number) => canvasFont(700, px);
    let paidSize = Math.max(10, Math.round(size * create.mark.paid.ofName));
    let paidWidth = 0;
    if (paid) {
      ctx.font = paidFont(paidSize);
      paidWidth = ctx.measureText(paid).width;
      if (paidWidth > room) {
        paidSize = Math.max(10, Math.floor((paidSize * room) / paidWidth));
        ctx.font = paidFont(paidSize);
        paidWidth = ctx.measureText(paid).width;
      }
    }
    // On YuhShi Lite the Lite tag rides with the logo, and the two are centred together (owner approved, 2026-12-23).
    const G = create.mark.endCard.lite.word.markGrow;
    const liteRoom = mark.lite ? this.liteTagRoom(lh, G) : 0;
    const block = { width: Math.max(lw + liteRoom, nameWidth, paidWidth), height: lh + lines.length * size * 1.3 + (paid ? paidSize * 1.4 : 0) };
    const pose = signaturePose(t, { width: w, height: h, block, seconds: mark.seconds ?? 0, places: mark.places });
    const top = pose.y - block.height / 2;
    // The logo and name colours follow the picture under the logo, read about once a second; a margin on either side
    // of the threshold keeps it from flicking between the two versions.
    // Read again at each new place, so the right version is chosen before it fades in there.
    if (this.frames % 30 === 0 || pose.place !== this.place) {
      this.place = pose.place;
      const x = Math.max(0, Math.round(pose.x - lw / 2));
      const y = Math.max(0, Math.round(top));
      const px = ctx.getImageData(x, y, Math.max(1, Math.min(w - x, Math.round(lw))), Math.max(1, Math.min(h - y, Math.round(block.height)))).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < px.length; i += 4) {
        r += px[i]!;
        g += px[i + 1]!;
        b += px[i + 2]!;
      }
      const n = px.length / 4 || 1;
      const l = luma(r / n, g / n, b / n);
      const T = create.mark.lumaThreshold;
      if (this.frames === 0 || pose.opacity < 0.05 || l >= T + 0.06) this.onLight = l >= T;
      if (l < T - 0.06) this.onLight = false;
    }
    const img = this.onLight ? images.light : images.dark;
    const theme = this.onLight ? themes.light : themes.dark;
    ctx.save();
    ctx.globalAlpha = pose.opacity;
    ctx.shadowColor = theme.background.main;
    ctx.shadowBlur = Math.round(lh * 0.25);
    const logoX = pose.x - (lw + liteRoom) / 2;
    ctx.drawImage(img, logoX, top, lw, lh);
    if (mark.lite) {
      // Over a video the word follows the logo's own colour for the picture under it, and keeps the mark's soft halo.
      this.liteTag(logoX, top, lw, lh, 1, G, theme.text.primary);
    }
    ctx.font = font(size);
    ctx.textAlign = 'center';
    ctx.fillStyle = theme.text.primary;
    ctx.shadowBlur = Math.round(size * 0.5);
    if (mark.username) ctx.fillText(`@${mark.username}`, pose.x, top + lh + size * 1.15);
    if (flagsRow) {
      // Two small flag cards and three amber dots arcing between them, the closing card's bridge in miniature.
      const fh = size * 0.95;
      const fw = fh * FLAG_WIDE;
      const gap = fh * 1.6;
      const cy = top + lh + size * 0.78 + (mark.username ? size * 1.3 : 0);
      const order = mark.rtl ? [...flagsRow].reverse() : flagsRow;
      const xs = [pose.x - gap / 2 - fw / 2, pose.x + gap / 2 + fw / 2];
      ctx.shadowBlur = Math.round(size * 0.4);
      order.forEach((img, i) => {
        const x = xs[i]! - fw / 2;
        const y = cy - fh / 2;
        const r = fh * 0.16;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + fw, y, x + fw, y + fh, r);
        ctx.arcTo(x + fw, y + fh, x, y + fh, r);
        ctx.arcTo(x, y + fh, x, y, r);
        ctx.arcTo(x, y, x + fw, y, r);
        ctx.closePath();
        ctx.fillStyle = brand.universe;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.clip();
        ctx.drawImage(img, x, y, fw, fh);
        ctx.restore();
      });
      ctx.shadowBlur = 0;
      ctx.fillStyle = brand.horizon;
      [0.25, 0.5, 0.75].forEach((u) => {
        const x = pose.x - gap / 2 + gap * u;
        const y = cy - fh * 0.55 * 4 * u * (1 - u);
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.2, fh * 0.08), 0, Math.PI * 2);
        ctx.fill();
      });
    }
    if (paid) {
      ctx.font = paidFont(paidSize);
      ctx.textAlign = 'center';
      ctx.direction = mark.rtl ? 'rtl' : 'ltr';
      ctx.fillStyle = theme.text.primary;
      ctx.shadowColor = theme.background.main;
      ctx.shadowBlur = Math.round(paidSize * 0.5);
      ctx.fillText(paid, pose.x, top + lh + lines.length * size * 1.3 + paidSize * 1.15);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /**
   * The closing card (owner 2026-12-02): the YuhShi logo assembles itself. The three wings fly in on curved paths
   * from three sides, the head rises into place like a sun, the wordmark is drawn on from left to right under a
   * sweep of Fusion light and its i-dot drops in last, echoing the head; then the logo takes one breath and the
   * creator's Creator Label (and on a YuhShi the two flags) rise beneath it. Timed to the audio logo: the
   * wordmark is written as the voice says "You-She", and the i-dot lands and the logo breathes with the chime. Every part is the official
   * drawing and the last frame is the exact logo. Reduced motion: everything fades in together, nothing moves.
   * `k` runs from 0 to 1 over the closing card's seconds.
   */
  endCard(k: number, mark: MarkDraw, images: LogoImages) {
    const { ctx, width: w, height: h } = this;
    const C = create.mark.endCard;
    const t = k * C.seconds;
    // YuhShi Lite: the same end screen, fading in together with nothing moving (the same as reduced motion).
    if (mark.lite && !mark.reduced) mark = { ...mark, reduced: true };
    const short = Math.min(w, h);
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.fillStyle = brand.universe;
    ctx.fillRect(0, 0, w, h);
    const lw = short * 0.66;
    const unit = lw / LOGO_W;
    const lh = LOGO_H * unit;
    // On YuhShi Lite the logo and its Lite tag are centred together, so the tag never crowds the edge.
    const liteRoom = mark.lite ? this.liteTagRoom(lh) : 0;
    const lx = (w - lw - liteRoom) / 2;
    // The logo keeps its approved place; the creator's lines sit under it by closingSpacing.
    const ly = h / 2 - lh * 1.15;
    const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
    const span = (from: number, dur: number) => (t - from) / dur;
    // With the QR code the logo and its lines move together, once and from the first frame, to make its room.
    const S = closingSpacing(lh, short);
    const shown = endFlags(mark.kind, mark.codes);
    const line = endKindLine(mark.kind, mark.lite === true);
    const paid = mark.paid?.trim();
    ctx.save();
    if (mark.scan) {
      const lines = (line ? S.kindGap + Math.max(12, S.name * 0.44) : 0) + (paid ? S.kindGap + Math.max(12, S.name * create.mark.paid.endOfName) : 0);
      const flags = shown ? (line || paid ? S.gapName * 0.75 : mark.username ? S.gapName : 0) + S.flag * (shown.how === 'row' ? 0.8 : 1.3) : 0;
      const tall = lh + S.gapLogo + (mark.username ? S.name : 0) + lines + flags;
      const L = scanLayout(w, h, { width: lw + liteRoom, height: tall });
      const side = mark.rtl ? 1 : -1;
      ctx.translate(w / 2, h / 2);
      ctx.scale(L.fit, L.fit);
      ctx.translate(-w / 2, -h / 2);
      const top = (h - L.group.height) / 2;
      const cx = L.beside ? w / 2 - side * ((L.gap + lw + liteRoom) / 2) : w / 2;
      this.scanCode(mark.scan, { cx, top: L.beside ? (h - L.under) / 2 : top + tall + L.gap, size: L.size, words: L.words, under: L.under, alpha: Math.min(1, Math.max(0, mark.reduced ? t / 0.5 : span(C.scan.from, 0.15))), rtl: mark.rtl });
      ctx.translate(L.beside ? side * ((L.gap + L.size) / 2) : 0, (L.beside ? (h - tall) / 2 : top) - ly);
    }
    // The breath after the logo is complete.
    const breath = mark.reduced ? 1 : 1 + 0.03 * Math.sin(Math.min(1, Math.max(0, span(1.95, 0.6))) * Math.PI);
    ctx.save();
    ctx.translate(w / 2, ly + lh / 2);
    ctx.scale(breath, breath);
    ctx.translate(-w / 2, -(ly + lh / 2));
    const part = (img: HTMLImageElement, p: number, from: { x: number; y: number; tilt: number; scale?: number }, pivot: { x: number; y: number }) => {
      if (mark.reduced) {
        ctx.globalAlpha = Math.min(1, t / 0.5);
        ctx.drawImage(img, lx, ly, lw, lh);
        return;
      }
      if (p <= 0) return;
      const e = ease(p);
      const px = lx + pivot.x * unit;
      const py = ly + pivot.y * unit;
      // A curved path: the side offset eases in faster than the lift, so each part arcs into place.
      const dx = from.x * unit * (1 - e);
      const dy = from.y * unit * (1 - ease(p * 0.85));
      const sc = (from.scale ?? 1) + (1 - (from.scale ?? 1)) * e;
      ctx.save();
      ctx.globalAlpha = Math.min(1, p * 2.5);
      ctx.translate(px + dx, py + dy);
      ctx.rotate(((from.tilt * (1 - e)) * Math.PI) / 180);
      ctx.scale(sc, sc);
      ctx.translate(-px, -py);
      ctx.drawImage(img, lx, ly, lw, lh);
      ctx.restore();
    };
    const [w1, w2, w3] = images.parts.wings;
    part(w1!, span(0, 0.6), { x: -420, y: 160, tilt: -28 }, { x: 110, y: 150 });
    part(w2!, span(0.12, 0.6), { x: 420, y: -200, tilt: 24 }, { x: 295, y: 160 });
    part(w3!, span(0.24, 0.6), { x: 80, y: 420, tilt: -18 }, { x: 255, y: 205 });
    part(images.parts.head, span(0.55, 0.5), { x: 0, y: 220, tilt: 0, scale: 0.4 }, { x: 222, y: 42 });
    // The wordmark is drawn on from left to right, under a moving band of Fusion light.
    const reveal = mark.reduced ? 1 : ease(span(0.85, 0.6));
    if (reveal > 0) {
      const wx = lx + 480 * unit;
      const ww = (LOGO_W - 480) * unit;
      ctx.save();
      ctx.globalAlpha = mark.reduced ? Math.min(1, t / 0.5) : 1;
      ctx.beginPath();
      ctx.rect(wx, ly, ww * reveal, lh);
      ctx.clip();
      ctx.drawImage(images.parts.word, lx, ly, lw, lh);
      if (!mark.reduced && reveal < 1) {
        const bx = wx + ww * reveal;
        const g = ctx.createLinearGradient(bx - lh, 0, bx, 0);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.5, fusion.violet);
        g.addColorStop(1, fusion.teal);
        ctx.globalCompositeOperation = 'source-atop';
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = g;
        ctx.fillRect(bx - lh, ly, lh, lh);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.restore();
    }
    part(images.parts.dot, span(1.6, 0.35), { x: 0, y: -260, tilt: 0, scale: 0.5 }, { x: 1169, y: 75 });
    // YuhShi Lite (owner, 2026-12-22: "Lite should be a beautifully designed superscript style of YuhShi ... or
    // subscript depending on which fits best"): a small Lite set beside the wordmark in Fusion light (violet to teal to
    // amber), part of the lockup so it breathes with the logo. The logo itself is never redrawn or moved.
    if (mark.lite) this.liteTag(lx, ly, lw, lh, Math.min(1, t / 0.5));
    ctx.restore();
    // Under the logo (owner, 2026-12-03): the saver's Creator Label (profile picture and @username); on a YuhShi, the
    // two flags joined by the YuhShi bridge: a dotted amber arc that a coral spark (the i-dot's coral) crosses from the
    // asker's flag to the accepter's, landing with one soft ring.
    const top = ly + lh + S.gapLogo;
    // Only the username of the person saving shows, on their own copy (owner, 2026-12-03): on a YuhShi each person's
    // saved video carries their own @username; the two people are shown only by their flags, no country names. A video
    // that is only theirs closes with the logo and their Creator Label alone (owner, 2026-12-03).
    let rowTop = top;
    if (mark.username) {
      this.closingName(t, mark, mark.username, { cx: w / 2, top, height: S.name, maxWidth: w * 0.88, mirror: mark.rtl, ...(images.picture ? { picture: images.picture } : {}) });
      rowTop = top + S.name + S.gapName;
    }
    // The kind line (owner, 2026-12-22): the video's own Yuh name, quiet, between the Creator Label and the flags.
    if (line) {
      const size = Math.max(12, S.name * 0.44);
      const under = mark.username ? rowTop - S.gapName : top;
      const p = mark.reduced ? Math.min(1, t / 0.5) : closingEase((t - 2.25) / 0.4);
      if (p > 0) {
        ctx.save();
        ctx.globalAlpha = p * 0.9;
        ctx.font = canvasFont(600, size);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = themes.dark.text.primary;
        ctx.fillText(line, w / 2, under + S.kindGap + size / 2 + (mark.reduced ? 0 : (1 - p) * size * 0.4), w * 0.88);
        ctx.restore();
      }
      rowTop = under + S.kindGap + size + S.gapName * 0.75;
    }
    // A paid video (rule 92) closes with its "Paid partnership with {business}" too, bold, under the kind line, with
    // the kind line's timing, never cut.
    if (paid) {
      let size = Math.max(12, S.name * create.mark.paid.endOfName);
      ctx.font = canvasFont(700, size);
      const wide = ctx.measureText(paid).width;
      if (wide > w * 0.88) size = Math.max(10, Math.floor((size * w * 0.88) / wide));
      const under = line ? rowTop - S.gapName * 0.75 : mark.username ? rowTop - S.gapName : top;
      const p = mark.reduced ? Math.min(1, t / 0.5) : closingEase((t - 2.25) / 0.4);
      if (p > 0) {
        ctx.save();
        ctx.globalAlpha = p;
        ctx.font = canvasFont(700, size);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.direction = mark.rtl ? 'rtl' : 'ltr';
        ctx.fillStyle = themes.dark.text.primary;
        ctx.fillText(paid, w / 2, under + S.kindGap + size / 2 + (mark.reduced ? 0 : (1 - p) * size * 0.4));
        ctx.restore();
      }
      rowTop = under + S.kindGap + size + S.gapName * 0.75;
    }
    if (shown?.how === 'bridge') this.closingBridge(t, mark, shown.codes, images.flags ?? {}, { top: rowTop, flag: S.flag, width: w });
    if (shown?.how === 'row') this.closingRow(t, mark, shown.codes, images.flags ?? {}, { top: rowTop, flag: S.flag * 0.8, width: w });
    ctx.restore();
    ctx.globalAlpha = 1;
    return this.canvas;
  }

  /** The QR code on white with its quiet edge, so every phone's camera reads it, and one line that says what it does. */
  private scanCode(scan: Scan, at: { cx: number; top: number; size: number; words: number; under: number; alpha: number; rtl: boolean }) {
    if (at.alpha <= 0) return;
    const { ctx } = this;
    this.code ??= qrCells(scan.link);
    const { n, on } = this.code;
    const QUIET = 4;
    // Whole pixels for every square: a blurred edge is what stops a camera.
    const cell = Math.max(1, Math.floor(at.size / (n + QUIET * 2)));
    const size = cell * (n + QUIET * 2);
    const x = Math.round(at.cx - size / 2);
    const y = Math.round(at.top + (at.size - size) / 2);
    ctx.save();
    ctx.globalAlpha = at.alpha;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, cell * 3);
    ctx.fill();
    ctx.fillStyle = brand.universe;
    for (const [cx, cy] of on) ctx.fillRect(x + (cx + QUIET) * cell, y + (cy + QUIET) * cell, cell, cell);
    ctx.globalAlpha = at.alpha * 0.9;
    ctx.font = canvasFont(600, at.words);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = at.rtl ? 'rtl' : 'ltr';
    ctx.fillStyle = themes.dark.text.primary;
    ctx.fillText(scan.words, at.cx, at.top + at.under - at.words / 2, this.width * 0.88);
    ctx.restore();
  }

  /**
   * The Creator Label (owner, 2026-12-03): the saver's own profile picture, exactly as they chose it in YuhShi (their
   * photo, their YuhShi avatar or their initials), in a round frame with a Fusion ring, a thin divider, then their
   * @username, in a capsule outlined in Fusion light running indigo, violet, teal to amber. The capsule rises in,
   * its outline draws itself round from the picture, the picture turns in, and the name is written on under the
   * same Fusion light that wrote the wordmark. The logo is never redrawn.
   */
  private closingName(t: number, mark: MarkDraw, username: string, at: { cx: number; top: number; height: number; maxWidth: number; mirror: boolean; picture?: HTMLImageElement; delay?: number }) {
    const { ctx } = this;
    const d = at.delay ?? 0;
    const name = `@${username}`;
    const P = at.height;
    let size = P * 0.4;
    const font = () => canvasFont(700, size);
    const inset = P * 0.11;
    const pic = P - inset * 2;
    const gap = P * 0.26;
    const lead = inset + pic + gap * 2;
    const pad = P * 0.5;
    ctx.font = font();
    let nw = ctx.measureText(name).width;
    if (lead + nw + pad > at.maxWidth) {
      size *= (at.maxWidth - lead - pad) / nw;
      ctx.font = font();
      nw = ctx.measureText(name).width;
    }
    // Any username fits (3 to 30 characters): the label's height, picture, divider and place never change; only the
    // name's size steps down when a long name would pass 88% of the width, and a short name keeps a balanced label.
    const width = Math.max(lead + nw + pad, P * 3.6);
    const x = at.cx - width / 2;
    const y = at.top;
    const r = P / 2;
    const reduced = mark.reduced;
    const rtl = at.mirror;
    const fade = reduced ? Math.min(1, t / 0.5) : 1;
    const rise = reduced ? 1 : closingEase((t - 2.0 - d) / 0.4);
    if (rise <= 0 || fade <= 0) return;
    const outline = reduced ? 1 : closingEase((t - 2.05 - d) / 0.45);
    const write = reduced ? 1 : closingEase((t - 2.2 - d) / 0.45);
    // The name sits centred in the space after the divider.
    const room = width - lead - pad * 0.6;
    const nameOffset = Math.max(0, (room - nw) / 2);
    ctx.save();
    ctx.globalAlpha = fade * Math.min(1, rise * 1.6);
    ctx.translate(0, reduced ? 0 : (1 - rise) * P * 0.35);
    // The outline starts at the picture's end and runs round, so it grows out of the picture.
    const capsule = () => {
      ctx.beginPath();
      if (!rtl) {
        ctx.moveTo(x, y + r);
        ctx.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
        ctx.lineTo(x + width - r, y);
        ctx.arc(x + width - r, y + r, r, Math.PI * 1.5, Math.PI * 2.5);
        ctx.lineTo(x + r, y + P);
        ctx.arc(x + r, y + r, r, Math.PI * 0.5, Math.PI);
      } else {
        ctx.moveTo(x + width, y + r);
        ctx.arc(x + width - r, y + r, r, 0, -Math.PI * 0.5, true);
        ctx.lineTo(x + r, y);
        ctx.arc(x + r, y + r, r, -Math.PI * 0.5, -Math.PI * 1.5, true);
        ctx.lineTo(x + width - r, y + P);
        ctx.arc(x + width - r, y + r, r, Math.PI * 0.5, 0, true);
      }
    };
    capsule();
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fill();
    const g = ctx.createLinearGradient(x, 0, x + width, 0);
    const stops = [fusion.indigo, fusion.violet, fusion.teal, brand.horizon];
    (rtl ? [...stops].reverse() : stops).forEach((c, i) => g.addColorStop(i / 3, c));
    const length = 2 * (width - 2 * r) + 2 * Math.PI * r;
    ctx.lineWidth = Math.max(2, P * 0.05);
    ctx.strokeStyle = g;
    ctx.setLineDash([length * outline, length]);
    capsule();
    ctx.stroke();
    ctx.setLineDash([]);
    // The profile picture, turning in like a coin, in a thin Fusion ring.
    const pcx = rtl ? x + width - inset - pic / 2 : x + inset + pic / 2;
    const pcy = y + P / 2;
    const turn = reduced ? 1 : closingEase((t - 2.08 - d) / 0.4);
    if (turn > 0) {
      ctx.save();
      ctx.translate(pcx, pcy);
      ctx.scale(Math.max(0.001, turn), 1);
      const ring = Math.max(1.5, pic * 0.06);
      const rg = ctx.createLinearGradient(-pic / 2, -pic / 2, pic / 2, pic / 2);
      rg.addColorStop(0, fusion.indigo);
      rg.addColorStop(0.5, fusion.violet);
      rg.addColorStop(1, fusion.teal);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, pic / 2, 0, Math.PI * 2);
      ctx.fill();
      const inner = pic / 2 - ring;
      ctx.beginPath();
      ctx.arc(0, 0, inner, 0, Math.PI * 2);
      ctx.clip();
      if (at.picture) {
        // Cover the circle with the middle of the picture, never stretched.
        const iw = at.picture.naturalWidth || at.picture.width || 1;
        const ih = at.picture.naturalHeight || at.picture.height || 1;
        const k = (inner * 2) / Math.min(iw, ih);
        ctx.drawImage(at.picture, (-iw * k) / 2, (-ih * k) / 2, iw * k, ih * k);
      } else {
        // Initials, the YuhShi default picture: on the person's own colour.
        const hue = mark.picture?.hue ?? brand.spirit;
        ctx.fillStyle = hue;
        ctx.fillRect(-inner, -inner, inner * 2, inner * 2);
        ctx.fillStyle = mark.picture?.onHue ?? '#FFFFFF';
        ctx.font = canvasFont(700, inner * 0.95);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((mark.picture?.initials ?? username.slice(0, 1)).toUpperCase(), 0, inner * 0.06);
      }
      ctx.restore();
    }
    // The thin divider.
    const dvx = rtl ? x + width - lead + gap : x + lead - gap;
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    const dh = P * 0.46 * Math.min(1, outline * 1.5);
    ctx.fillRect(dvx - 0.75, pcy - dh / 2, 1.5, dh);
    // The name, written on from the picture's side; the letters at the writing edge are lit violet to teal.
    if (write > 0) {
      const tx0 = rtl ? x + width - lead - nameOffset - nw : x + lead + nameOffset;
      const edge = rtl ? tx0 + nw * (1 - write) : tx0 + nw * write;
      const draw = (fill: string | CanvasGradient) => {
        ctx.font = font();
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.direction = 'ltr';
        ctx.fillStyle = fill;
        ctx.fillText(name, tx0, pcy + size * 0.04);
      };
      const clip = (a: number, b: number) => {
        ctx.beginPath();
        ctx.rect(Math.min(a, b), y, Math.abs(b - a) + 1, P);
        ctx.clip();
      };
      ctx.save();
      clip(rtl ? tx0 + nw : tx0, edge);
      draw(themes.dark.text.primary);
      ctx.restore();
      if (!reduced && write < 1) {
        const band = P * 0.9;
        const from = rtl ? edge + band : edge - band;
        const lg = ctx.createLinearGradient(from, 0, edge, 0);
        lg.addColorStop(0, themes.dark.text.primary);
        lg.addColorStop(0.5, fusion.violet);
        lg.addColorStop(1, fusion.teal);
        ctx.save();
        clip(rtl ? tx0 + nw : tx0, edge);
        clip(from, edge);
        draw(lg);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** A flag as a small rounded card with a soft light edge, drawn whole (4:3), never cropped or recoloured. */
  private flagCard(img: HTMLImageElement | undefined, cx: number, cy: number, height: number, flip: number) {
    if (!img) return;
    const { ctx } = this;
    const fw = height * FLAG_WIDE;
    const r = height * 0.16;
    ctx.save();
    ctx.translate(cx, cy);
    // It turns in like a passport page being opened: only its width changes.
    ctx.scale(Math.max(0.001, flip), 1);
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(-fw / 2 + r, -height / 2);
      ctx.arcTo(fw / 2, -height / 2, fw / 2, height / 2, r);
      ctx.arcTo(fw / 2, height / 2, -fw / 2, height / 2, r);
      ctx.arcTo(-fw / 2, height / 2, -fw / 2, -height / 2, r);
      ctx.arcTo(-fw / 2, -height / 2, fw / 2, -height / 2, r);
      ctx.closePath();
    };
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = height * 0.25;
    ctx.shadowOffsetY = height * 0.06;
    path();
    ctx.fillStyle = brand.universe;
    ctx.fill();
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.save();
    path();
    ctx.clip();
    ctx.drawImage(img, -fw / 2, -height / 2, fw, height);
    ctx.restore();
    path();
    ctx.lineWidth = Math.max(1, height * 0.035);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.stroke();
    ctx.restore();
  }

  /**
   * A YuhShi: the two flags only, no country names (owner, 2026-12-03): the asker's first, the accepter's second, and
   * the YuhShi bridge between them.
   */
  /**
   * A plain row of flags (a G-YuhGo's countries, a YuhPub's): each drawn whole in its small card, centred, arriving one
   * after another from the reading side; no bridge, because a bridge joins exactly two people.
   */
  private closingRow(t: number, mark: MarkDraw, codes: string[], flags: Record<string, HTMLImageElement>, at: { top: number; flag: number; width: number }) {
    const { ctx } = this;
    const have = codes.filter((c) => flags[c.toUpperCase()]);
    if (!have.length) return;
    let fh = at.flag;
    const gapOf = (h: number) => h * 0.36;
    const total = (h: number) => have.length * h * FLAG_WIDE + (have.length - 1) * gapOf(h);
    if (total(fh) > at.width * 0.84) fh *= (at.width * 0.84) / total(fh);
    const fw = fh * FLAG_WIDE;
    const start = at.width / 2 - total(fh) / 2 + fw / 2;
    const order = mark.rtl ? [...have].reverse() : have;
    order.forEach((code, i) => {
      const n = mark.rtl ? order.length - 1 - i : i;
      const p = mark.reduced ? Math.min(1, t / 0.5) : closingEase((t - 2.3 - n * 0.05) / 0.35);
      if (p <= 0) return;
      ctx.save();
      ctx.globalAlpha = Math.min(1, p * 1.4);
      this.flagCard(flags[code.toUpperCase()], start + i * (fw + gapOf(fh)), at.top + at.flag / 2, fh, mark.reduced ? 1 : p);
      ctx.restore();
    });
  }

  private closingBridge(t: number, mark: MarkDraw, codes: string[], flags: Record<string, HTMLImageElement>, at: { top: number; flag: number; width: number }) {
    const { ctx } = this;
    const w = at.width;
    const reduced = mark.reduced;
    // The two flags sit at 30% and 70% across; in right-to-left reading the asker's is on the right.
    const cxs = [w * 0.3, w * 0.7];
    if (mark.rtl) cxs.reverse();
    const fy = at.top + at.flag / 2;
    codes.forEach((code, i) => {
      const from = 2.3 + i * 0.1;
      const p = reduced ? Math.min(1, t / 0.5) : closingEase((t - from) / 0.4);
      if (p <= 0) return;
      ctx.save();
      ctx.globalAlpha = Math.min(1, p * 1.4);
      this.flagCard(flags[code.toUpperCase()], cxs[i]!, fy, at.flag, reduced ? 1 : p);
      ctx.restore();
    });
    // The bridge: a dotted amber arc from the asker's flag to the accepter's, then the coral spark crosses it that way.
    const fw = at.flag * FLAG_WIDE;
    const x1 = Math.min(...cxs) + fw / 2 + at.flag * 0.22;
    const x2 = Math.max(...cxs) - fw / 2 - at.flag * 0.22;
    const lift = at.flag * 0.9;
    const point = (u: number) => {
      // A quadratic arc rising to `lift` above the flags' middle.
      const x = x1 + (x2 - x1) * u;
      const y = fy - lift * 4 * u * (1 - u);
      return { x, y };
    };
    const draw = reduced ? Math.min(1, t / 0.5) : closingEase((t - 2.42) / 0.3);
    if (draw <= 0) return;
    const dots = Math.max(7, Math.round((x2 - x1) / (at.flag * 0.3)));
    const dr = Math.max(2, at.flag * 0.07);
    ctx.save();
    ctx.fillStyle = brand.horizon;
    for (let i = 0; i <= dots; i++) {
      const u = i / dots;
      const shown = reduced ? draw : Math.min(1, Math.max(0, (draw * (dots + 2) - i) / 2));
      if (shown <= 0) continue;
      const { x, y } = point(mark.rtl ? 1 - u : u);
      // The dots are a little smaller towards the ends, so the arc reads as rising and falling.
      const k = 0.65 + 0.35 * Math.sin(Math.PI * u);
      ctx.globalAlpha = shown * 0.9;
      ctx.beginPath();
      ctx.arc(x, y, dr * k, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    const cross = reduced ? 1 : closingEase((t - 2.5) / 0.35);
    if (cross <= 0) return;
    const at2 = point(mark.rtl ? 1 - cross : cross);
    const sr = at.flag * 0.14;
    ctx.save();
    ctx.globalAlpha = reduced ? draw : 1;
    ctx.shadowColor = brand.pulse;
    ctx.shadowBlur = reduced ? 0 : sr * 2.5;
    ctx.fillStyle = brand.pulse;
    ctx.beginPath();
    ctx.arc(at2.x, at2.y, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // One soft ring where it lands, never repeated.
    if (!reduced) {
      const ring = (t - 2.84) / 0.16;
      if (ring > 0 && ring < 1) {
        ctx.save();
        ctx.globalAlpha = 0.6 * (1 - ring);
        ctx.strokeStyle = brand.pulse;
        ctx.lineWidth = Math.max(1.5, sr * 0.35);
        ctx.beginPath();
        ctx.arc(at2.x, at2.y, sr * (1 + ring * 2.2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}

const closingEase = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

/**
 * The closing card's spacing under the logo (owner, 2026-12-03). The card is laid out like the app on a 360-point
 * phone, one point being the video's short side ÷ 360, so the gap under the logo is the standard spacing step
 * `space.lg` (16 points) from the logo's lowest point to the Creator Label (owner: "reduce the gap a little ... apply
 * the standard spacing"). The label is 0.66 of the logo's height; on a YuhShi the flags sit 0.45 below it, 0.56 high.
 */
export function closingSpacing(lh: number, short: number) {
  const pt = short / 360;
  return { gapLogo: space.lg * pt, name: lh * 0.66, gapName: lh * 0.45, flag: lh * 0.56, kindGap: lh * 0.3 };
}

/** The logo's drawing size (viewBox), for placing its parts: read from the official master, so it follows the logo. */
const { width: LOGO_W, height: LOGO_H } = logoParts().viewBox;

/** The output size: the shorter side at most `short` pixels, both sides even, never larger than the original. */
export function outputSize(width: number, height: number, short: number): { width: number; height: number } {
  const k = Math.min(1, short / Math.min(width, height));
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export { markLayout, type MarkLayout };
