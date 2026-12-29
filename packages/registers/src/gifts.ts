// Giving (Master Blueprint L25), its own entry point so the app's first download stays small:
// screens that show gifts load it when they open.
import gifts from '../../../registers/gifts.v1.json';
import { isCultureId, type CultureGift } from './culture-art';

// The gift catalogue. Prices, splits and limits come only from here.
export const giving = gifts;
export type Gift = (typeof gifts.gifts)[number];
export type GiftCollectionId = keyof typeof gifts.collections;
export type GiftCollection = (typeof gifts.collections)[GiftCollectionId] & { id: GiftCollectionId };

/**
 * Culture gifts (gifts.v1.json culture) come from the server once the advisors have said yes, so they aren't in the register.
 * A screen says here which ones it was given; one that isn't known (any more) still has a name to stand under.
 */
const cultureGifts = new Map<string, Gift>();
export const cultureGiftOf = (c: Pick<CultureGift, 'id' | 'name' | 'meaning'>): Gift => ({ id: c.id, name: c.name, collection: 'culture', meaning: { en: c.meaning }, giftValueUsd: gifts.culture.giftValueUsd, recipientShare: gifts.split.recipient, convertible: true, pack: null, sound: gifts.culture.sound }) as unknown as Gift;
export function rememberCultureGifts(list: ReadonlyArray<Pick<CultureGift, 'id' | 'name' | 'meaning'>>): void {
  for (const c of list) cultureGifts.set(c.id, cultureGiftOf(c));
}
/** One gift by id; throws for an id that is not in the register and isn't a culture gift's. */
export function gift(id: string): Gift {
  if (isCultureId(id)) return cultureGifts.get(id) ?? cultureGiftOf({ id, name: 'Culture gift', meaning: '' });
  const g = gifts.gifts.find((x) => x.id === id);
  if (!g) throw new Error(`Unknown gift: ${id}`);
  return g;
}

/** The collections in register order, each with its gifts in register order. */
export function giftsByCollection(): Array<GiftCollection & { gifts: Gift[] }> {
  return (Object.keys(gifts.collections) as GiftCollectionId[]).map((id) => ({
    id,
    ...gifts.collections[id],
    gifts: gifts.gifts.filter((g) => g.collection === id),
  }));
}
