/** The Fusion Card on phones: the card on the screen, captured and handed to the phone's own share sheet. */
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { passport } from '@yuhshi/registers/passport';

export type Card = { id: string; hues: readonly [string, string]; codes: readonly [string, string]; names: readonly [string, string]; word: string; title: string; rtl: boolean };
export type Shared = 'shared' | 'saved' | 'closed' | 'failed';

export async function shareFusionCard(_m: Card, card: unknown): Promise<Shared> {
  try {
    const uri = await captureRef(card as never, { format: 'png', width: passport.card.size[0]!, height: passport.card.size[1]!, result: 'tmpfile' });
    await Sharing.shareAsync(uri.startsWith('file:') ? uri : `file://${uri}`, { mimeType: 'image/png' });
    return 'shared';
  } catch {
    return 'failed';
  }
}
