/** How each currency is counted (registers/currency-digits.v1.json): the same on every server, phone and browser. */
import register from '../../../registers/currency-digits.v1.json';

const whole = new Set(register.whole);
const thousands = new Set(register.thousands);
const noSmallChange = new Set(register.noSmallChange);

/** Digits after the point: 2 for NGN, 0 for JPY and RWF, 3 for KWD. */
export const currencyDigits = (currency: string): number => (whole.has(currency) ? 0 : thousands.has(currency) ? 3 : 2);
/** The options that show an amount in a currency exactly, wherever it is shown. */
export function moneyDigits(minor: number, currency: string): { minimumFractionDigits: number; maximumFractionDigits: number } {
  const digits = currencyDigits(currency);
  return { minimumFractionDigits: noSmallChange.has(currency) && minor % 10 ** digits === 0 ? 0 : digits, maximumFractionDigits: digits };
}
