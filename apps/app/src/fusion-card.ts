/** The Fusion Card in browsers (registers/passport.v1.json card): drawn on a canvas on this device, with two countries and one word, never a person. Phones use fusion-card.native.ts. */
import * as emblem from '@yuhshi/brand/svg/emblem-dark';
import { flagSvg } from '@yuhshi/icons/src/flags/index';
import { fusionSvg, passport } from '@yuhshi/registers/passport';
import { parts } from '@yuhshi/tokens';
import { canvasFont } from './save/canvas-font';
import { saveFile } from './save/save-file';

export type Card = { id: string; hues: readonly [string, string]; codes: readonly [string, string]; names: readonly [string, string]; word: string; title: string; rtl: boolean };
export type Shared = 'shared' | 'saved' | 'closed' | 'failed';
const C = parts.passportPage.card;
const [W, H] = passport.card.size as [number, number];

function picture(svg: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error('picture'));
    i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}`;
  });
}

export async function drawFusionCard(m: Card): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  await Promise.all([700, 600].map((weight) => document.fonts?.load(canvasFont(weight, 40)).catch(() => undefined)));
  const back = g.createLinearGradient(0, 0, W, H);
  back.addColorStop(0, C.from);
  back.addColorStop(1, C.to);
  g.fillStyle = back;
  g.fillRect(0, 0, W, H);
  g.drawImage(await picture(fusionSvg({ id: m.id, from: m.hues[0], to: m.hues[1], size: 640 })), (W - 640) / 2, 70, 640, 640);
  g.textAlign = 'center';
  g.direction = m.rtl ? 'rtl' : 'ltr';
  // The word they met over, as large as fits on one line.
  let size = 120;
  g.font = canvasFont(700, size);
  while (size > 44 && g.measureText(m.word).width > W - 140) g.font = canvasFont(700, (size -= 6));
  g.fillStyle = C.ink;
  g.fillText(m.word, W / 2, 850);
  g.fillStyle = C.soft;
  g.font = canvasFont(600, 40);
  g.fillText(m.title, W / 2, 920, W - 140);
  const order = m.rtl ? [1, 0] : [0, 1];
  for (const [i, k] of order.entries()) {
    const x = i ? W * 0.72 : W * 0.28;
    const flag = flagSvg(m.codes[k]!);
    if (flag) {
      g.save();
      g.beginPath();
      g.arc(x, 1050, 62, 0, 7);
      g.clip();
      g.drawImage(await picture(flag), x - 62, 988, 124, 124);
      g.restore();
    }
    g.lineWidth = 6;
    g.strokeStyle = C.ink;
    g.beginPath();
    g.arc(x, 1050, 62, 0, 7);
    g.stroke();
    g.fillStyle = C.ink;
    g.font = canvasFont(600, 38);
    g.fillText(m.names[k]!, x, 1165, W * 0.42);
  }
  g.strokeStyle = C.line;
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(W * 0.28 + 82, 1050);
  g.quadraticCurveTo(W / 2, 970, W * 0.72 - 82, 1050);
  g.stroke();
  g.drawImage(await picture(emblem.svg), W / 2 - 34, 1195, 68, 68);
  g.fillStyle = C.line;
  g.font = canvasFont(600, 32);
  g.fillText('yuhshi.com', W / 2, H - 40);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

export async function shareFusionCard(m: Card, _card: unknown): Promise<Shared> {
  try {
    const made = await drawFusionCard(m);
    if (!made) return 'failed';
    const file = new File([made], 'fusion-card.png', { type: 'image/png' });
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
