/**
 * What is behind a person (registers/lenses.v1.json `backs`): blurred, one of YuhShi's scenes, or a culture lens's own
 * picture. One painter for the camera, YuhEdit, the photo editor, calls and lives, so they match. The person is laid
 * over it untouched. Until the outline is found, and whenever it is lost, the whole picture is covered: what is
 * behind someone never shows by accident.
 */
import { backOf, backShapes, isOwnBack, lenses, type LensPick } from '@yuhshi/registers/lenses';
import { drawArt, drawShapes, readyLens } from './lens';
import { loadFinder, SIDE, type Finder } from './person';

const { edge, blur } = lenses.backs;
type Behind = NonNullable<ReturnType<typeof backOf>>;
type Picture = CanvasImageSource;

/** How whole the person is at a spot, from how sure the model is: 0 outside, 1 inside, soft in between. */
export function whole(sure: number): number {
  const p = Math.min(1, Math.max(0, (sure - edge.from) / (edge.to - edge.from)));
  return p * p * (3 - 2 * p);
}

/**
 * A soft blur of a tiny picture that leaves the person out: each spot is the mean of what is round it, so no light of the
 * person shines round their edge. `mask` is 0 to 1 for each spot; without one everything counts.
 */
export function blurAround(rgba: Uint8ClampedArray, w: number, h: number, mask: Float32Array | null): Uint8ClampedArray {
  const K = [0.1994, 0.176, 0.121, 0.0648, 0.027, 0.0088];
  let from = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = mask ? Math.max(0.0005, 1 - mask[i]!) : 1;
    for (let c = 0; c < 3; c++) from[i * 4 + c] = rgba[i * 4 + c]! * a;
    from[i * 4 + 3] = a;
  }
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 0], [0, 1]] as const) {
    const to = new Float32Array(from.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = -5; k <= 5; k++) {
      const at = (Math.min(h - 1, Math.max(0, y + k * dy)) * w + Math.min(w - 1, Math.max(0, x + k * dx))) * 4;
      const n = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) to[n + c]! += from[at + c]! * K[Math.abs(k)]!;
    }
    from = to;
  }
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = from[i * 4 + c]! / from[i * 4 + 3]!;
    out[i * 4 + 3] = 255;
  }
  return out;
}

const sheet = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
const pen = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: c.width <= SIDE })!;
const fit = (c: HTMLCanvasElement, w: number, h: number) => {
  if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
};

export class Backdrop {
  /** The finished picture; the same canvas every time. */
  readonly canvas = sheet(1, 1);
  private pic = sheet(1, 1);
  private small = sheet(SIDE, SIDE);
  private mask = sheet(SIDE, SIDE);
  private tiny = sheet(1, 1);
  private scene: { key: string; canvas: HTMLCanvasElement } | null = null;
  private was: Float32Array | null = null;
  /** `steady` keeps a little of the moment before, for pictures that follow each other. */
  constructor(private finder: Finder | null, private steady: boolean) {}

  /** The first moments of a call, before the model is here. */
  arrived(finder: Finder | null) {
    this.finder = finder;
  }

  /**
   * One picture with its background changed, `w` × `h` upright. `from` is the part of the source to use and `turn` the quarter turns
   * it still needs (clockwise degrees). True when the person was found; false when the whole picture is covered instead.
   */
  async paint(source: Picture, behind: Behind, o: { from: { x: number; y: number; w: number; h: number }; w: number; h: number; turn?: number }): Promise<boolean> {
    const { w, h } = o;
    fit(this.pic, w, h);
    const g = pen(this.pic);
    const turned = (o.turn ?? 0) % 180 === 90;
    g.save();
    g.translate(w / 2, h / 2);
    g.rotate(((o.turn ?? 0) * Math.PI) / 180);
    const [pw, ph] = turned ? [h, w] : [w, h];
    g.drawImage(source, o.from.x, o.from.y, o.from.w, o.from.h, -pw / 2, -ph / 2, pw, ph);
    g.restore();
    const s = pen(this.small);
    s.drawImage(this.pic, 0, 0, SIDE, SIDE);
    const sure = this.finder ? await this.finder.find(s.getImageData(0, 0, SIDE, SIDE).data) : null;
    const found = sure ? this.outline(sure) : null;
    if (!found) this.was = null;
    fit(this.canvas, w, h);
    const out = pen(this.canvas);
    out.globalCompositeOperation = 'copy';
    out.drawImage(this.behind(behind, w, h, found), 0, 0, w, h);
    out.globalCompositeOperation = 'source-over';
    if (!found) return false;
    g.globalCompositeOperation = 'destination-in';
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.mask, 0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    out.drawImage(this.pic, 0, 0);
    // The cut-out is not kept between pictures.
    g.clearRect(0, 0, w, h);
    return true;
  }

  private outline(sure: Float32Array): Float32Array {
    const now = new Float32Array(sure.length);
    const img = pen(this.mask).createImageData(SIDE, SIDE);
    for (let i = 0; i < sure.length; i++) {
      const v = this.steady && this.was ? sure[i]! * (1 - edge.keep) + this.was[i]! * edge.keep : sure[i]!;
      now[i] = v;
      img.data[i * 4 + 3] = whole(v) * 255;
    }
    this.was = now;
    pen(this.mask).putImageData(img, 0, 0);
    return now;
  }

  private behind(b: Behind, w: number, h: number, found: Float32Array | null): HTMLCanvasElement {
    if (b === 'soft' || b === 'strong') {
      // Covered whole, only the strong blur hides enough.
      const reach = found ? blur[b] : blur.strong * 1.6;
      const k = 2.8 / (reach * Math.min(w, h));
      const tw = Math.max(8, Math.round(w * k));
      const th = Math.max(8, Math.round(h * k));
      fit(this.tiny, tw, th);
      const t = pen(this.tiny);
      t.imageSmoothingQuality = 'high';
      // By way of the small picture, so many points become few without flicker.
      t.drawImage(this.small, 0, 0, tw, th);
      const img = t.getImageData(0, 0, tw, th);
      let mask: Float32Array | null = null;
      if (found) {
        mask = new Float32Array(tw * th);
        for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) mask[y * tw + x] = Math.min(1, found[Math.floor(((y + 0.5) / th) * SIDE) * SIDE + Math.floor(((x + 0.5) / tw) * SIDE)]! * 1.6);
      }
      img.data.set(blurAround(img.data, tw, th, mask));
      t.putImageData(img, 0, 0);
      return this.tiny;
    }
    const key = `${typeof b === 'string' ? b : b.art}/${w}/${h}`;
    if (this.scene?.key !== key) {
      const canvas = sheet(w, h);
      paintBack(canvas.getContext('2d')!, b, w, h);
      this.scene = { key, canvas };
    }
    return this.scene.canvas;
  }
}

/** A scene or a culture lens's picture, filling w × h. */
export function paintBack(ctx: CanvasRenderingContext2D, b: Behind, w: number, h: number) {
  if (typeof b !== 'string') return drawArt(ctx, b.art, w, h);
  if (!isOwnBack(b)) return;
  const { from, to, shapes } = backShapes(b, w, h);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, from);
  sky.addColorStop(1, to);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  drawShapes(ctx, shapes);
}

/** Everything a pick needs before it is used on a photo or a finished video: false when it can't be had right now. */
export async function readyPick(lens: LensPick | null | undefined): Promise<boolean> {
  if (!(await readyLens(lens))) return false;
  return !backOf(lens) || (await loadFinder()) !== null;
}

/** A painter for photos and videos being made; null when the pick changes nothing behind the person. */
export async function openBackdrop(lens: LensPick | null | undefined, steady: boolean): Promise<{ behind: Behind; painter: Backdrop } | 'unavailable' | null> {
  const behind = backOf(lens);
  if (!behind) return null;
  const finder = (await readyLens(lens)) ? await loadFinder() : null;
  return finder ? { behind, painter: new Backdrop(finder, steady) } : 'unavailable';
}

const changed = new WeakMap<object, { key: string; canvas: HTMLCanvasElement }>();
/** A photo with its background changed, kept until another is chosen; the photo itself when nothing is, null when it can't be. */
export async function changedBack<T extends HTMLImageElement>(photo: T, lens: LensPick | null | undefined): Promise<T | HTMLCanvasElement | null> {
  const behind = backOf(lens);
  if (!behind) return photo;
  const key = JSON.stringify(behind);
  const had = changed.get(photo);
  if (had?.key === key) return had.canvas;
  const opened = await openBackdrop(lens, false);
  if (!opened || opened === 'unavailable') return null;
  const { naturalWidth: w, naturalHeight: h } = photo;
  await opened.painter.paint(photo, behind, { from: { x: 0, y: 0, w, h }, w, h });
  changed.set(photo, { key, canvas: opened.painter.canvas });
  return opened.painter.canvas;
}
