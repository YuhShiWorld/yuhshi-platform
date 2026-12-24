/** Money is counted the same everywhere, whatever a device thinks (registers/currency-digits.v1.json). */
import { describe, expect, it, vi } from 'vitest';
import { currencies, currencyDigits, formatMoney } from '../src';
import { billing, inLocal } from '../src/billing';

const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
describe('counting money', () => {
  it('shows an amount exactly, with zeros only where small change is used', () => {
    expect(plain(formatMoney(4873375000, 'IDR', 'en'))).toBe('IDR 48,733,750');
    expect(plain(formatMoney(4873375050, 'IDR', 'en'))).toBe('IDR 48,733,750.50');
    expect(plain(formatMoney(117350, 'RSD', 'en'))).toBe('RSD 1,173.50');
    expect(plain(formatMoney(29039, 'RWF', 'en'))).toBe('RWF 29,039');
    expect(plain(formatMoney(3068, 'KWD', 'en'))).toBe('KWD 3.068');
    expect(plain(formatMoney(1000, 'USD', 'en'))).toBe('$10.00');
  });
  it('doesn’t depend on what the device thinks', () => {
    const real = Intl.NumberFormat.prototype.resolvedOptions;
    const spy = vi.spyOn(Intl.NumberFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.NumberFormat) {
      return { ...real.call(this), maximumFractionDigits: 0 };
    });
    expect(currencyDigits('RSD')).toBe(2);
    expect(plain(formatMoney(117300, 'RSD', 'en'))).toBe('RSD 1,173');
    spy.mockRestore();
  });
  it('a price in every currency of every country is about what it is in dollars', () => {
    for (const { currency } of Object.values(currencies.countries as Record<string, { currency: string }>))
      for (const rate of [0.31, 1.7, 19.99, 20, 1520.4, 89500]) {
        const m = { currency, rate };
        const back = (inLocal(1999, m) / 10 ** currencyDigits(currency) / rate) * 100;
        if (currency !== 'USD') expect(Math.abs(back - 1999), `${currency} at ${rate}`).toBeLessThan(currencyDigits(currency) ? 60 : 170);
        expect(inLocal(1, m)).toBeGreaterThan(0);
        if (rate >= billing.rates.wholeFrom && currency !== 'USD') expect(inLocal(1999, m) % 10 ** currencyDigits(currency)).toBe(0);
      }
  });
});
