/** Shares the moment card of a Swap Game (web): drawn on a canvas on this device, with countries and the game only. Phones use moment.native.ts. */
import * as emblem from '@yuhshi/brand/svg/emblem-dark';
import { flagSvg } from '@yuhshi/icons/src/flags/index';
import { swapGames as G } from '@yuhshi/registers/swap-games';
import { parts } from '@yuhshi/tokens';
import { canvasFont } from './save/canvas-font';
import { saveFile } from './save/save-file';

export type Moment = { from: string; to: string; fromName: string; toName: string; title: string; games: string; rtl: boolean };
export type Shared = 'shared' | 'saved' | 'closed' | 'failed';
const C = parts.swap.card;
const [W, H] = [G.card.widthPx, G.card.heightPx];

function picture(svg: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error('picture'));
    i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}`;
  });
}
/** Words over as many centred lines as they need; the next free height comes back. */
function lines(g: CanvasRenderingContext2D, text: string, y: number, step: number): number {
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > W - 200) {
      g.fillText(line, W / 2, y);
      y += step;
      line = word;
    } else line = next;
  }
  g.fillText(line, W / 2, y);
  return y + step;
}

export async function drawMoment(m: Moment): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  await Promise.all([700, 600].map((weight) => document.fonts?.load(canvasFont(weight, 40)).catch(() => undefined)));
  const back = g.createLinearGradient(0, 0, W, H);
  back.addColorStop(0, C.from);
  back.addColorStop(0.5, C.middle);
  back.addColorStop(1, C.to);
  g.fillStyle = back;
  g.fillRect(0, 0, W, H);
  g.drawImage(await picture(emblem.svg), W / 2 - 75, 110, 150, 150);
  // The bridge between the two countries, the person's own first.
  g.strokeStyle = C.line;
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(W * 0.27, 560);
  g.quadraticCurveTo(W / 2, 330, W * 0.73, 560);
  g.stroke();
  g.textAlign = 'center';
  g.direction = m.rtl ? 'rtl' : 'ltr';
  const both = m.rtl ? [[m.to, m.toName], [m.from, m.fromName]] : [[m.from, m.fromName], [m.to, m.toName]];
  for (const [i, [code, name]] of both.entries()) {
    const x = i ? W * 0.73 : W * 0.27;
    const flag = flagSvg(code!);
    if (flag) {
      g.save();
      g.beginPath();
      g.arc(x, 600, 110, 0, 7);
      g.clip();
      g.drawImage(await picture(flag), x - 110, 490, 220, 220);
      g.restore();
    }
    g.lineWidth = 8;
    g.strokeStyle = C.ink;
    g.beginPath();
    g.arc(x, 600, 110, 0, 7);
    g.stroke();
    g.fillStyle = C.ink;
    g.font = canvasFont(600, 42);
    g.fillText(name!, x, 780, W * 0.44);
  }
  g.fillStyle = C.ink;
  g.font = canvasFont(700, 88);
  const y = lines(g, m.title, 950, 100);
  g.fillStyle = C.soft;
  g.font = canvasFont(600, 46);
  lines(g, m.games, y, 60);
  g.fillStyle = C.line;
  g.font = canvasFont(600, 36);
  g.fillText('yuhshi.com', W / 2, H - 60);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

export async function shareMoment(m: Moment, _card: unknown): Promise<Shared> {
  try {
    const made = await drawMoment(m);
    if (!made) return 'failed';
    const file = new File([made], 'two-countries-one-moment.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: m.title });
        return 'shared';
      } catch (e) {
        // Closed without sharing: nothing went wrong. Anything else: it is saved instead.
        if ((e as Error).name === 'AbortError') return 'closed';
      }
    }
    const url = URL.createObjectURL(made);
    await saveFile({ url, name: file.name });
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return 'saved';
  } catch {
    return 'failed';
  }
}
