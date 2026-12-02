import { brand, fusion, themes } from '@yuhshi/tokens';
import { create } from '@yuhshi/registers';
import * as emblemLight from '@yuhshi/brand/svg/emblem-light';
import * as emblemDark from '@yuhshi/brand/svg/emblem-dark';
import { editColour } from '../color';
import { drawFinish, drawText } from '../render';
import { luma, markLayout, type MarkLayout } from '../../save/mark';
import { orbitPose } from './orbit';
import type { VideoEdit } from './timeline';

/**
 * Paints one video frame (web, L27): the colour matrix on the graphics card (WebGL), then on a 2D canvas the filter's
 * overlay, the vignette, the text and, when saving, the moving Orbit Mark. The editor's preview, the video that is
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
}

/** Loads the official emblem files once, as pictures ready to draw. */
let emblems: Promise<{ light: HTMLImageElement; dark: HTMLImageElement }> | null = null;
export function loadEmblems() {
  const load = (svg: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/ role="img" aria-label="[^"]*"/, '').replace(/<title>[^<]*<\/title>/, ''))}`;
    });
  emblems ??= Promise.all([load(emblemLight.svg), load(emblemDark.svg)]).then(([light, dark]) => ({ light, dark }));
  return emblems;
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
  private frames = 0;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.glCanvas = document.createElement('canvas');
    this.glCanvas.width = width;
    this.glCanvas.height = height;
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
    gl.viewport(0, 0, width, height);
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
  paint(source: TexImageSource, rotation: number, edit: Pick<VideoEdit, 'light' | 'filter' | 'strength' | 'texts'>, t: number, mark?: MarkDraw | null, markImages?: { light: HTMLImageElement; dark: HTMLImageElement }) {
    const gl = this.gl;
    this.turn(rotation);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const { matrix: m, overlay } = editColour(edit.light, edit.filter, edit.strength);
    // Column-major 3×3 from the 4×5 colour matrix rows, plus the offsets.
    gl.uniformMatrix3fv(this.loc.m, false, new Float32Array([m[0]!, m[5]!, m[10]!, m[1]!, m[6]!, m[11]!, m[2]!, m[7]!, m[12]!]));
    gl.uniform3f(this.loc.o, m[4]!, m[9]!, m[14]!);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const { ctx, width: w, height: h } = this;
    ctx.drawImage(this.glCanvas, 0, 0);
    drawFinish(ctx, w, h, overlay, edit.light.vignette);
    for (const x of edit.texts) drawText(ctx, x, w, h);
    if (mark && markImages) this.drawMark(t, mark, markImages);
    this.frames += 1;
    return this.canvas;
  }

  private drawMark(t: number, mark: MarkDraw, images: { light: HTMLImageElement; dark: HTMLImageElement }) {
    const { ctx, width: w, height: h } = this;
    const lines = [mark.username ? `@${mark.username}` : null, mark.codes?.length ? mark.codes.join(' · ') : null].filter((l): l is string => !!l);
    const L = markLayout(w, h, { rtl: mark.rtl, withName: lines.length > 0 });
    // The emblem and name colours follow the picture under the mark, read again every second.
    if (this.frames % 30 === 0) {
      const px = ctx.getImageData(L.sample.x, L.sample.y, L.sample.width, L.sample.height).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < px.length; i += 4) {
        r += px[i]!;
        g += px[i + 1]!;
        b += px[i + 2]!;
      }
      const n = px.length / 4 || 1;
      this.onLight = luma(r / n, g / n, b / n) >= create.mark.lumaThreshold;
    }
    const pose = orbitPose(t, L, w, h, mark.reduced);
    const img = this.onLight ? images.light : images.dark;
    const theme = this.onLight ? themes.light : themes.dark;
    // The Fusion trail: fading dots of Indigo, Violet and Teal behind the glide.
    pose.trail.forEach((p, i) => {
      ctx.globalAlpha = 0.35 * (1 - i / pose.trail.length);
      ctx.fillStyle = [fusion.indigo, fusion.violet, fusion.teal][i % 3]!;
      ctx.beginPath();
      ctx.arc(p.x, p.y, L.emblem.height * (0.16 - i * 0.02), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.save();
    ctx.globalAlpha = pose.opacity;
    ctx.translate(pose.x, pose.y);
    ctx.rotate((pose.tilt * Math.PI) / 180);
    ctx.scale(pose.scale, pose.scale);
    ctx.shadowColor = theme.background.main;
    ctx.shadowBlur = Math.round(L.emblem.height * 0.12);
    ctx.drawImage(img, -L.emblem.width / 2, -L.emblem.height / 2, L.emblem.width, L.emblem.height);
    ctx.restore();
    ctx.globalAlpha = Math.min(1, pose.opacity);
    ctx.font = `600 ${L.text.size}px Figtree, "Noto Sans", "Noto Sans Arabic", sans-serif`;
    ctx.textAlign = L.text.align;
    ctx.fillStyle = theme.text.primary;
    lines.forEach((line, i) => ctx.fillText(line, L.text.x, L.text.y + i * L.text.size * 1.2));
    ctx.globalAlpha = 1;
  }

  /** The end card: the emblem in a passport-stamp ring, @username, country codes and yuhshi.com/@username. */
  endCard(k: number, mark: MarkDraw & { address: boolean }, images: { light: HTMLImageElement; dark: HTMLImageElement }) {
    const { ctx, width: w, height: h } = this;
    const short = Math.min(w, h);
    ctx.globalAlpha = 1;
    ctx.fillStyle = brand.universe;
    ctx.fillRect(0, 0, w, h);
    const fade = mark.reduced ? 1 : Math.min(1, k * 3);
    ctx.globalAlpha = fade;
    const cx = w / 2;
    const cy = h / 2 - short * 0.08;
    const ring = short * 0.2;
    const g = ctx.createLinearGradient(cx - ring, cy - ring, cx + ring, cy + ring);
    g.addColorStop(0, fusion.indigo);
    g.addColorStop(0.5, fusion.violet);
    g.addColorStop(1, fusion.teal);
    ctx.strokeStyle = g;
    ctx.lineWidth = Math.max(2, short * 0.012);
    ctx.setLineDash([short * 0.03, short * 0.018]);
    ctx.beginPath();
    ctx.arc(cx, cy, ring, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const eh = ring * 1.05;
    const ew = eh * (images.dark.naturalWidth / images.dark.naturalHeight || 1);
    const s = mark.reduced ? 1 : 0.9 + 0.1 * Math.min(1, k * 2);
    ctx.drawImage(images.dark, cx - (ew * s) / 2, cy - (eh * s) / 2, ew * s, eh * s);
    ctx.textAlign = 'center';
    ctx.fillStyle = themes.dark.text.primary;
    const size = Math.max(14, Math.round(short * 0.045));
    ctx.font = `700 ${size}px Figtree, "Noto Sans", "Noto Sans Arabic", sans-serif`;
    let y = cy + ring + size * 1.8;
    if (mark.username) {
      ctx.fillText(`@${mark.username}`, cx, y);
      y += size * 1.4;
    }
    ctx.font = `500 ${Math.round(size * 0.75)}px Figtree, "Noto Sans", sans-serif`;
    ctx.fillStyle = themes.dark.text.secondary;
    if (mark.codes?.length) {
      ctx.fillText(mark.codes.join(' · '), cx, y);
      y += size * 1.2;
    }
    if (mark.address && mark.username) ctx.fillText(`yuhshi.com/@${mark.username}`, cx, y);
    ctx.globalAlpha = 1;
    return this.canvas;
  }
}

/** The output size: the shorter side at most `short` pixels, both sides even, never larger than the original. */
export function outputSize(width: number, height: number, short: number): { width: number; height: number } {
  const k = Math.min(1, short / Math.min(width, height));
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export { markLayout, type MarkLayout };
