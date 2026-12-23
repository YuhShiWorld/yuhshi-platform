import { isolate } from './text-breaks';

/** A price as `formatMoney` writes it, able to wrap between the currency and the number where there is little room, never inside the number. */
export const asPrice = (t: string): string => isolate(t.replace(/[\u00a0\u202f]/gu, (gap, at: number) => (/\p{Nd}/u.test(t[at - 1] ?? '') && /\p{Nd}/u.test(t[at + 1] ?? '') ? gap : ' ')));
