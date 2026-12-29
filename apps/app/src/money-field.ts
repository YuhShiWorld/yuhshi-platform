/** What someone types as a price, and a price ready to edit. Shared by every form that asks for one. */
import type { Words } from '@yuhshi/i18n';
import { plainDigits } from '@yuhshi/registers/market';

/** "4.99" or "4,99" as cents; null when it isn't an amount. */
export function centsOf(text: string): number | null {
  const m = /^\s*(\d{1,6})(?:\.(\d{1,2}))?\s*$/.exec(plainDigits(text));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0) : null;
}
/** A price ready to edit, in the reader's own digits and decimal mark (geo formats). */
export const plain = (w: Words, cents: number | undefined) => (cents === undefined ? '' : w.number(cents / 100, { minimumFractionDigits: 2, useGrouping: false }));
