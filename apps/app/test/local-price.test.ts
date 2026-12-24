/** Prices in the reader's language and the buyer's money: they wrap only beside the currency, never inside the number. */
import { describe, expect, it } from 'vitest';
import { formatMoney } from '@yuhshi/registers';
import { asPrice as price } from '../src/price-words';

describe('a price where there is little room', () => {
  it('may wrap between the currency and the number', () => {
    expect(price(formatMoney(4873375000, 'IDR', 'en'))).toBe('\u2068IDR 48,733,750\u2069');
    expect(price(formatMoney(1999, 'EUR', 'de'))).toBe('\u206819,99 €\u2069');
    expect(price(formatMoney(1999, 'USD', 'en'))).toBe('\u2068$19.99\u2069');
  });
  it('never inside the number, in any language’s own digits', () => {
    for (const lang of ['fr', 'ar', 'en', 'de', 'pt', 'sw'] as const) {
      const words = price(formatMoney(4873375000, 'IDR', lang as never)).split(' ');
      expect(words.length, lang).toBe(2);
      expect(words.filter((x) => /\p{Nd}/u.test(x)), lang).toHaveLength(1);
    }
  });
});
