/**
 * HDR videos in normal colour (owner, 2026-12-08: "shiny bright videos", decision 1). Phones record HDR (iPhones in
 * HLG by default). Browsers turn HDR frames into normal colour differently, and HLG often comes out too bright and
 * washed out, so YuhShi does it itself, the same everywhere: it reads the decoder's own 10-bit planes, turns them
 * into light by the HDR standards (BT.2100: HLG with its system gamma for a 1000-nit display, or PQ), places
 * reference white (203 nits, BT.2408) at normal white, rolls the brighter highlights off smoothly instead of
 * clipping them, maps BT.2020 colours into BT.709 and writes normal (sRGB) values. Every viewer then sees the same
 * colours, on any phone. A frame this can't read (an unusual layout) is left to the browser.
 */

/** Whether a frame (or a decoder's colour description) is HDR: HLG or PQ. */
export function isHdr(cs: VideoColorSpaceInit | VideoColorSpace | null | undefined): boolean {
  // TypeScript's web types list only the older names; browsers also report 'hlg' and 'pq'.
  const t = cs?.transfer as string | null | undefined;
  return t === 'hlg' || t === 'pq';
}

type Layout = { chromaX: 1 | 2; chromaY: 1 | 2; tenBit: boolean; nv12: boolean };

/** The plane layout of the frame formats WebCodecs gives, or null for one this can't read. */
export function layoutOf(format: VideoPixelFormat | string | null): Layout | null {
  switch (format as string | null) {
    case 'I420':
      return { chromaX: 2, chromaY: 2, tenBit: false, nv12: false };
    case 'I420P10':
      return { chromaX: 2, chromaY: 2, tenBit: true, nv12: false };
    case 'I422':
      return { chromaX: 2, chromaY: 1, tenBit: false, nv12: false };
    case 'I422P10':
      return { chromaX: 2, chromaY: 1, tenBit: true, nv12: false };
    case 'I444':
      return { chromaX: 1, chromaY: 1, tenBit: false, nv12: false };
    case 'I444P10':
      return { chromaX: 1, chromaY: 1, tenBit: true, nv12: false };
    case 'NV12':
      return { chromaX: 2, chromaY: 2, tenBit: false, nv12: true };
    default:
      return null;
  }
}

/** Reference white in nits (BT.2408): where HDR's "paper white" lands in normal colour. */
export const REFERENCE_WHITE = 203;
/** Where the highlight roll-off starts, as a share of normal white: reference white itself lands at about 95%. */
export const KNEE = 0.9;
/** The brightest light expected, as a share of reference white: a 1000-nit display (HLG's, and most phone PQ). */
export const PEAK = 1000 / REFERENCE_WHITE;
const BEND = (PEAK - KNEE) / (1 - KNEE) - 1;

// The same maths as the shader, in plain numbers, so the tests can check the curves without a browser.
const HLG = { a: 0.17883277, b: 0.28466892, c: 0.55991073 };
const PQ = { m1: 0.1593017578125, m2: 78.84375, c1: 0.8359375, c2: 18.8515625, c3: 18.6875 };

/** HLG signal (0..1) to scene light (0..1), BT.2100 inverse OETF. */
export function hlgToScene(x: number): number {
  return x <= 0.5 ? (x * x) / 3 : (Math.exp((x - HLG.c) / HLG.a) + HLG.b) / 12;
}

/** PQ signal (0..1) to display light in nits, BT.2100 EOTF. */
export function pqToNits(x: number): number {
  const n = Math.pow(Math.max(x, 0), 1 / PQ.m2);
  return 10000 * Math.pow(Math.max(n - PQ.c1, 0) / (PQ.c2 - PQ.c3 * n), 1 / PQ.m1);
}

/**
 * Highlights above the knee bend smoothly up to normal white at the peak, instead of clipping; below the knee
 * nothing changes, and the bend starts at the same slope, so there is no visible step.
 */
export function rollOff(x: number): number {
  if (x <= KNEE) return x;
  const t = Math.min((x - KNEE) / (PEAK - KNEE), 1);
  return KNEE + (1 - KNEE) * (((BEND + 1) * t) / (1 + BEND * t));
}

/** Linear light (0..1) to an sRGB value (0..1). */
export function srgb(x: number): number {
  const v = Math.min(Math.max(x, 0), 1);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

const VERT = `attribute vec2 p; varying vec2 v; void main() { v = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `precision highp float;
varying vec2 v;
uniform sampler2D ty, tu, tv;
uniform float tenBit, nv12, pq, full;
float sample1(sampler2D t, vec2 at) {
  vec4 s = texture2D(t, at);
  // 10-bit values arrive as two bytes (low in luminance, high in alpha).
  return tenBit > 0.5 ? (s.r * 255.0 + s.a * 255.0 * 256.0) / 1023.0 : s.r;
}
float hlg(float x) { return x <= 0.5 ? x * x / 3.0 : (exp((x - 0.55991073) / 0.17883277) + 0.28466892) / 12.0; }
float pqNits(float x) {
  float n = pow(max(x, 0.0), 1.0 / 78.84375);
  return 10000.0 * pow(max(n - 0.8359375, 0.0) / (18.8515625 - 18.6875 * n), 1.0 / 0.1593017578125);
}
float roll(float x) {
  if (x <= ${KNEE.toFixed(4)}) return x;
  float t = min((x - ${KNEE.toFixed(4)}) / ${(PEAK - KNEE).toFixed(4)}, 1.0);
  return ${KNEE.toFixed(4)} + ${(1 - KNEE).toFixed(4)} * ((${(BEND + 1).toFixed(4)} * t) / (1.0 + ${BEND.toFixed(4)} * t));
}
float srgb(float x) { x = clamp(x, 0.0, 1.0); return x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1.0 / 2.4) - 0.055; }
void main() {
  float y = sample1(ty, v);
  float cb, cr;
  if (nv12 > 0.5) { vec4 c = texture2D(tu, v); cb = c.r; cr = c.a; } else { cb = sample1(tu, v); cr = sample1(tv, v); }
  // Limited range (phones) or full range, to Y' 0..1 and Cb/Cr -0.5..0.5.
  if (full < 0.5) { y = (y - 16.0 / 255.0) * (255.0 / 219.0); cb = (cb - 128.0 / 255.0) * (255.0 / 224.0); cr = (cr - 128.0 / 255.0) * (255.0 / 224.0); }
  else { cb -= 0.5; cr -= 0.5; }
  // BT.2020 non-constant luminance.
  vec3 e = clamp(vec3(y + 1.4746 * cr, y - 0.16455 * cb - 0.57135 * cr, y + 1.8814 * cb), 0.0, 1.0);
  vec3 l;
  if (pq > 0.5) {
    l = vec3(pqNits(e.r), pqNits(e.g), pqNits(e.b)) / ${REFERENCE_WHITE.toFixed(1)};
  } else {
    vec3 s = vec3(hlg(e.r), hlg(e.g), hlg(e.b));
    // HLG system gamma 1.2 for a 1000-nit display (BT.2100), then reference white at normal white.
    float ys = max(dot(s, vec3(0.2627, 0.6780, 0.0593)), 1e-6);
    l = s * pow(ys, 0.2) * (1000.0 / ${REFERENCE_WHITE.toFixed(1)});
  }
  // BT.2020 colours into BT.709 (linear light).
  l = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187) * l;
  l = max(l, 0.0);
  // Highlights roll off on the brightest channel, so colours keep their hue.
  float peak = max(max(l.r, l.g), l.b);
  if (peak > ${KNEE.toFixed(4)}) l *= roll(peak) / peak;
  gl_FragColor = vec4(srgb(l.r), srgb(l.g), srgb(l.b), 1.0);
}`;

/** Turns HDR frames into normal-colour pictures on its own canvas, the same size as the frame. */
export class HdrToSdr {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly tex: [WebGLTexture, WebGLTexture, WebGLTexture];
  private readonly u: Record<'tenBit' | 'nv12' | 'pq' | 'full', WebGLUniformLocation>;
  private buffer = new Uint8Array(0);

  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true });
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
    const make = (unit: number, name: string) => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      // Nearest only: two-byte values must never be blended between pixels.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(gl.getUniformLocation(prog, name), unit);
      return t;
    };
    this.tex = [make(0, 'ty'), make(1, 'tu'), make(2, 'tv')];
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const at = (n: string) => gl.getUniformLocation(prog, n)!;
    this.u = { tenBit: at('tenBit'), nv12: at('nv12'), pq: at('pq'), full: at('full') };
  }

  /**
   * Draws one HDR frame in normal colour and returns the canvas, or null when the frame can't be read here (the
   * caller then hands the frame to the browser as before). The frame stays open: the caller closes it.
   */
  async convert(frame: VideoFrame): Promise<HTMLCanvasElement | null> {
    const shape = layoutOf(frame.format);
    if (!shape || !isHdr(frame.colorSpace)) return null;
    const rect = frame.visibleRect;
    if (!rect) return null;
    const w = rect.width;
    const h = rect.height;
    const size = frame.allocationSize();
    if (this.buffer.length < size) this.buffer = new Uint8Array(size);
    let planes: PlaneLayout[];
    try {
      planes = await frame.copyTo(this.buffer);
    } catch {
      return null;
    }
    const gl = this.gl;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    const bytes = shape.tenBit ? 2 : 1;
    const cw = Math.ceil(w / shape.chromaX);
    const ch = Math.ceil(h / shape.chromaY);
    // Each plane goes up as one texture; 10-bit and NV12 chroma as two-channel (luminance and alpha) pixels.
    const upload = (i: number, unit: number, pw: number, ph: number, perPixel: number) => {
      const plane = planes[i]!;
      const row = pw * perPixel;
      let data: Uint8Array;
      if (plane.stride === row) data = this.buffer.subarray(plane.offset, plane.offset + row * ph);
      else {
        data = new Uint8Array(row * ph);
        for (let r = 0; r < ph; r++) data.set(this.buffer.subarray(plane.offset + r * plane.stride, plane.offset + r * plane.stride + row), r * row);
      }
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.tex[unit]!);
      const two = perPixel === 2;
      gl.texImage2D(gl.TEXTURE_2D, 0, two ? gl.LUMINANCE_ALPHA : gl.LUMINANCE, pw, ph, 0, two ? gl.LUMINANCE_ALPHA : gl.LUMINANCE, gl.UNSIGNED_BYTE, data);
    };
    upload(0, 0, w, h, bytes);
    if (shape.nv12) upload(1, 1, cw, ch, 2);
    else {
      upload(1, 1, cw, ch, bytes);
      upload(2, 2, cw, ch, bytes);
    }
    gl.uniform1f(this.u.tenBit, shape.tenBit ? 1 : 0);
    gl.uniform1f(this.u.nv12, shape.nv12 ? 1 : 0);
    gl.uniform1f(this.u.pq, (frame.colorSpace.transfer as string | null) === 'pq' ? 1 : 0);
    gl.uniform1f(this.u.full, frame.colorSpace.fullRange ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }
}
