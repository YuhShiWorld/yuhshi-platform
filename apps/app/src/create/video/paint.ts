import { brand, cinema, fusion, themes } from '@yuhshi/tokens';
import { create } from '@yuhshi/registers';
import { editColour } from '../color';
import { drawFinish, drawText } from '../render';
import { logoParts, logoSvgs, logoWidth, luma, markLayout, type MarkLayout } from '../../save/mark';
import { signaturePose } from './signature';
import type { VideoEdit } from './timeline';
import { cueAt, type CaptionTrack } from '@yuhshi/registers/video';

/** How the picture goes into a different shape (Share Out, L22): cropped from the middle or kept whole over a blur. */
export interface Layout {
  fit: 'same' | 'crop' | 'fill';
  /** The picture's own upright size. */
  source: { width: number; height: number };
}

/** Captions burned into a shared file, above the platform's own buttons (Share Out improvement). */
export interface BurnCaptions {
  first: CaptionTrack | null;
  second: CaptionTrack | null;
  /** Share of the height kept clear at the bottom. */
  bottom: number;
  /** Seconds of the original at the start of this file. */
  offset: number;
}

/**
 * Paints one video frame (web, L27): the colour matrix on the graphics card (WebGL), then on a 2D canvas the filter's
 * overlay, the vignette, the text, burned-in captions when sharing and, when saving or sharing, the Yuhshi mark. The editor's preview, the video that is
 * sent and the saved video all go through this one painter, so they match.
 */
const VERT = `attribute vec2 p; attribute vec2 uv; varying vec2 v; void main() { v = uv; gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `precision mediump float; varying vec2 v; uniform sampler2D tex; uniform mat3 m; uniform vec3 o;
void main() { vec4 c = texture2D(tex, v); gl_FragColor = vec4(clamp(m * c.rgb + o, 0.0, 1.0), 1.0); }`;

export interface MarkDraw {
  username: string | null;
  /** Both people's country codes on a Yuhshi, e.g. ['NG', 'BR']. */
  codes?: string[];
  rtl: boolean;
  reduced: boolean;
  /** How long the video plays (without the end card): one loop of the mark takes this long. */
  seconds?: number;
}

export type LogoImages = { light: HTMLImageElement; dark: HTMLImageElement; parts: { wings: HTMLImageElement[]; head: HTMLImageElement; word: HTMLImageElement; dot: HTMLImageElement } };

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

export class FramePainter {
  readonly canvas: HTMLCanvasElement;
  private readonly glCanvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly uv: WebGLBuffer;
  private readonly loc: { m: WebGLUniformLocation; o: WebGLUniformLocation; uv: number };
  private rotation = -1;
  private onLight = true;
  private place = -1;
  private frames = 0;
  /** Where the picture lands on the output, and (for a blurred fill) where its cover copy lands. */
  private readonly box: { x: number; y: number; w: number; h: number } | null = null;
  private readonly cover: { x: number; y: number; w: number; h: number } | null = null;
  private captions: BurnCaptions | null = null;

  constructor(
    readonly width: number,
    readonly height: number,
    layout?: Layout,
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

  /** Texture corners for a picture that must be turned upright (0, 90, 180 or 270 degrees clockwise). */
  private turn(rotation: number) {
    if (rotation === this.rotation) return;
    this.rotation = rotation;
    // Screen corners: bottom-left, bottom-right, top-left, top-right (WebGL y up; textures load top row first).
    const corners: Record<number, number[]> = {
      0: [0, 1, 1, 1, 0, 0, 1, 0],
      90: [1, 1, 1, 0, 0, 1, 0, 0],
      180: [1, 0, 0, 0, 1, 1, 0, 1],
      270: [0, 0, 0, 1, 1, 0, 1, 1],
    };
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uv);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners[rotation] ?? corners[0]!), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.loc.uv);
    gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 0, 0);
  }

  /** Draws a frame of the original (a VideoFrame or a playing video) with the edit; `t` is its time in the result. */
  paint(source: TexImageSource, rotation: number, edit: Pick<VideoEdit, 'light' | 'filter' | 'strength' | 'texts'>, t: number, mark?: MarkDraw | null, markImages?: LogoImages) {
    const gl = this.gl;
    this.turn(rotation);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const { matrix: m, overlay } = editColour(edit.light, edit.filter, edit.strength);
    // Column-major 3×3 from the 4×5 colour matrix rows, plus the offsets.
    gl.uniformMatrix3fv(this.loc.m, false, new Float32Array([m[0]!, m[5]!, m[10]!, m[1]!, m[6]!, m[11]!, m[2]!, m[7]!, m[12]!]));
    gl.uniform3f(this.loc.o, m[4]!, m[9]!, m[14]!);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const { ctx, width: w, height: h } = this;
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    if (!this.box) ctx.drawImage(this.glCanvas, 0, 0);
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
    for (const x of edit.texts) drawText(ctx, x, w, h);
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
   * The caption lines at `time` seconds of the original: the video's own line, then the second language, smaller.
   * Always above the platform's own buttons and the mark's bottom places. The mark's places are all at the left or
   * right edge (locked), so captions that would reach a middle place keep to the column between the places.
   */
  private drawCaptions(time: number, username: string | null) {
    const c = this.captions!;
    const all = [cueAt(c.first, time)?.t, cueAt(c.second, time)?.t].filter((x): x is string => !!x);
    if (!all.length) return;
    const { ctx, width: w, height: h } = this;
    const S = create.mark.signature;
    const lw = logoWidth(w, h);
    const logoH = lw / 3.79;
    const markBlock = logoH + Math.max(12, Math.round(logoH * 0.42)) * 1.3;
    const middle = { top: h / 2 - markBlock / 2, bottom: h / 2 + markBlock / 2 };
    // The mark is as wide as the logo or its @username line, whichever is wider.
    ctx.font = `600 ${Math.max(12, Math.round(logoH * 0.42))}px Figtree, "Noto Sans", "Noto Sans Arabic", sans-serif`;
    const markWidth = Math.max(lw, username ? ctx.measureText(`@${username}`).width : 0);
    const base = Math.max(14, Math.round(Math.min(w, h) * 0.042));
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const layout = (size: number, max: number, lines: string[] = all) => {
      const font = (soft: boolean) => `${soft ? 500 : 600} ${soft ? Math.round(size * 0.86) : size}px Figtree, "Noto Sans", "Noto Sans Arabic", sans-serif`;
      const rows: { text: string; soft: boolean }[] = [];
      lines.forEach((line, i) => {
        ctx.font = font(i > 0);
        let row = '';
        for (const word of line.split(' ')) {
          const next = row ? `${row} ${word}` : word;
          if (ctx.measureText(next).width > max && row) {
            rows.push({ text: row, soft: i > 0 });
            row = word;
          } else row = next;
        }
        if (row) rows.push({ text: row, soft: i > 0 });
      });
      const lh = size * 1.28;
      const pad = { x: size * 0.6, y: size * 0.4 };
      const bottom = Math.min(h * (1 - c.bottom), h * (1 - S.insetOfHeight) - markBlock - size * 0.5);
      const top = bottom - rows.length * lh - pad.y * 2;
      return { size, font, rows, lh, pad, bottom, top, clear: top >= middle.bottom + size * 0.5 || bottom <= middle.top };
    };
    // Full width first, then a little smaller, then the column between the mark's side places.
    // Full width first, a little smaller, then without the second language for this moment, then the column between
    // the mark's side places. Captions never cover the mark.
    const side = w * S.insetOfWidth + markWidth;
    const small = Math.round(base * 0.78);
    const tries = [
      () => layout(base, w * 0.86),
      () => layout(Math.round(base * 0.88), w * 0.86),
      () => layout(small, w * 0.86),
      () => layout(small, w * 0.86, all.slice(0, 1)),
      () => layout(small, Math.max(w * 0.3, w - side * 2 - base), all.slice(0, 1)),
    ];
    let L = tries[0]!();
    for (const t of tries) {
      L = t();
      if (L.clear) break;
    }
    let wide = 0;
    for (const r of L.rows) {
      ctx.font = L.font(r.soft);
      wide = Math.max(wide, ctx.measureText(r.text).width);
    }
    ctx.fillStyle = cinema.scrim;
    ctx.beginPath();
    ctx.roundRect(w / 2 - wide / 2 - L.pad.x, L.top, wide + L.pad.x * 2, L.bottom - L.top, L.size * 0.5);
    ctx.fill();
    L.rows.forEach((r, i) => {
      ctx.font = L.font(r.soft);
      ctx.fillStyle = r.soft ? cinema.inkSoft : cinema.ink;
      ctx.fillText(r.text, w / 2, L.top + L.pad.y + L.lh * (i + 0.78));
    });
    ctx.restore();
  }

  private drawMark(t: number, mark: MarkDraw, images: LogoImages) {
    const { ctx, width: w, height: h } = this;
    const lines = [mark.username ? `@${mark.username}` : null, mark.codes?.length ? mark.codes.join(' · ') : null].filter((l): l is string => !!l);
    const lw = logoWidth(w, h);
    const lh = lw / (images.dark.naturalWidth / images.dark.naturalHeight || 3.79);
    const size = Math.max(12, Math.round(lh * 0.42));
    const block = { width: lw, height: lh + lines.length * size * 1.3 };
    const pose = signaturePose(t, { width: w, height: h, block, seconds: mark.seconds ?? 0 });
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
    ctx.drawImage(img, pose.x - lw / 2, top, lw, lh);
    ctx.font = `600 ${size}px Figtree, "Noto Sans", "Noto Sans Arabic", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = theme.text.primary;
    ctx.shadowBlur = Math.round(size * 0.5);
    lines.forEach((line, i) => ctx.fillText(line, pose.x, top + lh + size * 1.15 + i * size * 1.3));
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /**
   * The closing card (owner 2026-12-02): the Yuhshi logo assembles itself. The three wings fly in on curved paths
   * from three sides, the head rises into place like a sun, the wordmark is drawn on from left to right under a
   * sweep of Fusion light and its i-dot drops in last, echoing the head; then the logo takes one breath and the
   * creator's @username, country codes and yuhshi.com/@username rise beneath it. Timed to the audio logo: the
   * wordmark is written as the voice says "You-she", and the i-dot lands and the logo breathes with the chime. Every part is the official
   * drawing and the last frame is the exact logo. Reduced motion: everything fades in together, nothing moves.
   * `k` runs from 0 to 1 over the closing card's seconds.
   */
  endCard(k: number, mark: MarkDraw & { address: boolean }, images: LogoImages) {
    const { ctx, width: w, height: h } = this;
    const C = create.mark.endCard;
    const t = k * C.seconds;
    const short = Math.min(w, h);
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.fillStyle = brand.universe;
    ctx.fillRect(0, 0, w, h);
    const lw = short * 0.66;
    const unit = lw / LOGO_W;
    const lh = LOGO_H * unit;
    const lx = (w - lw) / 2;
    // The logo and the lines under it are centred as one group.
    const ly = h / 2 - lh * 1.15;
    const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
    const span = (from: number, dur: number) => (t - from) / dur;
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
    ctx.restore();
    // The creator's lines rise in close beneath the logo, set like the mark on the video: @username and the codes in
    // one size, the address smaller.
    const lines = mark.reduced ? Math.min(1, t / 0.5) : ease(span(2.0, 0.5));
    if (lines > 0) {
      ctx.save();
      ctx.globalAlpha = lines;
      const rise = mark.reduced ? 0 : (1 - lines) * lh * 0.15;
      ctx.textAlign = 'center';
      ctx.fillStyle = themes.dark.text.primary;
      const size = Math.max(14, Math.round(lh * 0.36));
      ctx.font = `600 ${size}px Figtree, "Noto Sans", "Noto Sans Arabic", sans-serif`;
      let y = ly + lh + size * 1.2 + rise;
      const step = size * 1.25;
      if (mark.username) {
        ctx.fillText(`@${mark.username}`, w / 2, y);
        y += step;
      }
      if (mark.codes?.length) {
        ctx.fillText(mark.codes.join(' · '), w / 2, y);
        y += step;
      }
      if (mark.address && mark.username) {
        ctx.font = `500 ${Math.round(size * 0.72)}px Figtree, "Noto Sans", sans-serif`;
        ctx.fillStyle = themes.dark.text.secondary;
        ctx.fillText(`yuhshi.com/@${mark.username}`, w / 2, y + size * 0.1);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    return this.canvas;
  }
}

/** The logo's drawing size (viewBox), for placing its parts. */
const LOGO_W = 1193.32;
const LOGO_H = 315;

/** The output size: the shorter side at most `short` pixels, both sides even, never larger than the original. */
export function outputSize(width: number, height: number, short: number): { width: number; height: number } {
  const k = Math.min(1, short / Math.min(width, height));
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export { markLayout, type MarkLayout };
