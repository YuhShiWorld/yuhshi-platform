/**
 * The picture a YuhPub sends to other platforms (registers/live-elsewhere.v1.json): the host's camera or screen over
 * the whole frame, up to 3 people who said yes to being seen there, and the YuhShi mark, drawn by the same painter as
 * saved videos. An upright camera in a wide frame stands whole on its own soft glow. It ends with the approved closing.
 */
import { create } from '@yuhshi/registers';
import { brand, parts } from '@yuhshi/tokens';
import { FramePainter, loadFlags, type LogoImages, type MarkDraw } from '../create/video/paint';

export type Box = { x: number; y: number; w: number; h: number };
export type Source = { image: CanvasImageSource; width: number; height: number };
/** One person: their camera, and their screen when they share it. */
export type Seen = { id: string; camera: Source | null; screen: Source | null };

/** Where a picture goes in a box: covering it when little is lost, otherwise whole in the middle. */
export function placeIn(box: Box, src: { width: number; height: number }, whole = false): { at: Box; fills: boolean } {
  const a = src.width / src.height;
  const b = box.w / box.h;
  const lost = 1 - Math.min(a / b, b / a);
  const fills = !whole && lost <= parts.videoFill.coverLoss;
  const wide = fills ? a > b : a < b;
  const w = wide ? box.h * a : box.w;
  const h = wide ? box.h : box.w / a;
  return { at: { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }, fills };
}

/** Small pictures of the people beside the main one: down the end side in a wide frame, along the foot in a tall one. */
export function guestBoxes(width: number, height: number, n: number): Box[] {
  const short = Math.min(width, height);
  const gap = Math.round(short * 0.025);
  const edge = Math.round(short * 0.05);
  const size = Math.round(short * 0.26);
  if (width >= height) return Array.from({ length: n }, (_, i) => ({ x: width - edge - size, y: edge + i * (size + gap), w: size, h: size }));
  return Array.from({ length: n }, (_, i) => ({ x: width - edge - size - (n - 1 - i) * (size + gap), y: height * 0.62, w: size, h: size }));
}

export class OutsidePicture {
  readonly painter: FramePainter;
  private readonly ctx: CanvasRenderingContext2D;
  /** A very small copy, drawn large again: a soft glow without a costly blur. */
  private readonly small = document.createElement('canvas');
  constructor(
    readonly width: number,
    readonly height: number,
    private readonly logos: LogoImages,
  ) {
    this.painter = new FramePainter(width, height);
    this.ctx = this.painter.canvas.getContext('2d')!;
    this.small.width = 24;
    this.small.height = 24;
  }

  private draw(box: Box, s: Source, whole = false) {
    const { ctx } = this;
    const { at, fills } = placeIn(box, s, whole);
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    if (!fills) {
      const sm = this.small.getContext('2d')!;
      sm.drawImage(s.image, 0, 0, this.small.width, this.small.height);
      ctx.fillStyle = brand.universe;
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.globalAlpha = parts.videoFill.glowOpacity;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.small, box.x - box.w * 0.05, box.y - box.h * 0.05, box.w * 1.1, box.h * 1.1);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(s.image, at.x, at.y, at.w, at.h);
    ctx.restore();
  }

  private card(box: Box, s: Source) {
    const { ctx } = this;
    const r = Math.round(box.w * 0.12);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, r);
    ctx.clip();
    // Faces fill their small picture.
    const a = s.width / s.height;
    const w = a > box.w / box.h ? box.h * a : box.w;
    const h = w / a;
    ctx.drawImage(s.image, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
    ctx.restore();
  }

  /** One frame of the live: the first person is the host. With nobody to show, the logo waits on YuhShi's own colour. */
  frame(t: number, seen: Seen[], mark: MarkDraw) {
    const { ctx, width: w, height: h } = this;
    ctx.globalAlpha = 1;
    ctx.fillStyle = brand.universe;
    ctx.fillRect(0, 0, w, h);
    const host = seen[0] ?? null;
    const main = host?.screen ?? host?.camera ?? seen.slice(1).find((p) => p.camera)?.camera ?? null;
    if (!main) {
      const lw = Math.min(w, h) * 0.5;
      const img = this.logos.dark;
      const lh = lw / (img.naturalWidth / img.naturalHeight || 3.79);
      ctx.drawImage(img, (w - lw) / 2, (h - lh) / 2, lw, lh);
      return;
    }
    this.draw({ x: 0, y: 0, w, h }, main, main === host?.screen);
    // The host's own face stays beside a shared screen.
    const beside = [host?.screen ? host.camera : null, ...seen.slice(1).map((p) => p.camera)].filter((s): s is Source => !!s && s !== main);
    guestBoxes(w, h, beside.length).forEach((b, i) => this.card(b, beside[i]!));
    // The same mark as on saved videos, going round its places once a minute.
    const seconds = create.mark.signature.minuteSeconds;
    this.painter.drawMark(t % seconds, { ...mark, codes: [], seconds }, this.logos);
  }

  /** The closing, `t` seconds in. False once it has played. */
  closing(t: number, mark: MarkDraw, flags: LogoImages['flags']): boolean {
    const total = create.mark.endCard.seconds;
    this.painter.endCard(Math.min(1, t / total), { ...mark, kind: 'yuhpub' }, { ...this.logos, ...(flags ? { flags } : {}) });
    return t < total;
  }
}
export { loadFlags };
