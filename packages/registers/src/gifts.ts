// Giving (Master Blueprint L25), its own entry point so the app's first download stays small:
// screens that show gifts load it when they open.
import gifts from '../../../registers/gifts.v1.json';

// The gift catalogue. Prices, splits and limits come only from here.
export const giving = gifts;
export type Gift = (typeof gifts.gifts)[number];
export type GiftCollectionId = keyof typeof gifts.collections;
export type GiftCollection = (typeof gifts.collections)[GiftCollectionId] & { id: GiftCollectionId };

/** One gift by id; throws for an id that is not in the register. */
export function gift(id: string): Gift {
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
