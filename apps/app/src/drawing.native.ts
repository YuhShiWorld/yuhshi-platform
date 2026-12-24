/** A Swap Game drawing made into a picture on phones: the paper on the screen, captured without anything round it. */
import { captureRef } from 'react-native-view-shot';
import { swapGames as G } from '@yuhshi/registers/swap-games';
import type { Line } from './drawing-path';

export async function drawingPicture(_lines: readonly Line[], height: number, paper: unknown): Promise<string | null> {
  try {
    return await captureRef(paper as never, { format: 'jpg', quality: 0.9, width: G.drawing.sizePx, height, result: 'base64' });
  } catch {
    return null;
  }
}
