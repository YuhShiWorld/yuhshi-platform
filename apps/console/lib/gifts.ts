import { isCultureId } from '@yuhshi/registers/culture-art';
import { giving } from '@yuhshi/registers/gifts';

/** A gift's name from the register; an id the console doesn't know yet stays as it is. */
export function giftName(id: string): string {
  return giving.gifts.find((g) => g.id === id)?.name ?? (isCultureId(id) ? 'A culture gift' : id);
}

const SIGNALS: Record<string, string> = {
  circle: 'They sent each other gifts within a week',
  spike: 'Much more than this person usually gives',
  'linked-accounts': 'Accounts linked by the same identity',
  'shared-device': 'Sent from the same device',
  'shared-card': 'Paid with the same card',
  'payment-risk': 'The payment partner flagged the payment',
};

/** Why a gift is held, in plain words. */
export function signalWords(signals: string[]): string {
  return signals.map((s) => SIGNALS[s] ?? s).join('; ') || 'Held for a look';
}
