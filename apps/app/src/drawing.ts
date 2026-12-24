/** A Swap Game drawing made into a picture (web): white paper and the lines, nothing else. Phones use drawing.native.ts. */
import { neutral } from '@yuhshi/tokens';
import { swapGames as G } from '@yuhshi/registers/swap-games';
import { linePath, type Line } from './drawing-path';

/** Base64 JPEG, the shape a turn's photo is sent in; null where it can't be drawn. `paper` is the phone's own view of it. */
export async function drawingPicture(lines: readonly Line[], height: number, _paper: unknown): Promise<string | null> {
  const c = document.createElement('canvas');
  c.width = G.drawing.sizePx;
  c.height = height;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = neutral.white;
  g.fillRect(0, 0, c.width, c.height);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = G.drawing.lineWidth;
  for (const l of lines) {
    g.strokeStyle = l.colour;
    g.stroke(new Path2D(linePath(l, c.width)));
  }
  return c.toDataURL('image/jpeg', 0.9).split(',')[1] ?? null;
}
