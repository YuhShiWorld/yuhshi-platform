/** Shares the moment card of a Swap Game on phones: the card on the screen, captured and handed to the phone's own share sheet. */
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { swapGames as G } from '@yuhshi/registers/swap-games';

export type Moment = { from: string; to: string; fromName: string; toName: string; title: string; games: string; rtl: boolean };
export type Shared = 'shared' | 'saved' | 'closed' | 'failed';

export async function shareMoment(_m: Moment, card: unknown): Promise<Shared> {
  try {
    const uri = await captureRef(card as never, { format: 'png', width: G.card.widthPx, height: G.card.heightPx, result: 'tmpfile' });
    await Sharing.shareAsync(uri.startsWith('file:') ? uri : `file://${uri}`, { mimeType: 'image/png' });
    return 'shared';
  } catch {
    return 'failed';
  }
}
