/** YuhGifts in the app: what Send takes first, and every gift's meaning in every language. */
import { describe, expect, it } from 'vitest';
import { words } from '@yuhshi/i18n';
import { giving } from '@yuhshi/registers/gifts';
import { giftMeaning, sendWords, sendsBought } from '../src/components/GiftsSheet';
import { giftMoments } from '../src/gift-moments';

const strip = (t: string | null) => (t ?? '').replace(/[\u2066-\u2069]/g, '');
const offer = { eachCents: 35, pack: 3, totalCents: 105, owned: 2, currency: 'USD', points: 350, balance: 2300, pointsOpen: true };

describe('YuhGifts', () => {
  it('sends one they bought before spending YuhPoints, only where giving is open', () => {
    const w = words('en');
    expect([strip(sendWords(w, 'Wingmedal', offer).label), strip(sendWords(w, 'Wingmedal', offer).under)]).toEqual(['Send Wingmedal', 'You have 2']);
    expect(sendsBought({ ...offer, owned: 0 })).toBe(false);
    expect(sendsBought({ ...offer, pointsOpen: false })).toBe(false);
  });
  it('every gift has its moment, and its meaning says what the register says', () => {
    for (const g of giving.gifts) {
      expect(giftMoments[g.id]).toBeTruthy();
      expect(giftMeaning(words('en'), g)).toBe(g.meaning.en.replace(/'/g, '’'));
      expect(giftMeaning(words('ar'), g)).toMatch(/\p{Script=Arabic}/u);
    }
  });
});
