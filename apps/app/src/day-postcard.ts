/** A postcard of an earned YuhShi Day stamp: a picture made on this device with countries only, never the other person's name. */
import * as emblemLight from '@yuhshi/brand/svg/emblem-light';
import { parts } from '@yuhshi/tokens';
import { stampSvg } from '@yuhshi/registers/day-art';
import { flagSvg } from '@yuhshi/icons/src/flags/index';
import { canvasFont } from './save/canvas-font';

const D = parts.day;
const [W, H] = [1080, 1350];

function picture(svg: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error('picture'));
    i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}`;
  });
}
/** The words on as many lines as they need, centred; the next free height comes back. */
function lines(g: CanvasRenderingContext2D, text: string, y: number, step: number): number {
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > W - 160) {
      g.fillText(line, W / 2, y);
      y += step;
      line = word;
    } else line = next;
  }
  g.fillText(line, W / 2, y);
  return y + step;
}

export async function makePostcard(o: { year: number; from: string; to: string; fromName: string; toName: string; words: string; title: string; rtl: boolean }): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const sky = g.createRadialGradient(W / 2, 0, 0, W / 2, 0, H);
  sky.addColorStop(0, D.globe.sea[0]);
  sky.addColorStop(0.5, D.globe.sea[1]);
  sky.addColorStop(1, D.sky);
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) {
    g.globalAlpha = 0.3 + ((i * 13) % 10) / 16;
    g.fillStyle = D.twinkles[i % D.twinkles.length]!;
    g.beginPath();
    g.arc((i * 377.7) % W, (i * 618.3) % H, 2 + (i % 4), 0, 7);
    g.fill();
  }
  g.globalAlpha = 1;
  // A picture inside a picture loads no fonts, so the words round the stamp use the device's own bold.
  g.drawImage(await picture(stampSvg({ year: o.year, size: 620, emblem: emblemLight.svg, ink: D.ink, white: D.title, font: 'Figtree, system-ui, sans-serif' })), (W - 620) / 2, 110, 620, 620);
  g.textAlign = 'center';
  g.direction = o.rtl ? 'rtl' : 'ltr';
  g.fillStyle = D.title;
  g.font = canvasFont(700, 84);
  let y = lines(g, o.title, 850, 96);
  g.font = canvasFont(400, 42);
  y = lines(g, o.words, y, 58) + 30;
  // The two flags and their countries, the person's own first.
  const both = o.rtl ? [[o.to, o.toName], [o.from, o.fromName]] : [[o.from, o.fromName], [o.to, o.toName]];
  g.font = canvasFont(600, 38);
  for (const [i, [code, name]] of both.entries()) {
    const x = i ? W * 0.72 : W * 0.28;
    const flag = flagSvg(code!);
    if (flag) {
      g.save();
      g.beginPath();
      g.arc(x, y, 48, 0, 7);
      g.clip();
      g.drawImage(await picture(flag), x - 48, y - 48, 96, 96);
      g.restore();
    }
    g.fillStyle = D.title;
    g.fillText(name!, x, y + 104, W * 0.42);
  }
  g.strokeStyle = D.edge;
  g.lineWidth = 5;
  g.setLineDash([14, 14]);
  g.beginPath();
  g.moveTo(W * 0.36, y);
  g.lineTo(W * 0.64, y);
  g.stroke();
  g.fillStyle = D.edge;
  g.font = canvasFont(600, 34);
  g.fillText('yuhshi.com', W / 2, H - 56);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}
